import { query, transaction, hosted } from './database.ts';
import { randomUUID, createHash } from 'node:crypto';
import { InputError, type Draft, email } from './templates.ts';
import {
  configured,
  digest,
  newSession,
  nonce,
  owner,
  seal,
  unseal,
  type Session,
  type Tokens,
} from './store.ts';

export const origin =
  process.env.APP_ORIGIN ||
  (process.env.VERCEL
    ? 'https://' +
      (process.env.VERCEL_PROJECT_PRODUCTION_URL || 'unconfigured.invalid')
    : 'http://localhost:3000');
if (
  (hosted() && !origin.startsWith('https://')) ||
  new URL(origin).origin !== origin ||
  (!hosted() && origin !== 'http://localhost:3000')
)
  throw new Error('Set APP_ORIGIN to the canonical HTTPS origin.');
const redirectUri = origin + '/api/auth/callback';
const scope = 'https://www.googleapis.com/auth/gmail.send';
const tokenUrl = 'https://oauth2.googleapis.com/token';
export async function authorize(s: Session, intent: 'login' | 'gmail') {
  if (!configured())
    throw new InputError(
      'Add Google credentials, owner email and encryption key to .env.local, then restart ApplyFlow.',
      503,
    );
  const state = nonce(),
    verifier = nonce();
  await query(
    'UPDATE sessions SET state=?,verifier=?,stateUntil=? WHERE id=?',
    digest(state),
    intent + '.' + verifier,
    Date.now() + 600000,
    s.id,
  );
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope:
      (intent === 'gmail' ? scope + ' ' : '') +
      'openid https://www.googleapis.com/auth/userinfo.email',
    state,
    ...(intent === 'gmail'
      ? { access_type: 'offline', prompt: 'consent', login_hint: s.email! }
      : { prompt: 'select_account' }),
    code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
  });
  return 'https://accounts.google.com/o/oauth2/v2/auth?' + params;
}
async function exchange(params: Record<string, string>) {
  const response = await fetch(tokenUrl, {
    method: 'POST',
    body: new URLSearchParams({
      ...params,
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
    }),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  const data = await response.json();
  if (!response.ok || typeof data.access_token !== 'string')
    throw new InputError(
      data.error === 'invalid_grant'
        ? 'Google authorization expired or was revoked. Reconnect Gmail.'
        : 'Google could not authorize this request. Reconnect Gmail or check your OAuth configuration.',
      response.status >= 500 ? 503 : 401,
    );
  return data;
}
export async function callback(s: Session, params: URLSearchParams) {
  const [row] = await query(
    'UPDATE sessions SET state=NULL,stateUntil=NULL WHERE id=? AND state=? AND stateUntil>? RETURNING verifier',
    s.id,
    digest(params.get('state') || ''),
    Date.now(),
  );
  if (!row)
    throw new InputError('The sign-in request expired. Please try again.');
  if (params.has('error') || !params.get('code'))
    throw new InputError('Google consent was cancelled or incomplete.');
  const [intent, verifier] = String(row.verifier).split('.');
  if (intent !== 'login' && (intent !== 'gmail' || !s.email))
    throw new InputError('Start a new sign-in request.');
  const data = await exchange({
    code: params.get('code')!,
    code_verifier: verifier,
    grant_type: 'authorization_code',
    redirect_uri: redirectUri,
  });
  if (
    intent === 'gmail' &&
    (!String(data.scope || '')
      .split(' ')
      .includes(scope) ||
      !data.refresh_token)
  )
    throw new InputError(
      'Grant Gmail sending permission and offline access, then reconnect.',
    );
  const response = await fetch(
    'https://www.googleapis.com/oauth2/v2/userinfo',
    {
      headers: { Authorization: 'Bearer ' + data.access_token },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!response.ok)
    throw new InputError('Google could not verify the account.', 401);
  const user = await response.json();
  if (
    user.verified_email !== true ||
    typeof user.id !== 'string' ||
    !user.id ||
    typeof user.email !== 'string'
  )
    throw new InputError('A verified Google identity is required.', 403);
  const address = email(user.email).toLowerCase();
  return transaction(async () => {
    const [registered] = await query(
      'SELECT workspace FROM identities WHERE subject=?',
      user.id,
    );
    const workspace = registered
      ? String(registered.workspace)
      : address === owner()
        ? owner()
        : 'google:' + user.id;
    if (intent === 'gmail' && (workspace !== s.owner || address !== s.email))
      throw new InputError(
        'Connect Gmail using the same Google account as your workspace.',
        403,
      );
    if (!registered)
      await query(
        'INSERT INTO identities VALUES(?,?,?)',
        user.id,
        workspace,
        address,
      );
    else
      await query(
        'UPDATE identities SET email=? WHERE subject=?',
        address,
        user.id,
      );
    const tokens =
      intent === 'gmail'
        ? {
            access: data.access_token,
            refresh: data.refresh_token,
            expires: Date.now() + Number(data.expires_in || 3600) * 1000,
          }
        : null;
    const removed = await query(
      'DELETE FROM sessions WHERE id=? RETURNING id',
      s.id,
    );
    if (!removed.length)
      throw new InputError('This session expired. Sign in again.', 401);
    const cookie = await newSession(workspace, address, tokens);
    return {
      cookie,
      message: intent === 'gmail' ? 'Gmail connected.' : 'Signed in.',
    };
  });
}
export async function accessToken(s: Session) {
  const t = unseal(s);
  if (t.expires > Date.now() + 60000) return t.access;
  const data = await exchange({
    refresh_token: t.refresh,
    grant_type: 'refresh_token',
  });
  const next: Tokens = {
    access: data.access_token,
    refresh: data.refresh_token || t.refresh,
    expires: Date.now() + Number(data.expires_in || 3600) * 1000,
  };
  const changed = await query(
    'UPDATE sessions SET tokens=? WHERE id=? RETURNING id',
    seal(next, s.id),
    s.id,
  );
  if (!changed.length)
    throw new InputError('Your session ended. Reconnect Gmail.', 401);
  return next.access;
}
export async function disconnect(s: Session) {
  await query('UPDATE sessions SET tokens=NULL WHERE id=?', s.id);
  if (!s.tokens) return true;
  try {
    const r = await fetch('https://oauth2.googleapis.com/revoke', {
      method: 'POST',
      body: new URLSearchParams({ token: unseal(s).refresh }),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    return r.ok;
  } catch {
    return false;
  }
}
function encodedLines(bytes: Buffer) {
  return (
    bytes
      .toString('base64')
      .match(/.{1,76}/g)
      ?.join('\r\n') || ''
  );
}
function subjectHeader(subject: string) {
  // Fold only between encoded words and never split a UTF-8 code point.
  const words: string[] = [];
  let chunk = '';
  for (const char of subject) {
    if (Buffer.byteLength(chunk + char) > 42) {
      words.push(chunk);
      chunk = '';
    }
    chunk += char;
  }
  words.push(chunk);
  return words
    .map((w) => '=?UTF-8?B?' + Buffer.from(w).toString('base64') + '?=')
    .join('\r\n ');
}
export function mime(
  d: Draft,
  from: string,
  file: { name: string; bytes: Buffer },
) {
  const boundary = 'applyflow_' + randomUUID();
  const name = file.name.replace(/[^\w. -]/g, '_');
  const lines = [
    'From: ' + email(from),
    'To: ' + email(d.recipient),
    'Subject: ' + subjectHeader(d.subject),
    'Date: ' + new Date().toUTCString(),
    'Message-ID: <' + randomUUID() + '@applyflow.local>',
    'MIME-Version: 1.0',
    'Content-Type: multipart/mixed; boundary="' + boundary + '"',
    '',
    '--' + boundary,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    encodedLines(Buffer.from(d.body.replace(/\r\n|\r|\n/g, '\r\n'))),
    '--' + boundary,
    'Content-Type: application/pdf; name="' + name + '"',
    'Content-Disposition: attachment; filename="' + name + '"',
    'Content-Transfer-Encoding: base64',
    '',
    encodedLines(file.bytes),
    '--' + boundary + '--',
    '',
  ];
  return Buffer.from(lines.join('\r\n')).toString('base64url');
}
export async function gmailSend(token: string, raw: string) {
  return fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw }),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
  });
}
