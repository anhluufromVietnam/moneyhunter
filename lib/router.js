const { verify, sign } = require('./auth');
const store = require('./store');
const { parseCookies, setSessionCookies, clearSessionCookies, COOKIE_NAME, UID_COOKIE } = require('./session');
const adminAuth = require('./admin-auth');
const http = require('http');
const fs = require('fs');
const path = require('path');

function json(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-Id, X-Api-Key', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' });
  res.end(JSON.stringify(obj));
}
function readBody(req) {
  return new Promise((resolve) => {
    let d = '';
    req.on('data', (c) => { if (d.length < 1e6) d += c; });
    req.on('end', () => { if (!d) return resolve({}); try { resolve(JSON.parse(d)); } catch { resolve({}); } });
  });
}
const PARTNERS = {
  mygreen: { apiKey: process.env.MYGREEN_API_KEY || 'mygreen_api_key_test' },
  loyaltygreen: { apiKey: process.env.PARTNER_API_KEY || process.env.LOYALTY_GREEN_API_KEY || process.env.MYGREEN_API_KEY || 'mygreen_api_key_test' },
  'loyalty-green': { apiKey: process.env.PARTNER_API_KEY || process.env.LOYALTY_GREEN_API_KEY || process.env.MYGREEN_API_KEY || 'mygreen_api_key_test' },
};
function partnerKey() { return process.env.PARTNER_API_KEY || process.env.MYGREEN_API_KEY || 'mygreen_api_key_test'; }
function checkPartner(req) {
  // Ưu tiên chuẩn mới: Authorization: Bearer <PARTNER_API_KEY> (giữ tương thích X-Client-Id/X-Api-Key cũ)
  const auth = req.headers['authorization'] || '';
  if (auth.startsWith('Bearer ')) {
    const key = auth.slice(7);
    if (key && key === partnerKey()) return { clientId: 'loyaltygreen' };
    // Bearer JWT dùng cho spin/admin, không phải partner key -> báo lỗi partner riêng
    if (verify(key).valid) return { error: 'partner api key required' };
    return { error: 'bad apiKey' };
  }
  const cid = req.headers['x-client-id']; const key = req.headers['x-api-key'];
  if (!cid || !key) return { error: 'missing partner credentials (Bearer PARTNER_API_KEY or X-Client-Id / X-Api-Key)' };
  const p = PARTNERS[cid]; if (!p) return { error: 'unknown clientId' };
  if (p.apiKey !== key) return { error: 'bad apiKey' };
  return { clientId: cid };
}
// Thể lệ: đóng góp từ 100 Điểm Xanh mới được 01 lượt quay. Money Hunter tự chặn, không chỉ dựa vào phía đối tác.
// Đổi mức tối thiểu bằng env MIN_DONATE_POINTS (mặc định 100).
function minDonatePoints() {
  const v = parseInt(process.env.MIN_DONATE_POINTS, 10);
  return Number.isInteger(v) && v >= 0 ? v : 100;
}
// Kiểm donate_points của một giao dịch donate; trả lỗi (không cộng lượt, không ghi sổ) hoặc null nếu hợp lệ.
function donatePointsError(dp) {
  const min = minDonatePoints();
  if (dp === undefined || dp === null || dp === '') return { error: 'donate_points required for donate transaction', code: 'donate_points_required', min_donate_points: min };
  const n = typeof dp === 'number' ? dp : (/^\d+$/.test(String(dp).trim()) ? Number(String(dp).trim()) : NaN);
  if (!Number.isInteger(n) || n < 0) return { error: 'donate_points must be non-negative integer', code: 'invalid_donate_points', min_donate_points: min };
  if (n < min) return { error: `donate_points must be at least ${min}`, code: 'below_min_donate_points', min_donate_points: min };
  return null;
}
function publicBase(req) {
  const env = (process.env.PUBLIC_BASE_URL || process.env.BASE_URL || '').replace(/\/$/, '');
  if (env) return env;
  const proto = (req.headers['x-forwarded-proto'] || '').split(',')[0].trim() || (adminAuth.isSecureRequest(req) ? 'https' : 'http');
  return `${proto}://${req.headers.host || 'localhost'}`;
}
function isAdminReq(req) {
  if (adminAuth.verifyAdmin(adminAuth.parseAdminCookie(req))) return true;
  const p = bearerPayload(req);
  return !!(p && p.scope === 'admin');
}
// Mã vé concert không hiển thị cho khách (khách nhận mã qua SMS); chỉ admin thấy mã.
// Lọc ở mọi API khách gọi được để mã không lộ cả khi xem mạng / mã nguồn trang.
const hideTicketCode = (g) => (g && g.prizeId === 'concert_ticket' ? { ...g, code: null } : g);
function requireAdmin(req, res) {
  if (isAdminReq(req)) return true;
  json(res, 401, { error: 'admin authentication required' });
  return false;
}
function bearerPayload(req) {
  const a = req.headers['authorization'] || '';
  if (!a.startsWith('Bearer ')) return null;
  const r = verify(a.slice(7)); return r.valid ? r.payload : null;
}
function tokenFromReq(req, body) {
  if (body && body.token) return body.token;
  const a = req.headers['authorization'] || '';
  if (a.startsWith('Bearer ')) return a.slice(7);
  const c = parseCookies(req);
  if (c[COOKIE_NAME]) return c[COOKIE_NAME];
  if (c.mh_session) return c.mh_session;
  return null;
}
function userIdFromReq(body, req) {
  if (body && body.userId) return body.userId;
  const c = parseCookies(req);
  if (c[UID_COOKIE]) return c[UID_COOKIE];
  if (c.mh_uid) return c.mh_uid;
  return null;
}
// Link ra ngoài cho trang vòng quay, đặt qua env (không sửa code khi đối tác đổi link).
// Chỉ nhận http(s) hoặc scheme app (vd mygreen://...), chặn javascript:/data:/vbscript:.
function safeLink(v) {
  const s = String(v || '').trim();
  if (!s || /[\s<>"']/.test(s)) return '';
  const m = /^([a-z][a-z0-9+.-]*):/i.exec(s);
  return m && !['javascript', 'data', 'vbscript', 'file'].includes(m[1].toLowerCase()) ? s : '';
}
function wheelHtml() {
  const cfg = {
    mygreenUrl: safeLink(process.env.MYGREEN_URL),
    mygreenDonateUrl: safeLink(process.env.MYGREEN_DONATE_URL),
  };
  const tag = `<script>window.MH_CONFIG=${JSON.stringify(cfg).replace(/</g, '\\u003c')};</script>`;
  return fs.readFileSync(path.join(__dirname, '..', 'public', 'wheel.html'), 'utf8').replace('<!--MH_CONFIG-->', tag);
}
function renderWheel(res, code = 200) {
  const html = wheelHtml();
  res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  return res.end(html);
}

function demoUser(req, res) {
  if (process.env.NODE_ENV === 'production') { json(res, 404, { error: 'not found' }); return null; }
  const c = parseCookies(req);
  const v = verify(c[COOKIE_NAME]);
  const uid = c[UID_COOKIE];
  if (!v.valid || !uid || (v.payload.userId && v.payload.userId !== uid)) { json(res, 401, { error: 'missing session cookie' }); return null; }
  return uid;
}

const routes = [
  ['GET', /^\/healthz$/, async (req, res) => {
    let ok = true;
    try { await store.ping(); } catch (e) { ok = false; console.error('[db] healthz:', e.message); }
    json(res, ok ? 200 : 503, { ok, service: 'wheel-provider', time: new Date().toISOString() });
  }],
  ['GET', /^\/token-demo$/, (req, res) => { const { sign } = require('./auth'); json(res, 200, { token: sign({ scope: 'admin', sub: 'admin' }) }); }],

// Entry gate: token chỉ truyền 1 lần qua URL (từ app đối tác).
// Browser (Accept text/html): verify -> Set new Cookie HttpOnly+Secure+SameSite=Lax -> 302 /wheel (URL sạch, không còn token).
// API (Accept */*): JSON như cũ (không set cookie) để curl/postman vẫn test được.
  ['GET', /^\/entry$/, async (req, res, m, url) => {
    const q = new URL(req.url, 'http://x').searchParams;
    let userId = q.get('userId'); let token = q.get('token');
    const accountId = q.get('account_id') || q.get('accountId');
    const accept = req.headers['accept'] || '';
    const isBrowser = accept.includes('text/html');
    const cookies = parseCookies(req);
    const cookieToken = cookies[COOKIE_NAME];
    const cookieUid = cookies[UID_COOKIE];
    if (cookieToken && cookieUid && !q.has('token') && !q.has('userId') && !accountId) {
      const v = verify(cookieToken);
      if (v.valid) { res.writeHead(302, { Location: '/wheel' }); return res.end(); }
    }
    // Deeplink token (dùng 1 lần, hash) — Luồng Loyalty Green mới
    if (token && !userId && !accountId) {
      const consumed = await store.consumeDeeplinkToken(token);
      if (consumed.error) {
        if (isBrowser) return renderWheel(res, 401);
        return json(res, 401, { error: 'invalid or expired token' });
      }
      const uid = consumed.accountId;
      const u = await store.getOrCreateUser(uid);
      if (!u) return json(res, 401, { error: 'invalid or expired token' });
      const sessionJwt = sign({ scope: 'user', sub: uid, userId: uid });
      if (isBrowser) {
        setSessionCookies(res, sessionJwt, uid, req);
        res.writeHead(302, { Location: '/wheel', 'Cache-Control': 'no-store' });
        return res.end();
      }
      // API/test: vẫn set cookie session để client dùng tiếp, kèm JSON
      setSessionCookies(res, sessionJwt, uid, req);
      return json(res, 200, { valid: true, userId: uid, availableTurns: u.turns, gifts: u.gifts || [] });
    }
    if (accountId && token) userId = accountId;
    if (!userId || !token) {
      if (isBrowser) return renderWheel(res, 401);
      return json(res, 401, { error: 'missing userId or token' });
    }
    const r = verify(token);
    if (!r.valid) {
      if (isBrowser) return renderWheel(res, 401);
      return json(res, 401, { error: r.error });
    }
    const u = await store.getOrCreateUser(userId);
    if (!u) return json(res, 401, { error: 'missing userId or token' });
    if (isBrowser) {
      setSessionCookies(res, token, userId, req);
      res.writeHead(302, { Location: '/wheel', 'Cache-Control': 'no-store' });
      return res.end();
    }
    json(res, 200, { valid: true, userId, availableTurns: u.turns, gifts: u.gifts, payload: r.payload });
  }],

  ['POST', /^\/v1\/auth\/verify$/, async (req, res) => {
    const body = await readBody(req);
    const token = tokenFromReq(req, body);
    const r = verify(token);
    if (!r.valid) return json(res, 401, { valid: false, error: r.error });
    return json(res, 200, { valid: true, userId: body.userId || r.payload.userId || null });
  }],

  // TRIGGER: +turns to userId (creates if missing) — partner backend or admin
  ['POST', /^\/v1\/trigger$/, async (req, res) => {
    const chk = checkPartner(req);
    if (chk.error) return json(res, 401, { error: chk.error });
    const body = await readBody(req);
    const userId = body.userId || body.account_id || body.accountId;
    const requestIdRaw = body.request_id || body.requestId || req.headers['idempotency-key'] || '';
    const requestKey = String(requestIdRaw).slice(0, 200) || null;
    // Spec Loyalty Green: mỗi giao dịch donate hợp lệ cộng ĐÚNG 01 lượt, không phụ thuộc donate_points.
    // Nếu client gửi amount khác 1 kèm request_id/donate_points (luồng donate) vẫn chỉ cộng 1.
    const isDonateFlow = requestKey !== null || body.donate_points !== undefined || body.donatePoints !== undefined || body.source === 'loyalty-green';
    const amount = isDonateFlow ? 1 : (body.amount ?? 1);
    const donatePoints = body.donate_points !== undefined ? body.donate_points : body.donatePoints;
    if (isDonateFlow) {
      const bad = donatePointsError(donatePoints);
      if (bad) return json(res, 400, bad);
    }
    const r = await store.triggerAddTurn(userId, amount, body.source || chk.clientId, {
      partnerId: chk.clientId, requestKey, donatePoints: donatePoints === undefined ? null : donatePoints,
    });
    if (r.error) return json(res, r.status || 400, r);
    json(res, 200, { success: true, ...r });
  }],

  // DEEPLINK: cấp token 1 lần (300s) + deeplink (partner server-to-server)
  ['POST', /^\/v1\/session\/deeplink$/, async (req, res) => {
    const chk = checkPartner(req);
    if (chk.error) return json(res, 401, { error: chk.error });
    const body = await readBody(req);
    const accountId = body.account_id || body.accountId || body.userId;
    if (!accountId || typeof accountId !== 'string' || !accountId.trim()) return json(res, 400, { success: false, error: 'account_id required' });
    await store.getOrCreateUser(accountId.trim());
    const issued = await store.issueDeeplinkToken(accountId.trim(), 300);
    const deeplink = `${publicBase(req)}/entry?token=${encodeURIComponent(issued.token)}`;
    json(res, 200, { success: true, deeplink, expires_in: issued.expiresIn });
  }],

  // SPIN: deduct 1 turn, add gift to userId. Lấy token + userId từ body / Bearer / Cookie (HttpOnly) — ưu tiên body, fallback cookie.
  ['POST', /^\/v1\/spin$/, async (req, res) => {
    const body = await readBody(req);
    const token = tokenFromReq(req, body);
    const v = verify(token);
    if (!v.valid) return json(res, 401, { error: v.error });
    const uid = userIdFromReq(body, req);
    if (!uid) return json(res, 400, { error: 'userId required' });
    // Nếu dùng cookie thì buộc userId phải khớp với cookie và payload (chống sửa userId)
    const c = parseCookies(req);
    const cookieUid = c[UID_COOKIE];
    if (cookieUid && !body.userId && !req.headers['authorization'] && body.userId !== cookieUid && uid !== cookieUid) {
      return json(res, 401, { error: 'userId not in session' });
    }
    if (cookieUid && body.userId && body.userId !== cookieUid && !req.headers['authorization']) {
      return json(res, 401, { error: 'userId must match session cookie' });
    }
    // Nếu token payload có userId thì phải khớp
    if (v.payload.userId && v.payload.userId !== uid) return json(res, 401, { error: 'userId not in token' });
    const r = await store.spin(uid);
    if (r.error) return json(res, r.status || 400, r);
    json(res, 200, isAdminReq(req) ? r : { ...r, gift: hideTicketCode(r.gift) });
  }],

  ['GET', /^\/admin$/, (req, res) => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'admin.html'), 'utf8');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' });
    res.end(html);
  }],
  // ADMIN AUTH (username/password ENV -> HttpOnly cookie)
  ['GET', /^\/login$/, (req, res) => {
    if (adminAuth.verifyAdmin(adminAuth.parseAdminCookie(req))) { res.writeHead(302, { Location: '/admin' }); return res.end(); }
    const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'admin.html'), 'utf8');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' });
    res.end(html);
  }],
  ['POST', /^\/admin\/login$/, async (req, res) => {
    const ip = req.socket.remoteAddress || 'unknown';
    if (adminAuth.isLocked(ip)) return json(res, 429, { error: 'too many attempts, try again later' });
    if (!process.env.ADMIN_PASSWORD) return json(res, 503, { error: 'ADMIN_PASSWORD not configured' });
    const body = await readBody(req);
    if (!adminAuth.checkCredentials(body.username, body.password)) { adminAuth.recordFail(ip); return json(res, 401, { error: 'invalid credentials' }); }
    adminAuth.clearFails(ip);
    const secure = adminAuth.isSecureRequest(req) ? '; Secure' : '';
    res.writeHead(200, { 'Content-Type': 'application/json', 'Set-Cookie': `${adminAuth.ADMIN_COOKIE}=${encodeURIComponent(adminAuth.signAdmin())}; Path=/; HttpOnly; SameSite=Lax${secure}; Max-Age=${8 * 3600}` });
    res.end(JSON.stringify({ ok: true }));
  }],
  ['POST', /^\/admin\/logout$/, (req, res) => {
    const secure = adminAuth.isSecureRequest(req) ? '; Secure' : '';
    res.writeHead(200, { 'Content-Type': 'application/json', 'Set-Cookie': `${adminAuth.ADMIN_COOKIE}=; Path=/; HttpOnly; SameSite=Lax${secure}; Max-Age=0` });
    res.end(JSON.stringify({ ok: true }));
  }],
  ['GET', /^\/admin\/me$/, (req, res) => {
    if (!adminAuth.verifyAdmin(adminAuth.parseAdminCookie(req)) && !isAdminReq(req)) return json(res, 401, { error: 'admin authentication required' });
    json(res, 200, { ok: true, username: process.env.ADMIN_USERNAME || 'admin' });
  }],
  ['GET', /^\/api\/admin\/overview$/, async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const users = (await store.listUsers()).map(store.userSummary);
    const ledger = store.listLedger ? await store.listLedger() : [];
    const tokens = store.listDeeplinkTokens ? await store.listDeeplinkTokens() : [];
    const prizes = await store.listPrizes();
    json(res, 200, {
      users, prizes, ledger, tokens,
      stats: {
        totalUsers: users.length,
        totalTurnsAvailable: users.reduce((a, u) => a + u.availableTurns, 0),
        totalSpent: users.reduce((a, u) => a + u.totalSpent, 0),
        totalGifts: users.reduce((a, u) => a + u.giftCount, 0),
        totalDonatePoints: ledger.reduce((a, x) => a + (x.donatePoints || 0), 0),
        totalTriggers: ledger.length,
      },
    });
  }],
  // Admin playground proxy: dùng partner key phía server, không lộ key ra browser
  ['POST', /^\/api\/admin\/playground\/trigger$/, async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const body = await readBody(req);
    const userId = body.userId || body.account_id || 'USR_001';
    const requestKey = String(body.request_id || body.requestId || '').slice(0, 200) || null;
    const donatePoints = body.donate_points !== undefined ? body.donate_points : 500;
    const bad = donatePointsError(donatePoints); // cùng luật với /v1/trigger
    if (bad) return json(res, 400, bad);
    const r = await store.triggerAddTurn(userId, 1, body.source || 'loyalty-green', { partnerId: 'loyaltygreen', requestKey, donatePoints });
    if (r.error) return json(res, r.status || 400, r);
    json(res, 200, { success: true, ...r });
  }],
  ['POST', /^\/api\/admin\/playground\/deeplink$/, async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const body = await readBody(req);
    const accountId = body.account_id || body.accountId || body.userId || 'USR_001';
    await store.getOrCreateUser(String(accountId));
    const issued = await store.issueDeeplinkToken(String(accountId), 300);
    json(res, 200, { success: true, deeplink: `${publicBase(req)}/entry?token=${encodeURIComponent(issued.token)}`, expires_in: issued.expiresIn });
  }],

  // ── Gameplay mới: vòng quay 12 ô + Happy Hour ──
  ['GET', /^\/v1\/wheel$/, async (req, res) => {
    const c = parseCookies(req); const token = c[COOKIE_NAME]; const uid = c[UID_COOKIE];
    if (!token || !uid || !verify(token).valid) return json(res, 401, { error: 'missing session cookie' });
    json(res, 200, await store.getWheel());
  }],
  ['GET', /^\/v1\/happy-hours$/, async (req, res) => {
    const c = parseCookies(req); const token = c[COOKIE_NAME]; const uid = c[UID_COOKIE];
    if (!token || !uid || !verify(token).valid) return json(res, 401, { error: 'missing session cookie' });
    const u = await store.getUser(uid); if (!u) return json(res, 404, { error: 'user not found' });
    const greenPoints = await store.getUserGreenPoints(uid);
    json(res, 200, { userId: uid, availableTurns: u.turns, greenPoints, ...(await store.listHappyHours(uid)) });
  }],
  ['POST', /^\/v1\/happy-hours\/([^/]+)\/claim$/, async (req, res, m) => {
    const body = await readBody(req);
    const token = tokenFromReq(req, body); const v = verify(token);
    if (!v.valid) return json(res, 401, { error: v.error });
    const uid = userIdFromReq(body, req);
    if (!uid) return json(res, 400, { error: 'userId required' });
    if (v.payload.userId && v.payload.userId !== uid) return json(res, 401, { error: 'userId not in token' });
    const c = parseCookies(req);
    if (c[UID_COOKIE] && body.userId && body.userId !== c[UID_COOKIE] && !req.headers['authorization']) return json(res, 401, { error: 'userId must match session cookie' });
    const r = await store.claimHappyHour(uid, decodeURIComponent(m[1]));
    if (r.error) return json(res, r.status || 400, r);
    json(res, 200, { success: true, ...r });
  }],
  ['GET', /^\/v1\/gifts$/, async (req, res) => {
    const c = parseCookies(req); const token = c[COOKIE_NAME]; const uid = c[UID_COOKIE];
    if (!token || !uid || !verify(token).valid) return json(res, 401, { error: 'missing session cookie' });
    const r = await store.listUserGifts(uid);
    if (!r) return json(res, 404, { error: 'user not found' });
    json(res, 200, { ...r, gifts: (r.gifts || []).map(hideTicketCode) });
  }],
  ['GET', /^\/v1\/prizes$/, async (req, res) => {
    if (!requireAdmin(req, res)) return;
    json(res, 200, { prizes: await store.listPrizes() });
  }],

  // Management: per userId (admin JWT required)
  ['GET', /^\/v1\/users$/, async (req, res) => {
    if (!requireAdmin(req, res)) return;
    json(res, 200, { users: (await store.listUsers()).map(store.userSummary) });
  }],
