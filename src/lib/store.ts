import { readFileSync } from 'node:fs';
import { query, hosted } from './database.ts';
import { defaults as ownerDefaults, ownerProfile } from './owner-profile.ts';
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
export async function newSession(
  workspace = 'anonymous',
  identity: string | null = null,
  tokens: Tokens | null = null,
) {
  const cookie = nonce(),
    id = digest(cookie),
    now = Date.now();
  await query('DELETE FROM sessions WHERE expires <= ?', now);
  await query('DELETE FROM reviews WHERE expires <= ?', now);
  await query(
    'INSERT INTO sessions(id,owner,expires,email,tokens) VALUES(?,?,?,?,?)',
    id,
    workspace,
    now + (identity ? 7 * 86400000 : 600000),
    identity,
    tokens ? seal(tokens, id) : null,
  );
  return cookie;
}
export type Session = {
  id: string;
  owner: string;
  email: string | null;
  tokens: string | null;
};
export async function session(
  cookie: string | undefined,
): Promise<Session | undefined> {
  if (!cookie) return;
  const [row] = await query(
    'SELECT id,owner,email,tokens FROM sessions WHERE id=? AND expires>?',
    digest(cookie),
    Date.now(),
  );
  return row as Session | undefined;
}
export function baseline(s: Session) {
  return s.owner === owner()
    ? { defaults: ownerDefaults, profile: ownerProfile }
    : { defaults, profile: { name: s.email! } };
}
export async function history(workspace: string): Promise<Activity[]> {
  return (await query(
    "SELECT id,kind,recipient,role,company,at,CASE WHEN status='pending' AND at<? THEN 'uncertain' ELSE status END AS status,gmailId FROM activity WHERE owner=? ORDER BY at DESC LIMIT 200",
    Date.now() - 60000,
    workspace,
  )) as Activity[];
}
export async function templates(s: Session) {
  if (s.owner === owner() && owner() !== 'local') {
    await query(
      "INSERT OR IGNORE INTO templates SELECT ?,kind,subject,body FROM templates WHERE owner='local'",
      s.owner,
    );
  }
  const result = { ...baseline(s).defaults };
  for (const row of await query(
    'SELECT kind,subject,body FROM templates WHERE owner=?',
    s.owner,
  )) {
    result[row.kind as Kind] = {
      subject: String(row.subject),
      body: String(row.body),
    };
  }
  return result;
}
export async function saveTemplate(workspace: string, kind: Kind, t: Template) {
  await query(
    'INSERT OR REPLACE INTO templates VALUES(?,?,?,?)',
    workspace,
    kind,
    t.subject,
    t.body,
  );
}
export const maxPdf = (hosted() ? 4 : 8) * 1024 * 1024;
export function validatePdf(bytes: Buffer) {
  if (bytes.length > maxPdf)
    throw new InputError(
      'Choose a PDF of ' + maxPdf / 1048576 + ' MB or less.',
      413,
    );
  if (
    !bytes.subarray(0, 5).equals(Buffer.from('%PDF-')) ||
    !bytes.subarray(-1024).includes(Buffer.from('%%EOF'))
  )
    throw new InputError('The file does not appear to be a complete PDF.');
}
export async function resume(workspace: string) {
  const [row] = await query(
    'SELECT name,bytes FROM resumes WHERE owner=?',
    workspace,
  );
  if (row)
    return {
      name: String(row.name),
      bytes: Buffer.from(row.bytes as Uint8Array),
    };
  if (hosted() || workspace !== owner()) return null;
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
export async function saveResume(
  workspace: string,
  name: string,
  bytes: Buffer,
) {
  validatePdf(bytes);
  const safeName = name
    .replace(/[^A-Za-z0-9 ._-]/g, '_')
    .slice(0, 100)
    .replace(/\.pdf$/i, '')
    .trim();
  await query(
    'INSERT OR REPLACE INTO resumes VALUES(?,?,?)',
    workspace,
    (safeName || 'Resume') + '.pdf',
    bytes,
  );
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
    (!hosted() ||
      (process.env.APP_ORIGIN &&
        process.env.TURSO_DATABASE_URL &&
        process.env.TURSO_AUTH_TOKEN)) &&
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
