export type Kind = 'cold' | 'followup';
export type Template = { subject: string; body: string };
export type Fields = {
  recipient: string;
  role: string;
  name: string;
  company: string;
  date: string;
  note: string;
};
export const emptyFields: Fields = {
  recipient: '',
  role: '',
  name: '',
  company: '',
  date: '',
  note: '',
};
export const labels = {
  cold: 'Cold Outreach',
  followup: 'Application Follow-up',
};
export const generalOutreach = 'General opportunities';
export const coldRoleIdeas = [
  generalOutreach,
  'Data Analyst',
  'Data Science',
  'Machine Learning Engineer',
  'AI Engineer',
  'Python Backend Engineer',
  'Python Full Stack Engineer',
];
export type Profile = {
  name: string;
  github?: string;
  linkedin?: string;
  interests?: string;
  general?: string;
  followup?: string;
  profiles?: {
    match: string;
    evidence: string;
    second: string;
    short: string;
  }[];
};
export const defaults: Record<Kind, Template> = {
  cold: {
    subject: '{{outreachSubject}}{{companyPhrase}}',
    body: `{{greeting}}

{{outreachInterest}}

{{customNote}}

I've attached my résumé. Would you be available for a short conversation about where I could contribute?

Best regards,
{{senderName}}`,
  },
  followup: {
    subject: 'Following up on my {{role}} application{{companyPhrase}}',
    body: `{{greeting}}

I'm following up on my application for {{role}}{{companyPhrase}}{{applicationDatePhrase}}. I'd appreciate any update about the next steps.

{{customNote}}

Thank you for your time. I've attached my résumé for reference.

Best regards,
{{senderName}}`,
  },
};
export const tokens = [
  'greeting',
  'role',
  'outreachSubject',
  'outreachInterest',
  'companyPhrase',
  'applicationDatePhrase',
  'relevantHighlights',
  'followupHighlights',
  'customNote',
  'senderName',
  'github',
  'linkedin',
] as const;
export function render(
  template: Template,
  fields: Fields,
  kind: Kind,
  profile: Profile,
): Template {
  const role = fields.role.trim();
  const broad = !role || role.toLowerCase() === generalOutreach.toLowerCase();
  const companyPhrase = fields.company.trim()
    ? ' at ' + fields.company.trim()
    : '';
  const matches = (profile.profiles || [])
    .map((profile) => ({
      profile,
      index: role.search(new RegExp(profile.match, 'i')),
    }))
    .filter((item) => item.index >= 0)
    .sort((a, b) => a.index - b.index);
  const first = matches[0]?.profile;
  const second = matches[1]?.profile;
  const generalSubject = 'Exploring internship and early-career opportunities';
  const outreachInterest = broad
    ? "I'm exploring internships and early-career roles" +
      companyPhrase +
      '.' +
      (profile.interests ? ' ' + profile.interests : '')
    : "I'm reaching out about " + role + ' opportunities' + companyPhrase + '.';

  const date = fields.date && new Date(fields.date + 'T00:00:00Z');
  const values: Record<string, string> = {
    greeting: 'Dear ' + (fields.name.trim() || 'Hiring Team') + ',',
    role: role || '[job role]',
    outreachSubject:
      broad || role.length > 80 ? generalSubject : 'Interest in ' + role,
    outreachInterest,
    companyPhrase,
    applicationDatePhrase:
      kind === 'followup' && date && !Number.isNaN(+date)
        ? ' on ' +
          date.toLocaleDateString('en-US', {
            month: 'long',
            day: 'numeric',
            year: 'numeric',
            timeZone: 'UTC',
          })
        : '',
    relevantHighlights: first
      ? first.evidence + ' ' + (second?.evidence || first.second)
      : profile.general || '',
    followupHighlights: first?.short ?? profile.followup ?? '',
    customNote: fields.note.trim(),
    senderName: profile.name,
    github: profile.github || '',
    linkedin: profile.linkedin || '',
  };
  const fill = (s: string) =>
    s
      .replace(/\{\{(\w+)\}\}/g, (token, key: string) =>
        Object.hasOwn(values, key) ? values[key] : token,
      )
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  return { subject: fill(template.subject), body: fill(template.body) };
}
export class InputError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}
export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new InputError('Invalid request.');
  return value as Record<string, unknown>;
}
export function string(
  value: unknown,
  label: string,
  max: number,
  multiline = false,
  required = true,
) {
  if (
    typeof value !== 'string' ||
    value.length > max ||
    (required && !value.trim()) ||
    [...value].some(
      (c) =>
        (c.charCodeAt(0) < 32 &&
          !(multiline && ['\t', '\n', '\r'].includes(c))) ||
        c.charCodeAt(0) === 127,
    )
  ) {
    throw new InputError(
      'Check the ' + label + ' field (maximum ' + max + ' characters).',
    );
  }
  return value.trim();
}
export function kindOf(value: unknown): Kind {
  if (value !== 'cold' && value !== 'followup')
    throw new InputError('Choose an email template.');
  return value;
}
export function email(value: unknown) {
  const result = string(value, 'email', 254);
  if (
    !/^[A-Z0-9_+'%-]+(?:[.A-Z0-9_+'%-]*[A-Z0-9_+'%-])?@[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?)+$/i.test(
      result,
    ) ||
    result.includes('..') ||
    result.split('@')[0].length > 64
  )
    throw new InputError('Enter one valid recipient email address.');
  return result;
}
export function validateText(value: unknown, template = false): Template {
  const o = object(value);
  const result = {
    subject: string(o.subject, 'subject', 250),
    body: string(o.body, 'message', 12000, true),
  };
  const text = result.subject + '\n' + result.body;
  const rest = template
    ? text.replace(/\{\{(\w+)\}\}/g, (t, k) =>
        tokens.some((key) => key === k) ? '' : t,
      )
    : text;
  if (/\{\{|\}\}/.test(rest))
    throw new InputError(
      'Resolve unknown or incomplete placeholders before continuing.',
    );
  return result;
}
export function validateDraft(value: unknown) {
  const o = object(value);
  const kind = kindOf(o.kind);
  if (kind === 'followup' && o.applied !== true)
    throw new InputError('Confirm you already applied for this role.');
  return {
    kind,
    recipient: email(o.recipient),
    role: string(o.role, 'job role', kind === 'cold' ? 200 : 120),
    company: string(o.company, 'company', 120, false, false),
    ...validateText(o),
  };
}
export type Draft = ReturnType<typeof validateDraft>;
export type Activity = {
  id: string;
  kind: Kind;
  recipient: string;
  role: string;
  company: string;
  at: number;
  status: 'sent' | 'failed' | 'uncertain' | 'pending';
  gmailId: string | null;
};
export type Snapshot = {
  identity: string | null;
  profile: Profile;
  defaults: Record<Kind, Template>;
  maxPdf: number;
  templates: Record<Kind, Template>;
  account: string | null;
  configured: boolean;
  resume: string | null;
  history: Activity[];
};
