import type { Kind, Template, Profile } from './templates.ts';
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
export const ownerProfile: Profile = {
  name: 'Sanskar Gupta',
  github: 'https://github.com/Sanskar1314',
  linkedin: 'https://linkedin.com/in/sanskar-gupta',
  interests:
    'My interests include data analysis and data science, machine learning and AI engineering, and Python backend or full-stack development.',
  general: experience.analyst + ' ' + experience.fullstack,
  followup:
    'My background includes a data analyst internship at Wheeltrix and building a Python recommendation service.',
  profiles: profiles.map((p) => ({ ...p, match: p.match.source })),
};
