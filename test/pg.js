// TEST_DATABASE_URL=postgres://.../xxx_test npm run test:pg   (XÓA SẠCH schema public của database đó)
const { Pool } = require('pg');
const { migrate } = require('../lib/migrate');
const { createStore } = require('../lib/store-pg');
const { importCodes } = require('../scripts/import-codes');
const { reconcile } = require('../scripts/reconcile');

const url = process.env.TEST_DATABASE_URL || 'postgres://mh_dev:mh_dev_only@127.0.0.1:55432/moneyhunter_test';
if (!new URL(url).pathname.endsWith('_test')) throw new Error('database name must end with _test');
let count = 0, pass = 0;
const ok = (name, cond) => { count++; if (cond) pass++; console.log(`${cond ? '✔' : '✖'} ${name}`); };
const throws = async (fn) => { try { await fn(); return false; } catch { return true; } };
const all = (n, fn) => Promise.all(Array.from({ length: n }, (_, i) => fn(i)));

(async () => {
  const admin = new Pool({ connectionString: url });
  const q = (sql, a) => admin.query(sql, a);
  await q('DROP SCHEMA public CASCADE'); await q('CREATE SCHEMA public');
  ok('migrate applies', (await migrate(admin)).length >= 2);
  ok('migrate idempotent', (await migrate(admin)).length === 0);
  const s = createStore(url, { codeMode: 'generate', max: 20 });
  const only = (id) => q('UPDATE prizes SET weight = CASE WHEN prize_id = $1 THEN 1 ELSE 0 END', [id]);
  const stock = (id, n) => q('UPDATE prizes SET stock_total = $2 WHERE prize_id = $1', [id, n]);

  await s.triggerAddTurn('one', 1);
  const r1 = await all(100, () => s.spin('one'));
  ok('100 concurrent spins, 1 turn -> 1 success', r1.filter((r) => !r.error).length === 1 && r1.filter((r) => r.status === 409).length === 99);

  await all(100, () => s.triggerAddTurn('many', 1));
  ok('100 concurrent triggers add up', (await s.getUser('many')).turns === 100);
  const r2 = await all(100, () => s.spin('many'));
  const gifts = (await s.getUser('many')).gifts;
  const n = (id) => gifts.filter((g) => g.prizeId === id).length;
  const slotKind = Object.fromEntries((await s.getWheel()).slots.map((x) => [x.position, x.kind]));
  const matches = (rs) => rs.every((r) => (slotKind[r.gift.slotPosition] === 'ticket') === (r.gift.prizeId === 'concert_ticket'));
  ok('ticket rules seeded: 1% per spin, 50/day, once per customer', (await s.getWheel()).ticketRules.winRate === 0.01 && (await s.getWheel()).ticketRules.dailyLimit === 50 && (await s.getWheel()).ticketRules.maxPerUser === 1);
  ok('default 1%: 100 spins -> at most 1 ticket, no old vouchers', n('concert_ticket') <= 1 && ['voucher_50k', 'voucher_100k', 'voucher_be_50k'].every((v) => n(v) === 0));
  ok('landing slot always matches result (ticket slot <-> ticket)', matches(r2));
  ok('blessings are not stored as gifts', !gifts.some((g) => g.prizeId === 'try_again'));
  // Mỗi khách chỉ trúng 1 lần, kể cả quay song song với tỷ lệ 100%
  await q("UPDATE prizes SET win_rate = 1, daily_limit = 100000 WHERE prize_id = 'concert_ticket'");
  await all(30, () => s.triggerAddTurn('lucky', 1));
  const rOnce = await all(30, () => s.spin('lucky'));
  ok('once per customer: 30 concurrent spins at 100% -> exactly 1 ticket, rest on blessing slots', rOnce.filter((r) => r.gift.prizeId === 'concert_ticket').length === 1 && matches(rOnce));
  // Quota ngày: 50 người cùng quay, chỉ còn 3 suất hôm nay -> đúng 3 vé
  const today = (await s.getWheel()).ticketRules.grantedToday;
  await q("UPDATE prizes SET daily_limit = $1 WHERE prize_id = 'concert_ticket'", [today + 3]);
  await all(50, (i) => s.triggerAddTurn('day' + i, 1));
  const rDay = await all(50, (i) => s.spin('day' + i));
  ok('daily limit: 50 concurrent users, 3 left today -> exactly 3 tickets', rDay.filter((r) => r.gift.prizeId === 'concert_ticket').length === 3 && matches(rDay));
  // Kho theo thành phố: HCM (ô 0) 130, HN (ô 4) 270; hết kho HCM thì mọi vé trúng là HN
  const wslots = (await s.getWheel()).slots;
  ok('city stock seeded: HCM 130, HN 270', wslots.find((x) => x.position === 0).stockTotal === 130 && wslots.find((x) => x.position === 4).stockTotal === 270);
  await q("UPDATE prizes SET daily_limit = 100000 WHERE prize_id = 'concert_ticket'");
  await q('UPDATE wheel_slots SET stock_total = stock_used WHERE position = 0');
  await all(20, (i) => s.triggerAddTurn('hnonly' + i, 1));
  const rHn = await all(20, (i) => s.spin('hnonly' + i));
  ok('HCM sold out -> every ticket is Hà Nội (slot 4)', rHn.every((r) => r.gift.prizeId !== 'concert_ticket' || (r.gift.slotPosition === 4 && /Hà Nội/.test(r.gift.label))) && rHn.some((r) => r.gift.prizeId === 'concert_ticket'));
  await q('UPDATE wheel_slots SET stock_total = 130 WHERE position = 0');
  // Hết kho vé: không dừng ở ô vé rồi báo lời chúc
  await q("UPDATE prizes SET daily_limit = 100000, stock_total = stock_used WHERE prize_id = 'concert_ticket'");
  await all(40, (i) => s.triggerAddTurn('soldout' + i, 1));
  const r2b = await all(40, (i) => s.spin('soldout' + i));
  ok('ticket sold out -> every spin lands on a blessing slot', r2b.every((r) => r.gift.prizeId === 'try_again' && slotKind[r.gift.slotPosition] === 'blessing'));
  await q("UPDATE prizes SET stock_total = 400, win_rate = 0.01, daily_limit = 50 WHERE prize_id = 'concert_ticket'");

  // Sau migrate: Happy Hour tắt hẳn, ô vé có thành phố + hạn đổi
  ok('happy hour sessions all disabled after migrate (010)', (await q('SELECT count(*)::int AS n FROM happy_hour_sessions WHERE active')).rows[0].n === 0);
  const tslots = (await s.getWheel()).slots.filter((x) => x.kind === 'ticket');
  ok('ticket slots carry city + expiry (HCM 19/12, HN 01/01/2027 VN)', tslots.find((x) => x.city === 'hcm').expiresAt === '2026-12-18T17:00:00.000Z' && tslots.find((x) => x.city === 'hn').expiresAt === '2026-12-31T17:00:00.000Z');

  // 1000 người quay cùng lúc, kho chỉ còn 10 vé -> đúng 10 vé, mã không trùng
  await q("UPDATE prizes SET win_rate = 1, daily_limit = 100000, stock_total = stock_used + 10 WHERE prize_id = 'concert_ticket'");
  await all(1000, (i) => s.triggerAddTurn('crowd' + i, 1));
  const r3 = await all(1000, (i) => s.spin('crowd' + i));
  const won = r3.filter((r) => r.gift && r.gift.code);
  ok('1000 users, 10 tickets left -> exactly 10, unique codes', won.length === 10 && new Set(won.map((r) => r.gift.code)).size === 10 && r3.every((r) => !r.error) && matches(r3));
  ok('ticket gifts store city + city expiry', won.every((r) => ['hn', 'hcm'].includes(r.gift.city) && r.gift.expiresAt === (r.gift.city === 'hn' ? '2026-12-31T17:00:00.000Z' : '2026-12-18T17:00:00.000Z')));
  await q("UPDATE prizes SET stock_total = 400 WHERE prize_id = 'concert_ticket'");

  const key = { partnerId: 'mygreen', requestKey: 'tx-1' };
  const r4 = await all(10, () => s.triggerAddTurn('idem', 1, 'x', key));
  ok('same Idempotency-Key x10 -> added once', r4.every((r) => r.availableTurns === 1) && (await s.getUser('idem')).turns === 1);
  ok('key reused for other user -> 409', (await s.triggerAddTurn('idem2', 1, 'x', key)).status === 409);
  ok('rejected reuse leaves no user', (await s.getUser('idem2')) === null);

  // Chế độ mã thật (pool), mã tách theo thành phố: chỉ có 3 mã Hà Nội -> đúng 3 người trúng, đều là vé Hà Nội
  const p = createStore(url, { codeMode: 'pool', max: 20 });
  ok('import concert codes needs a city', await throws(() => importCodes(admin, 'concert_ticket', 'REAL-0')));
  ok('import codes (Hà Nội)', (await importCodes(admin, 'concert_ticket:hn', '﻿REAL-1\r\nREAL-2\r\nREAL-3\r\n')) === 3);
  ok('import rejects duplicates atomically', await throws(() => importCodes(admin, 'concert_ticket:hn', 'REAL-4\nREAL-1')) && !(await q("SELECT 1 FROM prize_codes WHERE code = 'REAL-4'")).rowCount);
  ok('import rejects CSV columns', await throws(() => importCodes(admin, 'concert_ticket:hcm', 'A,B')));
  ok('import rejects unknown city', await throws(() => importCodes(admin, 'concert_ticket:dn', 'X-1')));
  await all(50, (i) => s.triggerAddTurn('pool' + i, 1));
  const r5 = await all(50, (i) => p.spin('pool' + i));
  const poolWins = r5.filter((r) => r.gift.code);
  ok('pool mode: 3 Hà Nội codes -> 3 winners, all Hà Nội, real codes only', poolWins.map((r) => r.gift.code).sort().join() === 'REAL-1,REAL-2,REAL-3' && poolWins.every((r) => r.gift.slotPosition === 4 && r.gift.city === 'hn') && matches(r5));

  // Lỗi giữa chừng: hoàn lượt và kho
  await s.triggerAddTurn('crash', 1);
  await q("ALTER TABLE gifts ADD CONSTRAINT boom CHECK (user_id <> 'crash')");
  const before = (await q("SELECT stock_used FROM prizes WHERE prize_id = 'concert_ticket'")).rows[0].stock_used;
  const failed = await throws(() => s.spin('crash'));
  await q('ALTER TABLE gifts DROP CONSTRAINT boom');
  const after = (await q("SELECT stock_used FROM prizes WHERE prize_id = 'concert_ticket'")).rows[0].stock_used;
  ok('failure mid-spin rolls back turn and stock', failed && (await s.getUser('crash')).turns === 1 && before === after);

  // Mất kết nối giữa transaction: cần nhiều phiên Postgres thật; PGlite (PGLITE_TEST=1) chỉ có 1 phiên nên bỏ qua.
  if (!process.env.PGLITE_TEST) {
    const blocker = await admin.connect();
    await blocker.query('BEGIN'); await blocker.query("SELECT 1 FROM prizes WHERE prize_id = 'concert_ticket' FOR UPDATE");
    const pending = throws(() => s.spin('crash'));
    let killed = 0;
    for (let i = 0; i < 50 && !killed; i++) {
      await new Promise((r) => setTimeout(r, 50));
      killed = (await q("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%FROM prizes WHERE prize_id = ''concert_ticket'' FOR UPDATE%'")).rowCount;
    }
    await blocker.query('ROLLBACK'); blocker.release();
    ok('connection killed mid-spin keeps the turn', killed === 1 && (await pending) && (await s.getUser('crash')).turns === 1);
    ok('spin recovers after kill', !!(await s.spin('crash')).gift.code);
  } else ok('spin recovers after failure', !!(await s.spin('crash')).gift.code);
  await q("UPDATE prizes SET win_rate = 0.01, daily_limit = 50 WHERE prize_id = 'concert_ticket'");

  await s.triggerAddTurn('pts', 1); await s.seedDemoPoints('pts', 350);
  const r6 = await all(10, () => s.demoContribute('pts', 100));
  ok('demo points: 350 -> 3 contributions', r6.filter((r) => !r.error).length === 3 && (await s.getDemoPoints('pts')) === 50 && (await s.getUser('pts')).turns === 4);
  ok('demo points are per user', (await s.getDemoPoints('crash')) === 0 && (await s.demoContribute('crash', 100)).status === 409);

  // Voucher đã bỏ khỏi vòng quay (migration 012): vòng quay đúng 8 ô, không ô nào kind 'voucher'
  ok('wheel back to 8 slots, no voucher slots', (await s.getWheel()).slots.length === 8 && (await s.getWheel()).slots.every((x) => x.kind !== 'voucher'));
  ok('updateWheelSlot: rejects position 12', !!(await s.updateWheelSlot(12, { label: 'x' })).error);

  // Config voucher Happy Hour (migration 012): label + icon + prize map, chỉnh qua admin API
  const hhv = await s.listHappyHourVouchers();
  ok('HH vouchers: 3 config rows with icon + prizeId + maxPerUser 1', hhv.length === 3 && hhv.every((v) => v.icon && v.prizeId && v.maxPerUser === 1));
  ok('HH vouchers: patch label + icon works', (await s.updateHappyHourVoucher('green_sm', { label: 'Voucher HH test', icon: 'voucher-test' })).vouchers.find((v) => v.voucherId === 'green_sm').label === 'Voucher HH test');
  ok('HH vouchers: rejects unknown voucher id', !!(await s.updateHappyHourVoucher('nope', { label: 'x' })).error);

  // Kiểm chứng luồng spin generic vẫn enforce max_per_user=1 theo prize cho voucher (slot tạm, xoá ngay)
  await q("INSERT INTO wheel_slots (position, kind, label, icon, prize_id, weight, stock_total, stock_used) VALUES (11, 'voucher', 'Voucher tạm', 'voucher-greensm', 'voucher_50k', 60, 100, 0)");
  await q("UPDATE prizes SET win_rate = 1 WHERE prize_id = 'voucher_50k'");
  await s.triggerAddTurn('vou', 1);
  ok('voucher spin: win_rate 1 -> voucher_50k gift with code', ((await s.spin('vou')).gift || {}).prizeId === 'voucher_50k');
  await s.triggerAddTurn('vou', 1);
  ok('voucher max_per_user=1: 2nd spin falls through to blessing', !((await s.spin('vou')).gift || {}).code);
  await q("UPDATE prizes SET win_rate = 0 WHERE prize_id = 'voucher_50k'");
  await q('DELETE FROM wheel_slots WHERE position = 11');

  ok('ledger is append-only', await throws(() => q('UPDATE turn_ledger SET delta = 9')) && await throws(() => q('DELETE FROM turn_ledger')));
  ok('adjust cannot go negative', !!(await s.adjustTurns('crash', -5)).error);
  ok('bad input rejected, no crash', !!(await s.triggerAddTurn('a\0b', 1)).error && !!(await s.triggerAddTurn('x', 3e9)).error && !!(await s.triggerAddTurn('x', 0)).error && (await s.spin(5)).status === 404);
  await s.triggerAddTurn('big', 2147483647);
  ok('int overflow rejected', !!(await s.triggerAddTurn('big', 1)).error);
  const hist = (await s.getUser('crash')).history;
  ok('history shape', hist[0].type === 'trigger' && hist[0].amount === 1 && hist[1].type === 'spin' && !!hist[1].code);
  const s2 = createStore(url);
  ok('data survives restart', (await s2.getUser('many')).gifts.length === gifts.length);
  const bad = await reconcile(admin);
  ok('reconcile clean ' + JSON.stringify(bad), !Object.keys(bad).length);
  await Promise.all([s.close(), p.close(), s2.close()]);

  // Trả DB về trạng thái mới để chạy test API
  await q('DROP SCHEMA public CASCADE'); await q('CREATE SCHEMA public');
  await migrate(admin);
  const s3 = createStore(url); await s3.seedDemo(); await s3.seedDemo();
  ok('seedDemo idempotent', (await s3.getUser('USR_001')).turns === 2);
  await s3.close(); await admin.end();
  console.log(`\n${pass}/${count} passed`);
  if (pass !== count) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
