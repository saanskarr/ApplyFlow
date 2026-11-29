# ApplyFlow

A local, single-user job outreach workspace for Sanskar Gupta. Compose a cold introduction or an application follow-up, review the final message and attached PDF, then explicitly confirm one Gmail send.

## Run locally

Use Node.js **24.14 or later in the 24.x line**, with npm. ApplyFlow uses Node's built-in SQLite driver. Run these commands from the repository root.

```sh
npm ci
cp -n .env.example .env.local
npm run dev
```

Open [the workspace](http://localhost:3000). Compose and Templates work before connecting Gmail. On a fresh clone, add your PDF at `private-resume/Sanskar_Resume.pdf` (create the directory first), or connect Gmail and upload a PDF under Settings. The original local workspace already includes the primary résumé in that private directory. Port 3000 must be available.

To serve the production build locally, stop the dev server, then run `npm run build` and `npm start`. Use the exact hostname `localhost` for the UI and callback.

## Connect your Google account

1. Select or create a project in Google Cloud and enable the Gmail API. [Gmail API in Google Cloud](https://console.cloud.google.com/apis/library/gmail.googleapis.com)
2. In Google Auth Platform, configure Branding and Audience. For a personal Gmail account, select **External**, keep the app in **Testing**, and add your own Gmail address as a test user. Configure Data Access for `https://www.googleapis.com/auth/gmail.send` and `https://www.googleapis.com/auth/userinfo.email`. [Google OAuth configuration](https://developers.google.com/identity/protocols/oauth2/web-server)
3. Create an OAuth client with application type **Web application**. Set the authorized JavaScript origin to `http://localhost:3000` and the authorized redirect URI to `http://localhost:3000/api/auth/callback`. Copy the client ID and client secret into the local environment file.
4. Set all four values below in `.env.local`. Generate a random 64-character hex key with `openssl rand -hex 32` and paste it into `TOKEN_KEY`. Keep the file on this device and restrict its permissions with `chmod 600 .env.local`.
5. Restart ApplyFlow. In **Settings → Connect Gmail**, choose the exact account in `OWNER_EMAIL` and grant sending permission. Settings should show that account when Google returns you to ApplyFlow.

| Variable | Value |
| --- | --- |
| `GOOGLE_CLIENT_ID` | Web application's OAuth client ID |
| `GOOGLE_CLIENT_SECRET` | Matching client secret |
| `OWNER_EMAIL` | Primary, verified address of the one Google account allowed to send |
| `TOKEN_KEY` | Stable, privately stored 32-byte encryption key encoded as hex |

With an external app in Testing, Google generally expires refresh tokens after seven days when Gmail sending permission is requested. Reconnect in Settings when authorization expires. A Workspace administrator can also restrict consent. [Google refresh-token expiration rules](https://developers.google.com/identity/protocols/oauth2#expiration)

## Compose and manage templates

- Choose **Cold Outreach** or **Application Follow-up**. Both require one recipient and a role or outreach focus. Cold Outreach starts with **General opportunities**, covering data analysis, data science, ML, AI, Python backend and Python full-stack work. For a targeted introduction, replace that value with one title, several interests, or your own text. Follow-ups refer to the specific role you applied for. Add a name, company and note as needed. Follow-ups also accept an application date and require your confirmation that you applied. Each follow-up starts a new email.
- The subject and body update as you type. **Edit draft** changes the subject/body template for the current message only. **Use saved template** clears that override. In **Templates**, edit and save each default independently. To reset, choose **Restore default text**, then **Save template**.
- Supported placeholders are `{{greeting}}`, `{{role}}`, `{{companyPhrase}}`, `{{applicationDatePhrase}}`, `{{relevantHighlights}}`, `{{followupHighlights}}`, `{{customNote}}`, `{{senderName}}`, `{{github}}` `{{linkedin}}`, `{{outreachSubject}}` and `{{outreachInterest}}`. Unknown and unfinished tokens block sending.
- The role selects a short paragraph from reviewed résumé facts. Data roles draw on Wheeltrix. AI roles draw on SigmaLearn AI and MovieMind. Frontend copy uses the primary résumé’s Next.js and React implementation. Backend copy includes the alternate résumé’s separate social media backend. Replacing the PDF changes the attachment. To change professional facts, update the reviewed text in `src/lib/templates.ts` or edit the draft before sending.
- **Review email** displays the exact sender, recipient, subject, body and PDF filename. **Confirm and send** performs the send. Closing the dialog keeps the draft. The server verifies that the content and PDF still match the review.

## Verify real OAuth and delivery

1. Connect your own account and open **Settings → Preview private PDF**. Check the actual document you intend to send.
2. Address a cold outreach draft to an inbox you control. Use a recognizable role and note. Open the review, cancel it, and verify that Gmail Sent has no new message.
3. Review it again, check the full text and attachment, then select **Confirm and send** once. In **Activity**, check the recipient, role, timestamp, **Sent** status and Gmail message ID. Compare the subject and body in Gmail Sent. Open the receiving inbox and verify that the PDF opens. Gmail's acknowledgement and arrival in the recipient's inbox are separate checks. [Gmail sending guide](https://developers.google.com/workspace/gmail/api/guides/sending)
4. Try the same template, recipient and role again within 24 hours to see the duplicate guard. To check refresh with real Google, keep the session signed in until the access token expires, then manually review and confirm another email to yourself with a different role. The server refreshes authorization when necessary.
5. Disconnect in Settings. The private PDF preview and history require a connected session again. If Google was unreachable during disconnect, remove ApplyFlow in your Google Account’s third-party connections to finish revocation.

## Tests and build

```sh
npm ci
npm run lint
npm run typecheck
npm test
npm run build
npm run test:ui
```

The unit and API tests use temporary SQLite storage, a synthetic PDF and mock Google endpoints. They cover rendering, validation, MIME bytes, token encryption, OAuth state and permissions, refresh/revocation, private PDF access, confirmation, concurrent sends, replay, throttling, duplicate blocks and ambiguous results.

The browser test runs the built Next.js application in an isolated workspace on localhost port 3000. Stop any running app first. It checks editing and resetting templates, draft recovery through mock consent, a mobile layout, automated accessibility checks on the composer and confirmation dialog, cancelling the confirmation, and one confirmed mock delivery in Activity. It uses installed Google Chrome on macOS, accepts a Chromium executable via `CHROME_PATH`, or uses Playwright's Chromium after `npx playwright install chromium`. All Google endpoints are mocked in both suites. Production code has no mock-delivery switch.

## Storage, security and recovery

- The supported environment is a trusted, single-user computer with a local disk. The start scripts bind to loopback, and the API checks the host and origin. Keep the app off public hosts, tunnels and reverse proxies. Anyone with access to your OS account is within the trust boundary.
- OAuth uses a single-use, session-bound state value and PKCE. Google access and refresh tokens are encrypted on the server with AES-256-GCM. The browser receives an opaque HttpOnly, SameSite=Lax session cookie for seven days. The local HTTP setup uses a host-only cookie. During a Google redirect the current draft can temporarily occupy tab-scoped session storage so the user can resume composing.
- SQLite in `.data/` stores owner-scoped templates, sending metadata, uploaded PDF bytes and encrypted session tokens. The default PDF lives in `private-resume/`. The PDF preview requires a connected owner session and sends a no-store response. PDFs, local databases and environment files are Git-ignored. Template content, PDFs and activity metadata rely on the device's filesystem protection. Use disk encryption for protection at rest.
- Every review expires after ten minutes and is bound to the session, draft and PDF. A SQLite transaction reserves each send before the Gmail request. Reconfirming a completed review returns its existing acknowledgement. The same recipient, role and email type are blocked for 24 hours after a successful or ambiguous attempt. There is a 10-second interval and a rolling limit of 20 attempts per owner in 24 hours.
- **Sent** means Gmail returned a message ID. **Failed** means sending was rejected or failed before submission. **Unconfirmed** covers network loss, missing acknowledgements and interrupted pending attempts older than one minute. Refresh Activity to see the latest state. Check Gmail Sent before manually trying again. A process crash between Gmail accepting the email and the local database update can leave the outcome unconfirmed. ApplyFlow never retries a send automatically.
- Activity shows the latest 200 attempts. It keeps the recipient, role, company, type, time, status and Gmail ID. It does not retain sent subjects or bodies. There is no inbox-reading permission, reply tracking or automated follow-up.
- For a local backup, stop the app and securely copy `.data/`, `private-resume/`, and `.env.local` together. Changing the encryption key requires reconnecting Gmail. A redirect mismatch usually means the callback URI differs from the exact value above. A permission error can indicate missing API enablement, an unlisted test user, incomplete consent or revoked access.

## Source map

| Files | Purpose |
| --- | --- |
| `src/app/page.tsx`, `layout.tsx`, `globals.css`, `icon.svg` | Compose, Templates, Activity, Settings and responsive shell |
| `src/components/Editor.tsx`, `Preview.tsx`, `Review.tsx` | Template editing, live preview and accessible confirmation |
| `src/app/api/[...action]/route.ts`, `src/lib/api.ts` | Next.js route handlers, request boundaries and private resources |
| `src/lib/templates.ts` | Reviewed facts, role matching, rendering and validation |
| `src/lib/store.ts`, `gmail.ts`, `send.ts` | SQLite persistence, OAuth, MIME, review tickets and sending |
| `tests/logic.test.mjs`, `api.test.mjs`, `google.mock.mjs`, `browser.mjs` | Automated logic, API and browser coverage |
| `package.json`, `package-lock.json`, `tsconfig.json`, `next-env.d.ts`, `next.config.mjs`, `eslint.config.mjs` | Dependencies, scripts, compilation and framework configuration |
| `.env.example`, `.gitignore`, `README.md` | Local setup and repository boundaries |
