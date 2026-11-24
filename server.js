require('./lib/env');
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
    const jwt = sign({ scope: 'admin', sub: 'admin' });
    console.log(`\nWheel Provider v2 on http://localhost:${PORT}`);
    console.log(`Demo page:      http://localhost:${PORT}/demo`);
    console.log(`Entry example:  http://localhost:${PORT}/entry?userId=USR_001&token=${jwt}`);
    console.log(`Admin JWT:      ${jwt}`);
    console.log(`Trigger header: X-Client-Id: mygreen / X-Api-Key: ${process.env.MYGREEN_API_KEY || 'mygreen_api_key_test'}\n`);
  });
  for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => {
    server.close(async () => { await store.close(); process.exit(0); });
    server.closeIdleConnections();
    setTimeout(() => process.exit(1), 10000).unref();
  });
  })();
}
module.exports = { server };
