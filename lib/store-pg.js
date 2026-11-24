const crypto = require('crypto');
const { Pool } = require('pg');

const MAX_INT = 2147483647;
const newId = (prefix) => prefix + crypto.randomBytes(6).toString('hex');
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const makeCode = (prefix) => `${prefix}-${Array.from(crypto.randomBytes(8), (b) => ALPHABET[b % 32]).join('')}`;
const validId = (v) => typeof v === 'string' && v.trim() !== '' && !v.includes('\0');
const toInt = (v) => { const n = Number.isInteger(v) ? v : parseInt(v, 10); return Math.abs(n) <= MAX_INT ? n : NaN; };

function toGift(r) {
  return { giftId: r.gift_id, prizeId: r.prize_id, label: r.label, code: r.code, expiresAt: r.expires_at.toISOString(), grantedAt: r.granted_at.toISOString() };
}
function toUser(r) {
  return { userId: r.user_id, turns: r.turns, totalEarned: r.total_earned, totalSpent: r.total_spent, createdAt: r.created_at.toISOString() };
}
function toHistory(r) {
  const tail = { at: r.created_at.toISOString(), turnsAfter: r.turns_after };
  if (r.type === 'trigger') return { type: 'trigger', amount: r.delta, source: r.source, ...tail };
  if (r.type === 'spin') return { type: 'spin', giftId: r.gift_id, prizeId: r.prize_id, code: r.code, ...tail };
  return { type: r.type, delta: r.delta, ...tail };
}

