import { query, hosted } from './database.ts';
import { authorize, callback, disconnect, origin } from './gmail.ts';
import {
  baseline,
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
  cookieName +
  '=' +
  id +
  '; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800' +
  (hosted() ? '; Secure' : '');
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
      throw new InputError('Open the configured ApplyFlow address.', 403);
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
    const s = await session(rawCookie);
    if (callbackRequest) {
      if (!s) return redirect('Session expired. Connect again.');
      try {
        const result = await callback(s, url.searchParams);
        return redirect(result.message, result.cookie);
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
      if (!s?.email) return json({ identity: null, configured: configured() });
      return json({
        identity: s.email,
        account: s.tokens ? s.email : null,
        configured: configured(),
        ...baseline(s),
        templates: await templates(s),
        resume: (await resume(s.owner))?.name || null,
        history: await history(s.owner),
        maxPdf,
      });
    }
    if (req.method === 'POST' && action === 'auth/login') {
      if (!configured())
        throw new InputError(
          'Sign-in is not configured on this deployment.',
          503,
        );
      const id = await newSession();
      const temp = await session(id);
      return json({ url: await authorize(temp!, 'login') }, 200, {
        'Set-Cookie': cookie(id),
      });
    }
    if (!s?.email)
      throw new InputError('Sign in to access your workspace.', 401);
    if (req.method === 'POST' && action === 'auth/google')
      return json({ url: await authorize(s, 'gmail') });
    if (req.method === 'POST' && action === 'auth/signout') {
      await query('DELETE FROM sessions WHERE id=?', s.id);
      return json({ ok: true }, 200, {
        'Set-Cookie': cookie('').replace('Max-Age=604800', 'Max-Age=0'),
      });
    }
    if (req.method === 'POST' && action === 'auth/logout')
      return json({ revoked: await disconnect(s) });
    if (req.method === 'POST' && action === 'templates') {
      const data = await payload(req);
      await saveTemplate(s.owner, kindOf(data.kind), validateText(data, true));
      return json({ ok: true });
    }
    if (req.method === 'GET' && action === 'history')
      return json({ history: await history(s.owner) });
    if (req.method === 'GET' && action === 'resume') {
      const f = await resume(s.owner);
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
      await saveResume(
        s.owner,
        req.headers.get('x-file-name') || 'Resume.pdf',
        await bytes(req, maxPdf),
      );
      return json({ name: (await resume(s.owner))!.name });
    }
    if (req.method === 'POST' && (action === 'review' || action === 'send')) {
      if (!s.tokens)
        throw new InputError(
          'Connect your own Gmail account in Settings before sending.',
          401,
        );
      const data = await payload(req),
        draft = validateDraft(data);
      if (action === 'review') return json(await review(s, draft));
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
