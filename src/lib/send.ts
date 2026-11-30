import { query, transaction } from './database.ts';
import { InputError, type Draft } from './templates.ts';
import { digest, nonce, resume, type Session } from './store.ts';
import { accessToken, gmailSend, mime } from './gmail.ts';

async function attachment(workspace: string) {
  const file = await resume(workspace);
  if (!file) throw new InputError('Add a private PDF résumé in Settings.', 409);
  return file;
}
function fingerprint(d: Draft, f: Awaited<ReturnType<typeof attachment>>) {
  return digest(JSON.stringify([d, f.name, digest(f.bytes)]));
}
async function eligible(workspace: string, d: Draft) {
  const now = Date.now();
  const [match] = await query(
    "SELECT status FROM activity WHERE owner=? AND lower(recipient)=lower(?) AND lower(role)=lower(?) AND kind=? AND status!='failed' AND at>? ORDER BY at DESC LIMIT 1",
    workspace,
    d.recipient,
    d.role,
    d.kind,
    now - 86400000,
  );
  if (match)
    throw new InputError(
      'This email type was already sent or attempted for this recipient and role in the last 24 hours. Check Activity and Gmail Sent.',
      409,
    );
  const [stats] = await query(
    'SELECT count(*) AS n, max(at) AS last FROM activity WHERE owner=? AND at>?',
    workspace,
    now - 86400000,
  );
  if (Number(stats.n) >= 20)
    throw new InputError(
      'The limit of 20 attempts in 24 hours has been reached.',
      429,
    );
  if (Number(stats.last) > now - 10000)
    throw new InputError('Wait 10 seconds between sending attempts.', 429);
}
export async function review(s: Session, d: Draft) {
  const file = await attachment(s.owner);
  await eligible(s.owner, d);
  const id = nonce();
  await query(
    'INSERT INTO reviews VALUES(?,?,?,?)',
    id,
    s.id,
    fingerprint(d, file),
    Date.now() + 600000,
  );
  return { id, attachment: file.name };
}
export async function send(s: Session, d: Draft, id: string) {
  const file = await attachment(s.owner),
    hash = fingerprint(d, file);
  const prior = await transaction(async () => {
    const [ticket] = await query(
      'SELECT fingerprint,expires FROM reviews WHERE id=? AND session=?',
      id,
      s.id,
    );
    if (
      !ticket ||
      ticket.fingerprint !== hash ||
      Number(ticket.expires) < Date.now()
    )
      throw new InputError(
        'The review expired or the email or PDF changed. Review again.',
        409,
      );
    const [row] = await query(
      'SELECT status,gmailId FROM activity WHERE id=? AND owner=?',
      id,
      s.owner,
    );
    if (row?.status === 'sent') return String(row.gmailId);
    if (row)
      throw new InputError(
        'This review has already been used. Check Activity before continuing.',
        409,
      );
    await eligible(s.owner, d);
    await query(
      "INSERT INTO activity VALUES(?,?,?,?,?,?,?,'pending',NULL)",
      id,
      s.owner,
      d.kind,
      d.recipient,
      d.role,
      d.company,
      Date.now(),
    );
  });
  if (prior) return prior;
  let submitted = false;
  try {
    const token = await accessToken(s),
      raw = mime(d, s.email!, file);
    submitted = true;
    const response = await gmailSend(token, raw);
    if (!response.ok) {
      if (
        response.status >= 400 &&
        response.status < 500 &&
        response.status !== 408
      )
        submitted = false;
      if (response.status === 401)
        throw new InputError(
          'Gmail rejected the authorization. Reconnect in Settings.',
          401,
        );
      if (response.status === 403)
        throw new InputError(
          'Gmail denied permission. Check API enablement, consent and account restrictions.',
          403,
        );
      if (response.status === 429)
        throw new InputError('Gmail rate limit reached. Try again later.', 429);
      throw new InputError('Gmail rejected the request.', 502);
    }
    const result = await response.json();
    if (typeof result.id !== 'string' || !result.id.trim())
      throw new Error('Missing acknowledgement');
    await query(
      "UPDATE activity SET status='sent',gmailId=? WHERE id=? AND owner=?",
      result.id,
      id,
      s.owner,
    );
    return result.id as string;
  } catch (e) {
    await query(
      'UPDATE activity SET status=? WHERE id=? AND owner=?',
      submitted ? 'uncertain' : 'failed',
      id,
      s.owner,
    );
    if (submitted)
      throw new InputError(
        'Delivery is unconfirmed. Check Gmail Sent before taking further action.',
        502,
      );
    if (e instanceof InputError) throw e;
    throw new InputError(
      'Could not reach Google before sending. Check your connection and review again.',
      503,
    );
  }
}
