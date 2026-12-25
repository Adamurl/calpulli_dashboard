import { useEffect, useState } from "react";
import { VendorEmailPreview } from "./VendorEmailPreview";
import { vendorDraftSchema } from "./VendorEmailBranding";
import { fetchVendorEvents } from "../api/vendorEvents";
import type { VendorEvent } from "../api/vendorEvents";
import { errorMessage } from "../../presentations/api/presentationApi";
import { CommentComposer } from "../../../shared/components/CommentComposer";
import type { VendorComment } from "../api/vendorApi";
import { useVendorComments } from "../hooks/useVendorComments";
import { supabase } from "../../auth/api/authClient";
import {
  ErrorPopup,
  Modal,
} from "../../../shared/components/WorkspacePrimitives";
const sentPreviewSchema = vendorDraftSchema.pick({
  body_html: true,
  signature: true,
  attachment_names: true,
});

function SentEmail({ details }: Pick<VendorEvent, "details">) {
  const preview = sentPreviewSchema.safeParse(details.preview);
  if (preview.success) {
    return (
      <VendorEmailPreview
        email={String(details.recipient ?? "")}
        draft={{ ...preview.data, subject: String(details.subject ?? "") }}
        showTitle={false}
      />
    );
  }
  if (typeof details.body_text === "string") {
    return (
      <div className="vendor-selection-preview">
        <p>
          <strong>To:</strong> {String(details.recipient ?? "")}
        </p>
        <p>
          <strong>Subject:</strong> {String(details.subject ?? "")}
        </p>
        <p style={{ whiteSpace: "pre-wrap" }}>{details.body_text}</p>
      </div>
    );
  }
  return (
    <p>
      This email was sent before its contents were saved. Check the sender’s
      Sent folder to view it.
    </p>
  );
}