// Quay sạch: /wheel chỉ đọc từ Cookie HttpOnly (không đọc URL query nữa)
  ['GET', /^\/wheel$/, async (req, res) => {
    const c = parseCookies(req);
    const token = c[COOKIE_NAME];
    const uid = c[UID_COOKIE];
    if (!token) {
      res.writeHead(302, { Location: '/entry' });
      return res.end();
    }
    const v = verify(token);
    if (!v.valid) {
      clearSessionCookies(res, req);
      res.writeHead(302, { Location: '/entry', 'Set-Cookie': res.getHeader('Set-Cookie') });
      return res.end();
    }
    if (uid) await store.getOrCreateUser(uid);
    return renderWheel(res, 200);
  }],
  ['POST', /^\/logout$/, (req, res) => {
    clearSessionCookies(res, req);
    json(res, 200, { ok: true });
  }],
  // Điểm Xanh giả lập theo user trong cookie; production trả 404 (điểm thật do My Green quản lý).
  ['GET', /^\/v1\/demo\/points$/, async (req, res) => {
    const uid = demoUser(req, res);
    if (uid) json(res, 200, { points: await store.getDemoPoints(uid) });
  }],
  ['POST', /^\/v1\/demo\/contribute$/, async (req, res) => {
    const uid = demoUser(req, res);
    if (!uid) return;
    const { points } = await readBody(req);
    if (!Number.isInteger(points) || points < 100 || points > 2147483647) return json(res, 400, { error: 'points must be an integer >= 100' });
    const r = await store.demoContribute(uid, points);
    json(res, r.error ? r.status : 200, r);
  }],
  ['GET', /^\/v1\/session$/, async (req, res) => {
    const c = parseCookies(req);
    const token = c[COOKIE_NAME];
    const uid = c[UID_COOKIE];
    if (!token || !uid) return json(res, 401, { error: 'missing session cookie' });
    const v = verify(token);
    if (!v.valid) return json(res, 401, { error: v.error });
    const u = await store.getUser(uid);
    if (!u) return json(res, 404, { error: 'user not found' });
    json(res, 200, { userId: uid, availableTurns: u.turns, gifts: u.gifts.map(hideTicketCode), greenPoints: await store.getUserGreenPoints(uid) });
  }],
  ['GET', /^\/api\/admin\/wheel$/, async (req, res) => { if (!requireAdmin(req, res)) return; json(res, 200, await store.getWheel()); }],
  ['PATCH', /^\/api\/admin\/wheel\/slots\/(\d+)$/, async (req, res, m) => {
    if (!requireAdmin(req, res)) return;
    const body = await readBody(req);
    const r = await store.updateWheelSlot(parseInt(m[1], 10), body);
    if (r.error) return json(res, r.status || 400, r);
    json(res, 200, r);
  }],
  ['GET', /^\/api\/admin\/happy-hours$/, async (req, res) => { if (!requireAdmin(req, res)) return; json(res, 200, await store.listHappyHours(null)); }],
  ['POST', /^\/api\/admin\/happy-hours$/, async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const body = await readBody(req);
    const r = await store.createHappyHour(body);
    if (r.error) return json(res, r.status || 400, r);
    json(res, 201, r);
  }],
  ['PATCH', /^\/api\/admin\/happy-hours\/([^/]+)$/, async (req, res, m) => {
    if (!requireAdmin(req, res)) return;
    const body = await readBody(req);
    const r = await store.updateHappyHour(decodeURIComponent(m[1]), body);
    if (r.error) return json(res, r.status || 400, r);
    json(res, 200, r);
  }],
  ['DELETE', /^\/api\/admin\/happy-hours\/([^/]+)$/, async (req, res, m) => {
    if (!requireAdmin(req, res)) return;
    const r = await store.deleteHappyHour(decodeURIComponent(m[1]));
    if (r.error) return json(res, r.status || 400, r);
    json(res, 200, r);
  }],
  ['POST', /^\/api\/admin\/happy-hours\/codes$/, async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const body = await readBody(req);
    const codes = Array.isArray(body.codes) ? body.codes : String(body.codesText || '').split(/[\n,]+/).map((s) => s.trim()).filter(Boolean);
    const r = await store.addHappyHourCodes(body.sessionId || body.session_id || null, codes);
    if (r.error) return json(res, r.status || 400, r);
    json(res, 200, r);
  }],
  ['GET', /^\/api\/admin\/happy-hours\/codes$/, async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const sid = new URL(req.url, 'http://x').searchParams.get('sessionId');
    json(res, 200, await store.listHappyHourCodes(sid));
  }],
  ['GET', /^\/api\/admin\/users\/([^/]+)\/gifts$/, async (req, res, m) => {
    if (!requireAdmin(req, res)) return;
    const r = await store.listUserGifts(decodeURIComponent(m[1]));
    if (!r) return json(res, 404, { error: 'user not found' });
    json(res, 200, r);
  }],
  ['PATCH', /^\/api\/admin\/gifts\/([^/]+)$/, async (req, res, m) => {
    if (!requireAdmin(req, res)) return;
    const body = await readBody(req);
    const r = body.status ? await store.adminGiftStatus(decodeURIComponent(m[1]), body.status) : { error: 'status required', status: 400 };
    if (r.error) return json(res, r.status || 400, r);
    json(res, 200, r);
  }],

  ['GET', /^\/v1\/users\/([^/]+)$/, async (req, res, m) => {
    if (!requireAdmin(req, res)) return;
    const u = await store.getUser(decodeURIComponent(m[1]));
    if (!u) return json(res, 404, { error: 'user not found' });
    json(res, 200, { ...store.userSummary(u), gifts: u.gifts, history: u.history, greenPoints: await store.getUserGreenPoints(u.userId) });
  }],
  ['PATCH', /^\/v1\/users\/([^/]+)\/turns$/, async (req, res, m) => {
    if (!requireAdmin(req, res)) return;
    const body = await readBody(req);
    const r = await store.adjustTurns(decodeURIComponent(m[1]), body.delta);
    if (r.error) return json(res, 400, r);
    json(res, 200, r);
  }],
  ['DELETE', /^\/v1\/users\/([^/]+)$/, (req, res, m) => {
    if (!requireAdmin(req, res)) return;
    json(res, 200, { deleted: decodeURIComponent(m[1]), note: 'in-memory demo only' });
  }],
];