// codeMode: 'pool' = mã thật nhập trước vào prize_codes; 'generate' = tự sinh mã.
function createStore(connectionString, { codeMode = process.env.PRIZE_CODE_MODE || 'generate', max = 10 } = {}) {
  if (codeMode !== 'pool' && codeMode !== 'generate') throw new Error("PRIZE_CODE_MODE must be 'pool' or 'generate'");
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
    await ensureUser(pool, userId);
    return getUser(userId);
  }
  async function listUsers() {
    const r = await pool.query('SELECT u.*, (SELECT count(*)::int FROM gifts g WHERE g.user_id = u.user_id) AS gift_count FROM users u ORDER BY created_at, user_id');
    return r.rows.map((u) => ({ ...toUser(u), giftCount: u.gift_count }));
  }
  function userSummary(u) {
    return { userId: u.userId, availableTurns: u.turns, totalEarned: u.totalEarned, totalSpent: u.totalSpent, giftCount: u.giftCount ?? u.gifts.length, createdAt: u.createdAt };
  }

  // partnerId + requestKey (header Idempotency-Key, tùy chọn): cùng khóa chỉ cộng một lần.
  async function triggerAddTurn(userId, amount = 1, source = 'manual', { partnerId = null, requestKey = null } = {}) {
    if (!validId(userId)) return { error: 'userId required' };
    const n = toInt(amount);
    if (!n || n <= 0) return { error: 'amount must be positive integer' };
    const reused = { error: 'Idempotency-Key already used for another request', status: 409 };
    try {
      return await tx(async (c) => {
        await ensureUser(c, userId);
        const u = await lockUser(c, userId);
        if (requestKey) {
          const old = (await c.query('SELECT * FROM turn_ledger WHERE partner_id = $1 AND request_key = $2', [partnerId, requestKey])).rows[0];
          if (old) return old.user_id === userId && old.delta === n ? { userId, added: n, availableTurns: old.turns_after, totalEarned: u.total_earned } : reused;
        }
        const r = (await c.query('UPDATE users SET turns = turns + $2, total_earned = total_earned + $2 WHERE user_id = $1 RETURNING *', [userId, n])).rows[0];
        await c.query(`INSERT INTO turn_ledger (user_id, type, delta, turns_after, source, partner_id, request_key)
          VALUES ($1, 'trigger', $2, $3, $4, $5, $6)`, [userId, n, r.turns, String(source).split('\0').join(''), partnerId, requestKey]);
        return { userId, added: n, availableTurns: r.turns, totalEarned: r.total_earned };
      });
    } catch (e) {
      if (e.code === '23505' && requestKey) return reused;
      if (e.code === '22003') return { error: 'amount too large' };
      throw e;
    }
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

  async function claimCode(c, prize) {
    if (codeMode === 'pool') {
      const r = await c.query(`UPDATE prize_codes SET status = 'granted' WHERE code = (
        SELECT code FROM prize_codes WHERE prize_id = $1 AND status = 'available' LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING code`, [prize.prize_id]);
      return r.rows[0] ? r.rows[0].code : null;
    }
    for (let i = 0; i < 5; i++) {
      const r = await c.query("INSERT INTO prize_codes (code, prize_id, status) VALUES ($1, $2, 'granted') ON CONFLICT DO NOTHING RETURNING code", [makeCode(prize.code_prefix), prize.prize_id]);
      if (r.rowCount) return r.rows[0].code;
    }
    throw new Error('cannot generate unique prize code');
  }

  // Khóa theo thứ tự users -> prizes -> prize_codes ở mọi lượt quay để không deadlock.
  function spin(userId) {
    return tx(async (c) => {
      const u = validId(userId) ? await lockUser(c, userId) : null;
      if (!u) return { error: 'user not found', status: 404 };
      if (u.turns <= 0) return { error: 'no turns left', status: 409 };

      const prizes = (await c.query(`SELECT p.*, (SELECT count(*)::int FROM gifts g WHERE g.user_id = $1 AND g.prize_id = p.prize_id) AS owned
        FROM prizes p WHERE active ORDER BY prize_id`, [userId])).rows;
      const miss = prizes.find((p) => !p.is_win);
      if (!miss) throw new Error('no active losing prize configured');
      // Quà hết kho/chạm trần vẫn giữ trọng số nhưng thành ô trượt, nên tỷ lệ các quà khác không tăng.
      const total = prizes.reduce((a, p) => a + p.weight, 0);
      let prize = miss;
      if (total > 0) {
        let r = crypto.randomInt(total);
        prize = prizes.find((p) => (r -= p.weight) < 0);
      }
      let code = null;
      if (prize.is_win) {
        await c.query('SAVEPOINT prize');
        const got = prize.owned < prize.max_per_user && (await c.query(
          'UPDATE prizes SET stock_used = stock_used + 1 WHERE prize_id = $1 AND active AND stock_used < stock_total', [prize.prize_id])).rowCount;
        if (got) {
          code = await claimCode(c, prize);
          if (!code) console.error(`[prize] out of codes: ${prize.prize_id}`);
        }
        if (!code) { await c.query('ROLLBACK TO SAVEPOINT prize'); prize = miss; }
      }

      const spinId = newId('spin_');
      const turns = u.turns - 1;
      await c.query('UPDATE users SET turns = $2, total_spent = total_spent + 1 WHERE user_id = $1', [userId, turns]);
      const at = (await c.query('INSERT INTO spins (spin_id, user_id, prize_id) VALUES ($1, $2, $3) RETURNING created_at', [spinId, userId, prize.prize_id])).rows[0].created_at;
      await c.query("INSERT INTO turn_ledger (user_id, type, delta, turns_after, spin_id) VALUES ($1, 'spin', -1, $2, $3)", [userId, turns, spinId]);
      let gift = { giftId: null, prizeId: prize.prize_id, label: prize.label, code: null, expiresAt: null, grantedAt: at.toISOString() };
      if (prize.is_win) {
        gift = toGift((await c.query(`INSERT INTO gifts (gift_id, spin_id, user_id, prize_id, label, code, expires_at, sms_status)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
        [newId('gift_'), spinId, userId, prize.prize_id, prize.label, code, prize.expires_at, prize.prize_id === 'concert_ticket' ? 'pending' : 'not_required'])).rows[0]);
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
  return { pool, listPrizes, getDemoPoints, seedDemoPoints, demoContribute, getUser, getOrCreateUser, listUsers, userSummary, triggerAddTurn, adjustTurns, spin, seedDemo, ping, close: () => pool.end() };
}
module.exports = { createStore };
