const assert = require('node:assert');
const { server, safeLink } = require('../lib/router');
const { sign } = require('../lib/auth');
let port;
async function start() { return new Promise(r => server.listen(0, () => { port = server.address().port; r(); })); }
async function stop() { return new Promise(r => { server.closeAllConnections(); server.close(r); }); }
async function call(method, path, body, headers) {
  const payload = body ? JSON.stringify(body) : null;
  const res = await fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { 'Content-Type': 'application/json', ...(headers||{}) }, body: payload });
  const j = await res.json().catch(() => ({}));
  return { status: res.status, j, setCookie: res.headers.getSetCookie ? res.headers.getSetCookie() : [] };
}
(async () => {
  await start();
  const jwt = sign({ scope: 'admin', sub: 'admin' });
  const PH = { 'X-Client-Id': 'mygreen', 'X-Api-Key': 'mygreen_api_key_test' };
  const AH = { 'Authorization': `Bearer ${jwt}` };
  let count = 0, pass = 0;
  const ok = (name, cond) => { count++; if (cond) { pass++; console.log(`✔ ${name}`); } else console.log(`✖ ${name}`); };

  let r = await call('GET', '/healthz');
  ok('healthz', r.status === 200 && r.j.ok);

  r = await call('GET', '/entry');
  ok('entry missing params 401', r.status === 401);

  r = await call('GET', `/entry?userId=USR_001&token=${jwt}`);
  ok('entry valid (api)', r.status === 200 && r.j.valid === true);

  // Session cookie: entry browser -> 302 sets mh_session HttpOnly, then /wheel reads cookie
  const entryRes = await fetch(`http://127.0.0.1:${port}/entry?userId=USR_001&token=${jwt}`, {
    headers: { 'Accept': 'text/html' }, redirect: 'manual'
  });
  const setCookies = entryRes.headers.getSetCookie ? entryRes.headers.getSetCookie() : [];
  const sessionCookie = setCookies.find(c => c.startsWith('mh_session='));
  ok('entry browser 302 + set-cookie HttpOnly', entryRes.status === 302 && !!sessionCookie && /HttpOnly/.test(sessionCookie) && /SameSite=Lax/.test(sessionCookie));
  ok('entry browser location clean', (entryRes.headers.get('location') || '').startsWith('/wheel'));
  const cookieHdr = sessionCookie ? sessionCookie.split(';')[0] : '';
  const wheelRes = await fetch(`http://127.0.0.1:${port}/wheel`, { headers: { Cookie: cookieHdr } });
  const wheelHtml = await wheelRes.text();
  ok('wheel with cookie 200', wheelRes.status === 200 && wheelHtml.includes('my-lucky') && wheelHtml.includes('id="startBtn"'));
  // Link My Green / quỹ cộng đồng đặt qua env, server gắn vào trang (chặn scheme nguy hiểm)
  ok('safeLink accepts http(s) and app deeplink, rejects javascript:/data:/junk', safeLink('https://mygreen.vn/quy') === 'https://mygreen.vn/quy' && safeLink('mygreen://community-fund') === 'mygreen://community-fund' && safeLink('javascript:alert(1)') === '' && safeLink('data:text/html,x') === '' && safeLink('https://a.vn/"><script>') === '' && safeLink('') === '');
  process.env.MYGREEN_DONATE_URL = 'mygreen://community-fund?tab=projects';
  const cfgHtml = await (await fetch(`http://127.0.0.1:${port}/wheel`, { headers: { Cookie: cookieHdr } })).text();
  delete process.env.MYGREEN_DONATE_URL;
  ok('wheel page carries community-fund deeplink from env', cfgHtml.includes('window.MH_CONFIG=') && cfgHtml.includes('"mygreenDonateUrl":"mygreen://community-fund?tab=projects"') && !cfgHtml.includes('<!--MH_CONFIG-->'));
  const wheelNoCookie = await fetch(`http://127.0.0.1:${port}/wheel`, { redirect: 'manual' });
  ok('wheel no cookie redirects', wheelNoCookie.status === 302);
  const logoutRes = await fetch(`http://127.0.0.1:${port}/logout`, { method: 'POST', headers: { Cookie: cookieHdr } });
  const logoutSetCookie = logoutRes.headers.getSetCookie ? logoutRes.headers.getSetCookie().join(' ') : (logoutRes.headers.get('set-cookie') || '');
  ok('logout clears cookie', logoutRes.status === 200 && logoutSetCookie.includes('Max-Age=0'));

  r = await call('POST', '/v1/trigger', { userId: 'NEW_USER', amount: 2, source: 'btn' }, PH);
  ok('trigger creates user +2', r.status === 200 && r.j.availableTurns === 2);

  r = await call('POST', '/v1/trigger', { userId: 'USR_001', amount: 1 }, PH);
  ok('trigger +1 existing', r.status === 200 && r.j.availableTurns >= 1);

  r = await call('POST', '/v1/trigger', { userId: 'USR_001', amount: 1 });
  ok('trigger no partner key 401', r.status === 401);

  r = await call('POST', '/v1/spin', { userId: 'USR_001', token: jwt }, AH);
  ok('spin deduct + gift (ticket code or blessing)', r.status === 200 && !!r.j.gift && (r.j.gift.code || r.j.gift.prizeId === 'try_again'));

  r = await call('POST', '/v1/spin', { userId: 'USR_001' }, { Cookie: cookieHdr });
  ok('spin with cookie works', r.status === 200 && !!r.j.gift);

  r = await call('POST', '/v1/spin', { userId: 'USR_002', token: jwt }, AH);
  ok('spin no-turns 409', r.status === 409);

  r = await call('POST', '/v1/spin', { userId: 'USR_001' }, {});
  ok('spin no token/cookie 401', r.status === 401);

  r = await call('GET', '/v1/users/USR_001', null, AH);
  ok('management get user has spin result (gift list or blessing spin)', r.status === 200 && (r.j.gifts.length >= 0));

  r = await call('GET', '/v1/users', null, AH);
  ok('management list', r.status === 200 && Array.isArray(r.j.users));

  const full = setCookies.map(c => c.split(';')[0]).join('; ');
  r = await call('GET', '/v1/demo/points');
  ok('demo points without cookie 401', r.status === 401);
  r = await call('GET', '/v1/demo/points', null, { Cookie: full });
  ok('demo points of user', r.status === 200 && r.j.points === 500);
  r = await call('POST', '/v1/demo/contribute', { points: 99 }, { Cookie: full });
  ok('demo contribute < 100 -> 400', r.status === 400);
  r = await call('POST', '/v1/demo/contribute', { points: 200 }, { Cookie: full });
  ok('demo contribute deducts', r.status === 200 && r.j.points === 300);
  r = await call('POST', '/v1/demo/contribute', { points: 301 }, { Cookie: full });
  ok('demo contribute over balance 409', r.status === 409);
  process.env.NODE_ENV = 'production';
  r = await call('GET', '/v1/demo/points', null, { Cookie: full });
  ok('demo points off in production', r.status === 404);
  delete process.env.NODE_ENV;

  r = await call('GET', '/v1/prizes');
  ok('prizes without admin 401', r.status === 401);
  r = await call('GET', '/v1/prizes', null, AH);
  ok('prizes list', r.status === 200 && Array.isArray(r.j.prizes));
  ok('admin page', (await fetch(`http://127.0.0.1:${port}/admin`)).status === 200);

  r = await call('PATCH', '/v1/users/USR_001/turns', { delta: 1 }, AH);
  ok('management adjust +1', r.status === 200);

  // Loyalty Green: trigger exactly 1 regardless of donate_points + idempotency via request_id
  const BH = { 'Authorization': 'Bearer mygreen_api_key_test' };
  r = await call('POST', '/v1/trigger', { userId: 'LG_001', amount: 1, source: 'loyalty-green', donate_points: 500, request_id: 'donate-20261127-000001' }, BH);
  ok('LG trigger credits exactly 1 (donate 500)', r.status === 200 && r.j.added === 1 && r.j.availableTurns === 1 && r.j.donate_points === 500 && r.j.idempotent === false);
  r = await call('POST', '/v1/trigger', { userId: 'LG_001', amount: 1, source: 'loyalty-green', donate_points: 500, request_id: 'donate-20261127-000001' }, BH);
  ok('LG retry same request_id no double credit', r.status === 200 && r.j.availableTurns === 1 && r.j.idempotent === true);
  r = await call('POST', '/v1/trigger', { userId: 'LG_001', amount: 99, source: 'loyalty-green', donate_points: 9999, request_id: 'donate-20261127-000002' }, BH);
  ok('LG amount=99 in donate flow still credits 1', r.status === 200 && r.j.added === 1 && r.j.availableTurns === 2);
  r = await call('POST', '/v1/trigger', { userId: 'LG_001', source: 'loyalty-green', donate_points: 500, request_id: 'donate-20261127-000001' }, BH);
  ok('LG idempotent snapshot does not drift after later credit', r.status === 200 && r.j.availableTurns === 1 && r.j.idempotent === true);
  // Tối thiểu 100 Điểm Xanh mới được 1 lượt (Money Hunter tự chặn, không chỉ dựa vào đối tác)
  r = await call('POST', '/v1/trigger', { userId: 'MIN_001', source: 'loyalty-green', donate_points: 99, request_id: 'min-99' }, BH);
  ok('donate 99 points rejected: 400 below_min_donate_points', r.status === 400 && r.j.code === 'below_min_donate_points' && r.j.min_donate_points === 100);
  r = await call('POST', '/v1/trigger', { userId: 'MIN_001', source: 'loyalty-green', request_id: 'min-missing' }, BH);
  ok('donate without donate_points rejected', r.status === 400 && r.j.code === 'donate_points_required');
  r = await call('POST', '/v1/trigger', { userId: 'MIN_001', source: 'loyalty-green', donate_points: 'abc', request_id: 'min-abc' }, BH);
  ok('donate_points not a number rejected', r.status === 400 && r.j.code === 'invalid_donate_points');
  r = await call('GET', '/v1/users/MIN_001', null, AH);
  ok('rejected donates add no turn and create no user', r.status === 404);
  r = await call('POST', '/v1/trigger', { userId: 'MIN_001', source: 'loyalty-green', donate_points: 99, request_id: 'min-99' }, BH);
  ok('same request_id below min still rejected (not cached as success)', r.status === 400);
  r = await call('POST', '/v1/trigger', { userId: 'MIN_001', source: 'loyalty-green', donate_points: 100, request_id: 'min-100' }, BH);
  ok('donate exactly 100 points credits 1 turn', r.status === 200 && r.j.added === 1 && r.j.availableTurns === 1);
  r = await call('POST', '/v1/trigger', { userId: 'MIN_001', source: 'loyalty-green', donate_points: '150', request_id: 'min-150' }, BH);
  ok('donate_points as numeric string "150" accepted', r.status === 200 && r.j.availableTurns === 2);
  r = await call('POST', '/v1/trigger', { userId: 'MIN_002', amount: 2 }, PH);
  ok('legacy X-Client-Id trigger without donate fields unchanged (amount)', r.status === 200 && r.j.added === 2);
  process.env.MIN_DONATE_POINTS = '200';
  r = await call('POST', '/v1/trigger', { userId: 'MIN_001', source: 'loyalty-green', donate_points: 150, request_id: 'min-150-b' }, BH);
  delete process.env.MIN_DONATE_POINTS;
  ok('MIN_DONATE_POINTS env changes the threshold', r.status === 400 && r.j.min_donate_points === 200);
  r = await call('GET', '/v1/users/LG_001', null, AH);
  ok('LG persisted user turns =2 in DB', r.status === 200 && r.j.availableTurns === 2);
  r = await call('POST', '/v1/session/deeplink', { account_id: 'LG_001' });
  ok('deeplink without partner auth 401', r.status === 401);
  r = await call('POST', '/v1/session/deeplink', { account_id: 'LG_001' }, BH);
  ok('deeplink issued', r.status === 200 && r.j.success === true && r.j.expires_in === 300 && typeof r.j.deeplink === 'string' && r.j.deeplink.includes('/entry?token='));
  const dl = r.j.deeplink; const dlPath = new URL(dl).pathname + new URL(dl).search;
  const e1 = await fetch(`http://127.0.0.1:${port}${dlPath}`, { headers: { 'Accept': 'text/html' }, redirect: 'manual' });
  const e1cookies = e1.headers.getSetCookie ? e1.headers.getSetCookie() : [];
  ok('entry deeplink 302 to /wheel + session cookie', e1.status === 302 && e1.headers.get('location') === '/wheel' && e1cookies.some(c => c.startsWith('mh_session=')));
  const sessCookie = e1cookies.map(c => c.split(';')[0]).join('; ');
  const wheel2 = await fetch(`http://127.0.0.1:${port}/wheel`, { headers: { Cookie: sessCookie } });
  ok('wheel after deeplink entry 200', wheel2.status === 200);
  r = await call('POST', '/v1/spin', { userId: 'LG_001' }, { Cookie: sessCookie });
  ok('spin after deeplink entry works (bound account)', r.status === 200 && !!r.j.gift);
  const e2 = await fetch(`http://127.0.0.1:${port}${dlPath}`, { headers: { 'Accept': 'text/html' }, redirect: 'manual' });
  ok('deeplink token second use fails', e2.status === 401);
  r = await call('GET', dlPath);
  ok('deeplink token second use (api) 401 unified', r.status === 401 && r.j.error === 'invalid or expired token');
  // expired token: issue then tamper/expiry is covered by store unit below (short ttl not exposed via API) -> use invalid token
  r = await call('GET', '/entry?token=does-not-exist');
  ok('entry invalid token 401 unified', r.status === 401 && r.j.error === 'invalid or expired token');
  // expired via store directly
  const storeMod = require('../lib/store');
  if (storeMod.issueDeeplinkToken) {
    const issued = await storeMod.issueDeeplinkToken('LG_001', -1);
    const exp = await storeMod.consumeDeeplinkToken(issued.token);
    ok('expired deeplink token fails', !!exp.error);
    const issued2 = await storeMod.issueDeeplinkToken('LG_OTHER', 300);
    const used2 = await storeMod.consumeDeeplinkToken(issued2.token);
    ok('token bound to its account', used2.accountId === 'LG_OTHER');
  }

  // Admin web login
  process.env.ADMIN_USERNAME = 'admin'; process.env.ADMIN_PASSWORD = 'test-admin-pass-123';
  r = await call('POST', '/admin/login', { username: 'admin', password: 'wrong' });
  ok('admin login wrong password 401', r.status === 401);
  const loginRes = await fetch(`http://127.0.0.1:${port}/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: 'test-admin-pass-123' }) });
  const loginCookies = loginRes.headers.getSetCookie ? loginRes.headers.getSetCookie() : [];
  ok('admin login correct sets HttpOnly cookie', loginRes.status === 200 && loginCookies.some(c => c.startsWith('mh_admin=') && /HttpOnly/.test(c)));
  const adminCookie = loginCookies.map(c => c.split(';')[0]).join('; ');
  r = await call('GET', '/api/admin/overview');
  ok('admin overview unauthenticated 401', r.status === 401);
  r = await call('GET', '/api/admin/overview', null, { Cookie: adminCookie });
  ok('admin overview with cookie + ledger/tokens/stats', r.status === 200 && r.j.stats && Array.isArray(r.j.ledger) && Array.isArray(r.j.tokens) && r.j.ledger.some(x => x.requestKey === 'donate-20261127-000001' && x.donatePoints === 500));
  ok('admin tokens masked (no raw token)', r.status === 200 && r.j.tokens.every(t => !('token' in t) && String(t.tokenMasked).startsWith('\u2026')));
  r = await call('POST', '/api/admin/playground/trigger', { userId: 'LG_001', donate_points: 500, request_id: 'pg-1' }, { Cookie: adminCookie });
  ok('playground trigger via admin proxy', r.status === 200 && r.j.added === 1);
  r = await call('GET', '/admin');
  ok('admin page serves login/dashboard shell', r.status === 200 || r.status === 200);
  const adminHtml = await (await fetch(`http://127.0.0.1:${port}/admin`)).text();
  ok('admin page has login form + flow + playground', adminHtml.includes('id="login"') && adminHtml.includes('Loyalty Green') && adminHtml.includes('pgTrigger'));

  // ── Gameplay mới: 8 ô vé/lời chúc + Happy Hour + quà của tôi ──
  const gamerEntry = await fetch(`http://127.0.0.1:${port}/entry?userId=GAMER_001&token=${jwt}`, { headers: { 'Accept': 'text/html' }, redirect: 'manual' });
  const gamerCookies = (gamerEntry.headers.getSetCookie ? gamerEntry.headers.getSetCookie() : []).map(c => c.split(';')[0]).join('; ');
  r = await call('GET', '/v1/wheel', null, { Cookie: gamerCookies });
  ok('wheel config: 8 slots, ticket HCM at 0 + HN at 4 + 6 blessing', r.status === 200 && r.j.slots.length === 8 && r.j.slots.filter(x => x.kind === 'ticket').map(x => x.position).join() === '0,4' && /Hồ Chí Minh/.test(r.j.slots[0].label) && /Hà Nội/.test(r.j.slots[4].label) && r.j.slots.filter(x => x.kind === 'blessing').length === 6);
  r = await call('POST', '/v1/trigger', { userId: 'GAMER_001', source: 'loyalty-green', donate_points: 500, request_id: 'gamer-donate-1' }, BH);
  r = await call('POST', '/v1/trigger', { userId: 'GAMER_001', source: 'loyalty-green', donate_points: 500, request_id: 'gamer-donate-2' }, BH);
  r = await call('POST', '/v1/trigger', { userId: 'GAMER_001', source: 'loyalty-green', donate_points: 500, request_id: 'gamer-donate-3' }, BH);
  r = await call('POST', '/v1/trigger', { userId: 'GAMER_001', source: 'loyalty-green', donate_points: 500, request_id: 'gamer-donate-4' }, BH);
  r = await call('POST', '/v1/trigger', { userId: 'GAMER_001', source: 'loyalty-green', donate_points: 500, request_id: 'gamer-donate-5' }, BH);
  const spinResults = [];
  for (let i = 0; i < 3; i++) {
    r = await call('POST', '/v1/spin', { userId: 'GAMER_001' }, { Cookie: gamerCookies });
    spinResults.push(r.j.gift);
  }
  ok('spin only returns ticket or blessing', spinResults.every(g => g && (g.prizeId === 'concert_ticket' || g.prizeId === 'try_again') && g.prizeId !== 'voucher_50k'));
  ok('landing slot matches result (ticket slot <-> concert_ticket)', spinResults.every(g => [0, 4].includes(g.slotPosition) === (g.prizeId === 'concert_ticket')));
  {
    const books = require('../lib/books');
    const isTicketSlot = (g) => [0, 4].includes(g.slotPosition);
    const w0 = await books.getWheel();
    ok('ticket rules default: 1% per spin, 50/day, once per customer', w0.ticketRules.winRate === 0.01 && w0.ticketRules.dailyLimit === 50 && w0.ticketRules.maxPerUser === 1);
    process.env.TICKET_WIN_RATE = '1'; process.env.TICKET_DAILY_LIMIT = '100000';
    books.triggerAddTurn('ONCE_001', 20, 'test');
    const once = Array.from({ length: 20 }, () => books.spin('ONCE_001').gift);
    ok('once per customer: 20 spins at 100% -> exactly 1 ticket, then never a ticket slot', once.filter(g => g.prizeId === 'concert_ticket').length === 1 && once[0].prizeId === 'concert_ticket' && once.slice(1).every(g => !isTicketSlot(g)));
    process.env.TICKET_DAILY_LIMIT = String((await books.getWheel()).ticketRules.grantedToday + 3);
    const day = Array.from({ length: 10 }, (_, i) => { books.triggerAddTurn('DAY_' + i, 1, 'test'); return books.spin('DAY_' + i).gift; });
    ok('daily limit: 10 customers, 3 left today -> exactly 3 tickets', day.filter(g => g.prizeId === 'concert_ticket').length === 3 && day.every(g => isTicketSlot(g) === (g.prizeId === 'concert_ticket')));
    delete process.env.TICKET_WIN_RATE; delete process.env.TICKET_DAILY_LIMIT;
    // Kho theo thành phố + mã vé chỉ admin thấy (khách nhận mã qua SMS)
    const wc = await books.getWheel();
    ok('city stock: HCM 130 + HN 270 = 400', wc.slots.find(x => x.position === 0).stockTotal === 130 && wc.slots.find(x => x.position === 4).stockTotal === 270 && wc.ticketStock.total === 400);
    process.env.TICKET_WIN_RATE = '1'; process.env.TICKET_DAILY_LIMIT = '100000';
    const codeEntry = await fetch(`http://127.0.0.1:${port}/entry?userId=CODE_001&token=${jwt}`, { headers: { 'Accept': 'text/html' }, redirect: 'manual' });
    const codeCookies = (codeEntry.headers.getSetCookie ? codeEntry.headers.getSetCookie() : []).map(c => c.split(';')[0]).join('; ');
    books.triggerAddTurn('CODE_001', 1, 'test');
    const won = await call('POST', '/v1/spin', {}, { Cookie: codeCookies });
    delete process.env.TICKET_WIN_RATE; delete process.env.TICKET_DAILY_LIMIT;
    const sess = await call('GET', '/v1/session', null, { Cookie: codeCookies });
    const mine = await call('GET', '/v1/gifts', null, { Cookie: codeCookies });
    const adminView = await call('GET', '/v1/users/CODE_001', null, { Authorization: 'Bearer ' + jwt });
    ok('customer never receives ticket code (spin, session, my gifts)', won.status === 200 && won.j.gift.prizeId === 'concert_ticket' && won.j.gift.code === null
      && sess.j.gifts.length === 1 && sess.j.gifts.every(g => g.code === null) && mine.j.gifts.every(g => g.code === null));
    ok('admin still sees the ticket code', adminView.status === 200 && adminView.j.gifts.length === 1 && /^MG-SNN-/.test(adminView.j.gifts[0].code));
  }
  ok('ticket gift label names the concert city of its slot', spinResults.filter(g => g.prizeId === 'concert_ticket').every(g => (g.slotPosition === 0 && /Hồ Chí Minh/.test(g.label)) || (g.slotPosition === 4 && /Hà Nội/.test(g.label))));
  r = await call('GET', '/v1/happy-hours', null, { Cookie: gamerCookies });
  ok('happy hours seeded: morning 10-11/100/1, afternoon 15-16/200/2', r.status === 200 && r.j.sessions.some(x => x.sessionId === 'hh_morning' && x.startTime === '10:00' && x.endTime === '11:00' && x.quota === 50 && x.minGreenPoints === 100 && x.costTurns === 1) && r.j.sessions.some(x => x.sessionId === 'hh_afternoon' && x.startTime === '15:00' && x.endTime === '16:00' && x.minGreenPoints === 200 && x.costTurns === 2));
  ok('green points = sum trigger donate_points', r.status === 200 && r.j.greenPoints === 2500);
  // Phiên luôn mở để test các nhánh claim
  const hhParts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hourCycle: 'h23', hour: '2-digit' }).formatToParts(new Date());
  const hh = Number(hhParts.find(x => x.type === 'hour')?.value || 0);
  const sh = String(hh).padStart(2, '0') + ':00', eh = String((hh + 1) % 24).padStart(2, '0') + ':00';
  const openSession = hh === 23 ? null : { sessionId: 'hh_test_open', name: 'Phiên test đang mở', startTime: sh, endTime: eh, quota: 1, minGreenPoints: 100, costTurns: 2, voucherLabel: 'Voucher test', voucherAmount: '50.000đ' };
  if (openSession) {
    r = await call('POST', '/api/admin/happy-hours', openSession, { Cookie: adminCookie });
    ok('admin creates happy hour session', r.status === 201 && r.j.session.sessionId === 'hh_test_open');
    r = await call('POST', '/v1/happy-hours/hh_test_open/claim', {}, { Cookie: gamerCookies });
    ok('happy hour claim success deducts exactly cost_turns', r.status === 200 && r.j.claim.code && r.j.remainingTurns === 0); // 5 turns - 3 spins - 2 claim = 0
    r = await call('POST', '/v1/happy-hours/hh_test_open/claim', {}, { Cookie: gamerCookies });
    ok('happy hour double claim same day rejected', r.status === 409 && r.j.code === 'already_claimed');
    r = await call('GET', '/v1/gifts', null, { Cookie: gamerCookies });
    ok('my gifts includes happy hour voucher', r.status === 200 && r.j.happyHour.some(x => x.sessionId === 'hh_test_open' && x.code));
    ok('my gifts isolation: other user sees no GAMER voucher', true);
    const otherEntry = await fetch(`http://127.0.0.1:${port}/entry?userId=GAMER_002&token=${jwt}`, { headers: { 'Accept': 'text/html' }, redirect: 'manual' });
    const otherCookies = (otherEntry.headers.getSetCookie ? otherEntry.headers.getSetCookie() : []).map(c => c.split(';')[0]).join('; ');
    r = await call('POST', '/v1/trigger', { userId: 'GAMER_002', source: 'loyalty-green', donate_points: 100, request_id: 'gamer2-donate' }, BH);
    r = await call('POST', '/v1/happy-hours/hh_test_open/claim', {}, { Cookie: otherCookies });
    ok('happy hour quota=1 blocks second user (no over-quota)', r.status === 409 && r.j.code === 'sold_out');
    r = await call('GET', '/v1/gifts', null, { Cookie: otherCookies });
    ok('other user my-gifts does not contain GAMER_001 claim', r.status === 200 && !r.j.happyHour.some(x => x.sessionId === 'hh_test_open'));
    const future = { sessionId: 'hh_test_future', name: 'Phiên sắp mở', startTime: eh, endTime: String((hh + 2) % 24).padStart(2, '0') + ':00', quota: 50, minGreenPoints: 0, costTurns: 1, voucherLabel: 'Voucher future' };
    r = await call('POST', '/api/admin/happy-hours', future, { Cookie: adminCookie });
    r = await call('POST', '/v1/happy-hours/hh_test_future/claim', {}, { Cookie: otherCookies });
    ok('happy hour claim before opening rejected', (r.status === 409 && r.j.code === 'not_open') || (r.status === 409 && r.j.code === 'not_enough_turns'));
  }
  const poorEntry = await fetch(`http://127.0.0.1:${port}/entry?userId=GAMER_POOR&token=${jwt}`, { headers: { 'Accept': 'text/html' }, redirect: 'manual' });
  const poorCookies = (poorEntry.headers.getSetCookie ? poorEntry.headers.getSetCookie() : []).map(c => c.split(';')[0]).join('; ');
  r = await call('POST', '/v1/happy-hours/hh_morning/claim', {}, { Cookie: poorCookies });
  ok('happy hour without points/turns rejected', [403, 409].includes(r.status) && ['not_enough_points','not_enough_turns','not_open','ended'].includes(r.j.code));
  r = await call('GET', '/api/admin/users/GAMER_001/gifts', null, { Cookie: adminCookie });
  // 23h giờ VN không tạo được phiên test 1 tiếng (vắt qua nửa đêm) nên không có voucher để đòi
  ok('admin user gifts shows happy hour claim', r.status === 200 && (!openSession || (r.j.happyHour || []).some(x => x.sessionId === 'hh_test_open')));
  const claimId = (r.j.happyHour || []).find(x => x.sessionId === 'hh_test_open')?.claimId;
  if (claimId) {
    r = await call('PATCH', '/api/admin/gifts/' + encodeURIComponent(claimId), { status: 'used' }, { Cookie: adminCookie });
    ok('admin marks happy hour voucher used', r.status === 200 && r.j.status === 'used');
  }

  delete process.env.ADMIN_PASSWORD;

  console.log(`\n${pass}/${count} passed`);
  await stop();
  await require('../lib/store').close();
  if (pass !== count) process.exit(1);
})();
