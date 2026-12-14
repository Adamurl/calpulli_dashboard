import { useEffect, useState } from "react";
import { z } from "zod";
import { ApiError, apiFetch } from "../../../shared/api/apiClient";
import { Mail, MoreHorizontal } from "lucide-react";
import { Modal } from "../../../shared/components/WorkspacePrimitives";
import { finishEmailToast, startEmailToast } from "../../../shared/ui/toast";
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
});

type BookingAccess = z.infer<typeof bookingAccessSchema>;

export function VendorBookingAccess({
  vendorId,
  eventYear,
  email,
  requestedCount,
  contactName,
  onReset,
}: {
  vendorId: string;
  eventYear: number;
  email: string | null;
  requestedCount: number | null;
  contactName: string | null;
  onReset?: (
    stage: "applied" | "accepted" | "hold" | "declined",
  ) => Promise<void>;
}) {
  const [access, setAccess] = useState<BookingAccess | null>(null);
  const [quantity, setQuantity] = useState("");
  const [paid, setPaid] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const [open, setOpen] = useState(false);
  const path =
    `/api/v1/mny/booking/staff/${vendorId}?event_year=${eventYear}` as const;

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await apiFetch(path, { signal: controller.signal });
        const result = bookingAccessSchema.parse(await response.json());
        setAccess(result);
        setPaid(result.paid);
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
  }, [path, requestedCount]);

  async function save() {
    const count = Number(quantity);
    if (paid && (!Number.isSafeInteger(count) || count < 1)) {
      setError("Enter a whole number of paid spots greater than zero.");
      return;
    }
    if (access && (paid ? count : 0) < access.assigned_count) {
      setError(
        "Authorized spots cannot be fewer than existing assignments. Resolve assignments first. To suspend link access, use Revoke selection access.",
      );
      return;
    }
    setPending(true);
    setError("");
    setNotice("");
    try {
      const response = await apiFetch(path, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ quantity: paid ? count : 0, paid }),
      });
      const result = bookingAccessSchema.parse(await response.json());
      setAccess(result);
      setPaid(result.paid);
      setQuantity(String(result.quantity || requestedCount || 1));
      setNotice("Spot selection access saved.");
      window.dispatchEvent(new Event("vendor-events-changed"));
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

  async function invite() {
    if (!email || !access?.paid || access.quantity < 1 || pending || uncertain)
      return;
    setPending(true);
    setError("");
    setNotice("");
    setOpen(false);
    const toastId = startEmailToast();
    try {
      const response = await apiFetch(
        `/api/v1/mny/booking/staff/${vendorId}/invite?event_year=${eventYear}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ request_id: crypto.randomUUID() }),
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
        finishEmailToast(toastId, false);
        setError(
          "The email was not accepted. Check the email settings and try again.",
        );
      } else {
        finishEmailToast(
          toastId,
          false,
          "Delivery uncertain; check the sent mailbox",
        );
        setUncertain(true);
        setError(
          "Delivery could not be confirmed. Check the sent mailbox before taking further action.",
        );
      }
    } catch {
      finishEmailToast(toastId, false);
      setUncertain(true);
      setError(
        "Delivery could not be confirmed. Check the sent mailbox before taking further action.",
      );
    } finally {
      setPending(false);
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
          {onReset &&
            (["applied", "accepted", "hold", "declined"] as const).map(
              (stage) => (
                <DropdownMenuItem
                  key={stage}
                  className="dropdown-menu-item"
                  onClick={() => void onReset(stage)}
                >
                  Reset test history to {stage}
                </DropdownMenuItem>
              ),
            )}
          <DropdownMenuItem
            className="dropdown-menu-item"
            onClick={() => setOpen(true)}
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
        onClick={() => setOpen(true)}
      >
        <Mail size={14} aria-hidden="true" /> Send selection email
      </button>
      {notice && !open && <span role="status">{notice}</span>}
      {open && (
        <Modal
          title="Send selection email"
          close={() => setOpen(false)}
          busy={pending}
          wide
        >
          <section
            className="detail-facts vendor-access-form"
            aria-label="Spot selection access"
          >
            <h3>Confirm spot access</h3>
            <p>
              Confirm payment and the number of spots, then review the email.
            </p>
            {access && (
              <>
                <p>
                  Requested: {requestedCount ?? "Not recorded"} · Assigned:{" "}
                  {access.assigned_count}
                </p>
                <label>
                  <input
                    type="checkbox"
                    checked={paid}
                    disabled={pending}
                    onChange={(event) => setPaid(event.target.checked)}
                  />{" "}
                  Zelle payment verified
                </label>
                <label style={{ display: "block", marginTop: "0.75rem" }}>
                  Authorized spots{" "}
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={quantity}
                    disabled={!paid || pending}
                    onChange={(event) => setQuantity(event.target.value)}
                  />
                </label>
                {!email && (
                  <p>Add a vendor email before sending an invitation.</p>
                )}
                <div className="vendor-selection-preview">
                  <h3>Email preview</h3>
                  <p>
                    <strong>To:</strong> {email ?? "No email on record"}
                  </p>
                  <p>
                    <strong>Subject:</strong> Choose your vendor spots
                  </p>
                  <p>Hello {contactName?.trim() || "vendor"},</p>
                  <p>
                    You can now choose your vendor spots for Mexica New Year.
                    Use your private link below to get started:
                  </p>
                  <p>[Private link generated when sent]</p>
                  <p>
                    We will email you a verification code before you select your
                    spots. Please keep this link private and do not share it.
                  </p>
                  <p>
                    If you need help or your email address is incorrect, please
                    contact the event team.
                  </p>
                  <p>
                    Thank you,
                    <br />
                    Calpulli Tonalehqueh
                  </p>
                </div>
                <div
                  style={{
                    display: "flex",
                    gap: "0.5rem",
                    flexWrap: "wrap",
                    marginTop: "0.75rem",
                  }}
                >
                  <button
                    type="button"
                    className="button"
                    disabled={pending}
                    onClick={() => void save()}
                  >
                    Save access
                  </button>
                  <button
                    type="button"
                    className="button primary"
                    disabled={
                      pending ||
                      uncertain ||
                      !access.paid ||
                      access.quantity < 1 ||
                      !email ||
                      paid !== access.paid ||
                      Number(quantity) !== access.quantity
                    }
                    onClick={() => void invite()}
                  >
                    Confirm and send email
                  </button>
                </div>
              </>
            )}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            {notice && <p role="status">{notice}</p>}
          </section>
        </Modal>
      )}
    </>
  );
}
