import { Mail, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { ApiError } from "../../../shared/api/apiClient";
import { Skeleton } from "../../../shared/components/Skeleton";
import { connectGmail, fetchGmailStatus } from "../api/gmailApi";
import type { GmailStatus } from "../api/gmailApi";

type ConnectionState =
  | { kind: "loading" }
  | { kind: "ready"; data: GmailStatus }
  | { kind: "denied" }
  | { kind: "expired" }
  | { kind: "error" };

const setupLabels: Record<string, string> = {
  GOOGLE_CLIENT_ID: "Google OAuth client ID",
  GOOGLE_CLIENT_SECRET: "Google OAuth client secret",
  GOOGLE_REDIRECT_URI: "Google callback URL",
  GMAIL_TOKEN_ENCRYPTION_KEY: "Mailbox encryption key",
  GMAIL_SENDER_EMAIL: "Sender mailbox",
};

export function GmailSettings({ isDemo }: { isDemo: boolean }) {
  const [state, setState] = useState<ConnectionState>({ kind: "loading" });
  const [revision, setRevision] = useState(0);
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState("");
  const [callback] = useState(() =>
    new URLSearchParams(location.search).get("gmail"),
  );

  useEffect(() => {
    if (isDemo) return;
    const controller = new AbortController();
    setState({ kind: "loading" });
    fetchGmailStatus(controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setState({ kind: "ready", data });
      },
      (error: unknown) => {
        if (!controller.signal.aborted)
          setState({
            kind:
              error instanceof ApiError && error.status === 403
                ? "denied"
                : error instanceof ApiError && error.status === 401
                  ? "expired"
                  : "error",
          });
      },
    );
    return () => controller.abort();
  }, [isDemo, revision]);

  async function startConnection() {
    if (connecting || state.kind !== "ready" || !state.data.can_connect) return;
    setConnecting(true);
    setConnectError("");
    try {
      const destination = await connectGmail();
      location.assign(destination);
    } catch {
      setConnectError(
        "Gmail connection could not start. Try again or ask your administrator to check the connection setup.",
      );
      setConnecting(false);
    }
  }

  const ready = state.kind === "ready" ? state.data : null;
  return (
    <section
      className="settings-section"
      aria-labelledby="gmail-settings-title"
    >
      <div>
        <h2 id="gmail-settings-title">Gmail connection</h2>
        <p>Connect the mailbox used to send workspace emails.</p>
      </div>
      <div
        className="card settings-card gmail-settings"
        aria-busy={!isDemo && state.kind === "loading"}
      >
        {isDemo ? (
          <>
            <div className="settings-row gmail-heading">
              <strong>
                <Mail size={16} /> Gmail
              </strong>
              <span className="pill">Demo only</span>
            </div>
            <p>
              Gmail connections are available in your staff workspace. This demo
              does not connect a mailbox or send email.
            </p>
          </>
        ) : state.kind === "loading" ? (
          <>
            <span role="status" className="sr-only">
              Checking Gmail connection…
            </span>
            <Skeleton className="gmail-skeleton-title" />
            <Skeleton className="gmail-skeleton-line" />
            <Skeleton className="gmail-skeleton-line" />
            <Skeleton className="gmail-skeleton-button" />
          </>
        ) : state.kind === "denied" ? (
          <>
            <h3>Administrator access required</h3>
            <p>
              Your staff account can use workspace emails, but only a Gmail
              administrator can connect or manage the sender mailbox.
            </p>
          </>
        ) : state.kind === "expired" ? (
          <>
            <p role="alert">
              Your session has expired. Sign in again to manage Gmail.
            </p>
            <a className="button" href="/login">
              Sign in again
            </a>
          </>
        ) : state.kind === "error" ? (
          <>
            <p role="alert">
              Unable to check the Gmail connection. Your session or the email
              service may be unavailable.
            </p>
            <button
              className="button"
              onClick={() => setRevision((value) => value + 1)}
            >
              <RefreshCw size={14} /> Try again
            </button>
          </>
        ) : (
          ready && (
            <>
              <div className="settings-row gmail-heading">
                <div>
                  <strong>
                    <Mail size={16} /> {ready.mailbox || "Gmail sender"}
                  </strong>
                  <p>
                    {ready.connected
                      ? "A mailbox connection is saved."
                      : ready.can_connect
                        ? "Ready to connect your sender mailbox."
                        : "An administrator needs to finish server setup."}
                  </p>
                </div>
                <span className="pill">
                  {ready.connected
                    ? "Connected"
                    : ready.can_connect
                      ? "Not connected"
                      : "Setup needed"}
                </span>
              </div>
              {callback === "failed" && (
                <p role="alert">
                  Gmail was not connected. Try again and choose the configured
                  sender mailbox.
                </p>
              )}
              {callback === "connected" && ready.connected && (
                <p role="status">
                  Gmail connection saved. You can now review email delivery
                  below.
                </p>
              )}
              {!ready.can_connect && (
                <div className="gmail-setup-note">
                  <p>
                    Ask your administrator to configure these server settings,
                    then refresh this status:
                  </p>
                  <ul>
                    {ready.missing_settings.map((setting) => (
                      <li key={setting}>
                        {setupLabels[setting] || "Additional email setup"}
                      </li>
                    ))}
                  </ul>
                  <p>
                    Credentials stay on the server. Do not enter your Gmail
                    password here.
                  </p>
                </div>
              )}
              {ready.can_connect && (
                <p>
                  Choose <strong>{ready.mailbox}</strong> on Google's consent
                  screen. Connecting grants permission to send email; it does
                  not send a message.
                </p>
              )}
              <div className="gmail-actions">
                <button
                  className="button primary"
                  disabled={!ready.can_connect || connecting}
                  onClick={() => void startConnection()}
                >
                  <Mail size={14} />{" "}
                  {connecting
                    ? "Opening Google…"
                    : ready.connected
                      ? "Reconnect Gmail"
                      : "Connect Gmail"}
                </button>
                <button
                  className="button"
                  disabled={connecting}
                  onClick={() => {
                    setConnectError("");
                    setRevision((value) => value + 1);
                  }}
                >
                  <RefreshCw size={14} /> Refresh status
                </button>
              </div>
              {connectError && <p role="alert">{connectError}</p>}
              <div className="gmail-delivery-info">
                <h3>Email delivery</h3>
                <p>
                  {ready.email_provider === "mock"
                    ? "Workspace delivery is simulated. No real messages are sent through the outreach editor."
                    : ready.email_provider === "gmail"
                      ? ready.test_mode
                        ? "Gmail test mode is on. Ordinary emails redirect to the configured test inbox and vendor batches stay blocked."
                        : "Live Gmail delivery is enabled. Approved messages can reach real recipients."
                      : "Workspace delivery uses Microsoft. This Gmail connection does not change that provider."}
                </p>
                {ready.email_provider === "gmail" && (
                  <p>
                    {ready.custom_test_recipients
                      ? "Explicit tests can use a recipient you choose."
                      : ready.test_mode
                        ? "Explicit tests use the configured test inbox."
                        : "Explicit tests can use a recipient you choose."}
                  </p>
                )}
                <p>
                  A saved connection does not verify inbox delivery. Send a
                  reviewed test from Vendor Outreach to check it. Incoming Gmail
                  synchronization is not available.
                </p>
              </div>
            </>
          )
        )}
      </div>
    </section>
  );
}
