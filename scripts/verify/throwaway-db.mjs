// Guard + connection for the verification scripts (cms F9). They CREATE and DROP their own databases (`f9v_*`), so they refuse to
// run unless the target is clearly a throwaway local MySQL: the local docker container (default) or ALLOW_THROWAWAY_DB=1 + F9_DB_PASSWORD + host 127.0.0.1 / localhost.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';

const CONTAINER = 'cms-import-mysql-1';
const require = createRequire(import.meta.url);
const knex = require('knex');

export function guard() {
  // Explicit target (F9_DB_PASSWORD set): must be a local MySQL and ALLOW_THROWAWAY_DB=1 (these scripts create and drop databases).
  // No password given: the fixed local container `cms-import-mysql-1`, root password read from its env (never printed/logged/written);
  // the target is hard-wired to 127.0.0.1 + that container's published port, so the guard has nothing left to protect against.
  if (!process.env.F9_DB_PASSWORD) {
    const docker = (...a) => execFileSync('docker', a, { encoding: 'utf8' }).trim();
    const port = Number(docker('port', CONTAINER, '3306/tcp').split('\n')[0].split(':').pop());
    return { host: '127.0.0.1', port, user: 'root', password: docker('exec', CONTAINER, 'printenv', 'MYSQL_ROOT_PASSWORD') };
  }
  const host = process.env.F9_DB_HOST || '127.0.0.1';
  if (process.env.ALLOW_THROWAWAY_DB !== '1') die('refusing to run: set ALLOW_THROWAWAY_DB=1 (this script creates and drops databases)');
  if (!['127.0.0.1', 'localhost'].includes(host)) die(`refusing to run: F9_DB_HOST must be 127.0.0.1 or localhost (got ${host})`);
  return { host, port: Number(process.env.F9_DB_PORT || 3399), user: process.env.F9_DB_USER || 'root', password: process.env.F9_DB_PASSWORD };
}

export function die(msg) {
  console.error(msg);
  process.exit(2);
}

export const dbName = (tag) => `f9v_${tag}_${randomBytes(4).toString('hex')}`;

export function connect(c, database) {
  return knex({ client: 'mysql2', connection: { ...c, database, charset: 'utf8mb4' }, pool: { min: 0, max: 2 } });
}

export async function createDb(c, name) {
  const k = connect(c, undefined);
  await k.raw('CREATE DATABASE ?? CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci', [name]);
  await k.destroy();
}

export async function dropDb(c, name) {
  const k = connect(c, undefined);
  await k.raw('DROP DATABASE IF EXISTS ??', [name]);
  await k.destroy();
}

/** Tiny PASS/FAIL recorder; `summary()` prints and returns the failure count. */
export function recorder() {
  const rows = [];
  return {
    check(name, ok, detail = '') {
      rows.push({ name, ok: !!ok });
      console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
    },
    summary(title) {
      const fail = rows.filter((r) => !r.ok).length;
      console.log(`\n${title}: ${rows.length - fail}/${rows.length} PASS${fail ? `, ${fail} FAIL` : ''}`);
      return fail;
    },
  };
}
