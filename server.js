require('./lib/env');
// Production: kiểm tra cấu hình trước khi nạp store/router, để báo đủ mọi thứ còn thiếu trong một lần
const { productionConfigProblems, isProd } = require('./lib/prod-config');
if (require.main === module) {
  const problems = productionConfigProblems();
  if (problems.length) {
    console.error('[config] refusing to start in production:\n  - ' + problems.join('\n  - '));
    process.exit(1);
  }
}
const { server } = require('./lib/router');
const store = require('./lib/store');
const { sign } = require('./lib/auth');
const PORT = process.env.PORT || 8787;
if (require.main === module) {
  (async () => {
  try {
    await store.ping(); // sai kết nối hoặc chưa migrate thì dừng ngay
    if (process.env.SEED_DEMO === '1' && process.env.NODE_ENV !== 'production') await store.seedDemo();
  } catch (e) {
    console.error('[db] cannot start (run `npm run migrate`?):', e.message);
    process.exit(1);
  }
  server.listen(PORT, () => {
    if (isProd()) { console.log(`Wheel Provider v2 (production) on port ${PORT}`); return; } // không in token ra log production
    const jwt = sign({ scope: 'admin', sub: 'admin' });
    console.log(`\nWheel Provider v2 on http://localhost:${PORT}`);
    console.log(`Demo page:      http://localhost:${PORT}/demo`);
    console.log(`Entry example:  http://localhost:${PORT}/entry?userId=USR_001&token=${jwt}`);
    console.log(`Admin JWT:      ${jwt}`);
    console.log(`Admin login:    http://localhost:${PORT}/login  (user: ${process.env.ADMIN_USERNAME || 'admin'}, pass: $ADMIN_PASSWORD env)`);
    console.log(`Partner auth:   Authorization: Bearer <PARTNER_API_KEY>  (legacy: X-Client-Id/X-Api-Key)\n`);
  });
  for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => {
    server.close(async () => { await store.close(); process.exit(0); });
    server.closeIdleConnections();
    setTimeout(() => process.exit(1), 10000).unref();
  });
  })();
}
module.exports = { server };
