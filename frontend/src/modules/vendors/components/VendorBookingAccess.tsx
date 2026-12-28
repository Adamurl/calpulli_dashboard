import {
  type SignatureOption,
  signatureOption,
  vendorDraftSchema,
} from "./VendorEmailBranding";
import { EmailBody } from "../../outreach/EmailBody";
import { attachmentList } from "../../outreach/outreachApi";
import { useEmailEditor } from "../../outreach/useEmailEditor";
import {
  VendorEmailPreview,
  VendorPreviewSkeleton,
} from "./VendorEmailPreview";
import { useEffect, useState } from "react";
import { z } from "zod";
import { ApiError, apiFetch } from "../../../shared/api/apiClient";
import { Skeleton } from "../../../shared/components/Skeleton";
import { Mail, Minus, Plus, MoreHorizontal } from "lucide-react";
import {
  ErrorPopup,
  Modal,
} from "../../../shared/components/WorkspacePrimitives";
import {
  finishEmailToast,
  startEmailToast,
  toast,
} from "../../../shared/ui/toast";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../../shared/ui/dropdown-menu";

const uncertainMessage =
  "Delivery unconfirmed. Check Gmail Sent before trying again.";

const bookingAccessSchema = z.object({
  quantity: z.number().int().nonnegative(),
  paid: z.boolean(),
  assigned_count: z.number().int().nonnegative(),
  preview: vendorDraftSchema.extend({
    attachments: attachmentList,
    editable_body_html: z.string(),
  }),
});

type BookingAccess = z.infer<typeof bookingAccessSchema>;

const deliveryErrors = new Map([
  [
    "gmail_permission_denied",
    "Check the vendor Gmail connection and sending permissions.",
  ],
  ["gmail_rate_limited", "Gmail reached a sending limit."],
  ["gmail_unavailable", "Gmail is temporarily unavailable."],
  ["email_configuration", "Check the vendor Gmail connection."],
]);

