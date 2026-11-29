import { authorize, callback, disconnect, origin } from './gmail.ts';
import {
  configured,
  history,
  maxPdf,
  newSession,
  resume,
  saveResume,
  saveTemplate,
  session,
  templates,
} from './store.ts';
import {
  InputError,
  kindOf,
  object,
  string,
  validateDraft,
  validateText,
} from './templates.ts';
import { review, send } from './send.ts';

const cookieName = 'applyflow_session';
const securityHeaders = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};
const cookie = (id: string) =>
  cookieName + '=' + id + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800';
function json(
  data: unknown,
  status = 200,
  headers: Record<string, string> = {},
) {
  return Response.json(data, {
    status,
    headers: { ...securityHeaders, ...headers },
  });
}
async function bytes(req: Request, limit: number) {
  if (Number(req.headers.get('content-length')) > limit)
    throw new InputError('File or request too large.', 413);
  const reader = req.body?.getReader();
  if (!reader) throw new InputError('Missing request body.');
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > limit) {
        await reader.cancel();
        throw new InputError('File or request too large.', 413);
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}
async function payload(req: Request) {
  if (req.headers.get('content-type')?.split(';')[0] !== 'application/json')
    throw new InputError('Expected a JSON request.', 415);
  const raw = await bytes(req, 100000);
  try {
    return object(JSON.parse(raw.toString()));
  } catch {
    throw new InputError('Invalid JSON request.');
  }
}
function redirect(message: string, sessionCookie?: string) {
  return new Response(null, {
    status: 303,
    headers: {
      ...securityHeaders,
      Location: origin + '/?' + new URLSearchParams({ connection: message }),
      ...(sessionCookie ? { 'Set-Cookie': cookie(sessionCookie) } : {}),
    },
  });
}
export async function api(req: Request) {
  const url = new URL(req.url),
    action = url.pathname.slice('/api/'.length);
  try {
    if (
      url.origin !== origin ||
      req.headers.get('host') !== new URL(origin).host
    )
      throw new InputError('Open ApplyFlow at http://localhost:3000.', 403);
    const callbackRequest = req.method === 'GET' && action === 'auth/callback';
    if (
      !callbackRequest &&
      (req.headers.get('sec-fetch-site') === 'cross-site' ||
        (req.method !== 'GET' && req.headers.get('origin') !== origin))
    )
      throw new InputError('Request origin denied.', 403);
    const rawCookie = req.headers
      .get('cookie')
      ?.split(/;\s*/)
      .find((c) => c.startsWith(cookieName + '='))
      ?.slice(cookieName.length + 1);
    const s = session(rawCookie);
    if (callbackRequest) {
      if (!s) return redirect('Session expired. Connect again.');
      try {
        return redirect(
          'Gmail connected.',
          await callback(s, url.searchParams),
        );
      } catch (e) {
        return redirect(
          e instanceof InputError
            ? e.message
            : 'Google could not complete the connection. Try again.',
        );
      }
    }
    if (req.method === 'GET' && action === 'session') {
      if (req.headers.get('x-applyflow') !== 'workspace')
        throw new InputError('Open the workspace to start a session.', 403);
      const id = s ? null : newSession();
      return json(
        {
          account: s?.email || null,
          configured: configured(),
          templates: templates(),
          resume: resume()?.name || null,
          history: s?.email ? history() : [],
        },
        200,
        id ? { 'Set-Cookie': cookie(id) } : {},
      );
    }
    if (!s)
      throw new InputError(
        'Refresh the workspace to start a new session.',
        401,
      );
    if (req.method === 'POST' && action === 'auth/google')
      return json({ url: authorize(s) });
    if (req.method === 'POST' && action === 'templates') {
      const data = await payload(req);
      saveTemplate(kindOf(data.kind), validateText(data, true));
      return json({ ok: true });
    }
    if (!s.email || !s.tokens)
      throw new InputError(
        'Connect your Gmail account in Settings first.',
        401,
      );
    if (req.method === 'POST' && action === 'auth/logout') {
      const revoked = await disconnect(s);
      return json({ revoked }, 200, { 'Set-Cookie': cookie(newSession()) });
    }
    if (req.method === 'GET' && action === 'history')
      return json({ history: history() });
    if (req.method === 'GET' && action === 'resume') {
      const f = resume();
      if (!f) throw new InputError('No résumé attached.', 404);
      return new Response(new Uint8Array(f.bytes), {
        headers: {
          ...securityHeaders,
          'Content-Type': 'application/pdf',
          'Content-Disposition': 'inline; filename="' + f.name + '"',
          'Content-Security-Policy': "sandbox; default-src 'none'",
        },
      });
    }
    if (req.method === 'PUT' && action === 'resume') {
      if (req.headers.get('content-type') !== 'application/pdf')
        throw new InputError('Upload a PDF document.', 415);
      saveResume(
        req.headers.get('x-file-name') || 'Resume.pdf',
        await bytes(req, maxPdf),
      );
      return json({ name: resume()!.name });
    }
    if (req.method === 'POST' && (action === 'review' || action === 'send')) {
      const data = await payload(req),
        draft = validateDraft(data);
      if (action === 'review') return json(review(s, draft));
      if (data.confirmed !== true)
        throw new InputError('Confirm this email before sending.');
      return json({
        gmailId: await send(s, draft, string(data.reviewId, 'review', 64)),
      });
    }
    throw new InputError('Unknown request.', 404);
  } catch (e) {
    return e instanceof InputError
      ? json({ error: e.message }, e.status)
      : json(
          {
            error:
              'The local workspace could not complete the request. Check disk access and available space. If sending, check Activity and Gmail Sent.',
          },
          500,
        );
  }
}
