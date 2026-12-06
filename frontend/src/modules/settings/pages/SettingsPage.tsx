import { Check, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { Avatar, Modal } from "../../../shared/components/WorkspacePrimitives";
import { GmailSettings } from "../components/GmailSettings";
import "../settings.css";
export function SettingsPage({
  name,
  email,
  isDemo,
  configured,
}: {
  name: string;
  email: string;
  isDemo: boolean;
  configured: boolean;
  notify: (s: string) => void;
}) {
  const [reset, setReset] = useState(false);
  return (
    <div className="list-page settings-page">
      <section className="settings-section">
        <div>
          <h2>Your account</h2>
          <p>Your identity and workspace access.</p>
        </div>
        <div className="card settings-card">
          <div className="profile-line">
            <Avatar name={name} />
            <div>
              <strong>{name}</strong>
              <p>{email}</p>
            </div>
            <span className="pill">
              {isDemo ? "Demo user" : "Staff account"}
            </span>
          </div>
          <div className="settings-row">
            <div>
              <strong>Authentication</strong>
              <p>
                {isDemo
                  ? "Sample account, no production access"
                  : configured
                    ? "Signed in to your staff workspace"
                    : "Sign-in configuration is unavailable"}
              </p>
            </div>
            <ShieldCheck size={19} />
          </div>
          <small>
            {isDemo
              ? "Demo changes stay in this browser and do not change production records."
              : "Your signed-in account has staff access. Contact an administrator to change access permissions."}
          </small>
        </div>
      </section>
      <GmailSettings isDemo={isDemo} />
      {isDemo && (
        <section className="settings-section">
          <div>
            <h2>Sample workspace</h2>
            <p>A safe place to explore the interface.</p>
          </div>
          <div className="card settings-card">
            <p>
              Fictional clients, drafts, notes, and request changes are stored
              in this browser. Nothing here changes the Calpulli database.
            </p>
            <button className="button" onClick={() => setReset(true)}>
              Reset sample workspace
            </button>
          </div>
        </section>
      )}
      {reset && (
        <Modal title="Reset sample workspace?" close={() => setReset(false)}>
          <div className="composer-body">
            <p>
              This removes the drafts, notes, and sample changes you made in
              this browser. Production data is unaffected.
            </p>
          </div>
          <div className="modal-footer">
            <button className="button" onClick={() => setReset(false)}>
              Keep my work
            </button>
            <button
              className="button primary"
              onClick={() => {
                localStorage.removeItem("calpulli-demo-v1");
                location.reload();
              }}
            >
              <Check size={14} />
              Reset sample data
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
