import { useEffect, useState } from "react";
import {
  VendorEmailPreview,
  VendorPreviewSkeleton,
} from "../vendors/components/VendorEmailPreview";
import { ApiError } from "../../shared/api/apiClient";
import { Modal } from "../../shared/components/WorkspacePrimitives";
import { vendorYears, type VendorYear } from "../../app/navigation";
import type { SegmentCatalog } from "./segmentCatalog";
import type { OutreachTemplate } from "./templates";
import {
  fetchOutreach,
  renderOutreach,
  sendOutreachTest,
  testSavedTemplate,
  type OutreachData,
  type RenderedOutreach,
} from "./outreachApi";

export function TestEmailDialog({
  segmentContacts,
  template,
  dirty,
  close,
}: {
  segmentContacts?: SegmentCatalog["contacts"];
  template: OutreachTemplate;
  dirty: boolean;
  close: () => void;
}) {
  const [year, setYear] = useState<VendorYear>(vendorYears[0]);
  const [data, setData] = useState<OutreachData | null>(null);
  const [failed, setFailed] = useState(false);
  const [sample, setSample] = useState("");
  const recipients =
    segmentContacts
      ?.filter((item) => item.email)
      .map((item) => ({
        id: item.id,
        business_name: item.name,
        contact_name: null,
        email: item.email,
      })) ??
    data?.candidates.filter((item) => item.status === "ready") ??
    [];
  const recipient =
    recipients.find((item) => item.id === sample) ?? recipients[0];
  const capabilities = data?.capabilities;
  useEffect(() => {
    const controller = new AbortController();
    fetchOutreach(year, controller.signal).then(
      (result) => {
        if (controller.signal.aborted) return;
        setData(result);
        setTestRecipient(result.capabilities.test_recipient ?? "");
      },
      () => {
        if (!controller.signal.aborted) setFailed(true);
      },
    );
    return () => controller.abort();
  }, [year]);
  const [testRecipient, setTestRecipient] = useState("");
  const [testState, setTestState] = useState<
    | { kind: "idle" }
    | { kind: "sending" }
    | { kind: "success" | "error"; message: string }
  >({ kind: "idle" });
  const [preview, setPreview] = useState<RenderedOutreach | null>(null);
  const recipientId = recipient?.id;
  useEffect(() => {
    if (!recipientId) return;
    const controller = new AbortController();
    renderOutreach(template, recipientId, year, controller.signal).then(
      (result) => {
        if (!controller.signal.aborted) setPreview(result);
      },
      () => {
        if (!controller.signal.aborted)
          setTestState({
            kind: "error",
            message:
              "Could not preview this sample. Check your fields and sample vendor. No test was sent.",
          });
      },
    );
    return () => controller.abort();
  }, [recipientId, template, year]);
  async function testEmail() {
    if (
      !preview ||
      !recipient ||
      !capabilities?.can_test ||
      testState.kind === "sending"
    )
      return;
    setTestState({ kind: "sending" });
    try {
      const target = testRecipient || capabilities.test_recipient || undefined;
      const result = dirty
        ? await sendOutreachTest(
            preview.subject,
            preview.body_text,
            target,
            template,
            preview.body_html,
          )
        : await testSavedTemplate(template, recipient.id, year, target);
      setTestState({
        kind: "success",
        message:
          result.status === "mock"
            ? `Test simulated for ${result.recipient}. No email was delivered.`
            : `Test email sent to ${result.recipient}.`,
      });
    } catch (error) {
      setTestState({
        kind: "error",
        message:
          error instanceof ApiError && error.status === 422
            ? "Check your fields and sample vendor. No test was sent."
            : "Test delivery could not be confirmed. Check the test mailbox before retrying.",
      });
    }
  }
  return (
    <Modal
      wide
      title="Send test email"
      close={close}
      busy={testState.kind === "sending"}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void testEmail();
        }}
      >
        <div className="composer-body">
          <label>
            Event year
            <select
              value={year}
              disabled={!!segmentContacts || testState.kind === "sending"}
              onChange={(event) => {
                const next = vendorYears.find(
                  (item) => String(item) === event.target.value,
                );
                if (next && next !== year) {
                  setPreview(null);
                  setData(null);
                  setSample("");
                  setFailed(false);
                  setTestState({ kind: "idle" });
                  setTestRecipient("");
                  setYear(next);
                }
              }}
            >
              {vendorYears.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>
          {failed ? (
            <p role="alert">Could not load test settings. Reopen to retry.</p>
          ) : !data ? (
            <p role="status">Loading test settings…</p>
          ) : !recipient ? (
            <p>
              {segmentContacts
                ? "No sample vendors in this segment."
                : "No sample vendors available for this year."}
            </p>
          ) : (
            <label>
              Sample vendor
              <select
                disabled={testState.kind === "sending"}
                value={recipient.id}
                onChange={(event) => {
                  setPreview(null);
                  setSample(event.target.value);
                  setTestState({ kind: "idle" });
                }}
              >
                {recipients.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.business_name || item.contact_name || item.email}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Test recipient
            <input
              type="email"
              required
              value={testRecipient}
              disabled={
                !capabilities?.can_choose_test_recipient ||
                testState.kind === "sending"
              }
              onChange={(event) => setTestRecipient(event.target.value)}
            />
          </label>
          <p>
            {dirty
              ? "This tests the unsaved draft without saving it."
              : `This tests saved revision ${template.revision}.`}{" "}
          </p>
          {data && !capabilities?.can_choose_test_recipient && (
            <p>
              Server test mode restricts delivery to the configured address.
            </p>
          )}
          {data && !capabilities?.can_test && (
            <p>
              Test delivery is unavailable. Configure a test recipient and email
              provider.
            </p>
          )}
          {preview ? (
            <div>
              <VendorEmailPreview
                email={testRecipient}
                draft={{ ...preview, signature: template.signature }}
                files={template.attachments}
              />
            </div>
          ) : (
            recipient && testState.kind !== "error" && <VendorPreviewSkeleton />
          )}
          {testState.kind === "success" && (
            <p role="status">{testState.message}</p>
          )}
          {testState.kind === "error" && (
            <p role="alert">{testState.message}</p>
          )}
        </div>
        <div className="modal-footer vendor-access-actions">
          <button
            type="button"
            className="button vendor-email-action"
            disabled={testState.kind === "sending"}
            onClick={close}
          >
            Edit email
          </button>
          <button
            className="button primary vendor-email-action"
            type="submit"
            disabled={
              !preview ||
              !capabilities?.can_test ||
              !recipient ||
              !template.subject.trim() ||
              !template.body.trim() ||
              !testRecipient ||
              testState.kind === "sending"
            }
          >
            {testState.kind === "sending" ? "Sending…" : "Send test"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
