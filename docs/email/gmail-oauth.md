# Connect the vendor Gmail mailbox

The backend can connect one configured sender mailbox through Google OAuth, store its refresh token encrypted in PostgreSQL, and send a controlled test message. No vendor application submission automatically sends Gmail. Google Cloud settings, mailbox authorization, and live sending remain unconfigured by this work.

On December 3, 2026, authorized migrations `0012` and `0013` advanced the Calpulli Supabase project `siaxqqewpiowfrxfdpkl` from revision `0011` to `0013`. Read-back verified the contact and Gmail tables, RLS, no browser policies, and no privileges for `PUBLIC`, `anon`, or `authenticated`. The schema-drift check passed. This does not deploy the backend or connect a Google mailbox.

## Google Cloud setup

Enable Gmail API in your Workspace organization project. Choose an Internal audience if only your Workspace users should authorize it. Create a Web application OAuth client. Register these exact redirect URIs for the environments you use:

```text
http://localhost:8000/api/gmail/callback
https://www.calpullitonalehqueh.org/api/gmail/callback
```

The backend requests `https://www.googleapis.com/auth/gmail.send`, `openid`, and `email`. The extra identity scopes let the backend verify the authorizing account is the configured sender through Google's UserInfo endpoint. It does not request Gmail read, modify, or draft access. Sign in as `vendors@aztecadancers.com` during consent. A Workspace admin account can configure the project, but authorizing a different account is rejected.

Google requires exact redirect matching. Production uses HTTPS. `localhost` and `127.0.0.1` are different hosts, so use `localhost` consistently for this example. See Google's [web server OAuth flow](https://developers.google.com/identity/protocols/oauth2/web-server) and [OpenID Connect documentation](https://developers.google.com/identity/openid-connect/openid-connect).

## Backend configuration

Apply Alembic revision `0013` through the normal reviewed migration process. It creates private `gmail_connections` and `gmail_oauth_states` tables with RLS enabled and browser-role privileges revoked. This migration must run before connecting. Use a server database role that can access those tables.

Set these backend-only environment variables independently in local and production environments:

```dotenv
GOOGLE_CLIENT_ID=your-web-client-id
GOOGLE_CLIENT_SECRET=your-web-client-secret
GOOGLE_REDIRECT_URI=http://localhost:8000/api/gmail/callback
GMAIL_SENDER_EMAIL=vendors@aztecadancers.com
GMAIL_ADMIN_USER_IDS=["your-supabase-user-uuid"]
GMAIL_TOKEN_ENCRYPTION_KEY=your-fernet-key
EMAIL_TEST_MODE=true
EMAIL_TEST_RECIPIENT=your-controlled-test-inbox@example.org
```

For production, replace `GOOGLE_REDIRECT_URI` with the HTTPS URI above. Every Gmail administrator must also appear in `STAFF_USER_IDS` and authenticate through the existing Supabase Auth settings. The default empty Gmail administrator list denies access. This is a narrow allowlist for Gmail management; the application does not implement a general staff role system.

Generate a key from `backend/`:

```bash
uv run python -c 'from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())'
```

Save this key in your environment secret store, separately from the database. All instances in an environment need the same key. Losing or replacing it makes stored credentials unreadable; reconnect the mailbox after a deliberate key change. The `cryptography` dependency supplies authenticated Fernet encryption. Never put tokens, client secrets, or this key in frontend configuration, Git, screenshots, or support logs. The callback never returns tokens to the browser.

Keep `EMAIL_PROVIDER` unchanged while connecting or testing the vendor inbox. It controls existing presentation delivery globally. Setting it to `gmail` activates Gmail for those callers too. With an encryption key configured, that explicit activation uses the connected database credential and fails closed if unavailable or corrupt. Legacy deployments without the key can use `GOOGLE_REFRESH_TOKEN`, including the dedicated Gmail test endpoint. With the key configured, tests require the encrypted database credential and do not fall back to a legacy token.

For an existing deployment already using `EMAIL_PROVIDER=gmail` with an environment refresh token, adding `GMAIL_TOKEN_ENCRYPTION_KEY` immediately selects database credentials for that provider. Schedule the transition and complete the new connection before resuming delivery. Missing or unreadable database credentials never fall back silently to the old token.

## Connect from the same browser

`POST /api/gmail/connect` requires the administrator's Supabase access token. It returns an `authorization_url` and sets an HttpOnly, SameSite=Lax, ten-minute browser cookie. The callback requires that cookie and consumes a matching database state exactly once before exchanging the code. It also uses PKCE and rechecks administrator membership. Restart the connection after any failure or expired attempt.

For local setup, open `http://localhost:8000/docs` in a browser. In the console on that same origin, run this snippet, entering your current staff access token in the prompt. The token is sent only to the local backend. Never paste it into a URL or commit it.

```javascript
const gmailResponse = await fetch('/api/gmail/connect', {
  method: 'POST',
  headers: { Authorization: `Bearer ${prompt('Current staff access token')}` },
});
if (!gmailResponse.ok) throw new Error('Gmail connection could not start');
const gmailConnection = await gmailResponse.json();
location.assign(gmailConnection.authorization_url);
```

Use the production application origin for production setup. A future frontend Connect Gmail button should perform the same same-origin request and navigation. Copying a curl-generated authorization URL to another browser will fail because the browser binding cookie is missing. Do not put the Supabase token in a query parameter.

After consent, the callback redirects to a clean success or failure page. `GET /api/gmail/status` is administrator-only and reports whether a saved connection exists. OAuth errors are intentionally generic. Google/provider payloads, codes, state values, and tokens are not logged by application logging. Uvicorn access logging is disabled by the existing logger configuration. Configure any external proxy or hosting access logs to redact callback query strings as well.

## Send the first controlled test

Call `POST /api/gmail/test-send` with the same administrator bearer token and this JSON body:

```json
{
  "recipient": "your-controlled-test-inbox@example.org",
  "subject": "Vendor application confirmation test",
  "body_text": "This is a test vendor application confirmation.",
  "body_html": "<p>This is a test vendor application confirmation.</p>"
}
```

By default, the recipient must match `EMAIL_TEST_RECIPIENT`, and `EMAIL_TEST_MODE` must be true. Set `EMAIL_ALLOW_CUSTOM_TEST_RECIPIENTS=true` to allow an administrator to choose any single valid test address while keeping `EMAIL_TEST_MODE=true`. This opt-in applies only to explicit test endpoints; ordinary sends still redirect and vendor bulk jobs remain blocked. This endpoint uses the dedicated connected Gmail provider independently of `EMAIL_PROVIDER`. It sends a real message when invoked outside `APP_ENV=test`; do not invoke it until you intend that send. Tests inject a mock delivery provider. Test subjects receive a `[TEST]` prefix. Formatted tests accept the same restricted HTML as the outreach editor, with plain text derived from that HTML. A receipt reports `status=mock` for simulation or `status=test_sent` for provider acceptance, the recipient, and message and thread IDs. It is not proof of inbox delivery. Check that the message arrives from `vendors@aztecadancers.com` and appears in that mailbox's Sent folder.

Do not automatically retry an ambiguous sending failure. Gmail can accept a message before a connection error occurs. Inspect Sent before sending again. The existing backend `GmailProvider.send_email(OutgoingEmail(...))` builds MIME multipart plain text/HTML and sends through `users.messages.send` with `userId=me`. Vendor submission delivery, retry/idempotency policy, and production activation remain separate work after the controlled test succeeds.

For the production test sequence and the transition to approved batches, see [test production email](production-testing.md).
