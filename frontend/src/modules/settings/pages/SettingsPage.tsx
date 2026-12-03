import { ArrowUpRight, Check, Mail, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { Avatar, Modal } from "../../../shared/components/WorkspacePrimitives";
export function SettingsPage({
  name,
  email,
  isDemo,
  configured,
  notify,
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
              {isDemo ? "Demo user" : "Supabase user"}
            </span>
          </div>
          <div className="settings-row">
            <div>
              <strong>Authentication</strong>
              <p>
                {configured
                  ? "Connected to Calpulli Supabase Auth"
                  : "Public Supabase environment settings required"}
              </p>
            </div>
            <ShieldCheck size={19} />
          </div>
          <small>
            Supabase sign-in identifies users. Access to production records
            needs server-side staff authorization.
          </small>
        </div>
      </section>
      <section className="settings-section">
        <div>
          <h2>Email channel</h2>
          <p>How your conversations are delivered.</p>
        </div>
        <div className="card settings-card">
          <div className="settings-row">
            <div>
              <strong>
                <Mail size={15} />
                Email workspace
              </strong>
              <p>Sample mode · No messages sent or synchronized</p>
            </div>
            <span className="badge reviewing">Preview</span>
          </div>
          <p>
            The backend supports draft editing, approvals, and mock delivery.
            Live Gmail and incoming email sync are not connected to this
            frontend.
          </p>
          <button
            className="button"
            onClick={() =>
              notify(
                "Live email requires backend authorization, provider setup, and a separate activation review.",
              )
            }
          >
            View connection requirements
            <ArrowUpRight size={14} />
          </button>
        </div>
      </section>
      <section className="settings-section">
        <div>
          <h2>Sample workspace</h2>
          <p>A safe place to explore the interface.</p>
        </div>
        <div className="card settings-card">
          <p>
            Fictional clients, drafts, notes, and request changes are stored in
            this browser. Nothing here changes the Calpulli database.
          </p>
          <button className="button" onClick={() => setReset(true)}>
            Reset sample workspace
          </button>
        </div>
      </section>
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
