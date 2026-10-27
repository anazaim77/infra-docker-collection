// Load a legacy CSV export dir into a local MySQL that has the legacy DDL (cms M4.1). Local dev only.
// Usage: node --env-file=.env scripts/import/stage-csv.mjs <mtm|drt> <csv-dir> <ddl.sql>
// Target = LEGACY_MTM_DATABASE_URL / LEGACY_DRT_DATABASE_URL. Tables are dropped and recreated from the DDL.
import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';

// Credential columns: never loaded (NULL, or '' when NOT NULL). Plan §1.
const SECRET_COLS = {
  website_settings: ['SMTP_Email', 'SMTP_Password', 'SMS_Details', 'app_api_token', 'Google_tag', 'GTag_manager'],
};

// Plan §4 tables only. Any other CSV in the dir is skipped (e.g. website_slider_categories, counting_categories: not migrated).
const COMMON = ['website_settings', 'website_contacts', 'news', 'news_categories', 'articles', 'articles_categories', 'library', 'library_categories', 'custome_pages', 'website_slider'];
const ALLOW = {
  mtm: [...COMMON, 'custome_pages_categories'],
  drt: [...COMMON, 'aboutus', 'albums', 'counting', 'library_lessons', 'localization', 'services', 'services_bookstore', 'services_categories', 'clients'],
};

const [site, dir, ddlFile] = process.argv.slice(2);
const url = { mtm: process.env.LEGACY_MTM_DATABASE_URL, drt: process.env.LEGACY_DRT_DATABASE_URL }[site];
if (!ALLOW[site] || !url || !dir || !ddlFile) {
  console.error('usage: stage-csv.mjs <mtm|drt> <csv-dir> <ddl.sql> (needs LEGACY_<SITE>_DATABASE_URL)');
  process.exit(1);
}

// Streaming CSV reader. Quoted field -> string (may hold newlines), unquoted empty field -> null.
async function* rows(file) {
  let row = [], field = '', quoted = false, inQ = false, afterQ = false, first = true;
  const endField = () => { row.push(quoted || field !== '' ? field : null); field = ''; quoted = inQ = afterQ = false; };
  for await (let chunk of fs.createReadStream(file, { encoding: 'utf8', highWaterMark: 1 << 20 })) {
    if (first) { chunk = chunk.replace(/^﻿/, ''); first = false; }
    for (let i = 0; i < chunk.length; i++) {
      const c = chunk[i];
      if (inQ) {
        if (c === '"') { inQ = false; afterQ = true; } else field += c;
      } else if (afterQ && c === '"') { field += '"'; inQ = true; afterQ = false; } // "" escape
      else if (c === '"' && field === '' && !quoted) { quoted = inQ = true; }
      else if (c === ',') endField();
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && chunk[i + 1] === '\n') i++; // ponytail: CRLF split across chunks would yield an empty row, skipped below
        if (row.length || field !== '' || quoted) { endField(); yield row; row = []; }
      } else { field += c; afterQ = false; }
    }
  }
  if (row.length || field !== '' || quoted) { endField(); yield row; }
}

const conn = await mysql.createConnection({ uri: url, multipleStatements: false });
await conn.query("SET SESSION sql_mode='NO_ENGINE_SUBSTITUTION', FOREIGN_KEY_CHECKS=0");
const [[{ db }]] = await conn.query('SELECT DATABASE() AS db');
const ddl = fs.readFileSync(ddlFile, 'utf8');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.csv')).sort();
console.log(`target db: ${db}`);

for (const f of files) {
  const table = f.replace(/^.*?EXPORT_CSV_\d+_\d+_/, '').replace(/_\d+\.csv$/, '');
  if (!ALLOW[site].includes(table)) { console.log(`${table}\tskipped (not in the plan §4 allowlist)`); continue; }
  const m = ddl.match(new RegExp('CREATE TABLE `' + table + '` \\([\\s\\S]*?\\n\\)[^;]*;'));
  if (!m) { console.error(`no DDL for table ${table}`); process.exit(1); }
  await conn.query(`DROP TABLE IF EXISTS \`${table}\``);
  await conn.query(m[0].slice(0, -1));
  const [info] = await conn.query('SELECT COLUMN_NAME n, IS_NULLABLE nl FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=? AND TABLE_NAME=?', [db, table]);
  const nullable = Object.fromEntries(info.map((c) => [c.n, c.nl === 'YES']));

  let cols = null, secret = [], batch = [], bytes = 0, n = 0;
  const flush = async () => {
    if (!batch.length) return;
    await conn.query(`INSERT INTO \`${table}\` (${cols.map((c) => `\`${c}\``).join(',')}) VALUES ?`, [batch]);
    batch = []; bytes = 0;
  };
  for await (const r of rows(path.join(dir, f))) {
    if (!cols) {
      cols = r;
      const bad = cols.filter((c) => !(c in nullable));
      if (bad.length) { console.error(`${table}: CSV columns not in DDL: ${bad.join(',')}`); process.exit(1); }
      secret = cols.map((c, i) => (SECRET_COLS[table]?.includes(c) ? i : -1)).filter((i) => i >= 0);
      continue;
    }
    for (const i of secret) r[i] = nullable[cols[i]] ? null : '';
    batch.push(r); n++;
    bytes += r.reduce((s, v) => s + (v ? v.length : 1), 0);
    if (bytes > 4e6 || batch.length >= 500) await flush();
  }
  await flush();
  const [[{ c }]] = await conn.query(`SELECT COUNT(*) c FROM \`${table}\``);
  console.log(`${table}\tcsv_records=${n}\tdb_rows=${c}\t${n === Number(c) ? 'OK' : 'MISMATCH'}${secret.length ? '\t(secret cols blanked)' : ''}`);
  if (n !== Number(c)) process.exitCode = 1;
}
await conn.end();
