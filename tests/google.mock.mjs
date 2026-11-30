export const ownerEmail = 'owner@example.test';
export const scope = 'https://www.googleapis.com/auth/gmail.send';
export const pdf = Buffer.from(
  '%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n',
);
export function configureFakeAccount() {
  Object.assign(process.env, {
    GOOGLE_CLIENT_ID: 'test-client',
    GOOGLE_CLIENT_SECRET: 'test-secret',
    OWNER_EMAIL: ownerEmail,
    TOKEN_KEY: 'ab'.repeat(32),
  });
}
export function googleMock() {
  const calls = [];
  const flags = {
    send: 'ok',
    refresh: 'ok',
    email: ownerEmail,
    scope,
    expired: false,
  };
  const fetch = async (input, options = {}) => {
    const url = String(input);
    calls.push({ url, options });
    if (url === 'https://oauth2.googleapis.com/token') {
      if (
        options.body.get('grant_type') === 'refresh_token' &&
        flags.refresh === 'revoked'
      )
        return Response.json({ error: 'invalid_grant' }, { status: 400 });
      return Response.json({
        scope: flags.scope,
        access_token: 'mock-access',
        refresh_token: 'mock-refresh',
        expires_in: flags.expired ? 1 : 3600,
      });
    }
    if (url === 'https://www.googleapis.com/oauth2/v2/userinfo')
      return Response.json({
        id: 'google-id-' + flags.email,
        email: flags.email,
        verified_email: true,
      });
    if (url === 'https://oauth2.googleapis.com/revoke')
      return new Response(null, { status: 200 });
    if (
      url === 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send'
    ) {
      if (flags.send === 'network')
        throw new Error('Simulated connection loss.');
      if (flags.send === 'missing-id') return Response.json({});
      if (flags.send === 'denied') return Response.json({}, { status: 403 });
      if (options.headers.Authorization !== 'Bearer mock-access')
        return Response.json({}, { status: 401 });
      return Response.json({ id: 'mock-message-001', threadId: 'mock-thread' });
    }
    throw new Error('Tests blocked an unexpected network request.');
  };
  return { calls, flags, fetch };
}
