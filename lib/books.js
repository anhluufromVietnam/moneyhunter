// Books: in-memory store (replace with DB later). One record per userId.
const crypto = require('crypto');

const users = new Map();
const prizePool = [
  { id: 'concert_ticket', label: '01 cặp vé Concert Sao Nhập Ngũ 2026', codePrefix: 'MG-SNN', weight: 15 },
  { id: 'voucher_50k', label: '01 Voucher 50.000đ Green SM', codePrefix: 'MG-GSM', weight: 30 },
  { id: 'voucher_100k', label: '01 Voucher 100.000đ WinMart', codePrefix: 'MG-WM', weight: 30 },
  { id: 'voucher_be_50k', label: '01 Voucher 50.000đ beTransport', codePrefix: 'MG-BE', weight: 25 },
];
function pickPrize() {
  const total = prizePool.reduce((a, p) => a + p.weight, 0);
  let r = Math.random() * total;
  for (const p of prizePool) { if ((r -= p.weight) <= 0) return p; }
  return prizePool[0];
}
function now() { return new Date().toISOString(); }
function makeCode(prefix) { return `${prefix}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`; }

// create user if missing — core for trigger flow
function getOrCreateUser(userId) {
  if (typeof userId !== 'string' || !userId.trim()) return null;
  if (!users.has(userId)) {
    users.set(userId, { userId, turns: 0, totalEarned: 0, totalSpent: 0, gifts: [], history: [], createdAt: now() });
  }
  return users.get(userId);
}
function getUser(userId) { return users.get(userId) || null; }
function listUsers() { return [...users.values()]; }

