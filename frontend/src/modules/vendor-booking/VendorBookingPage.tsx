import { useEffect, useState } from "react";
import { z } from "zod";
import "./vendor-booking.css";

const initialToken =
  location.pathname === "/vendor-spots" ? location.hash.slice(1) : "";

const spotSchema = z.object({
  id: z.string(),
  label: z.string().nullable(),
  status: z.string(),
  hold_expires_at: z.string().nullable().optional(),
});
const bookingSchema = z.object({
  vendor_name: z.string(),
  event_year: z.number(),
  authorized_count: z.number().int().nonnegative(),
  spots: z.array(spotSchema),
});
type Booking = z.infer<typeof bookingSchema>;
type Step = "link" | "code" | "details" | "spots" | "complete";
const sample: Booking = {
  vendor_name: "Sample Vendor",
  event_year: 2027,
  authorized_count: 2,
  spots: Array.from({ length: 24 }, (_, index) => ({
    id: String(index + 1),
    label: String(index + 1),
    status:
      index === 3 || index === 8 || index === 16 ? "reserved" : "available",
  })),
};

async function request(path: string, body?: unknown, session?: string) {
  const response = await fetch(`/api/v1/mny/booking/${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(session ? { Authorization: `Bearer ${session}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    referrerPolicy: "no-referrer",
  });
  if (!response.ok)
    throw new Error(
      response.status === 409
        ? "A spot is no longer available, or your hold has expired. Please refresh and try again."
        : response.status === 429
          ? "Please wait before trying again. If access remains unavailable, contact the event team for a new link."
          : "We couldn't complete that request. Please try again or contact the event team.",
    );
  return response.status === 204 ? null : response.json();
}

