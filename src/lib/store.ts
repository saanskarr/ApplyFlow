import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, chmodSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  createHash,
  randomBytes,
  createCipheriv,
  createDecipheriv,
} from 'node:crypto';
import {
  defaults,
  InputError,
  type Activity,
  type Kind,
  type Template,
} from './templates.ts';

export const digest = (v: string | Buffer) =>
  createHash('sha256').update(v).digest('hex');
export const nonce = () => randomBytes(32).toString('base64url');
export const owner = () =>
  (process.env.OWNER_EMAIL || 'local').toLowerCase().trim();
let connection: DatabaseSync | undefined;
export function db() {
  if (connection) return connection;
  mkdirSync('.data', { recursive: true, mode: 0o700 });
  const d = new DatabaseSync('.data/workspace.sqlite');
  chmodSync('.data/workspace.sqlite', 0o600);
  d.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, owner TEXT, expires INTEGER, state TEXT, verifier TEXT, stateUntil INTEGER, tokens TEXT, email TEXT);
    CREATE TABLE IF NOT EXISTS templates (owner TEXT, kind TEXT, subject TEXT, body TEXT, PRIMARY KEY(owner,kind));
    CREATE TABLE IF NOT EXISTS resumes (owner TEXT PRIMARY KEY, name TEXT, bytes BLOB);
    CREATE TABLE IF NOT EXISTS reviews (id TEXT PRIMARY KEY, session TEXT, fingerprint TEXT, expires INTEGER);
    CREATE TABLE IF NOT EXISTS activity (id TEXT PRIMARY KEY, owner TEXT, kind TEXT, recipient TEXT, role TEXT, company TEXT, at INTEGER, status TEXT, gmailId TEXT);
    CREATE INDEX IF NOT EXISTS activity_by_owner ON activity(owner, at);`);
  connection = d;
  return d;
}
export function transaction<T>(f: () => T): T {
  const d = db();
  d.exec('BEGIN IMMEDIATE');
  try {
    const result = f();
    d.exec('COMMIT');
    return result;
  } catch (e) {
    d.exec('ROLLBACK');
    throw e;
  }
}
export function newSession() {
  const cookie = nonce(),
    id = digest(cookie);
  const now = Date.now();
  db().prepare('DELETE FROM sessions WHERE expires <= ?').run(now);
  db().prepare('DELETE FROM reviews WHERE expires <= ?').run(now);
  db()
    .prepare('INSERT INTO sessions(id, owner, expires) VALUES(?,?,?)')
    .run(id, owner(), now + 7 * 86400000);
  return cookie;
}
export type Session = {
  id: string;
  email: string | null;
  tokens: string | null;
};
export function session(cookie: string | undefined): Session | undefined {
  if (!cookie) return;
  return db()
    .prepare(
      'SELECT id,email,tokens FROM sessions WHERE id=? AND owner=? AND expires>?',
    )
    .get(digest(cookie), owner(), Date.now()) as Session | undefined;
}
export function history(): Activity[] {
  return db()
    .prepare(
      "SELECT id, kind,recipient,role,company,at,CASE WHEN status='pending' AND at<? THEN 'uncertain' ELSE status END AS status,gmailId FROM activity WHERE owner=? ORDER BY at DESC LIMIT 200",
    )
    .all(Date.now() - 60000, owner()) as Activity[];
}
export function templates() {
  // Adopt templates written before the owner configured Google for the first time.
  if (
    owner() !== 'local' &&
    db().prepare("SELECT 1 FROM templates WHERE owner='local' LIMIT 1").get()
  ) {
    transaction(() => {
      db()
        .prepare(
          "INSERT OR IGNORE INTO templates SELECT ?,kind,subject,body FROM templates WHERE owner='local'",
        )
        .run(owner());
      db().prepare("DELETE FROM templates WHERE owner='local'").run();
    });
  }
  const result = { ...defaults };
  for (const row of db()
    .prepare('SELECT kind,subject,body FROM templates WHERE owner=?')
    .all(owner())) {
    result[row.kind as Kind] = {
      subject: String(row.subject),
      body: String(row.body),
    };
  }
  return result;
}
export function saveTemplate(kind: Kind, t: Template) {
  db()
    .prepare('INSERT OR REPLACE INTO templates VALUES(?,?,?,?)')
    .run(owner(), kind, t.subject, t.body);
}
export const maxPdf = 8 * 1024 * 1024;
export function validatePdf(bytes: Buffer) {
  if (bytes.length > maxPdf)
    throw new InputError('Choose a PDF of 8 MB or less.', 413);
  if (
    !bytes.subarray(0, 5).equals(Buffer.from('%PDF-')) ||
    !bytes.subarray(-1024).includes(Buffer.from('%%EOF'))
  )
    throw new InputError('The file does not appear to be a complete PDF.');
}
export function resume() {
  const row = db()
    .prepare('SELECT name,bytes FROM resumes WHERE owner=?')
    .get(owner());
  if (row)
    return {
      name: String(row.name),
      bytes: Buffer.from(row.bytes as Uint8Array),
    };
  try {
    const bytes = readFileSync(
      path.resolve('private-resume/Sanskar_Resume.pdf'),
    );
    validatePdf(bytes);
    return { name: 'Sanskar_Resume.pdf', bytes };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
}
export function saveResume(name: string, bytes: Buffer) {
  validatePdf(bytes);
  const safeName = name
    .replace(/[^A-Za-z0-9 ._-]/g, '_')
    .slice(0, 100)
    .replace(/\.pdf$/i, '')
    .trim();
  db()
    .prepare('INSERT OR REPLACE INTO resumes VALUES(?,?,?)')
    .run(owner(), (safeName || 'Resume') + '.pdf', bytes);
}
export type Tokens = { access: string; refresh: string; expires: number };
function key() {
  if (!/^[a-fA-F0-9]{64}$/.test(process.env.TOKEN_KEY || ''))
    throw new InputError('Configure a 32-byte TOKEN_KEY in .env.local.', 503);
  return Buffer.from(process.env.TOKEN_KEY!, 'hex');
}
export function configured() {
  return !!(
    process.env.GOOGLE_CLIENT_ID &&
    process.env.GOOGLE_CLIENT_SECRET &&
    process.env.OWNER_EMAIL &&
    /^[a-f0-9]{64}$/i.test(process.env.TOKEN_KEY || '')
  );
}
export function seal(tokens: Tokens, id: string) {
  const iv = randomBytes(12),
    cipher = createCipheriv('aes-256-gcm', key(), iv);
  cipher.setAAD(Buffer.from(id));
  const data = Buffer.concat([
    cipher.update(JSON.stringify(tokens), 'utf8'),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
}
export function unseal(s: Session): Tokens {
  if (!s.tokens)
    throw new InputError('Connect your Gmail account in Settings.', 401);
  try {
    const bytes = Buffer.from(s.tokens, 'base64'),
      cipher = createDecipheriv('aes-256-gcm', key(), bytes.subarray(0, 12));
    cipher.setAAD(Buffer.from(s.id));
    cipher.setAuthTag(bytes.subarray(12, 28));
    return JSON.parse(
      Buffer.concat([
        cipher.update(bytes.subarray(28)),
        cipher.final(),
      ]).toString(),
    );
  } catch {
    throw new InputError(
      'Reconnect Gmail to unlock the stored authorization.',
      401,
    );
  }
}