const crypto2 = require('crypto');
const sha256 = (t) => crypto2.createHash('sha256').update(t).digest('hex');
// requestKey idempotency (in-memory parity with PG turn_ledger UNIQUE)
const triggerKeys = new Map(); // partnerId+'\n'+requestKey -> snapshot
function triggerAddTurn(userId, amount = 1, source = 'manual', opts = {}) {
  const u0 = typeof userId === 'string' && userId.trim() && !userId.includes('\0') ? userId : null;
  if (!u0) return { error: 'userId required' };
  const n = Number.isInteger(amount) ? amount : parseInt(amount, 10);
  if (!n || n <= 0 || Math.abs(n) > 2147483647) return { error: 'amount must be positive integer' };
  const partnerId = opts.partnerId || null, requestKey = opts.requestKey || null;
  const donatePoints = Number.isInteger(opts.donatePoints) ? opts.donatePoints : null;
  if (donatePoints !== null && (donatePoints < 0 || donatePoints > 2147483647)) return { error: 'donate_points must be non-negative integer' };
  if (requestKey) {
    const k = partnerId + '\n' + requestKey;
    const old = triggerKeys.get(k);
    if (old) {
      if (old.userId !== userId || old.amount !== n) return { error: 'Idempotency-Key already used for another request', status: 409 };
      const u = getUser(userId);
      return { userId, added: n, availableTurns: old.availableTurns, totalEarned: u ? u.totalEarned : old.totalEarned, idempotent: true, request_id: requestKey, donate_points: old.donatePoints };
    }
  }
  const u = getOrCreateUser(userId);
  u.turns += n; u.totalEarned += n;
  const evt = { type: 'trigger', amount: n, source, at: now(), turnsAfter: u.turns, donatePoints, partnerId, requestKey };
  u.history.push(evt);
  const res = { userId: u.userId, added: n, availableTurns: u.turns, totalEarned: u.totalEarned, idempotent: false };
  if (requestKey) { res.request_id = requestKey; triggerKeys.set(partnerId + '\n' + requestKey, { userId, amount: n, availableTurns: u.turns, totalEarned: u.totalEarned, donatePoints }); }
  if (donatePoints !== null) res.donate_points = donatePoints;
  return res;
}
// Deeplink tokens: store only SHA-256 hash, single-use, 300s TTL
const deeplinkTokens = new Map(); // hash -> {accountId, expiresAt, usedAt, revokedAt, createdAt}
function issueDeeplinkToken(accountId, ttlSec = 300) {
  const token = crypto2.randomBytes(32).toString('base64url');
  const hash = sha256(token);
  const nowMs = Date.now();
  const rec = { accountId, createdAt: new Date(nowMs).toISOString(), expiresAt: new Date(nowMs + ttlSec * 1000).toISOString(), usedAt: null, revokedAt: null };
  deeplinkTokens.set(hash, rec);
  return { token, expiresIn: ttlSec, expiresAt: rec.expiresAt };
}
function consumeDeeplinkToken(rawToken) {
  if (!rawToken || typeof rawToken !== 'string') return { error: 'invalid token' };
  const rec = deeplinkTokens.get(sha256(rawToken));
  if (!rec) return { error: 'invalid token' };
  if (rec.revokedAt || rec.usedAt) return { error: 'invalid token' };
  if (Date.now() > new Date(rec.expiresAt).getTime()) return { error: 'invalid token' };
  rec.usedAt = new Date().toISOString();
  return { accountId: rec.accountId };
}
function listDeeplinkTokens() {
  return [...deeplinkTokens.entries()].map(([hash, r]) => ({
    tokenMasked: '\u2026' + hash.slice(-6), accountId: r.accountId,
    createdAt: r.createdAt, expiresAt: r.expiresAt, usedAt: r.usedAt, revokedAt: r.revokedAt,
    status: r.revokedAt ? 'revoked' : r.usedAt ? 'used' : Date.now() > new Date(r.expiresAt).getTime() ? 'expired' : 'active',
  })).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
function listLedger() {
  const out = [];
  for (const u of users.values()) for (const h of u.history) if (h.type === 'trigger') out.push({ userId: u.userId, amount: h.amount, source: h.source, donatePoints: h.donatePoints ?? null, requestKey: h.requestKey ?? null, partnerId: h.partnerId ?? null, at: h.at, turnsAfter: h.turnsAfter, idempotent: false });
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

// Adjust (admin management)
function adjustTurns(userId, delta) {
  const u = getOrCreateUser(userId);
  if (!u) return { error: 'userId required' };
  const d = Number.isInteger(delta) ? delta : parseInt(delta, 10);
  if (!Number.isInteger(d)) return { error: 'delta must be integer' };
  if (u.turns + d < 0) return { error: 'turns cannot go negative' };
  u.turns += d;
  u.history.push({ type: 'adjust', delta: d, at: now(), turnsAfter: u.turns });
  return { userId: u.userId, availableTurns: u.turns };
}

// ── Gameplay mới: 8 ô (2 vé theo địa điểm + 6 lời chúc) + Happy Hour ──
// Ô 0 (trên cùng) và ô 4 (dưới cùng) là ô vé, khớp hai ô xanh đậm trên ảnh vòng quay.
const TICKET_HCM = '01 cặp vé Concert Sao Nhập Ngũ 2026 tại TP. Hồ Chí Minh';
const TICKET_HN = '01 cặp vé Concert Sao Nhập Ngũ 2026 tại Hà Nội';
const WHEEL_SLOTS = [
  // Kho theo thành phố: TP.HCM 130 cặp, Hà Nội 270 cặp (tổng 400)
  // city + hạn đổi vé theo thành phố (TP.HCM trước 19/12/2026, Hà Nội trước 01/01/2027, giờ VN)
  { position: 0, kind: 'ticket', label: TICKET_HCM, blessingId: null, weight: 100, stockTotal: 130, stockUsed: 0, city: 'hcm', expiresAt: '2026-12-18T17:00:00.000Z' },
  { position: 1, kind: 'blessing', label: 'Chúc bạn luôn có những hành trình xanh đáng nhớ!', blessingId: 'blessing_1', weight: 100 },
  { position: 2, kind: 'blessing', label: 'Cảm ơn bạn đã chọn sống xanh hôm nay cùng My Green!', blessingId: 'blessing_2', weight: 100 },
  { position: 3, kind: 'blessing', label: 'Hành trình xanh vẫn tiếp tục, hẹn bạn ở lượt quay sau!', blessingId: 'blessing_3', weight: 100 },
  { position: 4, kind: 'ticket', label: TICKET_HN, blessingId: null, weight: 100, stockTotal: 270, stockUsed: 0, city: 'hn', expiresAt: '2026-12-31T17:00:00.000Z' },
  { position: 5, kind: 'blessing', label: 'Chúc bạn "chốt đơn" thành công cả vé concert lẫn thói quen sống xanh mỗi ngày ở lượt quay sau!', blessingId: 'blessing_4', weight: 100 },
  { position: 6, kind: 'blessing', label: 'Chúc bạn luôn giữ được thói quen sống xanh mỗi ngày!', blessingId: 'blessing_5', weight: 100 },
  { position: 7, kind: 'blessing', label: 'Cảm ơn bạn đã góp Điểm Xanh cho cộng đồng!', blessingId: 'blessing_6', weight: 100 },
];
// Kho vé: 400 cặp (Hà Nội 270 + TP.HCM 130, kho từng thành phố ở ô vé)
const wheelState = { ticketTotal: 400, ticketUsed: 0, slots: WHEEL_SLOTS.map((s) => ({ ...s })) };
const HAPPY_HOURS = [
  { sessionId: 'hh_morning', name: 'Happy Hour buổi sáng', startTime: '10:00', endTime: '11:00', quota: 50, minGreenPoints: 100, costTurns: 1, voucherLabel: 'Voucher Happy Hour', voucherAmount: '50.000đ', codePrefix: 'MH-HHS', active: false, appliesOn: 'daily' }, // Happy Hour tắt hẳn (chốt 03/12)
  { sessionId: 'hh_afternoon', name: 'Happy Hour buổi chiều', startTime: '15:00', endTime: '16:00', quota: 50, minGreenPoints: 200, costTurns: 2, voucherLabel: 'Voucher Happy Hour', voucherAmount: '50.000đ', codePrefix: 'MH-HHC', active: false, appliesOn: 'daily' },
];
const happyHours = HAPPY_HOURS.map((s) => ({ ...s }));
const hhClaims = []; const hhCodes = [];
const hhClaimKey = (userId, sessionId, date) => `${userId}\n${sessionId}\n${date}`;
function vnParts() {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date()).reduce((a, p) => (a[p.type] = p.value, a), {});
}
function vnTodayKey() { const p = vnParts(); return `${p.year}-${p.month}-${p.day}`; }
function hhStatusOf(s, claimed, mine) {
  const p = vnParts(); const nowMin = Number(p.hour) * 60 + Number(p.minute);
  const start = Number(s.startTime.slice(0, 2)) * 60 + Number(s.startTime.slice(3));
  const end = Number(s.endTime.slice(0, 2)) * 60 + Number(s.endTime.slice(3));
  const status = !s.active ? 'disabled' : mine ? 'claimed' : claimed >= s.quota ? 'sold_out' : nowMin < start ? 'upcoming' : nowMin < end ? 'open' : 'ended';
  return { ...s, claimedToday: claimed, remainingToday: Math.max(0, s.quota - claimed), status, claimedByMe: !!mine };
}
function hhToday(s, userId) {
  const date = vnTodayKey();
  const list = hhClaims.filter((x) => x.sessionId === s.sessionId && x.date === date && x.status !== 'revoked');
  return { claimed: list.length, mine: userId ? list.find((x) => x.userId === userId) : null };
}
function greenPointsOf(userId) {
  let total = 0;
  const u = getUser(userId);
  if (u) for (const h of u.history) if (h.type === 'trigger' && Number.isInteger(h.donatePoints)) total += h.donatePoints;
  return total;
}
// Luật vé (giống migration 008): 1% mỗi lượt, 50 cặp/ngày giờ VN, mỗi khách 1 lần. Env để đổi khi test/dev.
const envNum = (k, d) => (process.env[k] === undefined || process.env[k] === '' ? d : Number(process.env[k]));
const ticketRules = () => ({ winRate: envNum('TICKET_WIN_RATE', 0.01), dailyLimit: envNum('TICKET_DAILY_LIMIT', 50), maxPerUser: envNum('TICKET_MAX_PER_USER', 1) });
const ticketDaily = { date: '', count: 0 };
const grantedToday = () => (ticketDaily.date === vnTodayKey() ? ticketDaily.count : 0);
const pickByWeight = (list) => {
  if (!list.length) return null;
  const total = list.reduce((a, s) => a + s.weight, 0);
  if (total <= 0) return list[crypto.randomInt(list.length)];
  let r = Math.random() * total;
  return list.find((s) => (r -= s.weight) < 0) || list[list.length - 1];
};
async function getWheel() {
  return { slots: wheelState.slots, ticketStock: { total: wheelState.ticketTotal, used: wheelState.ticketUsed, remaining: wheelState.ticketTotal - wheelState.ticketUsed },
    ticketRules: { ...ticketRules(), grantedToday: grantedToday() } };
}
async function updateWheelSlot(position, patch = {}) {
  const s = wheelState.slots[position];
  if (!s) return { error: 'slot not found', status: 404 };
  if (patch.kind !== undefined) s.kind = patch.kind;
  if (patch.label !== undefined) s.label = patch.label;
  if (patch.blessingId !== undefined) s.blessingId = patch.blessingId;
  if (patch.weight !== undefined) s.weight = patch.weight;
  return { slots: wheelState.slots };
}
async function listHappyHours(userId) {
  const p = vnParts();
  return { date: vnTodayKey(), now: `${p.hour}:${p.minute}`, sessions: happyHours.map((s) => { const { claimed, mine } = hhToday(s, userId); return hhStatusOf(s, claimed, mine); }) };
}
async function createHappyHour(b = {}) {
  const id = String(b.sessionId || b.session_id || '').trim();
  if (!id || happyHours.some((s) => s.sessionId === id)) return { error: 'sessionId already exists or invalid', status: 409 };
  const s = { sessionId: id, name: b.name || 'Happy Hour', startTime: b.startTime || b.start_time || '10:00', endTime: b.endTime || b.end_time || '11:00', quota: b.quota ?? 50, minGreenPoints: b.minGreenPoints ?? b.min_green_points ?? 100, costTurns: b.costTurns ?? b.cost_turns ?? 1, voucherLabel: b.voucherLabel || b.voucher_label || 'Voucher Happy Hour', voucherAmount: b.voucherAmount ?? b.voucher_amount ?? null, codePrefix: b.codePrefix || b.code_prefix || 'MH-HH', active: b.active !== false, appliesOn: 'daily' };
  happyHours.push(s);
  return { session: hhStatusOf(s, 0, null) };
}
async function updateHappyHour(id, b = {}) {
  const s = happyHours.find((x) => x.sessionId === id);
  if (!s) return { error: 'session not found', status: 404 };
  Object.assign(s, {
    name: b.name ?? s.name, startTime: b.startTime ?? b.start_time ?? s.startTime, endTime: b.endTime ?? b.end_time ?? s.endTime,
    quota: b.quota ?? s.quota, minGreenPoints: b.minGreenPoints ?? b.min_green_points ?? s.minGreenPoints,
    costTurns: b.costTurns ?? b.cost_turns ?? s.costTurns, voucherLabel: b.voucherLabel ?? b.voucher_label ?? s.voucherLabel,
    voucherAmount: b.voucherAmount ?? b.voucher_amount ?? s.voucherAmount, codePrefix: b.codePrefix ?? b.code_prefix ?? s.codePrefix,
    active: b.active !== undefined ? !!b.active : s.active,
  });
  const { claimed, mine } = hhToday(s, null);
  return { session: hhStatusOf(s, claimed, mine) };
}
async function deleteHappyHour(id) {
  const s = happyHours.find((x) => x.sessionId === id);
  if (!s) return { error: 'session not found', status: 404 };
  s.active = false; return { deleted: id };
}
async function addHappyHourCodes(sessionId, codes) {
  let inserted = 0;
  for (const code of (codes || [])) { const v = String(code).trim(); if (v && !hhCodes.some((x) => x.code === v)) { hhCodes.push({ code: v, sessionId, status: 'available' }); inserted++; } }
  return { sessionId, inserted, duplicates: (codes || []).length - inserted };
}
async function listHappyHourCodes(sessionId) {
  const list = hhCodes.filter((x) => !sessionId || x.sessionId === sessionId || x.sessionId === null);
  return { sessionId, counts: { available: list.filter((x) => x.status === 'available').length, granted: list.filter((x) => x.status === 'granted').length, void: 0 } };
}
async function getUserGreenPoints(userId) { return greenPointsOf(userId); }
async function claimHappyHour(userId, sessionId) {
  const u = getUser(userId);
  if (!u) return { error: 'user not found', status: 404 };
  const s = happyHours.find((x) => x.sessionId === sessionId);
  if (!s) return { error: 'happy hour session not found', status: 404 };
  if (!s.active) return { error: 'happy hour session is disabled', status: 409, code: 'session_disabled' };
  const { claimed, mine } = hhToday(s, userId);
  const state = hhStatusOf(s, claimed, mine);
  if (mine) return { error: 'already claimed this session today', status: 409, code: 'already_claimed', session: state };
  if (state.status === 'upcoming') return { error: 'happy hour has not started yet', status: 409, code: 'not_open', session: state };
  if (state.status === 'ended') return { error: 'happy hour has ended', status: 409, code: 'ended', session: state };
  if (claimed >= s.quota) return { error: 'happy hour quota exhausted', status: 409, code: 'sold_out', session: state };
  const points = greenPointsOf(userId);
  if (points < s.minGreenPoints) return { error: `not enough green points (need ${s.minGreenPoints}, have ${points})`, status: 403, code: 'not_enough_points', session: state };
  if (u.turns < s.costTurns) return { error: `not enough turns (need ${s.costTurns}, have ${u.turns})`, status: 409, code: 'not_enough_turns', session: state };
  const pooled = hhCodes.find((x) => x.status === 'available' && x.sessionId === sessionId) || hhCodes.find((x) => x.status === 'available' && x.sessionId === null);
  const code = pooled ? (pooled.status = 'granted', pooled.code) : makeCode(s.codePrefix);
  const claim = { claimId: 'claim_' + crypto.randomBytes(6).toString('hex'), userId, sessionId, date: vnTodayKey(), code, status: 'granted', costTurns: s.costTurns, grantedAt: now(), label: s.voucherLabel, sessionName: s.name };
  hhClaims.push(claim);
  u.turns -= s.costTurns;
  u.history.push({ type: 'happyhour', delta: -s.costTurns, claimId: claim.claimId, at: now(), turnsAfter: u.turns });
  return { claim, remainingTurns: u.turns, greenPoints: points, session: hhStatusOf(s, claimed + 1, claim) };
}
async function listUserGifts(userId) {
  const u = getUser(userId);
  if (!u) return null;
  return {
    userId, availableTurns: u.turns,
    gifts: u.gifts.map((g) => ({ ...g, source: 'wheel' })),
    happyHour: hhClaims.filter((x) => x.userId === userId).map((x) => ({ giftId: x.claimId, claimId: x.claimId, prizeId: 'happy_hour_voucher', label: x.label, sessionId: x.sessionId, sessionName: x.sessionName, code: x.code, status: x.status, costTurns: x.costTurns, grantedAt: x.grantedAt, source: 'happyhour' })),
    blessings: u.history.filter((h) => h.type === 'spin' && h.prizeId === 'try_again').map((h) => ({ spinId: h.giftId || null, prizeId: 'try_again', label: 'Lời chúc', grantedAt: h.at })),
  };
}
async function setGiftStatus(kind, id, status) {
  if (kind !== 'happyhour') return { error: 'wheel gifts have fixed status', status: 400 };
  const x = hhClaims.find((c) => c.claimId === id);
  if (!x) return { error: 'claim not found', status: 404 };
  x.status = status; return { claimId: id, status };
}
async function adminGiftStatus(id, status) { return setGiftStatus('happyhour', id, status); }

// Spin vòng quay mới: chỉ vé (khi còn kho) hoặc lời chúc.
function spin(userId) {
  const u = getUser(userId);
  if (!u) return { error: 'user not found', status: 404 };
  if (u.turns <= 0) return { error: 'no turns left', status: 409 };
  u.turns -= 1; u.totalSpent += 1;
  const rules = ticketRules();
  const ticketSlots = wheelState.slots.filter((s) => s.kind === 'ticket');
  const blessingSlots = wheelState.slots.filter((s) => s.kind !== 'ticket');
  const owned = u.gifts.filter((g) => g.prizeId === 'concert_ticket').length;
  // ô vé còn vé, tỷ lệ theo số vé còn lại (HN 270 / HCM 130 vơi đều)
  const openCities = ticketSlots.filter((s) => s.stockTotal == null || s.stockUsed < s.stockTotal)
    .map((s) => ({ slot: s, weight: s.stockTotal == null ? s.weight : s.stockTotal - s.stockUsed }));
  const win = openCities.length > 0
    && (rules.maxPerUser == null || owned < rules.maxPerUser)   // đã trúng đủ lần -> không bao giờ ra ô vé
    && Math.random() < rules.winRate                            // 1% mỗi lượt
    && grantedToday() < rules.dailyLimit                        // 50 cặp/ngày
    && wheelState.ticketUsed < wheelState.ticketTotal;          // còn kho
  const slot = (win ? pickByWeight(openCities).slot : pickByWeight(blessingSlots)) || wheelState.slots[0];
  let gift;
  if (win) {
    wheelState.ticketUsed += 1;
    slot.stockUsed = (slot.stockUsed || 0) + 1;
    if (ticketDaily.date !== vnTodayKey()) { ticketDaily.date = vnTodayKey(); ticketDaily.count = 0; }
    ticketDaily.count += 1;
    gift = { giftId: 'gift_' + crypto.randomBytes(6).toString('hex'), prizeId: 'concert_ticket', label: slot.label, code: makeCode('MG-SNN-' + String(slot.city || '').toUpperCase()), expiresAt: slot.expiresAt, grantedAt: now(), slotPosition: slot.position, source: 'wheel', city: slot.city || null, smsStatus: 'pending' };
    u.gifts.push(gift);
  } else {
    gift = { giftId: null, prizeId: 'try_again', label: slot.label, code: null, expiresAt: null, grantedAt: now(), slotPosition: slot.position, blessing: slot.label, source: 'wheel' };
  }
  u.history.push({ type: 'spin', giftId: gift.giftId, prizeId: gift.prizeId, code: gift.code, at: now(), turnsAfter: u.turns });
  return { spinId: 'spin_' + crypto.randomBytes(6).toString('hex'), userId: u.userId, remaining: u.turns, gift };
}

function userSummary(u) {
  return { userId: u.userId, availableTurns: u.turns, totalEarned: u.totalEarned, totalSpent: u.totalSpent, giftCount: u.gifts.length, createdAt: u.createdAt };
}
function seed() {
  getOrCreateUser('USR_001'); getUser('USR_001').turns = 2; getUser('USR_001').totalEarned = 2;
  getOrCreateUser('USR_002');
}
seed();
// Người trúng vé cho bên gửi SMS + đánh dấu trạng thái SMS (giống store-pg)
async function listTicketWinners({ smsStatus = null } = {}) {
  const out = [];
  for (const u of users.values()) for (const g of u.gifts) {
    if (g.prizeId !== 'concert_ticket' || (smsStatus && (g.smsStatus || 'pending') !== smsStatus)) continue;
    out.push({ giftId: g.giftId, userId: u.userId, city: g.city || null, code: g.code, label: g.label, grantedAt: g.grantedAt, expiresAt: g.expiresAt || null, smsStatus: g.smsStatus || 'pending' });
  }
  return out.sort((a, b) => a.grantedAt.localeCompare(b.grantedAt));
}
async function setTicketSmsStatus(giftIds, status) {
  if (!Array.isArray(giftIds) || !giftIds.length || giftIds.length > 5000) return { error: 'giftIds must be a non-empty array (max 5000)', status: 400 };
  if (!['pending', 'sent', 'failed'].includes(status)) return { error: 'status must be pending|sent|failed', status: 400 };
  const want = new Set(giftIds.map(String)); const done = [];
  for (const u of users.values()) for (const g of u.gifts) if (g.prizeId === 'concert_ticket' && want.has(g.giftId)) { g.smsStatus = status; done.push(g.giftId); }
  return { updated: done.length, giftIds: done };
}
module.exports = { listTicketWinners, setTicketSmsStatus, getOrCreateUser, getUser, listUsers, triggerAddTurn, adjustTurns, spin, userSummary, issueDeeplinkToken, consumeDeeplinkToken, listDeeplinkTokens, listLedger,
  getWheel, updateWheelSlot, listHappyHours, createHappyHour, updateHappyHour, deleteHappyHour, addHappyHourCodes, listHappyHourCodes, getUserGreenPoints, claimHappyHour, listUserGifts, setGiftStatus, adminGiftStatus };