export function VendorBookingPage() {
  const preview = location.pathname === "/vendor-spots/preview";
  const [step, setStep] = useState<Step>("link");
  const [email, setEmail] = useState(preview ? "v***@example.com" : "");
  const [loadingInvitation, setLoadingInvitation] = useState(
    !preview && !!initialToken,
  );
  const [code, setCode] = useState("");
  const [session, setSession] = useState("");
  const [booking, setBooking] = useState<Booking | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [expires, setExpires] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (preview || !initialToken) return;
    let active = true;
    void request("invitation", { token: initialToken })
      .then((value) => {
        if (active)
          setEmail(
            z.object({ masked_email: z.string() }).parse(value).masked_email,
          );
      })
      .catch(() => {
        if (active)
          setError(
            "This link is unavailable. Contact the event team for a new invitation.",
          );
      })
      .finally(() => {
        if (active) setLoadingInvitation(false);
      });
    return () => {
      active = false;
    };
  }, [preview]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = expires
    ? Math.max(0, Math.ceil((Date.parse(expires) - now) / 1000))
    : 0;
  async function perform(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function load(access: string) {
    const data = bookingSchema.parse(await request("spots", undefined, access));
    setBooking(data);
    const held = data.spots.filter((spot) => spot.status === "mine_held");
    setSelected(held.map((spot) => spot.id));
    setExpires(
      held
        .map((spot) => spot.hold_expires_at)
        .filter((value): value is string => Boolean(value))
        .sort()[0] ?? null,
    );
    return data;
  }
  const reserved =
    booking?.spots.filter((spot) => spot.status === "mine_reserved") ?? [];
  const remaining = Math.max(
    0,
    (booking?.authorized_count ?? 0) - reserved.length,
  );
  function toggle(id: string) {
    if (expires && seconds > 0) return;
    setSelected((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : current.length < remaining
          ? [...current, id]
          : current,
    );
  }
  return (
    <main className="booking-page">
      <header className="booking-header">
        <div className="booking-brand">Calpulli Tonalehqueh</div>
        <span>Vendor spots</span>
      </header>
      <div className="booking-content">
        {preview && (
          <div className="booking-preview" role="note">
            Preview only. No email is sent and no spots are reserved.
            <nav className="booking-preview-nav" aria-label="Preview screens">
              {(
                [
                  ["link", "Email"],
                  ["code", "Code"],
                  ["details", "Details"],
                  ["spots", "Spots"],
                  ["complete", "Confirmation"],
                ] as const
              ).map(([target, label]) => (
                <button
                  key={target}
                  type="button"
                  aria-current={step === target ? "step" : undefined}
                  onClick={() => {
                    setBooking(sample);
                    setSelected(target === "complete" ? ["1", "2"] : []);
                    setExpires(null);
                    setError("");
                    setNotice("");
                    setStep(target);
                  }}
                >
                  {label}
                </button>
              ))}
            </nav>
          </div>
        )}
        {booking?.event_year === 9999 && !preview && (
          <div className="booking-preview" role="note">
            Test workspace. These spots are fictional and do not reserve real
            event spaces.
          </div>
        )}
        <div className="booking-kicker">Mexica New Year / Vendor spots</div>
        {step === "link" && (
          <section className="booking-intro">
            <h1>Choose your vendor spots</h1>
            <p>
              We’ll send a verification code to the email on your application.
            </p>
            <div className="booking-info">
              <strong>Email address</strong>
              <p>{loadingInvitation ? "Loading…" : email || "Unavailable"}</p>
            </div>
            <p className="booking-hint">
              Is this email correct? If not, contact the event team to update
              it.
            </p>
            {!preview && !initialToken ? (
              <p role="alert">
                This link is missing or invalid. Please contact the event team
                for a new invitation.
              </p>
            ) : (
              <button
                className="booking-primary"
                disabled={busy || loadingInvitation || !email}
                onClick={() =>
                  void perform(async () => {
                    if (!preview)
                      await request("code", { token: initialToken });
                    setStep("code");
                  })
                }
              >
                {busy ? "Sending…" : "Send verification code"} <span>→</span>
              </button>
            )}
          </section>
        )}
        {step === "code" && (
          <section className="booking-intro">
            <h1>Check your email</h1>
            <p>Enter the six-digit code sent to {email}.</p>
            {preview && (
              <p className="booking-hint">
                For this preview, enter any six digits.
              </p>
            )}
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void perform(async () => {
                  if (preview) {
                    setBooking(sample);
                  } else {
                    const result = z
                      .object({ session_token: z.string() })
                      .parse(
                        await request("verify", { token: initialToken, code }),
                      );
                    setSession(result.session_token);
                    await load(result.session_token);
                  }
                  setStep("details");
                });
              }}
            >
              <label htmlFor="booking-code">Verification code</label>
              <input
                id="booking-code"
                autoComplete="one-time-code"
                inputMode="numeric"
                value={code}
                onChange={(event) =>
                  setCode(event.target.value.replace(/\D/g, "").slice(0, 6))
                }
                placeholder="000000"
                required
                minLength={6}
                maxLength={6}
              />
              <button
                className="booking-primary"
                disabled={busy || code.length !== 6}
              >
                {busy ? "Verifying…" : "Verify and continue"} <span>→</span>
              </button>
            </form>
            <button
              className="booking-text-button"
              disabled={busy}
              onClick={() =>
                void perform(async () => {
                  if (!preview) await request("code", { token: initialToken });
                  setNotice(
                    "If this invitation is valid, a code has been sent.",
                  );
                })
              }
            >
              Send another code
            </button>
          </section>
        )}
        {step === "details" && booking && (
          <section className="booking-intro">
            <h1>Check your details</h1>
            <p>
              Make sure these details are correct before choosing your spots.
            </p>
            <dl className="booking-details">
              <div>
                <dt>Vendor name</dt>
                <dd>{booking.vendor_name}</dd>
              </div>
              <div>
                <dt>Email</dt>
                <dd>{email}</dd>
              </div>
              <div>
                <dt>Event year</dt>
                <dd>
                  {booking.event_year === 9999
                    ? "Test workspace"
                    : booking.event_year}
                </dd>
              </div>
              <div>
                <dt>Approved spots</dt>
                <dd>{booking.authorized_count}</dd>
              </div>
            </dl>
            <p className="booking-hint">
              If anything looks wrong, contact the event team.
            </p>
            <button
              className="booking-primary"
              type="button"
              onClick={() => setStep("spots")}
            >
              Details are correct
            </button>
          </section>
        )}
        {(step === "spots" || step === "complete") && booking && (
          <section className="booking-selection">
            <div className="booking-selection-head">
              <div>
                <div className="booking-eyebrow">
                  {booking.event_year === 9999
                    ? "Test workspace"
                    : `${booking.event_year} vendor spots`}
                </div>
                <h1>
                  {step === "complete"
                    ? "Spots confirmed"
                    : "Choose your spots"}
                </h1>
                <p>
                  {step === "complete"
                    ? "Your selected spots are confirmed."
                    : `Welcome, ${booking.vendor_name}. Choose up to ${booking.authorized_count} ${booking.authorized_count === 1 ? "spot" : "spots"}.`}
                </p>
              </div>
              <div className="booking-summary">
                <span>Approved spots</span>
                <strong>
                  {booking.authorized_count}{" "}
                  {booking.authorized_count === 1 ? "spot" : "spots"}
                </strong>
                <small>Approved by the event team</small>
              </div>
            </div>
            {step === "complete" ? (
              <div className="booking-confirmed">
                <strong>
                  {booking.event_year === 9999
                    ? "Test reservation confirmed"
                    : "Reservation confirmed"}
                </strong>
                <p>
                  Spots{" "}
                  {(reserved.length
                    ? reserved.map((spot) => spot.id)
                    : selected
                  )
                    .map(
                      (id) =>
                        booking.spots.find((spot) => spot.id === id)?.label ??
                        id,
                    )
                    .join(", ")}
                </p>
                <p>
                  Keep this page for your records. Contact the event team if you
                  need help.
                </p>
              </div>
            ) : (
              <>
                {reserved.length > 0 && (
                  <div className="booking-confirmed">
                    <strong>Already reserved</strong>
                    <p>
                      Spots{" "}
                      {reserved.map((spot) => spot.label ?? spot.id).join(", ")}
                    </p>
                  </div>
                )}
                <div className="booking-grid-card">
                  <div className="booking-grid-title">
                    <div>
                      <h2>Available spots</h2>
                      <p>Choose from the open spots below.</p>
                    </div>
                    <div className="booking-legend">
                      <span>
                        <i className="available" /> Available
                      </span>
                      <span>
                        <i className="chosen" /> Selected
                      </span>
                      <span>
                        <i className="unavailable" /> Unavailable
                      </span>
                    </div>
                  </div>
                  <div className="booking-grid">
                    {booking.spots.map((spot) => {
                      const isSelected = selected.includes(spot.id);
                      const available =
                        spot.status === "available" || isSelected;
                      return (
                        <button
                          key={spot.id}
                          type="button"
                          className={`booking-spot ${isSelected ? "is-selected" : ""}`}
                          disabled={
                            !available ||
                            busy ||
                            Boolean(expires && seconds > 0)
                          }
                          aria-pressed={isSelected}
                          aria-label={`Spot ${spot.label ?? spot.id}${available ? "" : ", unavailable"}`}
                          onClick={() => toggle(spot.id)}
                        >
                          {spot.label ?? spot.id}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="booking-actions">
                  <div>
                    <strong>
                      {selected.length} of {remaining} remaining selected
                    </strong>
                    <p>
                      {expires && seconds > 0
                        ? `Your hold expires in ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}.`
                        : expires
                          ? "Your hold has expired. Refresh availability and select again."
                          : "Your spots will be held for five minutes once you continue."}
                    </p>
                  </div>
                  {expires && seconds > 0 ? (
                    <button
                      className="booking-primary"
                      disabled={busy}
                      onClick={() =>
                        void perform(async () => {
                          if (!preview)
                            await request(
                              "confirm",
                              { spot_ids: selected },
                              session,
                            );
                          if (!preview) await load(session);
                          setStep("complete");
                        })
                      }
                    >
                      {busy ? "Confirming…" : "Confirm reservation"}{" "}
                      <span>→</span>
                    </button>
                  ) : expires ? (
                    <button
                      className="booking-primary"
                      disabled={busy}
                      onClick={() =>
                        void perform(async () => {
                          if (!preview) await load(session);
                          else {
                            setSelected([]);
                            setExpires(null);
                          }
                        })
                      }
                    >
                      Refresh availability
                    </button>
                  ) : (
                    <button
                      className="booking-primary"
                      disabled={busy || selected.length === 0}
                      onClick={() =>
                        void perform(async () => {
                          if (preview)
                            setExpires(
                              new Date(Date.now() + 300000).toISOString(),
                            );
                          else {
                            const result = z
                              .object({ hold_expires_at: z.string() })
                              .parse(
                                await request(
                                  "hold",
                                  { spot_ids: selected },
                                  session,
                                ),
                              );
                            setExpires(result.hold_expires_at);
                          }
                        })
                      }
                    >
                      {busy ? "Holding…" : "Hold selected spots"} <span>→</span>
                    </button>
                  )}
                </div>
              </>
            )}
          </section>
        )}
        {error && (
          <p className="booking-error" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className="booking-notice" role="status">
            {notice}
          </p>
        )}
      </div>
      <footer className="booking-footer">
        CALPULLI TONALEHQUEH <span>Questions? Contact the event team.</span>
      </footer>
    </main>
  );
}
