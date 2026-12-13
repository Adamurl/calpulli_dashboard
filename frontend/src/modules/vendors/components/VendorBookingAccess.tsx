import { useEffect, useState } from "react";
import { z } from "zod";
import { ApiError, apiFetch } from "../../../shared/api/apiClient";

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
}: {
  vendorId: string;
  eventYear: number;
  email: string | null;
  requestedCount: number | null;
}) {
  const [access, setAccess] = useState<BookingAccess | null>(null);
  const [quantity, setQuantity] = useState("");
  const [paid, setPaid] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [uncertain, setUncertain] = useState(false);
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
    } catch {
      setError("Could not confirm access was revoked. Refresh and try again.");
    } finally {
      setPending(false);
    }
  }

  async function invite() {
    if (!email || !access?.paid || access.quantity < 1 || pending || uncertain)
      return;
    if (
      !window.confirm(
        `Send the spot selection link to ${email}? Sending a new link replaces any previous link.`,
      )
    )
      return;
    setPending(true);
    setError("");
    setNotice("");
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
      if (result.status === "sent") setNotice("Selection email sent.");
      else if (result.status === "failed")
        setError(
          "The email was not accepted. Check the email settings and try again.",
        );
      else {
        setUncertain(true);
        setError(
          "Delivery could not be confirmed. Check the sent mailbox before taking further action.",
        );
      }
    } catch {
      setUncertain(true);
      setError(
        "Delivery could not be confirmed. Check the sent mailbox before taking further action.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="card detail-facts" aria-label="Spot selection access">
      <h3>Spot selection access</h3>
      <p>Verify the Zelle payment before authorizing spot selection.</p>
      {access && (
        <>
          <p>
            Requested: {requestedCount ?? "Not recorded"} · Assigned:{" "}
            {access.assigned_count}
          </p>
          <p>Authorized spots cannot be reduced below existing assignments.</p>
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
              Send selection email
            </button>
            <button
              type="button"
              className="button"
              disabled={pending}
              onClick={() => void revoke()}
            >
              Revoke selection access
            </button>
          </div>
          {!email && <p>Add a vendor email before sending an invitation.</p>}
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}
