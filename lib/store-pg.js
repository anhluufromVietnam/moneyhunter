const crypto = require('crypto');
const { Pool } = require('pg');

const MAX_INT = 2147483647;
const newId = (prefix) => prefix + crypto.randomBytes(6).toString('hex');
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const makeCode = (prefix) => `${prefix}-${Array.from(crypto.randomBytes(8), (b) => ALPHABET[b % 32]).join('')}`;
const validId = (v) => typeof v === 'string' && v.trim() !== '' && !v.includes('\0');
const toInt = (v) => { const n = Number.isInteger(v) ? v : parseInt(v, 10); return Math.abs(n) <= MAX_INT ? n : NaN; };

function toGift(r) {
  return { giftId: r.gift_id, prizeId: r.prize_id, label: r.label, code: r.code, expiresAt: r.expires_at.toISOString(), grantedAt: r.granted_at.toISOString(), city: r.city ?? null, smsStatus: r.sms_status };
}
function toUser(r) {
  return { userId: r.user_id, turns: r.turns, totalEarned: r.total_earned, totalSpent: r.total_spent, createdAt: r.created_at.toISOString() };
}
function toHistory(r) {
  const tail = { at: r.created_at.toISOString(), turnsAfter: r.turns_after };
  if (r.type === 'trigger') return { type: 'trigger', amount: r.delta, source: r.source, donatePoints: r.donate_points ?? null, requestKey: r.request_key ?? null, partnerId: r.partner_id ?? null, ...tail };
  if (r.type === 'spin') return { type: 'spin', giftId: r.gift_id, prizeId: r.prize_id, code: r.code, ...tail };
  return { type: r.type, delta: r.delta, ...tail };
}

