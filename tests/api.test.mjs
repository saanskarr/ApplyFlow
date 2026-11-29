import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { api } from '../src/lib/api.ts';
import { db } from '../src/lib/store.ts';
import { defaults } from '../src/lib/templates.ts';
import {
  googleMock,
  configureFakeAccount,
  pdf,
  ownerEmail,
} from './google.mock.mjs';

const base = 'http://localhost:3000',
  originalFetch = globalThis.fetch,
  originalDir = process.cwd();
const temp = mkdtempSync(join(tmpdir(), 'applyflow-api-')),
  google = googleMock();
before(() => {
  process.chdir(temp);
  configureFakeAccount();
  globalThis.fetch = google.fetch;
});
after(() => {
  globalThis.fetch = originalFetch;
  db().close();
  process.chdir(originalDir);
  rmSync(temp, { recursive: true, force: true });
});
let cookie = '';
async function call(path, method = 'GET', body, headers = {}) {
  const req = new Request(base + '/api/' + path, {
    method,
    headers: {
      host: 'localhost:3000',
      cookie,
      origin: base,
      'x-applyflow': 'workspace',
      'content-type': 'application/json',
      ...headers,
    },
    body:
      body === undefined
        ? undefined
        : Buffer.isBuffer(body)
          ? body
          : JSON.stringify(body),
  });
  const r = await api(req);
  if (r.headers.has('set-cookie'))
    cookie = r.headers.get('set-cookie').split(';')[0];
  return r;
}
const draft = {
  kind: 'cold',
  recipient: 'recipient@example.test',
  role: 'Analyst',
  company: '',
  subject: 'Interest in Analyst',
  body: 'An edited email.',
};
const delivered = () => google.calls.filter((c) => c.url.endsWith('/send'));
async function authorize() {
  return new URL((await (await call('auth/google', 'POST', {})).json()).url);
}
async function complete(url) {
  return call(
    'auth/callback?state=' + url.searchParams.get('state') + '&code=mock',
  );
}
async function ticket(d = draft) {
  return (await (await call('review', 'POST', d)).json()).id;
}
async function submit(id, d = draft) {
  return call('send', 'POST', { ...d, confirmed: true, reviewId: id });
}
async function login() {
  await call('session');
  const u = await authorize();
  await complete(u);
}
function clearAttempts() {
  db().prepare('DELETE FROM activity').run();
}

