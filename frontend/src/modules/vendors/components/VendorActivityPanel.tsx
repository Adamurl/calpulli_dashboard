import { CommentComposer } from "../../../shared/components/CommentComposer";
import type { VendorComment } from "../api/vendorApi";
import { useVendorComments } from "../hooks/useVendorComments";
export function VendorActivityPanel({
  submitted,
  created,
  accepted,
  comments,
  importedNotes,
  staffName,
  commentPath,
}: {
  submitted: Date | null;
  created: Date | null;
  accepted: Date | null;
  comments: VendorComment[];
  importedNotes: string[];
  staffName: string;
  commentPath: `/api/v1/${string}`;
}) {
  const { posted, draft, setDraft, posting, error, post } =
    useVendorComments(commentPath);
  const entries = [
    {
      id: "submitted",
      title: "Application received",
      at: submitted,
      kind: "created",
      body: null,
    },
    {
      id: "created",
      title: "Vendor record created",
      at: created,
      kind: "created",
      body: null,
    },
    {
      id: "accepted",
      title: "Acceptance email sent",
      at: accepted,
      kind: "email_sent",
      body: null,
    },
    ...[...comments, ...posted].map((comment) => ({
      id: comment.id,
      title: "Staff comment",
      at: new Date(comment.created_at),
      kind: "note_added",
      body: comment.body,
    })),
  ]
    .flatMap(({ at, ...entry }) => (at ? [{ ...entry, at }] : []))
    .sort((a, b) => b.at.getTime() - a.at.getTime());

  const dateLabel = (at: Date) =>
    at.toLocaleDateString([], {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
    });

  return (
    <div className="activity-pane vendor-activity">
      <section className="timeline-section">
        <h2>
          Activity{" "}
          <span className="muted">
            Only you and other staff can see comments
          </span>
        </h2>
        <CommentComposer
          staffName={staffName}
          value={draft}
          onChange={setDraft}
          onPost={(comment) => void post(comment)}
          saving={posting}
        />
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {entries.length || importedNotes.length ? (
          <div className="shopify-timeline">
            {entries.map(({ id, title, at, kind, body }, index) => (
              <div key={id}>
                {(index === 0 ||
                  dateLabel(at) !== dateLabel(entries[index - 1].at)) && (
                  <div className="timeline-day">{dateLabel(at)}</div>
                )}
                <article className={`shopify-activity activity-${kind}`}>
                  <span className="shopify-activity-dot" />
                  <div className="shopify-activity-copy">
                    <header>
                      <strong>{title}</strong>
                      <time dateTime={at.toISOString()}>
                        {at.toLocaleTimeString([], {
                          hour: "numeric",
                          minute: "2-digit",
                        })}
                      </time>
                    </header>
                    {body && <p>{body}</p>}
                  </div>
                </article>
              </div>
            ))}
            {importedNotes.length > 0 && (
              <>
                <div className="timeline-day">
                  Earlier notes · date unavailable
                </div>
                {importedNotes.map((note) => (
                  <article
                    className="shopify-activity activity-note_added"
                    key={note}
                  >
                    <span className="shopify-activity-dot" />
                    <div className="shopify-activity-copy">
                      <strong>Staff note</strong>
                      <p>{note}</p>
                    </div>
                  </article>
                ))}
              </>
            )}
          </div>
        ) : (
          <p className="empty-activity">No activity is recorded.</p>
        )}
      </section>
    </div>
  );
}