// Entry: non-browsers (Accept */*) get JSON API; browsers get 302 to /wheel (cookie session).
const server = http.createServer(async (req, res) => {
  try { await handle(req, res); } catch (e) {
    console.error(`[${req.method}] ${(req.url || '').split('?')[0]}:`, e.message);
    if (!res.headersSent) json(res, e instanceof URIError ? 400 : 503, { error: e instanceof URIError ? 'bad request' : 'service unavailable' });
    else res.end();
  }
});
async function handle(req, res) {
  if (req.method === 'OPTIONS') return json(res, 204, {});
  const url = (req.url || '').split('?')[0];
  if (req.method === 'GET' && url.startsWith('/asset/')) {
    const assetDir = path.resolve(__dirname, '..', 'asset');
    const requestedName = decodeURIComponent(url.slice('/asset/'.length));
    const filePath = path.resolve(assetDir, requestedName);
    if (filePath.startsWith(assetDir + path.sep) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      const ext = path.extname(filePath).toLowerCase();
      const contentType = ext === '.png' ? 'image/png' : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.svg' ? 'image/svg+xml' : ext === '.webp' ? 'image/webp' :'application/octet-stream';
      res.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': 'public, max-age=86400' });
      return res.end(fs.readFileSync(filePath));
    }
  }
  if (url === '/' || url === '/demo') {
    if (url === '/demo') {
      const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(html);
    }
    // / -> /wheel if has cookie, else /entry (401 page)
    const c = parseCookies(req);
    if (c[COOKIE_NAME]) {
      res.writeHead(302, { Location: '/wheel' });
      return res.end();
    }
    const html = wheelHtml();
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(html);
  }
  for (const [method, re, fn] of routes) {
    if (method !== req.method) continue;
    const mm = url.match(re);
    if (!mm) continue;
    await fn(req, res, mm, url);
    return;
  }
  json(res, 404, { error: 'not found', path: url });
}

module.exports = { safeLink, server };
