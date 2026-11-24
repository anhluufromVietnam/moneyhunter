require('../lib/env');
const { Pool } = require('pg');
const { migrate } = require('../lib/migrate');

(async () => {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const applied = await migrate(pool);
    console.log(applied.length ? `applied: ${applied.join(', ')}` : 'up to date');
  } finally { await pool.end(); }
})().catch((e) => { console.error(e.message); process.exit(1); });