// codeMode: 'pool' = mã thật nhập trước vào prize_codes; 'generate' = tự sinh mã.
function createStore(connectionString, { codeMode = process.env.PRIZE_CODE_MODE || 'generate', max = 10 } = {}) {
  if (codeMode !== 'pool' && codeMode !== 'generate') throw new Error("PRIZE_CODE_MODE must be 'pool' or 'generate'");
  if (process.env.NODE_ENV === 'production' && codeMode !== 'pool') throw new Error("PRIZE_CODE_MODE must be 'pool' in production");
  const pool = new Pool({ connectionString, max, connectionTimeoutMillis: 10000, statement_timeout: 10000 });
  pool.on('error', (e) => console.error('[db] idle client error:', e.message));

  async function tx(fn) {
    const c = await pool.connect();
    let broken;
    const onError = (e) => { broken = e; }; // thiếu listener thì mất kết nối giữa chừng làm sập tiến trình
    c.on('error', onError);
    try {
      await c.query('BEGIN');
      const r = await fn(c);
      await c.query(r && r.error ? 'ROLLBACK' : 'COMMIT');
      return r;
    } catch (e) {
      await c.query('ROLLBACK').catch((err) => { broken = err; });
      throw e;
    } finally { c.off('error', onError); c.release(broken); }
  }
  const ensureUser = (c, userId) => c.query('INSERT INTO users (user_id) VALUES ($1) ON CONFLICT DO NOTHING', [userId]);
  const lockUser = async (c, userId) => (await c.query('SELECT * FROM users WHERE user_id = $1 FOR UPDATE', [userId])).rows[0];

  async function getUser(userId) {
    if (!validId(userId)) return null;
    const u = (await pool.query('SELECT * FROM users WHERE user_id = $1', [userId])).rows[0];
    if (!u) return null;
    const g = await pool.query('SELECT * FROM gifts WHERE user_id = $1 ORDER BY granted_at, gift_id', [userId]);
    const h = await pool.query(`SELECT l.*, s.prize_id, g.gift_id, g.code FROM turn_ledger l
      LEFT JOIN spins s ON s.spin_id = l.spin_id LEFT JOIN gifts g ON g.spin_id = l.spin_id
      WHERE l.user_id = $1 ORDER BY l.id`, [userId]);
    return { ...toUser(u), gifts: g.rows.map(toGift), history: h.rows.map(toHistory) };
  }
  async function getOrCreateUser(userId) {
    if (!validId(userId)) return null;
    // 1 roundtrip: upsert + RETURNING (DO UPDATE không đổi giá trị, chỉ để luôn có dòng trả về)
    const u = (await pool.query(`INSERT INTO users (user_id) VALUES ($1)
      ON CONFLICT (user_id) DO UPDATE SET user_id = EXCLUDED.user_id RETURNING *`, [userId])).rows[0];
    const g = await pool.query('SELECT * FROM gifts WHERE user_id = $1 ORDER BY granted_at, gift_id', [userId]);
    const h = await pool.query(`SELECT l.*, s.prize_id, g.gift_id, g.code FROM turn_ledger l
      LEFT JOIN spins s ON s.spin_id = l.spin_id LEFT JOIN gifts g ON g.spin_id = l.spin_id
      WHERE l.user_id = $1 ORDER BY l.id`, [userId]);
    return { ...toUser(u), gifts: g.rows.map(toGift), history: h.rows.map(toHistory) };
  }
  async function listUsers() {
    const r = await pool.query('SELECT u.*, (SELECT count(*)::int FROM gifts g WHERE g.user_id = u.user_id) AS gift_count FROM users u ORDER BY created_at, user_id');
    return r.rows.map((u) => ({ ...toUser(u), giftCount: u.gift_count }));
  }
  function userSummary(u) {
    return { userId: u.userId, availableTurns: u.turns, totalEarned: u.totalEarned, totalSpent: u.totalSpent, giftCount: u.giftCount ?? u.gifts.length, createdAt: u.createdAt };
  }

  // partnerId + requestKey: cùng khóa chỉ cộng một lần. donatePoints lưu kèm, không ảnh hưởng số lượt.
  async function triggerAddTurn(userId, amount = 1, source = 'manual', { partnerId = null, requestKey = null, donatePoints = null } = {}) {
    if (!validId(userId)) return { error: 'userId required' };
    const n = toInt(amount);
    if (!n || n <= 0) return { error: 'amount must be positive integer' };
    const dp = donatePoints === null || donatePoints === undefined ? null : toInt(donatePoints);
    if (dp !== null && (!Number.isInteger(dp) || dp < 0)) return { error: 'donate_points must be non-negative integer' };
    const reused = { error: 'Idempotency-Key already used for another request', status: 409 };
    try {
      return await tx(async (c) => {
        await ensureUser(c, userId);
        const u = await lockUser(c, userId);
        if (requestKey) {
          const old = (await c.query('SELECT * FROM turn_ledger WHERE partner_id = $1 AND request_key = $2', [partnerId, requestKey])).rows[0];
          if (old) return old.user_id === userId && old.delta === n
            ? { userId, added: n, availableTurns: old.turns_after, totalEarned: u.total_earned, idempotent: true, request_id: requestKey, donate_points: old.donate_points }
            : reused;
        }
        const r = (await c.query('UPDATE users SET turns = turns + $2, total_earned = total_earned + $2 WHERE user_id = $1 RETURNING *', [userId, n])).rows[0];
        await c.query(`INSERT INTO turn_ledger (user_id, type, delta, turns_after, source, partner_id, request_key, donate_points)
          VALUES ($1, 'trigger', $2, $3, $4, $5, $6, $7)`, [userId, n, r.turns, String(source).split('\0').join(''), partnerId, requestKey, dp]);
        const res = { userId, added: n, availableTurns: r.turns, totalEarned: r.total_earned, idempotent: false };
        if (requestKey) res.request_id = requestKey;
        if (dp !== null) res.donate_points = dp;
        return res;
      });
    } catch (e) {
      if (e.code === '23505' && requestKey) return reused;
      if (e.code === '22003') return { error: 'amount too large' };
      throw e;
    }
  }

  const sha256 = (t) => crypto.createHash('sha256').update(t).digest('hex');
  async function issueDeeplinkToken(accountId, ttlSec = 300) {
    const token = crypto.randomBytes(32).toString('base64url');
    const hash = sha256(token);
    const expiresAt = new Date(Date.now() + ttlSec * 1000);
    await ensureUser(pool, accountId);
    await pool.query('INSERT INTO deeplink_tokens (token_hash, account_id, expires_at) VALUES ($1, $2, $3)', [hash, accountId, expiresAt]);
    return { token, expiresIn: ttlSec, expiresAt: expiresAt.toISOString() };
  }
  async function consumeDeeplinkToken(rawToken) {
    if (!rawToken || typeof rawToken !== 'string') return { error: 'invalid token' };
    const hash = sha256(rawToken);
    // Claim nguyên tử: chỉ 1 request thắng khi token còn hạn, chưa dùng, chưa thu hồi.
    const r = await pool.query(`UPDATE deeplink_tokens SET used_at = now()
      WHERE token_hash = $1 AND used_at IS NULL AND revoked_at IS NULL AND expires_at > now() RETURNING account_id`, [hash]);
    if (!r.rows[0]) return { error: 'invalid token' };
    return { accountId: r.rows[0].account_id };
  }
  async function listDeeplinkTokens() {
    const r = await pool.query('SELECT token_hash, account_id, created_at, expires_at, used_at, revoked_at FROM deeplink_tokens ORDER BY created_at DESC LIMIT 200');
    return r.rows.map((x) => ({
      tokenMasked: '\u2026' + x.token_hash.slice(-6), accountId: x.account_id,
      createdAt: x.created_at.toISOString(), expiresAt: x.expires_at.toISOString(),
      usedAt: x.used_at ? x.used_at.toISOString() : null, revokedAt: x.revoked_at ? x.revoked_at.toISOString() : null,
      status: x.revoked_at ? 'revoked' : x.used_at ? 'used' : x.expires_at <= new Date() ? 'expired' : 'active',
    }));
  }
  async function listLedger() {
    const r = await pool.query(`SELECT user_id, delta, source, partner_id, request_key, donate_points, turns_after, created_at
      FROM turn_ledger WHERE type = 'trigger' ORDER BY id DESC LIMIT 200`);
    return r.rows.map((x) => ({ userId: x.user_id, amount: x.delta, source: x.source, donatePoints: x.donate_points, requestKey: x.request_key, partnerId: x.partner_id, at: x.created_at.toISOString(), turnsAfter: x.turns_after, idempotent: false }));
  }

  async function adjustTurns(userId, delta) {
    if (!validId(userId)) return { error: 'userId required' };
    const d = toInt(delta);
    if (!Number.isInteger(d)) return { error: 'delta must be integer' };
    try {
      return await tx(async (c) => {
        await ensureUser(c, userId);
        const u = await lockUser(c, userId);
        if (u.turns + d < 0) return { error: 'turns cannot go negative' };
        const r = (await c.query('UPDATE users SET turns = turns + $2 WHERE user_id = $1 RETURNING turns', [userId, d])).rows[0];
        await c.query("INSERT INTO turn_ledger (user_id, type, delta, turns_after) VALUES ($1, 'adjust', $2, $3)", [userId, d, r.turns]);
        return { userId, availableTurns: r.turns };
      });
    } catch (e) {
      if (e.code === '22003') return { error: 'delta too large' };
      throw e;
    }
  }

  // ── Gameplay mới (004): vòng quay 12 ô (vé + lời chúc), Happy Hour, quà của tôi ──
  const vnNow = () => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date()).reduce((a, p) => (a[p.type] = p.value, a), {});
  async function vnToday() {
    const p = vnNow();
    return `${p.year}-${p.month}-${p.day}`;
  }
  async function hhCounts(c, sessionId, date, userId) {
    const claimed = (await c.query("SELECT count(*)::int AS n FROM happy_hour_claims WHERE session_id = $1 AND claim_date = $2 AND status <> 'revoked'", [sessionId, date])).rows[0].n;
    const mine = userId ? (await c.query("SELECT claim_id FROM happy_hour_claims WHERE user_id = $1 AND session_id = $2 AND claim_date = $3 AND status <> 'revoked'", [userId, sessionId, date])).rows[0] : null;
    return { claimed, mineClaimId: mine ? mine.claim_id : null };
  }
  function hhState(s, nowMin, claimed, mineClaimId) {
    const start = s.start_min, end = s.end_min;
    const status = !s.active ? 'disabled' : mineClaimId ? 'claimed' : claimed >= s.quota ? 'sold_out'
      : nowMin < start ? 'upcoming' : nowMin < end ? 'open' : 'ended';
    return {
      sessionId: s.session_id, name: s.name,
      startTime: s.start_time, endTime: s.end_time, quota: s.quota,
      minGreenPoints: s.min_green_points, costTurns: s.cost_turns,
      voucherLabel: s.voucher_label, voucherAmount: s.voucher_amount,
      active: s.active, appliesOn: s.applies_on,
      claimedToday: claimed, remainingToday: Math.max(0, s.quota - claimed),
      status, claimedByMe: !!mineClaimId,
    };
  }
  async function listWheelSlots(c) {
    const slots = (await (c || pool).query('SELECT * FROM wheel_slots ORDER BY position')).rows;
    return slots.map((s) => ({ position: s.position, kind: s.kind, label: s.label, blessingId: s.blessing_id, weight: s.weight,
      icon: s.icon ?? null, prizeId: s.prize_id ?? null,
      stockTotal: s.stock_total ?? null, stockUsed: s.stock_used ?? 0, city: s.city ?? null, expiresAt: s.expires_at ? s.expires_at.toISOString() : null }));
  }
  async function getWheel() {
    const slots = await listWheelSlots();
    const t = (await pool.query(`SELECT stock_total, stock_used, win_rate, daily_limit, max_per_user,
      (SELECT count(*)::int FROM gifts WHERE prize_id = 'concert_ticket'
        AND granted_at >= (date_trunc('day', now() AT TIME ZONE 'Asia/Ho_Chi_Minh') AT TIME ZONE 'Asia/Ho_Chi_Minh')) AS granted_today
      FROM prizes WHERE prize_id = 'concert_ticket'`)).rows[0];
    return {
      slots,
      ticketStock: { total: t ? t.stock_total : 0, used: t ? t.stock_used : 0, remaining: t ? (t.stock_total || 0) - t.stock_used : 0 },
      ticketRules: t ? { winRate: t.win_rate == null ? null : Number(t.win_rate), dailyLimit: t.daily_limit, maxPerUser: t.max_per_user, grantedToday: t.granted_today } : null,
    };
  }
  async function updateWheelSlot(position, patch = {}) {
    if (!Number.isInteger(position) || position < 0 || position > 11) return { error: 'position must be integer 0..11', status: 400 };
    const sets = [], vals = [position];
    if (patch.kind !== undefined) { if (!['ticket', 'blessing', 'voucher'].includes(patch.kind)) return { error: 'kind must be ticket|blessing|voucher', status: 400 }; vals.push(patch.kind); sets.push(`kind = $${vals.length}`); }
    if (patch.label !== undefined) { if (typeof patch.label !== 'string' || !patch.label.trim()) return { error: 'label required', status: 400 }; vals.push(patch.label.slice(0, 200)); sets.push(`label = $${vals.length}`); }
    if (patch.blessingId !== undefined) { vals.push(patch.blessingId); sets.push(`blessing_id = $${vals.length}`); }
    if (patch.weight !== undefined) { if (!Number.isInteger(patch.weight) || patch.weight < 0) return { error: 'weight must be non-negative integer', status: 400 }; vals.push(patch.weight); sets.push(`weight = $${vals.length}`); }
    if (patch.icon !== undefined) { if (patch.icon !== null && (typeof patch.icon !== 'string' || !patch.icon.trim())) return { error: 'icon must be a non-empty string or null', status: 400 }; vals.push(patch.icon ? String(patch.icon).slice(0, 100) : null); sets.push(`icon = $${vals.length}`); }
    if (patch.prizeId !== undefined || patch.prize_id !== undefined) {
      const pid = patch.prizeId ?? patch.prize_id;
      if (pid !== null && (typeof pid !== 'string' || !pid.trim())) return { error: 'prizeId must be a non-empty string or null', status: 400 };
      if (pid) {
        const exists = await pool.query('SELECT 1 FROM prizes WHERE prize_id = $1', [pid.slice(0, 64)]);
        if (!exists.rowCount) return { error: 'prize not found', status: 400 };
      }
      vals.push(pid ? pid.slice(0, 64) : null); sets.push(`prize_id = $${vals.length}`);
    }
    if (!sets.length) return { error: 'nothing to update', status: 400 };
    const r = await pool.query(`UPDATE wheel_slots SET ${sets.join(', ')} WHERE position = $1 RETURNING *`, vals);
    if (!r.rows[0]) return { error: 'slot not found', status: 404 };
    return { slots: await listWheelSlots() };
  }
  // Config voucher Happy Hour (migration 012): tách riêng với vé concert, label/icon/prize map từng voucher.
  async function listHappyHourVouchers() {
    const r = await pool.query('SELECT v.*, p.label AS prize_label, p.stock_total AS prize_stock_total, p.stock_used AS prize_stock_used FROM happy_hour_vouchers v LEFT JOIN prizes p ON p.prize_id = v.prize_id ORDER BY v.voucher_id');
    return r.rows.map((v) => ({ voucherId: v.voucher_id, label: v.label, icon: v.icon ?? null, prizeId: v.prize_id,
      maxPerUser: v.max_per_user ?? null, weight: v.weight, active: v.active, prizeLabel: v.prize_label ?? null,
      prizeStock: { total: v.prize_stock_total ?? null, used: v.prize_stock_used ?? 0 } }));
  }
  async function updateHappyHourVoucher(voucherId, patch = {}) {
    const cur = (await pool.query('SELECT * FROM happy_hour_vouchers WHERE voucher_id = $1', [voucherId])).rows[0];
    if (!cur) return { error: 'voucher not found', status: 404 };
    const sets = [], vals = [voucherId];
    if (patch.label !== undefined) { if (typeof patch.label !== 'string' || !patch.label.trim()) return { error: 'label required', status: 400 }; vals.push(patch.label.slice(0, 200)); sets.push(`label = $${vals.length}`); }
    if (patch.icon !== undefined) { if (patch.icon !== null && (typeof patch.icon !== 'string' || !patch.icon.trim())) return { error: 'icon must be a non-empty string or null', status: 400 }; vals.push(patch.icon ? String(patch.icon).slice(0, 100) : null); sets.push(`icon = $${vals.length}`); }
    if (patch.weight !== undefined) { if (!Number.isInteger(patch.weight) || patch.weight < 0) return { error: 'weight must be non-negative integer', status: 400 }; vals.push(patch.weight); sets.push(`weight = $${vals.length}`); }
    if (patch.active !== undefined) { if (typeof patch.active !== 'boolean') return { error: 'active must be boolean', status: 400 }; vals.push(patch.active); sets.push(`active = $${vals.length}`); }
    if (patch.maxPerUser !== undefined || patch.max_per_user !== undefined) {
      const m = patch.maxPerUser ?? patch.max_per_user;
      if (m !== null && (!Number.isInteger(m) || m < 1)) return { error: 'maxPerUser must be a positive integer or null', status: 400 };
      vals.push(m ?? null); sets.push(`max_per_user = $${vals.length}`);
    }
    if (!sets.length) return { error: 'nothing to update', status: 400 };
    await pool.query(`UPDATE happy_hour_vouchers SET ${sets.join(', ')} WHERE voucher_id = $1`, vals);
    return { vouchers: await listHappyHourVouchers() };
  }
  async function listHappyHours(userId, c) {
    const q = c || pool;
    const date = await vnToday();
    const p = vnNow(); const nowMin = Number(p.hour) * 60 + Number(p.minute);
    const rows = (await q.query(`SELECT *, (split_part(start_time, ':', 1)::int * 60 + split_part(start_time, ':', 2)::int) AS start_min,
      (split_part(end_time, ':', 1)::int * 60 + split_part(end_time, ':', 2)::int) AS end_min FROM happy_hour_sessions ORDER BY start_time, session_id`)).rows;
    const out = [];
    for (const s of rows) { const { claimed, mineClaimId } = await hhCounts(q, s.session_id, date, userId); out.push(hhState(s, nowMin, claimed, mineClaimId)); }
    return { date, now: `${p.hour}:${p.minute}`, sessions: out };
  }
  async function createHappyHour(b = {}) {
    const id = String(b.sessionId || b.session_id || '').trim();
    if (!/^[a-z0-9_-]{1,64}$/.test(id)) return { error: 'sessionId must match [a-z0-9_-]{1,64}', status: 400 };
    const name = String(b.name || '').trim();
    const start = String(b.startTime || b.start_time || ''), end = String(b.endTime || b.end_time || '');
    if (!name) return { error: 'name required', status: 400 };
    if (!/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end) || start >= end) return { error: 'startTime < endTime as HH:MM required', status: 400 };
    const quota = parseInt(b.quota, 10), min = parseInt(b.minGreenPoints ?? b.min_green_points, 10), cost = parseInt(b.costTurns ?? b.cost_turns, 10);
    if (![quota, min, cost].every(Number.isInteger) || quota < 0 || min < 0 || cost <= 0) return { error: 'quota >= 0, minGreenPoints >= 0, costTurns > 0 required', status: 400 };
    const r = await pool.query(`INSERT INTO happy_hour_sessions (session_id, name, start_time, end_time, quota, min_green_points, cost_turns, voucher_label, voucher_amount, code_prefix, active)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT (session_id) DO NOTHING RETURNING session_id`,
    [id, name.slice(0, 200), start, end, quota, min, cost, String(b.voucherLabel || b.voucher_label || 'Voucher Happy Hour').slice(0, 200), b.voucherAmount ?? b.voucher_amount ?? null, String(b.codePrefix || b.code_prefix || 'MH-HH').slice(0, 20), b.active !== false]);
    if (!r.rows[0]) return { error: 'sessionId already exists', status: 409 };
    const h = await listHappyHours(null);
    return { session: h.sessions.find((s) => s.sessionId === id) };
  }
  async function updateHappyHour(id, b = {}) {
    const sets = [], vals = [id];
    const put = (col, v) => { vals.push(v); sets.push(`${col} = $${vals.length}`); };
    if (b.name !== undefined) put('name', String(b.name).slice(0, 200));
    if (b.startTime !== undefined) put('start_time', String(b.startTime));
    if (b.endTime !== undefined) put('end_time', String(b.endTime));
    if (b.start_time !== undefined) put('start_time', String(b.start_time));
    if (b.end_time !== undefined) put('end_time', String(b.end_time));
    if (b.quota !== undefined) { const n = parseInt(b.quota, 10); if (!Number.isInteger(n) || n < 0) return { error: 'quota must be non-negative integer', status: 400 }; put('quota', n); }
    if (b.minGreenPoints !== undefined) { const n = parseInt(b.minGreenPoints, 10); if (!Number.isInteger(n) || n < 0) return { error: 'minGreenPoints must be non-negative integer', status: 400 }; put('min_green_points', n); }
    if (b.min_green_points !== undefined) { const n = parseInt(b.min_green_points, 10); if (!Number.isInteger(n) || n < 0) return { error: 'minGreenPoints must be non-negative integer', status: 400 }; put('min_green_points', n); }
    if (b.costTurns !== undefined) { const n = parseInt(b.costTurns, 10); if (!Number.isInteger(n) || n <= 0) return { error: 'costTurns must be positive integer', status: 400 }; put('cost_turns', n); }
    if (b.cost_turns !== undefined) { const n = parseInt(b.cost_turns, 10); if (!Number.isInteger(n) || n <= 0) return { error: 'costTurns must be positive integer', status: 400 }; put('cost_turns', n); }
    if (b.voucherLabel !== undefined) put('voucher_label', String(b.voucherLabel).slice(0, 200));
    if (b.voucher_label !== undefined) put('voucher_label', String(b.voucher_label).slice(0, 200));
    if (b.voucherAmount !== undefined) put('voucher_amount', b.voucherAmount);
    if (b.voucher_amount !== undefined) put('voucher_amount', b.voucher_amount);
    if (b.codePrefix !== undefined) put('code_prefix', String(b.codePrefix).slice(0, 20));
    if (b.code_prefix !== undefined) put('code_prefix', String(b.code_prefix).slice(0, 20));
    if (b.active !== undefined) put('active', !!b.active);
    if (!sets.length) return { error: 'nothing to update', status: 400 };
    const row = (await pool.query('SELECT start_time, end_time FROM happy_hour_sessions WHERE session_id = $1', [id])).rows[0];
    if (!row) return { error: 'session not found', status: 404 };
    const nextStart = b.startTime ?? b.start_time ?? row.start_time, nextEnd = b.endTime ?? b.end_time ?? row.end_time;
    if (!/^\d{2}:\d{2}$/.test(nextStart) || !/^\d{2}:\d{2}$/.test(nextEnd) || nextStart >= nextEnd) return { error: 'startTime < endTime as HH:MM required', status: 400 };
    const r = await pool.query(`UPDATE happy_hour_sessions SET ${sets.join(', ')}, updated_at = now() WHERE session_id = $1 RETURNING session_id`, vals);
    if (!r.rows[0]) return { error: 'session not found', status: 404 };
    const h = await listHappyHours(null);
    return { session: h.sessions.find((s) => s.sessionId === id) };
  }
  async function deleteHappyHour(id) {
    const r = await pool.query('UPDATE happy_hour_sessions SET active = false, updated_at = now() WHERE session_id = $1 AND active RETURNING session_id', [id]);
    if (!r.rows[0]) {
      const exists = (await pool.query('SELECT session_id FROM happy_hour_sessions WHERE session_id = $1', [id])).rows[0];
      if (!exists) return { error: 'session not found', status: 404 };
      return { deleted: id, alreadyDisabled: true };
    }
    return { deleted: id };
  }
  async function addHappyHourCodes(sessionId, codes) {
    if (!Array.isArray(codes)) return { error: 'codes must be an array', status: 400 };
    const sid = sessionId || null;
    if (sid && !(await pool.query('SELECT 1 FROM happy_hour_sessions WHERE session_id = $1', [sid])).rows[0]) return { error: 'session not found', status: 404 };
    let inserted = 0, duplicates = 0;
    for (const code of codes.slice(0, 1000)) {
      const c = String(code || '').trim();
      if (!c) continue;
      const r = await pool.query('INSERT INTO happy_hour_codes (code, session_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [c, sid]);
      if (r.rowCount) inserted++; else duplicates++;
    }
    return { sessionId: sid, inserted, duplicates };
  }
  async function listHappyHourCodes(sessionId) {
    const r = await pool.query(`SELECT status, count(*)::int AS n FROM happy_hour_codes WHERE ($1::text IS NULL OR session_id = $1 OR session_id IS NULL) GROUP BY status`, [sessionId || null]);
    const counts = { available: 0, granted: 0, void: 0 };
    r.rows.forEach((x) => { counts[x.status] = x.n; });
    return { sessionId: sessionId || null, counts };
  }
  // Điểm Xanh tích lũy của user: tổng donate_points từ trigger + điểm giả lập (demo, luôn 0 ngoài demo).
  async function getUserGreenPoints(userId, c) {
    const q = c || pool;
    const t = (await q.query("SELECT coalesce(sum(donate_points), 0)::int AS pts FROM turn_ledger WHERE user_id = $1 AND type = 'trigger'", [userId])).rows[0];
    const d = (await q.query('SELECT points FROM demo_points WHERE user_id = $1', [userId])).rows[0];
    return (t ? t.pts : 0) + (d ? d.points : 0);
  }
  function claimHappyHour(userId, sessionId) {
    return tx(async (c) => {
      if (!validId(userId)) return { error: 'user not found', status: 404 };
      const u = await lockUser(c, userId);
      if (!u) return { error: 'user not found', status: 404 };
      const s = (await c.query("SELECT *, (split_part(start_time, ':', 1)::int * 60 + split_part(start_time, ':', 2)::int) AS start_min, (split_part(end_time, ':', 1)::int * 60 + split_part(end_time, ':', 2)::int) AS end_min FROM happy_hour_sessions WHERE session_id = $1 FOR UPDATE", [sessionId])).rows[0];
      if (!s) return { error: 'happy hour session not found', status: 404 };
      if (!s.active) return { error: 'happy hour session is disabled', status: 409, code: 'session_disabled' };
      const date = await vnToday();
      const p = vnNow(); const nowMin = Number(p.hour) * 60 + Number(p.minute);
      const { claimed, mineClaimId } = await hhCounts(c, sessionId, date, userId);
      const state = hhState(s, nowMin, claimed, mineClaimId);
      if (mineClaimId) return { error: 'already claimed this session today', status: 409, code: 'already_claimed', session: state };
      if (nowMin < s.start_min) return { error: 'happy hour has not started yet', status: 409, code: 'not_open', session: state };
      if (nowMin >= s.end_min) return { error: 'happy hour has ended', status: 409, code: 'ended', session: state };
      if (claimed >= s.quota) return { error: 'happy hour quota exhausted', status: 409, code: 'sold_out', session: state };
      const points = await getUserGreenPoints(userId, c);
      if (points < s.min_green_points) return { error: `not enough green points (need ${s.min_green_points}, have ${points})`, status: 403, code: 'not_enough_points', session: state };
      if (u.turns < s.cost_turns) return { error: `not enough turns (need ${s.cost_turns}, have ${u.turns})`, status: 409, code: 'not_enough_turns', session: state };
      // Mã voucher: lấy từ kho mã của phiên trước, mã chung, cuối cùng tự sinh theo prefix.
      let code = null;
      const taken = await c.query(`UPDATE happy_hour_codes SET status = 'granted' WHERE code = (
        SELECT code FROM happy_hour_codes WHERE session_id = $1 AND status = 'available' LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING code`, [sessionId]);
      if (taken.rows[0]) code = taken.rows[0].code;
      if (!code) {
        const poolCode = await c.query(`UPDATE happy_hour_codes SET status = 'granted' WHERE code = (
          SELECT code FROM happy_hour_codes WHERE session_id IS NULL AND status = 'available' LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING code`);
        if (poolCode.rows[0]) code = poolCode.rows[0].code;
      }
      if (!code) for (let i = 0; i < 5 && !code; i++) {
        const ins = await c.query("INSERT INTO happy_hour_codes (code, session_id, status) VALUES ($1, $2, 'granted') ON CONFLICT DO NOTHING RETURNING code", [makeCode(s.code_prefix), sessionId]);
        if (ins.rows[0]) code = ins.rows[0].code;
      }
      const claimId = newId('claim_');
      const row = (await c.query(`INSERT INTO happy_hour_claims (claim_id, user_id, session_id, claim_date, code, cost_turns) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [claimId, userId, sessionId, date, code, s.cost_turns])).rows[0];
      const turns = u.turns - s.cost_turns;
      await c.query('UPDATE users SET turns = $2 WHERE user_id = $1', [userId, turns]);
      await c.query(`INSERT INTO turn_ledger (user_id, type, delta, turns_after, source) VALUES ($1, 'happyhour', $2, $3, $4)`, [userId, -s.cost_turns, turns, sessionId]);
      const claim = { claimId: row.claim_id, sessionId: row.session_id, userId: row.user_id, code: row.code, status: row.status, costTurns: row.cost_turns, grantedAt: row.created_at.toISOString(), label: s.voucher_label };
      return { claim, remainingTurns: turns, greenPoints: points, session: hhState(s, nowMin, claimed + 1, claimId) };
    });
  }
  async function listUserGifts(userId) {
    const user = await getUser(userId);
    if (!user) return null;
    const hh = (await pool.query('SELECT c.*, s.name, s.voucher_label, s.voucher_amount FROM happy_hour_claims c JOIN happy_hour_sessions s ON s.session_id = c.session_id WHERE c.user_id = $1 ORDER BY c.created_at DESC', [userId])).rows;
    return {
      userId, availableTurns: user.turns,
      gifts: user.gifts.map((g) => ({ ...g, source: 'wheel' })),
      happyHour: hh.map((x) => ({ giftId: x.claim_id, claimId: x.claim_id, prizeId: 'happy_hour_voucher', label: x.voucher_label, sessionId: x.session_id, sessionName: x.name, code: x.code, status: x.status, costTurns: x.cost_turns, grantedAt: x.created_at.toISOString(), source: 'happyhour' })),
      blessings: (await pool.query(`SELECT spin_id, prize_id, created_at FROM spins WHERE user_id = $1 AND prize_id = 'try_again' ORDER BY created_at DESC LIMIT 100`, [userId])).rows.map((x) => ({ spinId: x.spin_id, prizeId: 'try_again', label: 'Lời chúc', grantedAt: x.created_at.toISOString() })),
    };
  }
  async function setGiftStatus(kind, id, status) {
    if (!['granted', 'used', 'revoked'].includes(status)) return { error: 'status must be granted|used|revoked', status: 400 };
    if (kind === 'happyhour') {
      const r = await pool.query('UPDATE happy_hour_claims SET status = $2 WHERE claim_id = $1 RETURNING claim_id', [id, status]);
      if (!r.rows[0]) return { error: 'claim not found', status: 404 };
      return { claimId: id, status };
    }
    return { error: 'wheel gifts have fixed status', status: 400 };
  }
  async function adminGiftStatus(giftId, status) {
    return setGiftStatus('happyhour', giftId, status);
  }

  // city: mã vé chỉ lấy từ bộ mã của đúng thành phố (chốt 03/12); null = mã không gắn thành phố (prize khác)
  // Người trúng vé, cho bên gửi SMS mã vé (Money Hunter không tự gửi SMS)
  async function listTicketWinners({ smsStatus = null } = {}) {
    const r = await pool.query(`SELECT gift_id, user_id, city, code, label, granted_at, expires_at, sms_status FROM gifts
      WHERE prize_id = 'concert_ticket' AND ($1::text IS NULL OR sms_status = $1) ORDER BY granted_at, gift_id`, [smsStatus]);
    return r.rows.map((g) => ({ giftId: g.gift_id, userId: g.user_id, city: g.city, code: g.code, label: g.label,
      grantedAt: g.granted_at.toISOString(), expiresAt: g.expires_at ? g.expires_at.toISOString() : null, smsStatus: g.sms_status }));
  }
  async function setTicketSmsStatus(giftIds, status) {
    if (!Array.isArray(giftIds) || !giftIds.length || giftIds.length > 5000) return { error: 'giftIds must be a non-empty array (max 5000)', status: 400 };
    if (!['pending', 'sent', 'failed'].includes(status)) return { error: 'status must be pending|sent|failed', status: 400 };
    const r = await pool.query(`UPDATE gifts SET sms_status = $2 WHERE prize_id = 'concert_ticket' AND gift_id = ANY($1::text[]) RETURNING gift_id`, [giftIds.map(String), status]);
    return { updated: r.rowCount, giftIds: r.rows.map((x) => x.gift_id) };
  }
  async function claimCode(c, prize, city = null) {
    if (codeMode === 'pool') {
      const r = await c.query(`UPDATE prize_codes SET status = 'granted' WHERE code = (
        SELECT code FROM prize_codes WHERE prize_id = $1 AND status = 'available' AND city IS NOT DISTINCT FROM $2
        LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING code`, [prize.prize_id, city]);
      return r.rows[0] ? r.rows[0].code : null;
    }
    const prefix = city ? `${prize.code_prefix}-${city.toUpperCase()}` : prize.code_prefix;
    for (let i = 0; i < 5; i++) {
      const r = await c.query("INSERT INTO prize_codes (code, prize_id, status, city) VALUES ($1, $2, 'granted', $3) ON CONFLICT DO NOTHING RETURNING code", [makeCode(prefix), prize.prize_id, city]);
      if (r.rowCount) return r.rows[0].code;
    }
    throw new Error('cannot generate unique prize code');
  }

  // Luật phát vé (migration 008), thay cho chọn ô theo trọng số:
  //   * mỗi lượt có win_rate (1%) trúng vé; * tối đa daily_limit (50) cặp mỗi ngày theo giờ Việt Nam;
  //   * mỗi khách tối đa max_per_user (1) lần: đã trúng thì không bao giờ dừng ở ô vé nữa.
  // Trúng -> kim dừng ở một ô vé; không trúng (hoặc hết kho/mã/quota ngày) -> một ô lời chúc.
  // Trọng số ô chỉ còn dùng để chọn ô trong cùng loại.
  const pickByWeight = (list) => {
    if (!list.length) return null;
    const total = list.reduce((a, s) => a + s.weight, 0);
    if (total <= 0) return list[crypto.randomInt(list.length)];
    let r = crypto.randomInt(total);
    return list.find((s) => (r -= s.weight) < 0) || list[list.length - 1];
  };
  const rollWin = (rate) => crypto.randomInt(1000000) < Math.round(Number(rate || 0) * 1000000);
  function spin(userId) {
    return tx(async (c) => {
      const u = validId(userId) ? await lockUser(c, userId) : null;
      if (!u) return { error: 'user not found', status: 404 };
      if (u.turns <= 0) return { error: 'no turns left', status: 409 };
      const slots = await listWheelSlots(c);
      const ticketSlots = slots.filter((s) => s.kind === 'ticket');
      const blessingSlots = slots.filter((s) => s.kind === 'blessing');
      const ticketPrize = (await c.query(`SELECT p.*, (SELECT count(*)::int FROM gifts g WHERE g.user_id = $1 AND g.prize_id = p.prize_id) AS owned FROM prizes p WHERE p.prize_id = 'concert_ticket'`, [userId])).rows[0];
      let prizeId = 'try_again'; let gift = null;
      const miss = (await c.query("SELECT * FROM prizes WHERE prize_id = 'try_again'")).rows[0];
      if (!miss) throw new Error('no active losing prize configured');
      let ticketCode = null; let wonPosition = null; let wonCity = null; let voucherWin = null;
      // user đã bị khoá dòng (lockUser) nên 2 lượt quay song song của cùng khách không thể cùng trúng
      const eligible = !!ticketPrize && ticketPrize.active && ticketSlots.length > 0
        && (ticketPrize.max_per_user == null || ticketPrize.owned < ticketPrize.max_per_user);
      if (eligible && rollWin(ticketPrize.win_rate)) {
        await c.query('SAVEPOINT prize');
        // khoá dòng kho vé rồi mới đếm vé hôm nay, để nhiều người quay cùng lúc cũng không vượt quota ngày
        const p = (await c.query("SELECT * FROM prizes WHERE prize_id = 'concert_ticket' FOR UPDATE")).rows[0];
        const today = p.daily_limit == null ? 0 : (await c.query(`SELECT count(*)::int AS n FROM gifts WHERE prize_id = 'concert_ticket'
          AND granted_at >= (date_trunc('day', now() AT TIME ZONE 'Asia/Ho_Chi_Minh') AT TIME ZONE 'Asia/Ho_Chi_Minh')`)).rows[0].n;
        // Kho theo thành phố (HN 270 / HCM 130): chọn ô vé còn vé, tỷ lệ theo số vé còn lại để hai kho vơi đều
        const cityRows = (await c.query("SELECT * FROM wheel_slots WHERE kind = 'ticket' ORDER BY position FOR UPDATE")).rows;
        // chế độ pool: thành phố hết mã thật thì không được chọn (không trúng ô vé mà không có mã)
        const codesLeft = codeMode !== 'pool' ? null : Object.fromEntries((await c.query(`SELECT coalesce(city, '') AS city, count(*)::int AS n
          FROM prize_codes WHERE prize_id = 'concert_ticket' AND status = 'available' GROUP BY 1`)).rows.map((r) => [r.city, r.n]));
        const open = cityRows.filter((r) => (r.stock_total == null || r.stock_used < r.stock_total) && (!codesLeft || (codesLeft[r.city || ''] || 0) > 0))
          .map((r) => ({ position: r.position, city: r.city || null, expiresAt: r.expires_at, weight: r.stock_total == null ? Math.max(1, r.weight) : r.stock_total - r.stock_used }));
        const city = pickByWeight(open);
        const got = city && (p.daily_limit == null || today < p.daily_limit) && (await c.query(
          'UPDATE prizes SET stock_used = stock_used + 1 WHERE prize_id = $1 AND active AND stock_used < stock_total', ['concert_ticket'])).rowCount;
        if (got) ticketCode = await claimCode(c, ticketPrize, city.city);
        if (ticketCode) {
          await c.query('UPDATE wheel_slots SET stock_used = stock_used + 1 WHERE position = $1', [city.position]);
          prizeId = 'concert_ticket'; wonPosition = city.position; wonCity = city;
        } else await c.query('ROLLBACK TO SAVEPOINT prize');
      }
      // Ô voucher (migration 011): kind 'voucher' + prize_id; trúng theo win_rate riêng của từng prize,
      // độc lập với vé concert. Thất bại giữa chừng (hết kho/mã/quota) thì rollback và tiếp tục ô sau.
      if (prizeId === 'try_again') {
        const vSlots = (await c.query(`SELECT w.position, w.label, w.stock_used AS slot_stock_used,
            p.prize_id, p.active AS prize_active, p.win_rate AS prize_win_rate, p.stock_total, p.stock_used, p.max_per_user, p.daily_limit, p.expires_at AS prize_expires_at,
            (SELECT count(*)::int FROM gifts g WHERE g.user_id = $1 AND g.prize_id = w.prize_id) AS owned
          FROM wheel_slots w JOIN prizes p ON p.prize_id = w.prize_id WHERE w.kind = 'voucher' AND w.prize_id IS NOT NULL ORDER BY w.position`, [userId])).rows;
        for (const vs of vSlots) {
          const ok = vs.prize_active && (vs.max_per_user == null || vs.owned < vs.max_per_user)
            && (vs.stock_total == null || vs.stock_used < vs.stock_total);
          if (!ok || !rollWin(vs.prize_win_rate)) continue;
          await c.query('SAVEPOINT voucher');
          const locked = (await c.query('SELECT * FROM prizes WHERE prize_id = $1 FOR UPDATE', [vs.prize_id])).rows[0];
          const today = locked.daily_limit == null ? 0 : (await c.query(`SELECT count(*)::int AS n FROM gifts WHERE prize_id = $1
            AND granted_at >= (date_trunc('day', now() AT TIME ZONE 'Asia/Ho_Chi_Minh') AT TIME ZONE 'Asia/Ho_Chi_Minh')`, [vs.prize_id])).rows[0].n;
          const got = (locked.daily_limit == null || today < locked.daily_limit) && (await c.query(
            'UPDATE prizes SET stock_used = stock_used + 1 WHERE prize_id = $1 AND active AND stock_used < stock_total', [vs.prize_id])).rowCount;
          let voucherCode = null;
          if (got) voucherCode = await claimCode(c, locked);
          if (voucherCode) {
            await c.query('UPDATE wheel_slots SET stock_used = stock_used + 1 WHERE position = $1', [vs.position]);
            prizeId = vs.prize_id; wonPosition = vs.position;
            voucherWin = { prizeId: vs.prize_id, code: voucherCode, expiresAt: locked.expires_at };
            break;
          }
          await c.query('ROLLBACK TO SAVEPOINT voucher');
        }
      }
      // Kim luôn dừng đúng loại ô với kết quả
      const slot = (prizeId === 'concert_ticket' ? ticketSlots.find((s) => s.position === wonPosition)
        : voucherWin ? slots.find((s) => s.position === wonPosition)
        : pickByWeight(blessingSlots)) || slots[0];
      const slotPosition = slot.position;
      const spinId = newId('spin_');
      const turns = u.turns - 1;
      await c.query('UPDATE users SET turns = $2, total_spent = total_spent + 1 WHERE user_id = $1', [userId, turns]);
      const at = (await c.query('INSERT INTO spins (spin_id, user_id, prize_id) VALUES ($1, $2, $3) RETURNING created_at', [spinId, userId, prizeId])).rows[0].created_at;
      await c.query("INSERT INTO turn_ledger (user_id, type, delta, turns_after, spin_id) VALUES ($1, 'spin', -1, $2, $3)", [userId, turns, spinId]);
      if (prizeId === 'concert_ticket' && ticketCode) {
        gift = toGift((await c.query(`INSERT INTO gifts (gift_id, spin_id, user_id, prize_id, label, code, expires_at, sms_status, city)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
        [newId('gift_'), spinId, userId, 'concert_ticket', slot.label, ticketCode, wonCity.expiresAt || ticketPrize.expires_at, 'pending', wonCity.city])).rows[0]);
        gift = { ...gift, slotPosition, label: slot.label, source: 'wheel' };
      } else if (voucherWin) {
        gift = toGift((await c.query(`INSERT INTO gifts (gift_id, spin_id, user_id, prize_id, label, code, expires_at, sms_status, city)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
        [newId('gift_'), spinId, userId, voucherWin.prizeId, slot.label, voucherWin.code, voucherWin.expiresAt, 'not_required', null])).rows[0]);
        gift = { ...gift, slotPosition, label: slot.label, source: 'wheel' };
      } else {
        gift = { giftId: null, prizeId, label: slot.label, code: null, expiresAt: null, grantedAt: at.toISOString(), slotPosition, blessing: slot.label, source: 'wheel' };
      }
      return { spinId, userId, remaining: turns, gift };
    });
  }

  async function seedDemo() {
    await tx(async (c) => {
      await ensureUser(c, 'USR_002');
      const r = await c.query("INSERT INTO users (user_id, turns, total_earned) VALUES ('USR_001', 2, 2) ON CONFLICT DO NOTHING");
      if (r.rowCount) await c.query("INSERT INTO turn_ledger (user_id, type, delta, turns_after) VALUES ('USR_001', 'seed', 2, 2)");
      await c.query("INSERT INTO demo_points VALUES ('USR_001', 500), ('USR_002', 150) ON CONFLICT DO NOTHING");
    });
  }
  async function listPrizes() {
    const r = await pool.query(`SELECT p.*, (SELECT count(*)::int FROM prize_codes c WHERE c.prize_id = p.prize_id AND c.status = 'available') AS codes_left
      FROM prizes p WHERE active ORDER BY prize_id`);
    return r.rows.map((p) => ({ prizeId: p.prize_id, label: p.label, isWin: p.is_win, weight: p.weight, stockTotal: p.stock_total, stockUsed: p.stock_used, maxPerUser: p.max_per_user, codesLeft: p.codes_left }));
  }
  // Điểm Xanh giả lập (chỉ demo): mỗi user một số dư, chưa seed thì bằng 0.
  async function getDemoPoints(userId) {
    const r = await pool.query('SELECT points FROM demo_points WHERE user_id = $1', [userId]);
    return r.rows[0] ? r.rows[0].points : 0;
  }
  async function seedDemoPoints(userId, points) {
    await pool.query('INSERT INTO demo_points (user_id, points) VALUES ($1, $2) ON CONFLICT DO NOTHING', [userId, points]);
  }
  function demoContribute(userId, n) {
    return tx(async (c) => {
      if (!await lockUser(c, userId)) return { error: 'user not found', status: 404 };
      const p = (await c.query('UPDATE demo_points SET points = points - $2 WHERE user_id = $1 AND points >= $2 RETURNING points', [userId, n])).rows[0];
      if (!p) return { error: 'not enough points', status: 409 };
      const u = (await c.query('UPDATE users SET turns = turns + 1, total_earned = total_earned + 1 WHERE user_id = $1 RETURNING turns', [userId])).rows[0];
      await c.query("INSERT INTO turn_ledger (user_id, type, delta, turns_after, source) VALUES ($1, 'trigger', 1, $2, 'demo-contribute')", [userId, u.turns]);
      return { points: p.points, availableTurns: u.turns };
    });
  }
  const ping = async () => { await pool.query('SELECT 1 FROM demo_points LIMIT 1'); };
  return { pool, listTicketWinners, setTicketSmsStatus, listPrizes, getDemoPoints, seedDemoPoints, demoContribute, getUser, getOrCreateUser, listUsers, userSummary, triggerAddTurn, adjustTurns, spin, seedDemo, ping, close: () => pool.end(), issueDeeplinkToken, consumeDeeplinkToken, listDeeplinkTokens, listLedger,
    listHappyHourVouchers, updateHappyHourVoucher, getWheel, updateWheelSlot, listHappyHours, createHappyHour, updateHappyHour, deleteHappyHour, addHappyHourCodes, listHappyHourCodes, getUserGreenPoints, claimHappyHour, listUserGifts, setGiftStatus, adminGiftStatus };
}
module.exports = { createStore };
