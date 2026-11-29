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
export const defaults: Record<Kind, Template> = {
  cold: {
    subject: '{{outreachSubject}}{{companyPhrase}}',
    body: `{{greeting}}

I'm Sanskar Gupta, a B.Tech Computer Science (Data Science) student at ABES Engineering College, graduating in 2027. {{outreachInterest}}

{{relevantHighlights}}

{{customNote}}

I've attached my résumé. Would you be open to a brief conversation about where I could contribute? If another team would be a closer fit, I'd appreciate a suggestion on whom to contact.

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
const experience = {
  analyst:
    'At Wheeltrix, I cleaned over 2,500 customer and sales records with Pandas and NumPy, then built charts to show how sales varied by region and product.',
  science:
    'During my data analyst internship at Wheeltrix, I worked with two relational datasets, resolving missing values and duplicates before analyzing regional sales patterns.',
  ml: 'For MovieMind, I built a content-based recommender that uses TF-IDF and cosine similarity to rank films from a catalog of more than 45,000 titles.',
  ai: 'For SigmaLearn AI, I built a teaching assistant that retrieves relevant course material and uses Gemini to answer questions with video and timestamp references.',
  backend:
    'For a social media backend, I built Python APIs with FastAPI, stored application data in PostgreSQL, and implemented JWT-based login.',
  fullstack:
    'For MovieMind, I connected a Python FastAPI recommendation service to a Streamlit interface where users can search for a film and explore similar titles.',
  frontend:
    'For SigmaLearn AI, I built a Next.js and React interface that lets learners find answers grounded in course videos.',
};
const profiles = [
  {
    match:
      /\b(data analy\w*|analyst|analytics|business intelligence|sql|bi)\b/i,
    evidence: experience.analyst,
    second:
      'I summarized the findings in a dashboard for the final internship report.',
    short:
      'At Wheeltrix, I used Pandas and NumPy to clean over 2,500 records and visualized regional sales performance.',
  },
  {
    match: /\bdata scien\w*\b/i,
    evidence: experience.science,
    second: experience.ml,
    short:
      'My experience includes exploratory data analysis at Wheeltrix and building a content-based film recommender.',
  },
  {
    match: /\b(ml|machine[ -]learning|deep learning)\b/i,
    evidence: experience.ml,
    second:
      'I exposed the recommendations through a FastAPI endpoint and added fuzzy matching for film titles.',
    short:
      'For MovieMind, I applied TF-IDF and cosine similarity to metadata for over 45,000 films.',
  },
  {
    match: /\b(ai|artificial intelligence|rag|nlp|llms?)\b/i,
    evidence: experience.ai,
    second:
      'I indexed 1,727 chunks of course material in Pinecone to support that retrieval.',
    short:
      'I built a retrieval-augmented teaching assistant that grounds its answers in course material.',
  },
  {
    match: /\b(back[ -]?end|fastapi|apis?)\b/i,
    evidence: experience.backend,
    second: 'I also implemented a feature that lets users like posts.',
    short:
      'My Python backend projects use FastAPI, PostgreSQL and JWT authentication.',
  },
  {
    match: /\bfull[ -]?stack\b/i,
    evidence: experience.fullstack,
    second:
      'I added fuzzy title matching and integrated TMDB posters into the results.',
    short:
      'I built MovieMind from its Python recommendation API through to its Streamlit interface.',
  },
  {
    match: /\b(front[ -]?end|react|next\.?js|web design)\b/i,
    evidence: experience.frontend,
    second:
      'The interface presents video and timestamp references alongside the generated answer.',
    short:
      'My frontend work includes building the Next.js and React interface for a course teaching assistant.',
  },
];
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
): Template {
  const role = fields.role.trim();
  const broad = !role || role.toLowerCase() === generalOutreach.toLowerCase();
  const companyPhrase = fields.company.trim()
    ? ' at ' + fields.company.trim()
    : '';
  const matches = profiles
    .map((profile) => ({ profile, index: role.search(profile.match) }))
    .filter((item) => item.index >= 0)
    .sort((a, b) => a.index - b.index);
  const first = matches[0]?.profile;
  const second = matches[1]?.profile;
  const generalSubject = 'Exploring internship and early-career opportunities';
  const outreachInterest = broad
    ? "I'm exploring internships and early-career roles" +
      companyPhrase +
      '. My interests include data analysis and data science, machine learning and AI engineering, and Python backend or full-stack development.'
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
      : experience.analyst + ' ' + experience.fullstack,
    followupHighlights:
      first?.short ??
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
  templates: Record<Kind, Template>;
  account: string | null;
  configured: boolean;
  resume: string | null;
  history: Activity[];
};