test('local origin, session, auth and private file boundaries', async () => {
  assert.equal(
    (await call('session', 'GET', undefined, { host: 'evil.test' })).status,
    403,
  );
  assert.equal(
    (await call('session', 'GET', undefined, { 'x-applyflow': '' })).status,
    403,
  );
  assert.equal((await call('resume')).status, 401);
  const s = await call('session');
  assert.match(s.headers.get('set-cookie'), /HttpOnly; SameSite=Lax/);
  assert.equal((await s.json()).account, null);
  assert.equal((await call('resume')).status, 401);
  assert.equal(
    (
      await call(
        'templates',
        'POST',
        { ...defaults.cold, kind: 'cold' },
        { origin: 'https://evil.test' },
      )
    ).status,
    403,
  );
  assert.equal(
    (await call('auth/google', 'POST', {}, { origin: '' })).status,
    403,
  );
  assert.equal((await call('send', 'POST', draft)).status, 401);
});
test('OAuth state is single use; partial consent, wrong account, cancellation are rejected', async () => {
  assert.match(
    (await call('auth/callback?state=bad&code=mock')).headers.get('location'),
    /expired/,
  );
  const url = await authorize();
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.match(
    (
      await call(
        'auth/callback?state=' +
          url.searchParams.get('state') +
          '&error=access_denied',
      )
    ).headers.get('location'),
    /cancelled/,
  );
  assert.match((await complete(url)).headers.get('location'), /expired/);
  google.flags.email = 'other@example.test';
  assert.match(
    (await complete(await authorize())).headers.get('location'),
    /OWNER_EMAIL/,
  );
  google.flags.email = ownerEmail;
  google.flags.scope = 'email';
  assert.match(
    (await complete(await authorize())).headers.get('location'),
    /permission/,
  );
  google.flags.scope = 'https://www.googleapis.com/auth/gmail.send';
});
test('connect, edit templates independently, private upload, replace and preview', async () => {
  const old = cookie;
  google.flags.expired = true;
  await login();
  assert.notEqual(cookie, old);
  const s = await (await call('session')).json();
  assert.equal(s.account, ownerEmail);
  assert.ok(!JSON.stringify(s).includes('mock-access'));
  const row = db()
    .prepare('SELECT tokens FROM sessions WHERE email=?')
    .get(ownerEmail);
  assert.ok(row.tokens && !row.tokens.includes('mock-refresh'));
  assert.equal(
    (
      await call('templates', 'POST', {
        kind: 'cold',
        subject: 'For {{role}}',
        body: '{{greeting}}',
      })
    ).status,
    200,
  );
  const updated = (await (await call('session')).json()).templates;
  assert.equal(updated.cold.subject, 'For {{role}}');
  assert.deepEqual(updated.followup, defaults.followup);
  assert.equal(
    (
      await call('resume', 'PUT', Buffer.from('bad'), {
        'content-type': 'application/pdf',
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await call('resume', 'PUT', pdf, {
        'content-type': 'application/pdf',
        'x-file-name': 'my resume.pdf',
      })
    ).status,
    200,
  );
  const f = await call('resume');
  assert.deepEqual(Buffer.from(await f.arrayBuffer()), pdf);
  assert.match(f.headers.get('cache-control'), /no-store/);
});
test('review binds final content and attachment; concurrent confirmation and replay send once', async () => {
  const first = await ticket();
  assert.ok(first);
  assert.equal(delivered().length, 0);
  assert.equal(
    (await submit(first, { ...draft, body: 'changed' })).status,
    409,
  );
  assert.equal(
    (await call('send', 'POST', { ...draft, reviewId: first })).status,
    400,
  );
  await call('resume', 'PUT', pdf, {
    'content-type': 'application/pdf',
    'x-file-name': 'new.pdf',
  });
  assert.equal((await submit(first)).status, 409);
  const id = await ticket();
  const pair = await Promise.all([submit(id), submit(id)]);
  assert.ok(pair.some((r) => r.status === 200));
  assert.equal(delivered().length, 1);
  assert.equal((await (await submit(id)).json()).gmailId, 'mock-message-001');
  assert.equal(delivered().length, 1);
  const [row] = (await (await call('history')).json()).history;
  assert.equal(row.status, 'sent');
  assert.equal(row.gmailId, 'mock-message-001');
  assert.equal(row.body, undefined);
  assert.ok(
    google.calls.some(
      (c) =>
        c.options.body instanceof URLSearchParams &&
        c.options.body.get('grant_type') === 'refresh_token',
    ),
  );
  assert.equal((await call('review', 'POST', draft)).status, 409);
  assert.equal(
    (await call('review', 'POST', { ...draft, role: 'Other' })).status,
    429,
  );
});
test('rejection, missing acknowledgement and network failures remain distinguishable', async () => {
  for (const [mode, status] of [
    ['denied', 'failed'],
    ['missing-id', 'uncertain'],
    ['network', 'uncertain'],
  ]) {
    clearAttempts();
    google.flags.send = mode;
    const id = await ticket();
    assert.ok((await submit(id)).status >= 400);
    const [row] = (await (await call('history')).json()).history;
    assert.equal(row.status, status);
    assert.equal(row.gmailId, null);
    assert.equal((await submit(id)).status, 409);
  }
  clearAttempts();
  google.flags.refresh = 'revoked';
  const count = delivered().length;
  assert.equal((await submit(await ticket())).status, 401);
  assert.equal(delivered().length, count);
});
test('a failed history acknowledgement preserves a reservation and blocks replay', async () => {
  clearAttempts();
  google.flags.refresh = 'ok';
  google.flags.send = 'ok';
  const before = delivered().length;
  db().exec(
    "CREATE TRIGGER fail_ack BEFORE UPDATE OF status ON activity WHEN NEW.status='sent' BEGIN SELECT RAISE(FAIL, 'simulated disk failure'); END;",
  );
  try {
    const id = await ticket();
    assert.equal((await submit(id)).status, 502);
    assert.equal((await submit(id)).status, 409);
    assert.equal(delivered().length, before + 1);
    assert.equal(
      (await (await call('history')).json()).history[0].status,
      'uncertain',
    );
  } finally {
    db().exec('DROP TRIGGER fail_ack');
  }
});

test('daily send limit and logout remove access', async () => {
  clearAttempts();
  const insert = db().prepare(
    'INSERT INTO activity VALUES(?,?,?,?,?,?,?,?,NULL)',
  );
  for (let i = 0; i < 20; i++)
    insert.run(
      'test-' + i,
      ownerEmail,
      'cold',
      'other@example.test',
      'role',
      '',
      Date.now() - 60000,
      'failed',
    );
  assert.equal((await call('review', 'POST', draft)).status, 429);
  const authorized = cookie;
  assert.equal((await call('auth/logout', 'POST', {})).status, 200);
  assert.equal((await call('resume')).status, 401);
  cookie = authorized;
  assert.equal((await call('history')).status, 401);
  assert.ok(google.calls.some((c) => c.url.endsWith('/revoke')));
});