export function VendorBookingAccess({
  vendorId,
  eventYear,
  email,
  requestedCount,
}: {
  vendorId: string;
  eventYear: number;
  email: string | null;
  requestedCount: number | null;
}) {
  const [access, setAccess] = useState<BookingAccess | null>(null);
  const [count, setCount] = useState(1);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const [mode, setMode] = useState<"edit" | "send" | null>(null);
  const [editing, setEditing] = useState(false);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<BookingAccess["preview"]["attachments"]>(
    [],
  );
  const [signature, setSignature] = useState<SignatureOption | null>(null);
  const [reading, setReading] = useState(false);
  const { editor, editorContent, formatting, resetEditor } = useEmailEditor(
    "selection-body",
    (input) => setBody(input.innerHTML),
    pending,
  );
  const validLink = body.split("{selection_link}").length === 2;
  const invalidEdit = editing && (!subject.trim() || !validLink || reading);
  useEffect(() => {
    if (editing && editor.current && access)
      editor.current.innerHTML = access.preview.editable_body_html;
  }, [editing, editor, access?.preview]);
  const minimum = Math.max(1, access?.assigned_count ?? 0);
  const fullyAssigned =
    mode === "send" && access !== null && count <= access.assigned_count;
  const validCount =
    Number.isInteger(count) &&
    count >= minimum &&
    count <= 100 &&
    !fullyAssigned;
  const path =
    `/api/v1/mny/booking/staff/${vendorId}?event_year=${eventYear}` as const;

  useEffect(() => {
    if (!mode) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await apiFetch(path, { signal: controller.signal });
        const result = bookingAccessSchema.parse(await response.json());
        if (controller.signal.aborted) return;
        setAccess(result);
        setCount(
          Math.max(
            1,
            result.assigned_count,
            Math.min(100, result.quantity || requestedCount || 1),
          ),
        );
      } catch {
        if (!controller.signal.aborted)
          setError(
            "Unable to load spot selection access. Refresh and try again.",
          );
      }
    }
    void load();
    return () => controller.abort();
  }, [path, requestedCount, mode]);

  function openDialog(next: "edit" | "send") {
    if (next === "send" && uncertain) {
      toast.add({ type: "error", title: uncertainMessage });
      return;
    }
    setEditing(false);
    setReading(false);
    setFiles([]);
    setAccess(null);
    setError("");
    setNotice("");
    setMode(next);
  }

  async function submit() {
    if (
      !access ||
      invalidEdit ||
      !validCount ||
      pending ||
      (mode === "send" && (!email || uncertain))
    )
      return;
    setPending(true);
    setError("");
    setNotice("");
    const toastId = mode === "send" ? startEmailToast() : null;
    if (toastId !== null) setMode(null);
    function saveError(message: string) {
      if (toastId !== null)
        finishEmailToast(toastId, false, "Email not sent. " + message);
      else setError(message);
    }
    try {
      if (!access.paid || count !== access.quantity) {
        const response = await apiFetch(path, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ quantity: count, paid: true }),
        });
        const result = bookingAccessSchema.parse(await response.json());
        if (!result.paid || result.quantity !== count) {
          saveError(
            "The spot count could not be confirmed. Reopen the dialog and try again.",
          );
          return;
        }
        setAccess({ ...result, preview: access.preview });
        window.dispatchEvent(new Event("vendor-events-changed"));
      }
      if (toastId !== null) {
        await invite(access.preview.revision, toastId);
      } else {
        setMode(null);
        setNotice("Spot selection access saved.");
      }
    } catch (failure) {
      saveError(
        failure instanceof ApiError && failure.status === 409
          ? "This change conflicts with current reservations. Resolve assignments first. To suspend link access, use Revoke selection access."
          : "Unable to save spot selection access. Try again.",
      );
    } finally {
      setPending(false);
    }
  }

  async function revoke() {
    if (
      pending ||
      !window.confirm(
        "Revoke this vendor's selection access? Existing assignments will remain in place.",
      )
    )
      return;
    setPending(true);
    setError("");
    setNotice("");
    try {
      await apiFetch(
        `/api/v1/mny/booking/staff/${vendorId}/revoke?event_year=${eventYear}`,
        { method: "POST" },
      );
      setNotice(
        "Selection access revoked. Existing assignments remain in place.",
      );
      window.dispatchEvent(new Event("vendor-events-changed"));
    } catch {
      setError("Could not confirm access was revoked. Refresh and try again.");
    } finally {
      setPending(false);
    }
  }

  async function invite(revision: number, toastId: string) {
    try {
      const response = await apiFetch(
        `/api/v1/mny/booking/staff/${vendorId}/invite?event_year=${eventYear}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            request_id: crypto.randomUUID(),
            template_revision: revision,
            edit: editing
              ? {
                  subject,
                  body_html: body,
                  signature: signature?.fields ?? null,
                  attachments: files,
                }
              : undefined,
          }),
        },
      );
      const result = z
        .object({
          status: z.enum(["sent", "failed", "uncertain"]),
          error_code: z.string().optional(),
        })
        .parse(await response.json());
      window.dispatchEvent(new Event("vendor-events-changed"));
      if (result.status === "sent") {
        finishEmailToast(toastId, true);
        return;
      }
      if (result.status === "failed") {
        finishEmailToast(
          toastId,
          false,
          "Email not sent. " +
            (deliveryErrors.get(result.error_code ?? "") ??
              "Gmail could not send the invitation."),
        );
        return;
      }
    } catch (failure) {
      if (failure instanceof ApiError) {
        const reason =
          failure.code === "booking_not_configured"
            ? "Booking email is not configured. Check the server settings."
            : (
                {
                  401: "Please sign in again.",
                  403: "Check staff permissions and booking test mode.",
                  404: "Vendor not found. Refresh the page.",
                  409: "Check for a pending invitation or a changed template.",
                  422: "Check the message and include {selection_link} exactly once.",
                } as Record<number, string>
              )[failure.status];
        if (reason) {
          finishEmailToast(toastId, false, "Email not sent. " + reason);
          return;
        }
      }
    }
    setUncertain(true);
    finishEmailToast(toastId, false, uncertainMessage);
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          className="icon-button"
          aria-label="More selection actions"
          disabled={pending}
        >
          <MoreHorizontal size={17} aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent aria-label="Selection actions">
          <DropdownMenuItem
            className="dropdown-menu-item"
            onClick={() => openDialog("edit")}
          >
            Authorized spots
          </DropdownMenuItem>
          <DropdownMenuItem
            className="dropdown-menu-item"
            onClick={() => void revoke()}
          >
            Revoke selection access
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <button
        type="button"
        className="button primary vendor-letter-button"
        disabled={!email || pending}
        onClick={() => openDialog("send")}
      >
        <Mail size={14} aria-hidden="true" /> Send selection email
      </button>
      <ErrorPopup
        title={mode ? "Spot selection access" : "Email delivery"}
        message={error}
        close={() => {
          setError("");
          if (!access) setMode(null);
        }}
      />
      {notice && !mode && <span role="status">{notice}</span>}
      {mode && (
        <Modal
          title={mode === "send" ? "Send selection email" : "Authorized spots"}
          close={() => setMode(null)}
          busy={pending}
          wide
        >
          <section
            className="vendor-access-form"
            aria-label="Spot selection access"
          >
            {!access ? (
              <AccessSkeleton preview={mode === "send"} />
            ) : (
              <>
                <div className="vendor-spot-count">
                  <div className="vendor-decision-heading">
                    <h3>Spots</h3>
                  </div>
                  <span className="vendor-spot-requested">
                    Requested: {requestedCount ?? "—"}
                  </span>
                  <div
                    className="vendor-spot-stepper"
                    role="group"
                    aria-label="Authorized spots"
                  >
                    <button
                      type="button"
                      aria-label="Decrease spots"
                      disabled={pending || count <= minimum}
                      onClick={() => setCount(count - 1)}
                    >
                      <Minus size={15} />
                    </button>
                    <output aria-label="Spot count">{count}</output>
                    <button
                      type="button"
                      aria-label="Increase spots"
                      disabled={pending || count >= 100}
                      onClick={() => setCount(count + 1)}
                    >
                      <Plus size={15} />
                    </button>
                  </div>
                </div>
                {fullyAssigned && (
                  <p className="muted" role="status">
                    All authorized spots are already assigned.
                  </p>
                )}
                {mode === "send" &&
                  (editing ? (
                    <div className="vendor-selection-edit outreach-detail vendor-message">
                      <p>
                        <strong>To:</strong> {email}
                      </p>
                      <label className="vendor-email-field">
                        Subject
                        <div className="vendor-email-editor">
                          <input
                            value={subject}
                            maxLength={500}
                            disabled={pending}
                            onChange={(e) => setSubject(e.target.value)}
                          />
                        </div>
                      </label>
                      <span className="sr-only" id="selection-body">
                        Body
                      </span>
                      <EmailBody
                        formatting={formatting}
                        signature={
                          signature ?? signatureOption(access.preview.signature)
                        }
                        onSignatureChange={setSignature}
                        files={files}
                        onChange={setFiles}
                        disabled={pending}
                        saving={false}
                        onBusyChange={setReading}
                      >
                        {editorContent}
                      </EmailBody>
                      {!validLink && (
                        <p role="alert">
                          Keep {"{selection_link}"} exactly once in this email.
                        </p>
                      )}
                    </div>
                  ) : (
                    <VendorEmailPreview
                      email={email}
                      draft={access.preview}
                      files={access.preview.attachments}
                    />
                  ))}
              </>
            )}
          </section>
          <div className="modal-footer vendor-access-actions">
            {access ? (
              <>
                {mode === "send" && (
                  <button
                    type="button"
                    className="button vendor-email-action"
                    disabled={pending || reading}
                    onClick={() => {
                      if (!editing) {
                        resetEditor();
                        setSubject(access.preview.subject);
                        setBody(access.preview.editable_body_html);
                        setFiles(access.preview.attachments);
                        setSignature(signatureOption(access.preview.signature));
                      }
                      setEditing(!editing);
                    }}
                  >
                    {editing ? "Cancel edit" : "Edit email"}
                  </button>
                )}
                <button
                  type="button"
                  className="button primary vendor-email-action"
                  disabled={
                    pending ||
                    invalidEdit ||
                    !validCount ||
                    (mode === "send" && (!email || uncertain))
                  }
                  onClick={() => void submit()}
                >
                  {mode === "send" ? "Send email" : "Save access"}
                </button>
              </>
            ) : (
              <Skeleton className="vendor-access-action-placeholder" />
            )}
          </div>
        </Modal>
      )}
    </>
  );
}

function AccessSkeleton({ preview }: { preview: boolean }) {
  return (
    <div className="vendor-access-skeleton" aria-busy="true">
      <span className="sr-only" role="status">
        {preview ? "Loading selection email…" : "Loading authorized spots…"}
      </span>
      <div className="vendor-spot-count">
        <Skeleton style={{ width: 40, height: 16 }} />
        <Skeleton
          className="vendor-spot-requested"
          style={{ width: 75, height: 16 }}
        />
        <Skeleton style={{ width: 88, height: 32, borderRadius: 20 }} />
      </div>
      {preview && <VendorPreviewSkeleton />}
    </div>
  );
}
