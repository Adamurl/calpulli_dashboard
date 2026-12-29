import { useEffect, useState } from "react";
import { z } from "zod";
import { ApiError, apiFetch } from "../../shared/api/apiClient";
import { Modal } from "../../shared/components/WorkspacePrimitives";
import { vendorDraftSchema } from "../vendors/components/VendorEmailBranding";
import {
  VendorEmailPreview,
  VendorPreviewSkeleton,
} from "../vendors/components/VendorEmailPreview";
import type { OutreachTemplate } from "./templates";

const recipientSchema = z.object({
  id: z.guid(),
  year: z.number().int(),
  name: z.string(),
  email: z.string(),
});
type Recipient = z.infer<typeof recipientSchema>;
const messageSchema = vendorDraftSchema.pick({
  subject: true,
  body_html: true,
});
type Message = z.infer<typeof messageSchema>;

export function LetterPreview({
  segmentId,
  segmentName,
  template,
  dirty,
  close,
}: {
  segmentId: string;
  segmentName?: string;
  template: OutreachTemplate;
  dirty: boolean;
  close: () => void;
}) {
  const base = `/api/v1/mny/vendor-templates/${template.id}` as const;
  const [contacts, setContacts] = useState<Recipient[] | null>(null);
  const [listError, setListError] = useState(false);
  const [recipient, setRecipient] = useState<Recipient>();
  const [preview, setPreview] = useState<Message>();
  const [error, setError] = useState("");
  const [checked, setChecked] = useState(false);
  const [delivery, setDelivery] = useState<
    "idle" | "sending" | "sent" | "unconfirmed"
  >("idle");
  const busy = delivery === "sending";
  useEffect(() => {
    if (dirty) return;
    const controller = new AbortController();
    apiFetch(`${base}/recipients?segment_id=${encodeURIComponent(segmentId)}`, {
      signal: controller.signal,
    })
      .then((response) => response.json())
      .then((data) => recipientSchema.array().parse(data))
      .then((data) => {
        if (!controller.signal.aborted) setContacts(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setListError(true);
      });
    return () => controller.abort();
  }, [base, dirty, segmentId]);

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    async function load() {
      if (!recipient) {
        const response = await apiFetch(`${base}/sample`, {
          method: "POST",
          signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            subject: template.subject,
            body_html: template.body,
          }),
        });
        return messageSchema.parse(await response.json());
      }
      const response = await apiFetch(
        `${base}/draft?vendor_id=${recipient.id}&event_year=${recipient.year}&segment_id=${encodeURIComponent(segmentId)}`,
        { signal },
      );
      const draft = vendorDraftSchema.parse(await response.json());
      if (draft.revision !== template.revision) throw new ApiError(409);
      return draft;
    }
    load()
      .then((data) => {
        if (!signal.aborted) setPreview(data);
      })
      .catch((reason) => {
        if (!signal.aborted)
          setError(
            reason instanceof ApiError && reason.status === 422
              ? "Check the formatting and required fields before previewing."
              : "Unable to preview this email. Reload the template and check the vendor’s eligibility.",
          );
      });
    return () => controller.abort();
  }, [base, template, recipient, segmentId]);

  async function send() {
    if (!recipient || !preview || !checked || dirty || delivery !== "idle")
      return;
    setDelivery("sending");
    try {
      const response = await apiFetch(
        `/api/v1/mny/vendors/${recipient.id}/email?event_year=${recipient.year}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            request_id: crypto.randomUUID(),
            recipient: recipient.email,
            purpose: "individual",
            template_key: template.id,
            segment_id: segmentId,
            template_revision: template.revision,
            subject: preview.subject,
            body_html: preview.body_html,
          }),
        },
      );
      const result = await response.json();
      setDelivery(result.status === "sent" ? "sent" : "unconfirmed");
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 409)
        setError(
          "Delivery blocked. Check vendor details, eligibility and email history before reopening.",
        );
      setDelivery("unconfirmed");
    }
  }
  return (
    <Modal
      wide
      title={recipient ? "Review vendor email" : "Preview email"}
      close={close}
      busy={busy}
    >
      <div className="composer-body">
        <label>
          Preview for
          <select
            value={recipient?.id ?? ""}
            disabled={!contacts?.length || delivery !== "idle"}
            onChange={(event) => {
              setPreview(undefined);
              setChecked(false);
              setError("");
              setRecipient(
                contacts?.find((item) => item.id === event.target.value),
              );
            }}
          >
            <option value="">Sample vendor · Preview only</option>
            {contacts?.map((item) => (
              <option value={item.id} key={item.id}>
                {item.name} · {item.email}
              </option>
            ))}
          </select>
        </label>
        {dirty ? (
          <p>
            Previewing unsaved changes. Save the template to review eligible
            vendors.
          </p>
        ) : listError ? (
          <p role="alert">
            Couldn’t load eligible vendors. The sample is still available.
          </p>
        ) : (
          contacts && (
            <p>
              {segmentName ?? template.audience} · {contacts.length} eligible
              for review.{" "}
              {!recipient &&
                (contacts.length
                  ? "Select a vendor to review a personalized email."
                  : "Check applications and payment records before outreach.")}
            </p>
          )
        )}
        {error && <p role="alert">{error}</p>}
        {preview ? (
          <div
            onClick={(event) => {
              const link =
                event.target instanceof Element && event.target.closest("a");
              if (link && ["https:", "http:"].includes(link.protocol)) {
                event.preventDefault();
                window.open(link.href, "_blank", "noopener,noreferrer");
              }
            }}
          >
            <VendorEmailPreview
              email={recipient?.email ?? "sample@example.org"}
              draft={{ ...preview, signature: template.signature }}
              files={template.attachments}
              showTitle={false}
            />
          </div>
        ) : (
          !error && <VendorPreviewSkeleton />
        )}
        {recipient && preview && delivery === "idle" && (
          <label className="letter-review-check">
            <input
              type="checkbox"
              checked={checked}
              onChange={(event) => setChecked(event.target.checked)}
            />
            {template.id === "application_invitation"
              ? "I checked for another application and verified the deadline and public links."
              : template.id === "returning_spot"
                ? "I verified full payment by December 31, 2026, booth size, previous spots and public links."
                : "I verified the unpaid balance, deadline and public links."}
          </label>
        )}
        {delivery === "sent" && (
          <p role="status">Email sent to {recipient?.email}.</p>
        )}
        {delivery === "unconfirmed" && !error && (
          <p role="alert">
            Delivery couldn’t be confirmed. Check the sent mailbox before trying
            again.
          </p>
        )}
      </div>
      <div className="modal-footer vendor-access-actions">
        <button
          type="button"
          className="button vendor-email-action"
          disabled={busy}
          onClick={close}
        >
          Close
        </button>
        {recipient && preview && (delivery === "idle" || busy) && (
          <button
            className="button primary vendor-email-action"
            disabled={!checked || busy}
            onClick={() => void send()}
          >
            {busy ? "Sending…" : "Send to this vendor"}
          </button>
        )}
      </div>
    </Modal>
  );
}
