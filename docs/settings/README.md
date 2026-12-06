# Workspace settings

Settings separates your account from the shared Gmail sender. Live accounts show authenticated workspace information. The sample workspace and reset action appear only in demo mode.

## Connect the Gmail sender

1. Sign in with an approved staff account and open **Settings**.
2. Find the **Gmail** connection section and review the configured sender.
3. If setup is incomplete, have the deployment administrator complete the missing server configuration using [the Gmail setup guide](../email/gmail-oauth.md).
4. Choose **Connect Gmail** and continue through Google consent in the same browser.
5. Authorize the configured sender account. The current production sender is `vendors@aztecadancers.com`.
6. Return to Settings after consent. The page refreshes the saved connection status. Use the refresh action to check again after a configuration change.

Gmail management requires membership in both the staff and Gmail administrator allowlists. Other staff see an administrator-access message. The demo does not read connection status or initiate Google consent.

The connection button sends the current staff session token to the same-origin backend. The backend sets an HttpOnly browser-binding cookie. The browser navigates to Google's authorization page, and the callback verifies its cookie, single-use state, PKCE, and the configured mailbox before storing an encrypted refresh token. No credential or encryption-key entry is added to Settings.

A connected status confirms that a connection is stored. It does not prove the token remains valid or that mail reaches a destination inbox. Test delivery follows [the production email procedure](../email/production-testing.md). Connecting Gmail does not enable bulk delivery or turn off server test mode.

Connection failures return to Settings with a retry path. A query-string success notice alone is not proof of connection; the page reads the protected status API. Google and server secrets are never returned to the browser.
