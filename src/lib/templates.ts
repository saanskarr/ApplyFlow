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
export const defaults: Record<Kind, Template> = {
  cold: {
    subject: 'Interest in {{role}}{{companyPhrase}} | Sanskar Gupta',
    body: `{{greeting}}

I'm a B.Tech Computer Science (Data Science) student at ABES Engineering College, graduating in 2027. I'm reaching out to express my interest in {{role}} opportunities{{companyPhrase}}.

{{relevantHighlights}}

{{customNote}}

I've attached my résumé for context. If my background could be useful to your team, I'd welcome a short conversation about the role and what you're working on.

Best regards,
{{senderName}}
{{github}}
{{linkedin}}`,
  },
  followup: {
    subject: 'Following up on my {{role}} application{{companyPhrase}}',
    body: `{{greeting}}

I'm following up on my application for the {{role}} role{{companyPhrase}}{{applicationDatePhrase}}. I'm still interested in the opportunity and would appreciate any update you can share about the next steps.

{{followupHighlights}}

{{customNote}}

I've attached my résumé for easy reference. Thank you for taking the time to consider my application.

Best regards,
{{senderName}}
{{github}}
{{linkedin}}`,
  },
};
const highlights = [
  {
    match: /\b(front[ -]?end|react|next\.?js|web design)\b/i,
    cold: "For SigmaLearn AI, I built the course assistant's frontend with Next.js and React. The interface connects learners with answers grounded in course videos, with references to the relevant timestamps.",
    short:
      'My frontend work includes building the Next.js and React interface for a course teaching assistant.',
  },
  {
    match: /\b(back[ -]?end|full[ -]?stack|api|fastapi)\b/i,
    cold: 'For MovieMind, I built a FastAPI service that ranks recommendations across metadata for more than 45,000 films. In a separate social media backend project, I implemented JWT-based login and connected the API to PostgreSQL.',
    short:
      "I've built Python APIs with FastAPI, including a recommendation service and a PostgreSQL-backed social media project.",
  },
  {
    match: /\b(ai|ml|machine learning|rag|nlp|llm|data scien\w*)\b/i,
    cold: 'I built SigmaLearn AI, a teaching assistant that retrieves relevant course material and uses an LLM to answer questions with video references. For MovieMind, I used TF-IDF and cosine similarity to recommend titles from metadata for over 45,000 films.',
    short:
      'My projects include a retrieval-augmented teaching assistant and a movie recommender built with TF-IDF and cosine similarity.',
  },
  {
    match: /\b(data|analyst|analytics|business intelligence|sql|bi)\b/i,
    cold: 'During my data analyst internship at Wheeltrix, I cleaned over 2,500 records across two relational datasets with Pandas and NumPy. I used Matplotlib and Seaborn to examine sales trends and regional performance, then summarized the findings in a dashboard.',
    short:
      'At Wheeltrix, I used Pandas and NumPy to clean over 2,500 records and visualized regional sales performance.',
  },
];
export const tokens = [
  'greeting',
  'role',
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
): Template {
  const h = highlights.find((item) => item.match.test(fields.role));
  const date = fields.date && new Date(fields.date + 'T00:00:00Z');
  const values: Record<string, string> = {
    greeting: 'Dear ' + (fields.name.trim() || 'Hiring Team') + ',',
    role: fields.role.trim() || '[job role]',
    companyPhrase: fields.company.trim() ? ' at ' + fields.company.trim() : '',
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
    relevantHighlights:
      h?.cold ??
      'My experience spans a data analyst internship at Wheeltrix and hands-on software projects. At Wheeltrix, I worked with customer and sales data in Python. For MovieMind, I built a recommendation service that turns film metadata into ranked suggestions.',
    followupHighlights:
      h?.short ??
      'My background includes a data analyst internship at Wheeltrix and building a Python recommendation service.',
    customNote: fields.note.trim(),
    senderName: 'Sanskar Gupta',
    github: 'https://github.com/Sanskar1314',
    linkedin: 'https://linkedin.com/in/sanskar-gupta',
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
    role: string(o.role, 'job role', 120),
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
  templates: Record<Kind, Template>;
  account: string | null;
  configured: boolean;
  resume: string | null;
  history: Activity[];
};
