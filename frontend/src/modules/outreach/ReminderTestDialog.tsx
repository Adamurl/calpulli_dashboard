import { useEffect, useState } from "react";
import { z } from "zod";
import { apiFetch } from "../../shared/api/apiClient";
import { Modal } from "../../shared/components/WorkspacePrimitives";
import {
  VendorEmailPreview,
  VendorPreviewSkeleton,
} from "../vendors/components/VendorEmailPreview";
import type { OutreachTemplate } from "./templates";

const base = "/api/v1/mny/vendor-templates/booth_reminder";
const reviewSchema = z.object({
  name: z.string(),
  email: z.string(),
  subject: z.string(),
  body_html: z.string(),
  fingerprint: z.string(),
  revision: z.number(),
  can_test: z.boolean(),
});

export function ReminderTestDialog({
  template,
  segmentId,
  close,
}: {
  template: OutreachTemplate;
  segmentId: string;
  close: () => void;
}) {
  const [review, setReview] = useState<z.infer<typeof reviewSchema>>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const response = await apiFetch(
        `${base}/test-preview?segment_id=${encodeURIComponent(segmentId)}`,
        { signal: controller.signal },
      );
      const data = reviewSchema.parse(await response.json());
      if (data.revision !== template.revision)
        throw new Error("Template changed");
      if (!controller.signal.aborted) setReview(data);
    }
    load().catch(() => {
      if (!controller.signal.aborted)
        setError(
          "Reload the reminder and choose a custom segment with one vendor and a valid email.",
        );
    });
    return () => controller.abort();
  }, [segmentId, template.revision]);
  async function send() {
    if (!review?.can_test || busy || result || error) return;
    setBusy(true);
    try {
      const response = await apiFetch(`${base}/test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          segment_id: segmentId,
          fingerprint: review.fingerprint,
        }),
      });
      const data = z
        .object({
          status: z.enum(["test_sent", "mock"]),
          recipient: z.string(),
        })
        .parse(await response.json());
      setResult(
        data.status === "mock"
          ? "Test simulated. No email was sent."
          : `Test email sent to ${data.recipient}.`,
      );
    } catch {
      setError(
        "Delivery couldn’t be confirmed. Check the sent mailbox before reopening this test.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal wide title="Send test email" close={close} busy={busy}>
      <div className="composer-body">
        {error && <p role="alert">{error}</p>}
        {result && <p role="status">{result}</p>}
        {!review && !error && <VendorPreviewSkeleton />}
        {review && (
          <>
            <p>
              Test recipient{" "}
              <strong>
                {review.name} · {review.email}
              </strong>
            </p>
            <p>
              This sends one test even if the vendor has paid. It won’t count as
              a payment reminder.
            </p>
            {!review.can_test && (
              <p role="alert">
                Test delivery to this address is unavailable. Check the server’s
                test recipient settings.
              </p>
            )}
            <VendorEmailPreview
              email={review.email}
              draft={{
                subject: "[TEST] " + review.subject,
                body_html: review.body_html,
                signature: template.signature,
              }}
              files={template.attachments}
              showTitle={false}
            />
          </>
        )}
      </div>
      <div className="modal-footer vendor-access-actions">
        <button
          className="button vendor-email-action"
          disabled={busy}
          onClick={close}
        >
          {result || error ? "Close" : "Cancel"}
        </button>
        {review?.can_test && !result && !error && (
          <button
            className="button primary vendor-email-action"
            disabled={busy}
            onClick={() => void send()}
          >
            {busy ? "Sending…" : "Send test"}
          </button>
        )}
      </div>
    </Modal>
  );
}
