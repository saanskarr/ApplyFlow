import { InputError, type Draft } from './templates.ts';
import {
  db,
  digest,
  nonce,
  owner,
  resume,
  transaction,
  type Session,
} from './store.ts';
import { accessToken, gmailSend, mime } from './gmail.ts';

function attachment() {
  const file = resume();
  if (!file) throw new InputError('Add a private PDF résumé in Settings.', 409);
  return file;
}
function fingerprint(d: Draft, f: ReturnType<typeof attachment>) {
  return digest(JSON.stringify([d, f.name, digest(f.bytes)]));
}
function eligible(d: Draft) {
  const now = Date.now();
  const match = db()
    .prepare(
      "SELECT status FROM activity WHERE owner=? AND lower(recipient)=lower(?) AND lower(role)=lower(?) AND kind=? AND status!='failed' AND at>? ORDER BY at DESC LIMIT 1",
    )
    .get(owner(), d.recipient, d.role, d.kind, now - 86400000);
  if (match)
    throw new InputError(
      'This email type was already sent or attempted for this recipient and role in the last 24 hours. Check Activity and Gmail Sent.',
      409,
    );
  const stats = db()
    .prepare(
      'SELECT count(*) AS n, max(at) AS last FROM activity WHERE owner=? AND at>?',
    )
    .get(owner(), now - 86400000)!;
  if (Number(stats.n) >= 20)
    throw new InputError(
      'The limit of 20 attempts in 24 hours has been reached.',
      429,
    );
  if (Number(stats.last) > now - 10000)
    throw new InputError('Wait 10 seconds between sending attempts.', 429);
}
export function review(s: Session, d: Draft) {
  const file = attachment();
  eligible(d);
  const id = nonce();
  db()
    .prepare('INSERT INTO reviews VALUES(?,?,?,?)')
    .run(id, s.id, fingerprint(d, file), Date.now() + 600000);
  return { id, attachment: file.name };
}
export async function send(s: Session, d: Draft, id: string) {
  const file = attachment(),
    hash = fingerprint(d, file);
  const prior = transaction(() => {
    const ticket = db()
      .prepare(
        'SELECT fingerprint,expires FROM reviews WHERE id=? AND session=?',
      )
      .get(id, s.id);
    if (
      !ticket ||
      ticket.fingerprint !== hash ||
      Number(ticket.expires) < Date.now()
    )
      throw new InputError(
        'The review expired or the email or PDF changed. Review again.',
        409,
      );
    const row = db()
      .prepare('SELECT status,gmailId FROM activity WHERE id=? AND owner=?')
      .get(id, owner());
    if (row?.status === 'sent') return String(row.gmailId);
    if (row)
      throw new InputError(
        'This review has already been used. Check Activity before continuing.',
        409,
      );
    eligible(d);
    db()
      .prepare("INSERT INTO activity VALUES(?,?,?,?,?,?,?,'pending',NULL)")
      .run(id, owner(), d.kind, d.recipient, d.role, d.company, Date.now());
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
    db()
      .prepare("UPDATE activity SET status='sent',gmailId=? WHERE id=?")
      .run(result.id, id);
    return result.id as string;
  } catch (e) {
    db()
      .prepare('UPDATE activity SET status=? WHERE id=?')
      .run(submitted ? 'uncertain' : 'failed', id);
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
