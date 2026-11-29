import { randomUUID, createHash } from 'node:crypto';
import { InputError, type Draft, email } from './templates.ts';
import {
  configured,
  db,
  digest,
  newSession,
  nonce,
  owner,
  seal,
  unseal,
  transaction,
  type Session,
  type Tokens,
} from './store.ts';

export const origin = 'http://localhost:3000';
const redirectUri = origin + '/api/auth/callback';
const scope = 'https://www.googleapis.com/auth/gmail.send';
const tokenUrl = 'https://oauth2.googleapis.com/token';
export function authorize(s: Session) {
  if (!configured())
    throw new InputError(
      'Add Google credentials, owner email and encryption key to .env.local, then restart ApplyFlow.',
      503,
    );
  const state = nonce(),
    verifier = nonce();
  db()
    .prepare('UPDATE sessions SET state=?,verifier=?,stateUntil=? WHERE id=?')
    .run(digest(state), verifier, Date.now() + 600000, s.id);
  const query = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: scope + ' https://www.googleapis.com/auth/userinfo.email',
    state,
    access_type: 'offline',
    prompt: 'consent',
    login_hint: owner(),
    code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
  });
  return 'https://accounts.google.com/o/oauth2/v2/auth?' + query;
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
  const row = db()
    .prepare(
      'UPDATE sessions SET state=NULL,stateUntil=NULL WHERE id=? AND state=? AND stateUntil>? RETURNING verifier',
    )
    .get(s.id, digest(params.get('state') || ''), Date.now());
  if (!row)
    throw new InputError(
      'The Google connection request expired. Start again from Settings.',
    );
  if (params.has('error') || !params.get('code'))
    throw new InputError('Google consent was cancelled or incomplete.');
  const data = await exchange({
    code: params.get('code')!,
    code_verifier: String(row.verifier),
    grant_type: 'authorization_code',
    redirect_uri: redirectUri,
  });
  if (
    !String(data.scope || '')
      .split(' ')
      .includes(scope) ||
    !data.refresh_token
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
    typeof user.email !== 'string' ||
    user.email.toLowerCase() !== owner()
  )
    throw new InputError(
      'Connect the verified Google account configured as OWNER_EMAIL.',
      403,
    );
  return transaction(() => {
    const cookie = newSession(),
      id = digest(cookie);
    const tokens = {
      access: data.access_token,
      refresh: data.refresh_token,
      expires: Date.now() + Number(data.expires_in || 3600) * 1000,
    };
    db()
      .prepare('UPDATE sessions SET email=?,tokens=? WHERE id=?')
      .run(owner(), seal(tokens, id), id);
    db().prepare('DELETE FROM sessions WHERE id=?').run(s.id);
    return cookie;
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
  const changed = db()
    .prepare('UPDATE sessions SET tokens=? WHERE id=?')
    .run(seal(next, s.id), s.id);
  if (!changed.changes)
    throw new InputError('Your session ended. Reconnect Gmail.', 401);
  return next.access;
}
export async function disconnect(s: Session) {
  db().prepare('DELETE FROM sessions WHERE id=?').run(s.id);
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
