// npm run reconcile: đối soát sổ cái, kho, mã. Lệch thì thoát mã 1.
require('../lib/env');
const { Pool } = require('pg');

const CHECKS = {
  'user turns = ledger': `SELECT u.user_id FROM users u LEFT JOIN turn_ledger l USING (user_id)
    GROUP BY u.user_id HAVING u.turns <> COALESCE(sum(l.delta), 0)`,
  'user spent = spins': 'SELECT u.user_id FROM users u LEFT JOIN spins s USING (user_id) GROUP BY u.user_id HAVING u.total_spent <> count(s.spin_id)',
  'spin has ledger': 'SELECT s.spin_id FROM spins s LEFT JOIN turn_ledger l USING (spin_id) WHERE l.id IS NULL',
  'winning spin = gift': `SELECT s.spin_id FROM spins s JOIN prizes p USING (prize_id) LEFT JOIN gifts g ON g.spin_id = s.spin_id
    WHERE p.is_win <> (g.gift_id IS NOT NULL) OR g.user_id <> s.user_id OR g.prize_id <> s.prize_id`,
  'stock = gifts': 'SELECT p.prize_id FROM prizes p LEFT JOIN gifts g USING (prize_id) GROUP BY p.prize_id HAVING p.stock_used <> count(g.gift_id)',
  'granted codes = gifts': `SELECT c.code FROM prize_codes c LEFT JOIN gifts g ON g.code = c.code WHERE (c.status = 'granted') <> (g.gift_id IS NOT NULL)`,
  'per-user limit': 'SELECT g.user_id FROM gifts g JOIN prizes p USING (prize_id) GROUP BY g.user_id, p.prize_id HAVING count(*) > p.max_per_user',
};
async function reconcile(pool) {
  const bad = {};
  for (const [name, sql] of Object.entries(CHECKS)) {
    const n = (await pool.query(sql)).rowCount;
    if (n) bad[name] = n;
  }
  return bad;
}
module.exports = { reconcile };

if (require.main === module) (async () => {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    console.table((await pool.query(`SELECT prize_id, weight, stock_total, stock_used,
      (SELECT count(*)::int FROM prize_codes c WHERE c.prize_id = p.prize_id AND status = 'available') AS codes_left FROM prizes p ORDER BY 1`)).rows);
    const bad = await reconcile(pool);
    if (Object.keys(bad).length) { console.error('MISMATCH', bad); process.exitCode = 1; } else console.log('reconcile OK');
  } finally { await pool.end(); }
})().catch((e) => { console.error(e.message); process.exit(1); });
