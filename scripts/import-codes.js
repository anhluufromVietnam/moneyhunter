// npm run codes:import -- <prize_id>[:city] <file>   (mỗi dòng một mã; trùng trong file hoặc trong DB thì hủy cả lô)
// Vé concert tách 2 bộ mã theo thành phố: concert_ticket:hn (Hà Nội) hoặc concert_ticket:hcm (TP.HCM).
require('../lib/env');
const fs = require('fs');
const { Pool } = require('pg');

const CITIES = ['hn', 'hcm'];
async function importCodes(pool, prizeArg, text) {
  const [prizeId, city = null] = String(prizeArg).split(':');
  if (city !== null && !CITIES.includes(city)) throw new Error(`unknown city: ${city} (use hn or hcm)`);
  if (prizeId === 'concert_ticket' && !city) throw new Error('concert_ticket codes need a city: concert_ticket:hn or concert_ticket:hcm');
  const codes = text.replace(/^﻿/, '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!codes.length) throw new Error('file has no codes');
  const bad = codes.find((c) => /[\s,;"]/.test(c));
  if (bad !== undefined) throw new Error(`line ${codes.indexOf(bad) + 1}: one code per line, no commas, quotes or spaces`);
  if (new Set(codes).size !== codes.length) throw new Error('duplicate codes in file');
  const p = await pool.query('SELECT is_win FROM prizes WHERE prize_id = $1', [prizeId]);
  if (!p.rows[0] || !p.rows[0].is_win) throw new Error(`unknown prize: ${prizeId}`);
  try {
    await pool.query('INSERT INTO prize_codes (code, prize_id, city) SELECT unnest($1::text[]), $2, $3', [codes, prizeId, city]);
  } catch (e) {
    if (e.code === '23505') throw new Error('some codes already exist; nothing imported');
    throw e;
  }
  return codes.length;
}
module.exports = { importCodes };

if (require.main === module) (async () => {
  const [prizeId, file] = process.argv.slice(2);
  if (!prizeId || !file || !process.env.DATABASE_URL) throw new Error('usage: DATABASE_URL=... npm run codes:import -- <prize_id>[:hn|:hcm] <file>');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try { console.log(`imported ${await importCodes(pool, prizeId, fs.readFileSync(file, 'utf8'))} codes for ${prizeId}`); } finally { await pool.end(); }
})().catch((e) => { console.error(e.message); process.exit(1); });
