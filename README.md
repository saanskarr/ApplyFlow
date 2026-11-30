# ApplyFlow

ApplyFlow is a private workspace for job outreach. Draft a cold introduction or follow up on an application, see exactly what the recipient will receive, and send it through your own Gmail account with your résumé attached.

**[Open the live app ↗](https://applyflow-sanskar.vercel.app)** · [Screenshots](#screenshots) · [Run locally](#run-locally) · [Deployment](#deploy-to-vercel) · [Tests](#tests)

![ApplyFlow composer with a Python backend role on the left and the personalized email preview on the right](docs/screenshots/compose.png)

## Try it

1. Choose **Continue with Google** to open your own workspace. You can explore the composer and edit templates as soon as you sign in.
2. Choose **Cold Outreach** for a first introduction or **Application Follow-up** if you have already applied. Enter a recipient and role. For a broader introduction, keep **General opportunities** or enter several roles. A name, company, date or personal note can personalize the message further.
3. In **Settings**, upload your PDF and choose **Connect Gmail** when you’re ready to send. The sign-in and Gmail permissions are separate. Each account has its own résumé, saved templates and activity.
4. Choose **Review email** to check the sender, recipient, subject, body and attachment. **Back to draft** lets you revise it. **Confirm and send** submits that message to Gmail.

## Screenshots

These captures use a sample account, fictional recipient and test PDF. Select either image to see it at full size.

| Edit a reusable template | Review a single email |
| --- | --- |
| [![Application Follow-up editor showing subject and body placeholders](docs/screenshots/templates.png)](docs/screenshots/templates.png) | [![Final confirmation showing the sender, recipient, message and PDF filename](docs/screenshots/review.png)](docs/screenshots/review.png) |
| Save a default subject and body for each email type. Choose **Edit draft** in the composer for a one-off change. | Check the rendered text and attachment together before sending. The review expires after ten minutes. |

## How it works

- **Personalization.** Placeholders such as `{{role}}`, `{{companyPhrase}}` and `{{customNote}}` update the live preview as you type. The original owner’s templates select from reviewed résumé details for data analysis, data science, ML, AI, Python backend and Python full-stack roles. Other accounts start with neutral copy they can edit. Uploading a PDF changes the attachment. [Owner profile](src/lib/owner-profile.ts) · [Template rendering](src/lib/templates.ts)
- **Private workspaces.** Next.js route handlers resolve each request against a server-side session. Google OAuth uses one-time state and PKCE. Gmail tokens are encrypted server-side with AES-256-GCM. Résumé downloads require an authenticated session. [OAuth](src/lib/gmail.ts) · [Session and file storage](src/lib/store.ts)
- **Delivery history.** A database transaction reserves a send before ApplyFlow calls Gmail. The duplicate guard covers the same recipient, role and email type for 24 hours. **Activity** shows the latest 200 attempts and Gmail’s message ID when available. If a request ends with **Unconfirmed**, check Gmail Sent before trying again. [Send logic](src/lib/send.ts)

## Run locally

Use Node.js **24.14 or later in the 24.x line** and npm. Local workspaces use Node’s built-in SQLite driver.

```sh
git clone https://github.com/saanskarr/ApplyFlow.git
cd ApplyFlow
npm ci
cp -n .env.example .env.local
openssl rand -hex 32
```

1. In Google Cloud, enable the **Gmail API**. Under **Google Auth Platform**, configure Branding, Audience and Data Access. ApplyFlow requests `openid` and `userinfo.email` for sign-in, and `gmail.send` when you connect Gmail. For an external app in Testing, add the Google account you’ll use for sending under **Audience → Test users**. [Enable Gmail API](https://console.cloud.google.com/apis/library/gmail.googleapis.com) · [Google consent setup](https://developers.google.com/workspace/guides/configure-oauth-consent)
2. Create a **Web application** OAuth client. Add `http://localhost:3000/api/auth/callback` under **Authorized redirect URIs**. The value must match exactly. [Google web server OAuth guide](https://developers.google.com/identity/protocols/oauth2/web-server)
3. Fill in the server-side values in `.env.local`. Use the hex key from the command above for `TOKEN_KEY`. [Environment example](.env.example)

| Variable | Purpose |
| --- | --- |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Credentials from the Google web client |
| `OWNER_EMAIL` | Google account that receives the original owner's reviewed profile and templates |
| `TOKEN_KEY` | Stable, private 64-character hex key for Gmail token encryption |

Start the app with `npm run dev` and open [localhost:3000](http://localhost:3000). The local server expects this hostname and port. Sign in and upload your PDF under **Settings**. Local data is stored in `.data/`.

## Deploy to Vercel

1. Import the repository with the **Next.js** preset and select Node.js **24.x**. Choose a stable production domain.
2. Connect a Turso database to the production environment. Confirm that `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` are available to the app. ApplyFlow creates its tables on first use. [Turso integration](https://vercel.com/marketplace/tursocloud/database)
3. Set the four variables from the table above in Vercel. Generate a separate production `TOKEN_KEY`. Set `APP_ORIGIN` to the exact HTTPS origin, with no trailing slash.
4. Add `<APP_ORIGIN>/api/auth/callback` to the Google client’s **Authorized redirect URIs** and deploy. Redeploy after changing environment variables. Each hosted workspace starts with its own storage and accepts a PDF up to 4 MiB.

When Google’s external audience is in **Testing**, basic identity sign-in can work for visitors while Gmail sending is limited to listed test users. Gmail grants in this mode generally expire after seven days. For public sending, review Google’s production and verification requirements. [Google audience rules](https://support.google.com/cloud/answer/15549945)

## Tests

```sh
npm run lint
npm run typecheck
npm test
npm run build
npm run test:ui
```

The unit and API suites exercise template rendering, PDF attachment bytes, workspace isolation, OAuth and duplicate sends. The Playwright suite drives the built app through desktop and mobile flows, checks accessibility and confirms one mocked Gmail send. It needs port 3000 available. It uses installed Chrome on macOS, a browser specified by `CHROME_PATH`, or Chromium installed with `npx playwright install chromium`. [Test suites](tests/)

**To verify real delivery**, connect your Gmail account and use **Settings → Preview private PDF**. Address a draft to yourself, review it, and choose **Confirm and send** once. Match the entry in **Activity** with Gmail Sent, then open the PDF in the receiving inbox. A Gmail message ID confirms that Gmail accepted the send. Opening the received attachment verifies delivery and the document itself.

<details>
<summary><strong>Troubleshooting and recovery</strong></summary>

- **Google reports `redirect_uri_mismatch`.** Check the web client named by `GOOGLE_CLIENT_ID`. Add the full callback path under **Authorized redirect URIs**. For the current live deployment it is `https://applyflow-sanskar.vercel.app/api/auth/callback`.
- **Sign-in succeeds but Gmail connection is denied.** Check that the Gmail API is enabled, that the sending account is eligible under the Google project's audience, and that it granted the send permission. Use **Settings → Connect Gmail** to renew an expired or revoked grant.
- **A send is blocked.** Allow ten seconds between attempts. Each workspace allows up to 20 attempts per rolling 24 hours. A successful or uncertain send also activates the duplicate guard. ApplyFlow leaves retries to the sender.
- **Back up a local workspace.** Stop the app and securely copy `.data/`, `.env.local` and any local `private-resume/` directory together. Keep the encryption key private and stable. Rotating it requires reconnecting Gmail.

</details>