export function VendorActivityPanel({
  vendorId,
  eventYear,
  eventVersion,
  submitted,
  created,
  accepted,
  comments,
  importedNotes,
  staffName,
  commentPath,
}: {
  vendorId: string;
  eventYear: number;
  eventVersion: string;
  submitted: Date | null;
  created: Date | null;
  accepted: Date | null;
  comments: VendorComment[];
  importedNotes: string[];
  staffName: string;
  commentPath: `/api/v1/${string}`;
}) {
  const { posted, draft, setDraft, posting, error, clearError, post } =
    useVendorComments(commentPath);
  const [events, setEvents] = useState<VendorEvent[]>([]);
  const [selectedEmail, setSelectedEmail] = useState<VendorEvent | null>(null);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [eventError, setEventError] = useState("");
  const [loadingEvents, setLoadingEvents] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [currentStaffId, setCurrentStaffId] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void supabase?.auth.getSession().then(({ data }) => {
      if (active) setCurrentStaffId(data.session?.user.id ?? null);
    });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    const onChanged = () => setRefresh((value) => value + 1);
    window.addEventListener("vendor-events-changed", onChanged);
    return () => window.removeEventListener("vendor-events-changed", onChanged);
  }, []);
  useEffect(() => {
    setOffset(0);
    setEvents([]);
    setTotal(0);
  }, [vendorId, eventYear, eventVersion, refresh]);
  useEffect(() => {
    const controller = new AbortController();
    setLoadingEvents(true);
    setEventError("");
    fetchVendorEvents(vendorId, eventYear, offset, controller.signal).then(
      (page) => {
        if (!controller.signal.aborted) {
          setEvents((current) =>
            offset === 0
              ? page.items
              : [
                  ...current,
                  ...page.items.filter(
                    (event) => !current.some((prior) => prior.id === event.id),
                  ),
                ],
          );
          setTotal(page.total);
          setLoadingEvents(false);
        }
      },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          setEventError(errorMessage(error));
          setLoadingEvents(false);
        }
      },
    );
    return () => controller.abort();
  }, [vendorId, eventYear, offset, eventVersion, refresh]);
  const titles: Record<string, string> = {
    application_received: "Application received",
    application_imported: "Application imported",
    stage_changed: "Application status changed",
    email_queued: "Vendor email queued",
    email_sent: "Vendor email sent",
    email_failed: "Vendor email failed",
    email_uncertain: "Vendor email delivery uncertain",
    outreach_queued: "Vendor email queued",
    outreach_sent: "Vendor email sent",
    outreach_failed: "Vendor email failed",
    outreach_uncertain: "Vendor email delivery uncertain",
    payment_changed: "Payment changed",
    payment_marked: "Payment marked",
    payment_cleared: "Payment cleared",
    booking_entitlement_changed: "Authorized spot count updated",
    booking_invitation_issued: "Private spot selection link created",
    booking_invitation_revoked: "Spot selection access revoked",
    spot_assignment_changed: "Spot assignment changed",
  };
  const entries = [
    ...events.map((event) => ({
      id: event.id,
      title:
        event.kind === "booking_entitlement_changed" &&
        typeof event.details.quantity === "number"
          ? typeof event.details.previous_quantity === "number"
            ? `Authorized spots changed from ${event.details.previous_quantity} to ${event.details.quantity}`
            : `Authorized ${event.details.quantity} ${event.details.quantity === 1 ? "spot" : "spots"} for selection`
          : event.kind === "stage_changed" && event.details.reset === true
            ? `Application ${String(event.details.after)}`
            : event.kind === "email_sent" &&
                event.details.purpose === "approval"
              ? "Approval email sent"
              : event.kind === "email_sent" &&
                  event.details.purpose === "spot_selection"
                ? "Spot selection email sent"
                : titles[event.kind] || event.kind.replaceAll("_", " "),
      at: new Date(event.occurred_at),
      kind: event.kind,
      body: [
        event.kind === "stage_changed" && event.details.reset !== true
          ? `${String(event.details.before ?? "unknown")} → ${String(event.details.after ?? "unknown")}`
          : event.kind.startsWith("payment_")
            ? `${event.details.before_cents == null ? "Unpaid" : `$${(Number(event.details.before_cents) / 100).toFixed(2)}`} → ${event.details.after_cents == null ? "Unpaid" : `$${(Number(event.details.after_cents) / 100).toFixed(2)}`}`
            : null,
        event.kind.startsWith("payment_")
          ? null
          : event.actor_kind === "staff"
            ? event.actor_id === currentStaffId
              ? staffName
              : "Staff"
            : event.actor_kind === "import"
              ? "Imported history"
              : "Delivery worker",
      ]
        .filter(Boolean)
        .join(" · "),
    })),
    {
      id: "submitted",
      title: "Application received · imported history",
      at: events.some((event) => event.kind === "application_received")
        ? null
        : submitted,
      kind: "created",
      body: null,
    },
    {
      id: "created",
      title: "Vendor record created · imported history",
      at: created,
      kind: "created",
      body: null,
    },
    {
      id: "accepted",
      title: "Acceptance email sent · imported history",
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
    .sort(
      (a, b) => b.at.getTime() - a.at.getTime() || b.id.localeCompare(a.id),
    );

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
        <ErrorPopup title="Vendor comment" message={error} close={clearError} />
        {loadingEvents && <p role="status">Loading process events…</p>}
        <ErrorPopup
          title="Could not load vendor activity"
          message={eventError}
          close={() => setEventError("")}
          retry={() => setRefresh((value) => value + 1)}
        />
        {events.length < total && (
          <button
            className="button"
            disabled={loadingEvents}
            onClick={() => setOffset(events.length)}
          >
            Load earlier process events
          </button>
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
                    {kind === "email_sent" && (
                      <button
                        type="button"
                        className="button vendor-activity-email"
                        onClick={() =>
                          setSelectedEmail(
                            events.find((event) => event.id === id) ?? {
                              id,
                              vendor_id: vendorId,
                              event_year: eventYear,
                              occurred_at: at.toISOString(),
                              actor_id: null,
                              actor_kind: "import",
                              kind: "email_sent",
                              details: {},
                            },
                          )
                        }
                      >
                        View email
                      </button>
                    )}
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
      {selectedEmail && (
        <Modal title="Sent email" wide close={() => setSelectedEmail(null)}>
          <div className="vendor-access-form">
            <SentEmail details={selectedEmail.details} />
          </div>
        </Modal>
      )}
    </div>
  );
}
