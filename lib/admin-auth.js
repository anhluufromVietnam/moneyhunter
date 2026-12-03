// Admin auth: username/password từ ENV (không hardcode), so sánh timing-safe, cookie HttpOnly ký HMAC.
const crypto = require('crypto');
const ADMIN_COOKIE = 'mh_admin';
function adminUser() { return process.env.ADMIN_USERNAME || 'admin'; }
function adminPassHash() {
  const p = process.env.ADMIN_PASSWORD || '';
  return p ? crypto.createHash('sha256').update(p).digest() : null;
}
function safeEqualStr(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}
function checkCredentials(u, p) {
  const expected = adminPassHash();
  if (!expected || typeof u !== 'string' || typeof p !== 'string') return false;
  const userOk = safeEqualStr(u, adminUser());
  const passOk = crypto.timingSafeEqual(crypto.createHash('sha256').update(p).digest(), expected);
  return userOk && passOk;
}
const RANDOM_SECRET = crypto.randomBytes(32).toString('hex');
function adminSecret() { return process.env.ADMIN_SESSION_SECRET || process.env.JWT_SECRET || (process.env.NODE_ENV === 'production' ? RANDOM_SECRET : 'dev-only-change-me'); }
function signAdmin(expSec = 8 * 3600) {
  const exp = Math.floor(Date.now() / 1000) + expSec;
  const body = Buffer.from(JSON.stringify({ sub: adminUser(), scope: 'admin-web', exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', adminSecret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}
function verifyAdmin(token) {
  if (!token || typeof token !== 'string') return false;
  const [body, sig] = token.split('.');
  if (!body || !sig) return false;
  const expSig = crypto.createHmac('sha256', adminSecret()).update(body).digest('base64url');
  if (sig.length !== expSig.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expSig))) return false;
  try { const p = JSON.parse(Buffer.from(body, 'base64url').toString()); return p.scope === 'admin-web' && p.exp > Math.floor(Date.now() / 1000); } catch { return false; }
}
// rate-limit lite: 5 lần sai / 15 phút / IP
const fails = new Map();
function isLocked(ip) { const r = fails.get(ip); return !!(r && r.until > Date.now()); }
function recordFail(ip) { const now = Date.now(); const r = fails.get(ip) || { count: 0, until: 0 }; r.count++; if (r.count >= 5) { r.until = now + 15 * 60 * 1000; r.count = 0; } fails.set(ip, r); }
function clearFails(ip) { fails.delete(ip); }
function parseAdminCookie(req) {
  const h = req.headers.cookie || ''; const out = {};
  h.split(';').forEach(x => { const i = x.indexOf('='); if (i > 0) out[x.slice(0, i).trim()] = decodeURIComponent(x.slice(i + 1).trim()); });
  return out[ADMIN_COOKIE] || null;
}
function isSecureRequest(req) {
  const xf = req.headers['x-forwarded-proto'];
  if (xf) return xf.split(',')[0].trim() === 'https';
  return !/(localhost|127\.0\.0\.1|192\.168\.|\[::1\])/.test(req.headers.host || '');
}
module.exports = { ADMIN_COOKIE, checkCredentials, signAdmin, verifyAdmin, isLocked, recordFail, clearFails, parseAdminCookie, isSecureRequest };
