import { defaults, ownerProfile } from '../src/lib/owner-profile.ts';
const render = (t, f, k) => renderForProfile(t, f, k, ownerProfile);
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyFields,
  render as renderForProfile,
  validateDraft,
  validateText,
  email,
} from '../src/lib/templates.ts';
import { validatePdf, maxPdf, seal, unseal } from '../src/lib/store.ts';
import { mime } from '../src/lib/gmail.ts';
import { pdf, configureFakeAccount } from './google.mock.mjs';

test('both templates render optional fields and known tokens in subject and body', () => {
  const f = {
    ...emptyFields,
    name: 'Taylor',
    role: 'ML Intern',
    date: '2026-05-01',
    company: 'Acme',
    note: 'A short note.',
  };
  for (const k of ['cold', 'followup']) {
    const value = render(defaults[k], f, k);
    assert.match(value.subject, /ML Intern.*Acme/);
    assert.match(value.body, /Dear Taylor,/);
    assert.match(value.body, /A short note/);
    assert.doesNotMatch(value.body, /\{\{|\}\}/);
    assert.doesNotThrow(() => validateText(value));
    if (k === 'followup') assert.match(value.body, /May 1, 2026/);
  }
  const bare = render(
    defaults.cold,
    { ...emptyFields, role: 'Analyst' },
    'cold',
  );
  assert.match(bare.body, /Dear Hiring Team/);
  assert.doesNotMatch(bare.body, / at \.|\n\n\n|opening|referral/i);
});
test('role matching selects distinct verified experience and projects', () => {
  for (const [role, pattern] of [
    ['Backend developer', /JWT/],
    ['Frontend intern', /Next.js/],
    ['AI engineer', /Pinecone/],
    ['Data Science', /relational datasets/],
    ['Machine Learning Engineer', /TF-IDF/],
    ['Full stack engineering with Python', /Streamlit/],
    ['Data Analyst', /2,500/],
    ['General intern', /Wheeltrix/],
  ]) {
    assert.match(
      render(defaults.cold, { ...emptyFields, role }, 'cold').body,
      pattern,
    );
  }
});
test('general outreach names all six interests; combined roles retain the requested focus', () => {
  const draft = (role) =>
    render(
      defaults.cold,
      { ...emptyFields, role, company: 'Example Co' },
      'cold',
    );
  const broad = draft('General opportunities');
  assert.match(broad.subject, /early-career opportunities at Example Co/);
  for (const phrase of [
    'data analysis',
    'data science',
    'machine learning',
    'AI engineering',
    'Python backend',
    'full-stack development',
  ])
    assert.ok(broad.body.includes(phrase));
  const combined = draft('AI Engineer and Python Backend Engineer');
  assert.match(combined.body, /SigmaLearn AI/);
  assert.match(combined.body, /PostgreSQL/);
  assert.match(
    draft('Research Engineering Intern').body,
    /Research Engineering Intern/,
  );
});
test('invalid addresses, header injection, missing fields and unfinished templates fail closed', () => {
  for (const e of [
    'a@b',
    'a@example.org,b@example.org',
    'A <a@example.org>',
    'a@x.org\r\nBcc: b@x.org',
  ])
    assert.throws(() => email(e));
  const x = {
    kind: 'cold',
    recipient: 'a+tag@b.example',
    role: 'Analyst',
    company: '',
    subject: 'Hi',
    body: 'Body',
  };
  assert.doesNotThrow(() => validateDraft(x));
  for (const change of [
    { kind: 'bulk' },
    { kind: 'followup' },
    { role: '' },
    { recipient: '' },
    { subject: 'Hi\r\nBcc: 2' },
    { subject: '{{role}}' },
    { body: ' {{oops' },
    { body: '' },
  ])
    assert.throws(() => validateDraft({ ...x, ...change }));
  assert.throws(() =>
    validateText({ subject: 'Hi', body: '{{unknown}}' }, true),
  );
  assert.doesNotThrow(() => validateText(defaults.followup, true));
});
test('PDF limits and multipart Unicode MIME preserve exact attachment bytes', () => {
  assert.doesNotThrow(() => validatePdf(pdf));
  for (const b of [
    Buffer.from('hello'),
    Buffer.from('%PDF-test'),
    Buffer.alloc(maxPdf + 1),
  ])
    assert.throws(() => validatePdf(b));
  const from = 'from@example.org',
    to = 'to@example.org',
    subject = 'Résumé à revoir ✨ '.repeat(9);
  const raw = mime(
    { subject, body: 'Dear A,\nRésumé ✨', recipient: to },
    from,
    { name: 'CV.pdf', bytes: pdf },
  );
  assert.match(raw, /^[\w-]+$/);
  const decoded = Buffer.from(raw, 'base64url').toString();
  assert.match(decoded, /To: to@example.org\r\n/);
  assert.match(decoded, /Content-Disposition: attachment; filename="CV.pdf"/);
  assert.ok(decoded.includes(pdf.toString('base64')));
  assert.ok(
    decoded.includes(Buffer.from('Dear A,\r\nRésumé ✨').toString('base64')),
  );
  assert.equal(
    Array.from(decoded.matchAll(/=\?UTF-8\?B\?([^?]+)\?=/g), (m) =>
      Buffer.from(m[1], 'base64').toString(),
    ).join(''),
    subject,
  );
  assert.ok(decoded.split('\r\n').every((line) => line.length <= 998));
});
test('encrypted tokens are bound to their individual session', () => {
  configureFakeAccount();
  const tokens = {
      access: 'fake-access',
      refresh: 'fake-refresh',
      expires: 123,
    },
    encrypted = seal(tokens, 'session1');
  assert.ok(!encrypted.includes('fake-refresh'));
  assert.deepEqual(unseal({ id: 'session1', tokens: encrypted }), tokens);
  assert.throws(() => unseal({ id: 'session2', tokens: encrypted }));
});
