import { DatabaseSync, backup } from 'node:sqlite';
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { mkdirSync, realpathSync } from 'node:fs';
import { acquireServerLease } from './server-lease.mjs';
import { dirname, resolve } from 'node:path';

const derive = promisify(scrypt);
export const uid = () => randomUUID();
export const secret = () => randomBytes(32).toString('base64url');
export const hash = (value) => createHash('sha256').update(value).digest('hex');
export const now = () => new Date().toISOString();

export async function passwordHash(password, salt = randomBytes(16).toString('hex')) {
  return salt + ':' + (await derive(password, salt, 64)).toString('hex');
}
export async function matches(password, stored) {
  const expected = stored || '0'.repeat(32) + ':' + '0'.repeat(128);
  return timingSafeEqual(Buffer.from(await passwordHash(password, expected.split(':')[0])), Buffer.from(expected)) && !!stored;
}

export class InputError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
export function requireThat(condition, message, status) {
  if (!condition) throw new InputError(message, status);
}

const schema = `
CREATE TABLE IF NOT EXISTS companies (id TEXT PRIMARY KEY, name TEXT NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, company TEXT NOT NULL REFERENCES companies(id), email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('owner','finance','supervisor','engineer')),
  password TEXT NOT NULL, phone TEXT NOT NULL DEFAULT ''
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS company_phone ON users(company, phone) WHERE phone <> '';
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS sessions_expiration ON sessions(expires);
CREATE TABLE IF NOT EXISTS invitations (
  token TEXT PRIMARY KEY, company TEXT NOT NULL REFERENCES companies(id), data TEXT NOT NULL, expires INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS records (
  company TEXT NOT NULL REFERENCES companies(id), kind TEXT NOT NULL, id TEXT NOT NULL,
  data TEXT NOT NULL CHECK(json_valid(data)), version INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY(company, kind, id)
) STRICT;
CREATE TABLE IF NOT EXISTS media (
  company TEXT NOT NULL REFERENCES companies(id), id TEXT NOT NULL,
  mime TEXT NOT NULL, name TEXT NOT NULL, digest TEXT NOT NULL, bytes BLOB NOT NULL,
  PRIMARY KEY(company, id)
) STRICT;
CREATE TABLE IF NOT EXISTS login_limits (
  key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS records_kind_id ON records(kind,id);
CREATE TRIGGER IF NOT EXISTS immutable_records_update BEFORE UPDATE ON records
WHEN OLD.kind IN ('ledger','audit','week','message','certificate')
BEGIN SELECT RAISE(ABORT, 'immutable record'); END;
CREATE TRIGGER IF NOT EXISTS immutable_records_delete BEFORE DELETE ON records
WHEN OLD.kind IN ('ledger','audit','week','message','certificate')
BEGIN SELECT RAISE(ABORT, 'immutable record'); END;
CREATE TRIGGER IF NOT EXISTS immutable_media_update BEFORE UPDATE ON media
BEGIN SELECT RAISE(ABORT, 'immutable media'); END;
CREATE TRIGGER IF NOT EXISTS immutable_media_delete BEFORE DELETE ON media
BEGIN SELECT RAISE(ABORT, 'immutable media'); END;
`;

export function database(path = process.env.SITEFLOW_DB || 'data/siteflow.sqlite') {
  if (path !== ':memory:') mkdirSync(dirname(resolve(path)), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path, { timeout: 5000 });
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;');
  db.exec(schema);
  const stmt = (sql) => db.prepare(sql);
  const get = (sql, ...args) => stmt(sql).get(...args);
  const all = (sql, ...args) => stmt(sql).all(...args);
  const run = (sql, ...args) => stmt(sql).run(...args);
  const decode = (row) => row && { ...JSON.parse(row.data), id: row.id, version: row.version };
  let releaseLease;
  let closed=false;
  return {
    db, all, get, run,
    file: path === ':memory:' ? path : realpathSync(path),
    acquireServerLease() {
      if (releaseLease) throw new Error('SiteFlow: this database already has a server.');
      releaseLease=acquireServerLease(path);
    },
    close() {
      if (closed) return;
      db.close(); closed=true;
      releaseLease?.(); releaseLease=undefined;
    },
    backup: (dest) => backup(db, dest),
    transaction(work, write = true) {
      db.exec(write ? 'BEGIN IMMEDIATE' : 'BEGIN');
      try { const result = work(); db.exec('COMMIT'); return result; }
      catch (error) { db.exec('ROLLBACK'); throw error; }
    },
    record(company, kind, id) {
      return decode(get('SELECT id,data,version FROM records WHERE company=? AND kind=? AND id=?', company, kind, id));
    },
    list(company, kind) {
      return all('SELECT id,data,version FROM records WHERE company=? AND kind=? ORDER BY rowid DESC', company, kind).map(decode);
    },
    add(company, kind, data, id = uid()) {
      run('INSERT INTO records (company,kind,id,data) VALUES (?,?,?,?)', company, kind, id, JSON.stringify(data));
      return { ...data, id, version: 1 };
    },
    change(company, kind, previous, patch) {
      const { id, version, ...data } = { ...previous, ...patch };
      const result = run('UPDATE records SET data=?,version=version+1 WHERE company=? AND kind=? AND id=? AND version=?',
        JSON.stringify(data), company, kind, id, version);
      requireThat(result.changes === 1, 'الحركة اتغيرت. افتحها تاني وراجع آخر نسخة.', 409);
      return { ...data, id, version: version + 1 };
    },
    lookupUser(company, id) {
      return get('SELECT id,company,name,email,role,phone FROM users WHERE company=? AND id=?', company, id);
    },
    userEnabled(company, id) {
      return get("SELECT 1 AS disabled FROM records WHERE company=? AND kind='accountStatus' AND id=? AND json_extract(data,'$.disabled')=1",
        company,id) === undefined;
    },
    saveMedia(company, file) {
      const id = uid();
      run('INSERT INTO media VALUES (?,?,?,?,?,?)', company, id, file.mime, file.name, hash(file.bytes), file.bytes);
      return { id, name: file.name, digest: hash(file.bytes), mime: file.mime };
    },
    media(company, id) { return get('SELECT * FROM media WHERE company=? AND id=?', company, id); },
  };
}
