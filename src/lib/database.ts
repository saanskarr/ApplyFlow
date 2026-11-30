import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { AsyncLocalStorage } from 'node:async_hooks';
import { chmodSync, mkdirSync } from 'node:fs';
import { createClient, type Client, type InValue } from '@libsql/client/web';

const schema = [
  'CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, owner TEXT, expires INTEGER, state TEXT, verifier TEXT, stateUntil INTEGER, tokens TEXT, email TEXT)',
  'CREATE TABLE IF NOT EXISTS templates (owner TEXT, kind TEXT, subject TEXT, body TEXT, PRIMARY KEY(owner,kind))',
  'CREATE TABLE IF NOT EXISTS resumes (owner TEXT PRIMARY KEY, name TEXT, bytes BLOB)',
  'CREATE TABLE IF NOT EXISTS reviews (id TEXT PRIMARY KEY, session TEXT, fingerprint TEXT, expires INTEGER)',
  'CREATE TABLE IF NOT EXISTS activity (id TEXT PRIMARY KEY, owner TEXT, kind TEXT, recipient TEXT, role TEXT, company TEXT, at INTEGER, status TEXT, gmailId TEXT)',
  'CREATE INDEX IF NOT EXISTS activity_by_owner ON activity(owner, at)',
  'CREATE TABLE IF NOT EXISTS identities (subject TEXT PRIMARY KEY, workspace TEXT NOT NULL UNIQUE, email TEXT NOT NULL)',
];
type Arg = string | number | Buffer | null;
type Row = Record<string, unknown>;
type Query = (sql: string, ...args: Arg[]) => Promise<Row[]>;
const context = new AsyncLocalStorage<Query>();
let local: DatabaseSync | undefined;
let remote: Promise<Client> | undefined;
let queue = Promise.resolve();
export function hosted() {
  return (
    !!process.env.VERCEL || !!process.env.APP_ORIGIN?.startsWith('https://')
  );
}
export function db() {
  if (process.env.TURSO_DATABASE_URL || hosted())
    throw new Error('Local storage disabled on hosted deployments.');
  if (!local) {
    mkdirSync('.data', { recursive: true, mode: 0o700 });
    local = new DatabaseSync('.data/workspace.sqlite');
    chmodSync('.data/workspace.sqlite', 0o600);
    local.exec(
      'PRAGMA journal_mode=WAL;PRAGMA busy_timeout=5000;PRAGMA synchronous=FULL;' +
        schema.join(';'),
    );
  }
  return local;
}
function cloud() {
  if (!remote) {
    const url = process.env.TURSO_DATABASE_URL,
      authToken = process.env.TURSO_AUTH_TOKEN;
    if (!url || !/^(https|libsql):\/\//.test(url) || !authToken)
      throw new Error('Configure private durable database.');
    const client = createClient({ url, authToken });
    remote = client
      .batch(schema, 'write')
      .then(() => client)
      .catch((e) => {
        remote = undefined;
        throw e;
      });
  }
  return remote;
}
async function serial<T>(fn: () => Promise<T>) {
  const wait = queue;
  let release!: () => void;
  queue = new Promise<void>((resolve) => {
    release = resolve;
  });
  await wait;
  try {
    return await fn();
  } finally {
    release();
  }
}
const localQuery: Query = async (sql, ...args) =>
  db()
    .prepare(sql)
    .all(...(args as SQLInputValue[]));
export async function query(sql: string, ...args: Arg[]): Promise<Row[]> {
  const scoped = context.getStore();
  if (scoped) return scoped(sql, ...args);
  if (process.env.TURSO_DATABASE_URL || hosted()) {
    return (await (await cloud()).execute({ sql, args: args as InValue[] }))
      .rows;
  }
  return serial(() => localQuery(sql, ...args));
}
export async function transaction<T>(fn: () => Promise<T>): Promise<T> {
  if (process.env.TURSO_DATABASE_URL || hosted()) {
    const tx = await (await cloud()).transaction('write');
    try {
      const result = await context.run(
        async (sql, ...args) =>
          (await tx.execute({ sql, args: args as InValue[] })).rows,
        fn,
      );
      await tx.commit();
      return result;
    } finally {
      tx.close();
    }
  }
  return serial(async () => {
    const d = db();
    d.exec('BEGIN IMMEDIATE');
    try {
      const result = await context.run(localQuery, fn);
      d.exec('COMMIT');
      return result;
    } catch (e) {
      d.exec('ROLLBACK');
      throw e;
    }
  });
}
