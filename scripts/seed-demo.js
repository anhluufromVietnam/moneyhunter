// npm run seed:demo: 20 user giả lập DEMO_001..DEMO_020. Chạy lại không cộng thêm.
// Chỉ chạy trên DB ở máy cá nhân, vì seed trừ kho quà thật của DB đó.
require('../lib/env');
const { createStore } = require('../lib/store-pg');

// [lượt được cấp, lượt đã quay]
const PLAN = [
  [0, 0], [0, 0],                          // mới vào, chưa có lượt
  [1, 0], [2, 0], [3, 0], [5, 0],          // còn lượt, chưa quay
  [1, 1], [1, 1], [2, 2], [3, 3],          // đã hết lượt
  [2, 1], [3, 1], [3, 2], [4, 2], [5, 3], [6, 4], // đang chơi dở
  [8, 6], [10, 8],                         // chơi nhiều
  [20, 20], [30, 25],                      // dễ chạm trần quà
];

// Điểm Xanh giả lập của từng user, cùng thứ tự
const POINTS = [0, 100, 99, 250, 500, 1200, 0, 100, 350, 800, 60, 150, 420, 900, 275, 640, 1500, 2000, 50, 3000];

async function seedDemoUsers(store) {
  const rows = [];
  for (const [i, [earned, spent]] of PLAN.entries()) {
    const userId = `DEMO_${String(i + 1).padStart(3, '0')}`;
    await store.getOrCreateUser(userId);
    for (let k = 1; k <= earned; k++) {
      const r = await store.triggerAddTurn(userId, 1, 'demo-seed', { partnerId: 'demo-seed', requestKey: `${userId}-${k}` });
      if (r.error) throw new Error(`${userId}: ${r.error}`);
    }
    const before = await store.getUser(userId);
    for (let k = before.totalSpent; k < spent; k++) {
      const r = await store.spin(userId);
      if (r.error) throw new Error(`${userId}: ${r.error}`);
    }
    await store.seedDemoPoints(userId, POINTS[i]);
    const u = await store.getUser(userId);
    rows.push({ userId, turns: u.turns, earned: u.totalEarned, spent: u.totalSpent, gifts: u.gifts.length, points: await store.getDemoPoints(userId) });
  }
  return rows;
}
module.exports = { seedDemoUsers };

if (require.main === module) (async () => {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is required');
  if (process.env.NODE_ENV === 'production' || !['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname) || !/_(dev|test)$/.test(new URL(url).pathname)) {
    throw new Error('refused: only a local database named *_dev or *_test');
  }
  const store = createStore(url, { codeMode: 'generate' });
  try { console.table(await seedDemoUsers(store)); } finally { await store.close(); }
})().catch((e) => { console.error(e.message); process.exit(1); });
