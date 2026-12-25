import {
  VendorSignature,
  signatureOption,
  vendorDraftSchema,
} from "./VendorEmailBranding";
import { useEffect, useState } from "react";
import { z } from "zod";
import { ApiError, apiFetch } from "../../../shared/api/apiClient";
import { Mail, MoreHorizontal } from "lucide-react";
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

const bookingAccessSchema = z.object({
  quantity: z.number().int().nonnegative(),
  paid: z.boolean(),
  assigned_count: z.number().int().nonnegative(),
  preview: vendorDraftSchema,
});

type BookingAccess = z.infer<typeof bookingAccessSchema>;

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
  const [quantity, setQuantity] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const [mode, setMode] = useState<"edit" | "send" | null>(null);
  const count = Number(quantity);
  const validCount =
    Number.isInteger(count) &&
    count >= 1 &&
    count <= 100 &&
    count >= (access?.assigned_count ?? 0);
  const path =
    `/api/v1/mny/booking/staff/${vendorId}?event_year=${eventYear}` as const;

  useEffect(() => {
    if (!mode) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await apiFetch(path, { signal: controller.signal });
        const result = bookingAccessSchema.parse(await response.json());
        setAccess(result);
        setQuantity(String(result.quantity || requestedCount || 1));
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
      setError("Check the sent mailbox before sending another invitation.");
      return;
    }
    setAccess(null);
    setError("");
    setNotice("");
    setMode(next);
  }

  async function submit() {
    if (
      !access ||
      !validCount ||
      pending ||
      (mode === "send" && (!email || uncertain))
    )
      return;
    setPending(true);
    setError("");
    setNotice("");
    try {
      if (!access.paid || count !== access.quantity) {
        const response = await apiFetch(path, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ quantity: count, paid: true }),
        });
        const result = bookingAccessSchema.parse(await response.json());
        if (!result.paid || result.quantity !== count) {
          setError(
            "The spot count could not be confirmed. Reopen the dialog and try again.",
          );
          return;
        }
        setAccess(result);
        window.dispatchEvent(new Event("vendor-events-changed"));
      }
      if (mode === "send") {
        await invite(access.preview.revision);
      } else {
        setMode(null);
        setNotice("Spot selection access saved.");
      }
    } catch (failure) {
      setError(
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

  async function invite(revision: number) {
    setMode(null);
    const toastId = startEmailToast();
    try {
      const response = await apiFetch(
        `/api/v1/mny/booking/staff/${vendorId}/invite?event_year=${eventYear}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            request_id: crypto.randomUUID(),
            template_revision: revision,
          }),
        },
      );
      const result = z
        .object({ status: z.enum(["sent", "failed", "uncertain"]) })
        .parse(await response.json());
      window.dispatchEvent(new Event("vendor-events-changed"));
      if (result.status === "sent") {
        finishEmailToast(toastId, true);
        setNotice("Selection email sent.");
      } else if (result.status === "failed") {
        toast.close(toastId);
        setError(
          "The email was not accepted. Check the email settings and try again.",
        );
      } else {
        toast.close(toastId);
        setUncertain(true);
        setError(
          "Delivery could not be confirmed. Check the sent mailbox before taking further action.",
        );
      }
    } catch (failure) {
      toast.close(toastId);
      if (failure instanceof ApiError && failure.status === 409) {
        setError(
          "Invitation blocked. Reopen the preview and check for a pending delivery.",
        );
        return;
      }
      setUncertain(true);
      setError(
        "Delivery could not be confirmed. Check the sent mailbox before taking further action.",
      );
    }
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
            {access && (
              <>
                <div className="vendor-spot-count">
                  <label>
                    Spots
                    <input
                      type="number"
                      aria-label="Authorized spots"
                      min={Math.max(1, access.assigned_count)}
                      max="100"
                      step="1"
                      aria-invalid={!validCount}
                      onBlur={(event) => {
                        if (
                          !validCount &&
                          event.relatedTarget?.getAttribute("aria-label") !==
                            "Close dialog"
                        )
                          setError(
                            `Enter a whole number from ${Math.max(1, access.assigned_count)} to 100.`,
                          );
                      }}
                      value={quantity}
                      disabled={pending}
                      onChange={(event) => setQuantity(event.target.value)}
                    />
                  </label>
                  <span>
                    Requested: {requestedCount ?? "—"} · Assigned:{" "}
                    {access.assigned_count}
                  </span>
                  <button
                    type="button"
                    className="button primary"
                    disabled={
                      pending ||
                      !access ||
                      !validCount ||
                      (mode === "send" && (!email || uncertain))
                    }
                    onClick={() => void submit()}
                  >
                    {mode === "send" ? "Confirm and send email" : "Save access"}
                  </button>
                </div>
                {mode === "send" && (
                  <div className="vendor-selection-preview">
                    <div className="vendor-preview-heading">
                      <h3>Email preview</h3>
                    </div>
                    <p>
                      <strong>To:</strong> {email ?? "No email on record"}
                    </p>
                    <p>
                      <strong>Subject:</strong> {access.preview.subject}
                    </p>
                    <div
                      className="outreach-message-preview"
                      dangerouslySetInnerHTML={{
                        __html: access.preview.body_html,
                      }}
                    />
                    <VendorSignature
                      signature={signatureOption(access.preview.signature)}
                    />
                  </div>
                )}
              </>
            )}
          </section>
        </Modal>
      )}
    </>
  );
}
