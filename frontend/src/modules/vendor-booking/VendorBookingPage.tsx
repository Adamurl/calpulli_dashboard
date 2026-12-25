import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { z } from "zod";
import { Check, Clock, Minus, Plus, Printer, RotateCcw } from "lucide-react";
import { toast, Toaster } from "../../shared/ui/toast";
import background from "../../assets/Calpulli_Login_Background.jpg";
import icon from "../../assets/CT_logo.png";
import "../vendors/map/spotAssignments.css";
import parkMap from "../vendors/map/park-map.jpg";
import {
  MAP_BACKGROUND_BOUNDS,
  MAP_SPOT_LAYOUTS,
} from "../vendors/map/spotLayout";
import { ReceiptMap } from "./ReceiptMap";
import "./vendor-booking.css";

const initialMapZoom = 1.5;
const initialToken =
  location.pathname === "/vendor-spots" ? location.hash.slice(1) : "";

if (initialToken) history.replaceState(null, "", location.pathname);
const boundsSchema = z.object({
  left: z.number(),
  top: z.number(),
  width: z.number().positive(),
  height: z.number().positive(),
});
const spotSchema = z.object({
  id: z.string(),
  label: z.string().nullable(),
  status: z.string(),
  next_spot_id: z.string().nullish(),
  position: boundsSchema.extend({ rotation: z.number() }).nullish(),
  hold_expires_at: z.string().nullable().optional(),
});
const bookingSchema = z.object({
  server_now: z.string(),
  selection_expires_at: z.string().nullable(),
  session_expires_at: z.string().optional(),
  bounds: boundsSchema.nullish(),
  vendor_name: z.string(),
  event_year: z.number(),
  authorized_count: z.number().int().nonnegative(),
  spots: z.array(spotSchema),
});
type Booking = z.infer<typeof bookingSchema>;
type Step = "link" | "code" | "details" | "spots" | "complete";
const sample: Booking = {
  server_now: new Date().toISOString(),
  selection_expires_at: null,
  vendor_name: "Sample Vendor",
  event_year: 2027,
  authorized_count: 2,
  spots: MAP_SPOT_LAYOUTS.filter((spot) => /^\d+$/.test(spot.label)).map(
    (spot, index, spots) => {
      const next = spots[index + 1];
      return {
        next_spot_id:
          next &&
          Math.hypot(next.left - spot.left, next.top - spot.top) <=
            spot.width * 1.5
            ? next.label
            : null,
        id: spot.label,
        label: spot.label,
        status:
          index === 3 || index === 8 || index === 16 ? "reserved" : "available",
      };
    },
  ),
};

async function request(path: string, body?: unknown, session?: string) {
  const response = await fetch(`/api/v1/mny/booking/${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(session ? { Authorization: `Bearer ${session}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    referrerPolicy: "no-referrer",
  });
  if (session && [401, 403].includes(response.status))
    throw new Error("access_expired");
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
  const headerRef = useRef<HTMLElement>(null);
  const timerRef = useRef<HTMLDivElement>(null);
  const [timerInHeader, setTimerInHeader] = useState(false);
  const [toastTop, setToastTop] = useState(72);
  useLayoutEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    const update = () =>
      setToastTop(header.getBoundingClientRect().bottom + 12);
    const observer = new ResizeObserver(update);
    observer.observe(header);
    window.addEventListener("scroll", update, { passive: true });
    update();
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", update);
    };
  }, []);
  const [language, setLanguage] = useState<"en" | "es">("en");
  const t = (english: string, spanish: string) =>
    language === "es" ? spanish : english;
  const [step, setStep] = useState<Step>("link");
  const [mapZoom, setMapZoom] = useState(initialMapZoom);
  const [mapReset, setMapReset] = useState(0);
  const markerGroup = useRef<SVGGElement>(null);
  const drag = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const mapViewport = useRef<HTMLDivElement>(null);
  const previousZoom = useRef(initialMapZoom);
  useLayoutEffect(() => {
    const viewport = mapViewport.current;
    if (!viewport) return;
    const scale = mapZoom / previousZoom.current;
    previousZoom.current = mapZoom;
    viewport.scrollLeft =
      (viewport.scrollLeft + viewport.clientWidth / 2) * scale -
      viewport.clientWidth / 2;
    viewport.scrollTop =
      (viewport.scrollTop + viewport.clientHeight / 2) * scale -
      viewport.clientHeight / 2;
  }, [mapZoom]);
  const [email, setEmail] = useState(preview ? "v***@example.com" : "");
  const [loadingInvitation, setLoadingInvitation] = useState(
    !preview && !!initialToken,
  );
  const [code, setCode] = useState("");
  const [session, setSession] = useState("");
  const [booking, setBooking] = useState<Booking | null>(null);
  const adjacencyDialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [expires, setExpires] = useState<string | null>(null);
  const [deadline, setDeadline] = useState<number | null>(null);
  const [offset, setOffset] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(
    !preview && !initialToken
      ? "This link is unavailable. Contact the event team for a new invitation."
      : "",
  );
  const [notice, setNotice] = useState("");
  const translatedMessage = (message: string) => {
    if (language === "en") return message;
    const messages: Record<string, string> = {
      "Spots held. Confirm before the timer expires.":
        "Espacios apartados. Confirma antes de que venza el tiempo.",
      "Reservation saved. Confirmation email sent.":
        "Reserva guardada. Correo de confirmación enviado.",
      "Reservation saved. You can print your receipt below.":
        "Reserva guardada. Puedes imprimir tu comprobante a continuación.",
      "Reservation saved.": "Reserva guardada.",
      "Session expired. Request a new code to continue.":
        "La sesión venció. Solicita otro código para continuar.",
      "A spot is no longer available, or your hold has expired. Please refresh and try again.":
        "Un espacio ya no está disponible o el apartado venció. Actualiza la disponibilidad e inténtalo de nuevo.",
      "Please wait before trying again. If access remains unavailable, contact the event team for a new link.":
        "Espera antes de intentarlo de nuevo. Si aún no puedes entrar, pide un enlace nuevo al equipo del evento.",
      "We couldn't complete that request. Please try again or contact the event team.":
        "No pudimos completar la solicitud. Inténtalo de nuevo o comunícate con el equipo del evento.",
      "This link is unavailable. Contact the event team for a new invitation.":
        "Este enlace no está disponible. Pide una nueva invitación al equipo del evento.",
      "Something went wrong. Please try again.":
        "Ocurrió un problema. Inténtalo de nuevo.",
      "If this invitation is valid, a code has been sent.":
        "Si esta invitación es válida, se ha enviado un código.",
    };
    return (
      messages[message] ??
      t(
        "Something went wrong. Please try again.",
        "Ocurrió un problema. Inténtalo de nuevo.",
      )
    );
  };
  const intro = step === "link" || step === "code" || step === "details";
  const message = translatedMessage(error || notice);
  useEffect(() => {
    if (!error && !notice) return;
    const id = toast.add({
      type: error ? "error" : "success",
      title: <span role={error ? "alert" : "status"}>{message}</span>,
      timeout: error ? 8000 : 4500,
    });
    return () => toast.close(id);
  }, [error, notice, message]);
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
    const tick = () => setNow(Date.now());
    const timer = window.setInterval(tick, 1000);
    const reopen = () => {
      if (!preview) location.reload();
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) reopen();
    };
    window.addEventListener("hashchange", reopen);
    window.addEventListener("pageshow", restore);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      window.removeEventListener("hashchange", reopen);
      window.removeEventListener("pageshow", restore);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [preview]);
  function expireSession() {
    setSession("");
    setCode("");
    setSelected([]);
    setBooking(null);
    setExpires(null);
    setDeadline(null);
    setNotice("");
    setStep("link");
    setError("Session expired. Request a new code to continue.");
  }
  useLayoutEffect(() => {
    const update = () => {
      const timer = timerRef.current;
      const header = headerRef.current;
      setTimerInHeader(
        Boolean(
          timer &&
          header &&
          timer.getBoundingClientRect().bottom <=
            header.getBoundingClientRect().bottom -
              (timerInHeader && window.matchMedia("(max-width: 700px)").matches
                ? 28
                : 0),
        ),
      );
    };
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    update();
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [step, deadline, toastTop, timerInHeader]);
  const timeLeft =
    deadline === null
      ? null
      : Math.max(0, Math.ceil((deadline - now - offset) / 1000));
  useEffect(() => {
    if (timeLeft === 0 && !busy) expireSession();
  }, [timeLeft, busy]);
  const seconds = expires
    ? Math.max(0, Math.ceil((Date.parse(expires) - now - offset) / 1000))
    : 0;
  async function perform(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
    } catch (err) {
      if (err instanceof Error && err.message === "access_expired")
        return expireSession();
      if (
        session &&
        !expires &&
        err instanceof Error &&
        err.message.startsWith("A spot")
      ) {
        try {
          await load(session);
        } catch (refreshError) {
          if (
            refreshError instanceof Error &&
            refreshError.message === "access_expired"
          )
            return expireSession();
        }
      }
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
    const labels = new Set<string>();
    const duplicates = new Set<string>();
    for (const spot of data.spots) {
      const label = spot.label?.trim() || spot.id;
      if (labels.has(label)) duplicates.add(label);
      labels.add(label);
    }
    for (const spot of data.spots) {
      const label = spot.label?.trim() || spot.id;
      spot.label = duplicates.has(label) ? spot.id : label;
    }
    setBooking(data);
    setNow(Date.now());
    setOffset(Date.parse(data.server_now) - Date.now());
    const end = data.selection_expires_at ?? data.session_expires_at;
    setDeadline(end ? Date.parse(end) : null);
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
  const locked = busy || Boolean(expires) || timeLeft === 0;
  const bounds = booking?.bounds ?? MAP_BACKGROUND_BOUNDS;
  const markers =
    booking?.spots.flatMap((item) => {
      const position = item.position;
      if (position && booking.bounds)
        return [
          {
            ...position,
            rotateDeg: position.rotation,
            fontSize: "12",
            label: item.label ?? item.id,
            item,
          },
        ];
      if (!preview && booking.event_year !== 9999) return [];
      const label = item.label?.replace(/^Test /, "");
      const layout = MAP_SPOT_LAYOUTS.find(
        (spot) => spot.label === label && /^\d+$/.test(spot.label),
      );
      if (
        !layout ||
        booking.spots.some(
          (other) =>
            other.id !== item.id &&
            other.label?.replace(/^Test /, "") === label,
        )
      )
        return [];
      return [{ ...layout, item }];
    }) ?? [];
  useLayoutEffect(() => {
    const viewport = mapViewport.current;
    const spots = markerGroup.current;
    if (!viewport || !spots) return;
    const center = () => {
      const group = spots.getBoundingClientRect();
      const frame = viewport.getBoundingClientRect();
      viewport.scrollLeft +=
        group.left + group.width / 2 - (frame.left + frame.width / 2);
      viewport.scrollTop +=
        group.top + group.height / 2 - (frame.top + frame.height / 2);
    };
    center();
    const observer = new ResizeObserver(center);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [step, mapReset, markers.length]);
  const receiptSpots =
    step === "complete"
      ? (booking?.spots.filter(
          (spot) =>
            spot.status === "mine_reserved" || selected.includes(spot.id),
        ) ?? [])
      : [];
  const receiptLabels = receiptSpots
    .map((spot) => spot.label ?? spot.id)
    .join(", ");
  const receiptMarkers = markers.filter((marker) =>
    receiptSpots.includes(marker.item),
  );
  function toggle(id: string) {
    if (locked || !booking) return;
    const removing = selected.includes(id);
    if (!removing && selected.length >= remaining) return;
    const next = removing
      ? selected.filter((item) => item !== id)
      : [...selected, id];
    const group = new Set([...reserved.map((spot) => spot.id), ...next]);
    const ends = booking.spots.filter(
      (spot) =>
        group.has(spot.id) &&
        (!spot.next_spot_id || !group.has(spot.next_spot_id)),
    );
    if (next.length && ends.length > 1) {
      adjacencyDialog.current?.showModal();
      return;
    }
    setSelected(next);
  }
  return (
    <main
      className="booking-page"
      lang={language}
      style={
        { "--booking-header-height": `${toastTop - 12}px` } as CSSProperties
      }
    >
      <Toaster top={toastTop} />
      <header
        ref={headerRef}
        className={`booking-header${timerInHeader && step === "spots" ? " has-timer" : ""}`}
      >
        <div className="booking-brand">
          <img src={icon} alt="" />
          <span>Calpulli Tonalehqueh</span>
        </div>
        {timerInHeader && step === "spots" && timeLeft !== null && (
          <div className="booking-header-timer" role="timer">
            {t("Time left", "Tiempo restante")} {Math.floor(timeLeft / 60)}:
            {String(timeLeft % 60).padStart(2, "0")}
          </div>
        )}
        <div className="booking-header-actions">
          {preview && (
            <details
              className="booking-preview-menu"
              onClick={(event) => {
                if ((event.target as HTMLElement).closest("button")) {
                  event.currentTarget.open = false;
                  setNow(Date.now());
                  setDeadline(Date.now() + 600000);
                  setNotice("");
                }
              }}
            >
              <summary>Preview controls</summary>
              <div className="booking-preview" role="note">
                Preview only. No email is sent and no spots are reserved.
                <p>
                  The map uses the existing 2027 reference layout with fictional
                  availability.
                </p>
                <nav
                  className="booking-preview-nav"
                  aria-label="Preview screens"
                >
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
                        if (target !== "spots") setDeadline(null);
                        setStep(target);
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </nav>
                <nav
                  className="booking-preview-nav"
                  aria-label="Preview scenarios"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setBooking(sample);
                      setSelected(["1", "2"]);
                      setExpires(new Date(Date.now() + 300000).toISOString());
                      setError("");
                      setStep("spots");
                    }}
                  >
                    Active hold
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBooking(sample);
                      setSelected(["1", "2"]);
                      setExpires(new Date(Date.now() - 1000).toISOString());
                      setError("");
                      setStep("spots");
                    }}
                  >
                    Expired hold
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBooking({
                        ...sample,
                        spots: sample.spots.map((spot) =>
                          spot.id === "1"
                            ? { ...spot, status: "mine_reserved" }
                            : spot,
                        ),
                      });
                      setSelected([]);
                      setExpires(null);
                      setError("");
                      setStep("spots");
                    }}
                  >
                    Already reserved
                  </button>
                </nav>
                <nav
                  className="booking-preview-nav"
                  aria-label="Preview notifications"
                >
                  {(
                    [
                      [
                        "Code sent",
                        "success",
                        "If this invitation is valid, a code has been sent.",
                      ],
                      [
                        "Spots held",
                        "success",
                        "Spots held. Confirm before the timer expires.",
                      ],
                      ["Reservation saved", "success", "Reservation saved."],
                      [
                        "Session expired",
                        "error",
                        "Session expired. Request a new code to continue.",
                      ],
                      [
                        "Spot unavailable",
                        "error",
                        "A spot is no longer available, or your hold has expired. Please refresh and try again.",
                      ],
                      [
                        "Too many attempts",
                        "error",
                        "Please wait before trying again. If access remains unavailable, contact the event team for a new link.",
                      ],
                      [
                        "Request failed",
                        "error",
                        "We couldn't complete that request. Please try again or contact the event team.",
                      ],
                      [
                        "Invalid invitation",
                        "error",
                        "This link is unavailable. Contact the event team for a new invitation.",
                      ],
                      [
                        "Unexpected error",
                        "error",
                        "Something went wrong. Please try again.",
                      ],
                    ] as const
                  ).map(([label, type, text]) => (
                    <button
                      key={label}
                      type="button"
                      onClick={() => {
                        toast.add({
                          type,
                          title: (
                            <span role={type === "error" ? "alert" : "status"}>
                              {translatedMessage(text)}
                            </span>
                          ),
                          timeout: type === "error" ? 8000 : 4500,
                        });
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </nav>
              </div>
            </details>
          )}
          <button
            type="button"
            className="booking-language"
            onClick={() => setLanguage(language === "en" ? "es" : "en")}
            lang={language === "en" ? "es" : "en"}
          >
            {language === "en" ? "Español" : "English"}
          </button>
        </div>
      </header>
      <div className="booking-surface">
        <div className={intro ? "booking-split" : "booking-body"}>
          <div className="booking-content">
            {booking?.event_year === 9999 && !preview && (
              <div className="booking-preview" role="note">
                {t(
                  "Test workspace. These spots are fictional and do not reserve real event spaces.",
                  "Espacio de prueba. Estos lugares son ficticios y no reservan espacios reales.",
                )}
              </div>
            )}
            {intro && (
              <div className="booking-kicker">
                {booking?.event_year === 9999
                  ? t("Vendor spots", "Espacios para vendedores")
                  : t(
                      `${booking?.event_year ?? 2027} Mexica New Year Vendor Spot Selection`,
                      `Espacios para vendedores ${booking?.event_year ?? 2027}`,
                    )}
              </div>
            )}
            {step === "link" && (
              <section className="booking-intro">
                <h1>
                  {t("Choose your vendor spots", "Elige tus espacios de venta")}
                </h1>
                <p>
                  {t(
                    "We’ll send a verification code to the email on your application.",
                    "Enviaremos un código de verificación al correo de tu solicitud.",
                  )}
                </p>
                <div className="booking-info">
                  <strong>{t("Email address", "Correo electrónico")}</strong>
                  <p>
                    {loadingInvitation
                      ? t("Loading…", "Cargando…")
                      : email || t("Unavailable", "No disponible")}
                  </p>
                </div>
                <p className="booking-hint">
                  {!preview && !initialToken
                    ? t(
                        "Open your private invitation email to continue.",
                        "Abre el correo con tu invitación privada para continuar.",
                      )
                    : t(
                        "Is this email correct? If not, contact the event team to update it.",
                        "¿Es correcto este correo? Si no, comunícate con el equipo del evento para cambiarlo.",
                      )}
                </p>
                {(preview || initialToken) && (
                  <button
                    className="booking-primary"
                    disabled={busy || loadingInvitation || !email}
                    onClick={() =>
                      void perform(async () => {
                        if (!preview)
                          await request("code", { token: initialToken });
                        setStep("code");
                        if (!preview)
                          setNotice(
                            "If this invitation is valid, a code has been sent.",
                          );
                      })
                    }
                  >
                    {busy
                      ? t("Sending…", "Enviando…")
                      : t(
                          "Send verification code",
                          "Enviar código de verificación",
                        )}{" "}
                    <span>→</span>
                  </button>
                )}
              </section>
            )}
            {step === "code" && (
              <section className="booking-intro">
                <h1>{t("Check your email", "Revisa tu correo")}</h1>
                <p>
                  {t(
                    "Enter the six-digit code sent to",
                    "Ingresa el código de seis dígitos enviado a",
                  )}{" "}
                  {email}.
                </p>
                {preview && (
                  <p className="booking-hint">
                    {t(
                      "For this preview, enter any six digits.",
                      "En esta vista previa, ingresa cualquier número de seis dígitos.",
                    )}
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
                            await request("verify", {
                              token: initialToken,
                              code,
                            }),
                          );
                        setSession(result.session_token);
                        try {
                          await load(result.session_token);
                        } catch (err) {
                          setSession("");
                          setCode("");
                          setStep("link");
                          throw err;
                        }
                      }
                      setCode("");
                      setStep("details");
                    });
                  }}
                >
                  <label htmlFor="booking-code">
                    {t("Verification code", "Código de verificación")}
                  </label>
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
                    {busy
                      ? t("Verifying…", "Verificando…")
                      : t("Verify and continue", "Verificar y continuar")}{" "}
                    <span>→</span>
                  </button>
                </form>
                <button
                  className="booking-text-button"
                  disabled={busy}
                  onClick={() =>
                    void perform(async () => {
                      if (!preview)
                        await request("code", { token: initialToken });
                      setNotice(
                        "If this invitation is valid, a code has been sent.",
                      );
                    })
                  }
                >
                  {t("Send another code", "Enviar otro código")}
                </button>
              </section>
            )}
            {step === "details" && booking && (
              <section className="booking-intro">
                <h1>{t("Check your details", "Revisa tus datos")}</h1>
                <p>
                  {t(
                    "Make sure these details are correct before choosing your spots.",
                    "Confirma que estos datos sean correctos antes de elegir tus espacios.",
                  )}
                </p>
                <dl className="booking-details">
                  <div>
                    <dt>{t("Vendor name", "Nombre del vendedor")}</dt>
                    <dd>{booking.vendor_name}</dd>
                  </div>
                  <div>
                    <dt>{t("Email", "Correo electrónico")}</dt>
                    <dd>{email}</dd>
                  </div>
                  <div>
                    <dt>{t("Event year", "Año del evento")}</dt>
                    <dd>
                      {booking.event_year === 9999
                        ? t("Test workspace", "Espacio de prueba")
                        : booking.event_year}
                    </dd>
                  </div>
                  <div>
                    <dt>{t("Approved spots", "Espacios aprobados")}</dt>
                    <dd>{booking.authorized_count}</dd>
                  </div>
                </dl>
                <p className="booking-hint">
                  {t(
                    "If anything looks wrong, contact the event team. Once you start, you have up to 10 minutes to choose and confirm.",
                    "Si algún dato es incorrecto, comunícate con el equipo del evento. Al iniciar tendrás hasta 10 minutos para elegir y confirmar.",
                  )}
                </p>
                <button
                  className="booking-primary"
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void perform(async () => {
                      if (remaining === 0) {
                        setStep("complete");
                        return;
                      }
                      if (preview) {
                        setNow(Date.now());
                        setDeadline(Date.now() + 600000);
                      } else {
                        await request("start", {}, session);
                        const current = await load(session);
                        if (!current.selection_expires_at)
                          throw new Error("access_expired");
                      }
                      setStep("spots");
                    })
                  }
                >
                  {remaining === 0
                    ? t("View reservation", "Ver reserva")
                    : t(
                        "Confirm details and start 10-minute timer",
                        "Confirmar datos e iniciar 10 minutos",
                      )}
                </button>
              </section>
            )}
            {step === "complete" && booking && (
              <section className="booking-receipt">
                <div className="booking-eyebrow">
                  {booking.event_year === 9999
                    ? t("Test workspace", "Espacio de prueba")
                    : t(
                        `${booking.event_year} Mexica New Year`,
                        `Año Nuevo Mexica ${booking.event_year}`,
                      )}
                </div>
                <h1>
                  <Check size={22} aria-hidden="true" />
                  {booking.event_year === 9999
                    ? t(
                        "Test reservation confirmed",
                        "Reserva de prueba confirmada",
                      )
                    : t("Reservation confirmed", "Reserva confirmada")}
                </h1>
                {preview && (
                  <p>
                    {t(
                      "Preview only. No spots were reserved.",
                      "Vista previa. No se reservó ningún espacio.",
                    )}
                  </p>
                )}
                <dl className="booking-details">
                  <div>
                    <dt>{t("Vendor name", "Nombre del vendedor")}</dt>
                    <dd>{booking.vendor_name}</dd>
                  </div>
                  <div>
                    <dt>{t("Reserved spots", "Espacios reservados")}</dt>
                    <dd>{receiptLabels}</dd>
                  </div>
                </dl>
                {receiptMarkers.length > 0 &&
                receiptMarkers.length === receiptSpots.length ? (
                  <ReceiptMap
                    bounds={bounds}
                    markers={receiptMarkers}
                    label={t(
                      `Map of reserved spots ${receiptLabels}`,
                      `Mapa de espacios reservados ${receiptLabels}`,
                    )}
                  />
                ) : (
                  <p>
                    {t(
                      "A map is unavailable for these spots.",
                      "No hay un mapa disponible para estos espacios.",
                    )}
                  </p>
                )}
                <button
                  type="button"
                  className="booking-primary"
                  onClick={() => window.print()}
                >
                  <Printer size={16} aria-hidden="true" />
                  {t("Print or save as PDF", "Imprimir o guardar como PDF")}
                </button>
              </section>
            )}
            {step === "spots" && booking && (
              <section className="booking-selection">
                <div className="booking-selection-head">
                  <div>
                    <div className="booking-eyebrow">
                      {booking.event_year === 9999
                        ? t("Test workspace", "Espacio de prueba")
                        : t(
                            `${booking.event_year} Mexica New Year Vendor Spot Selection`,
                            `Espacios para vendedores ${booking.event_year}`,
                          )}
                    </div>
                    <h1>{t("Choose your spots", "Elige tus espacios")}</h1>
                    <p>
                      {t(
                        `Welcome, ${booking.vendor_name}. Choose up to ${booking.authorized_count} ${booking.authorized_count === 1 ? "spot" : "spots next to each other"}. Holds last up to 5 minutes and end when the timer runs out.`,
                        `Bienvenido/a, ${booking.vendor_name}. Elige hasta ${booking.authorized_count} ${booking.authorized_count === 1 ? "espacio" : "espacios contiguos"}. El apartado dura hasta 5 minutos y termina al agotarse el tiempo.`,
                      )}
                    </p>
                  </div>
                  <div className="booking-summary">
                    <span>{t("Approved spots", "Espacios aprobados")}</span>
                    <strong>
                      {booking.authorized_count}{" "}
                      {booking.authorized_count === 1
                        ? t("spot", "espacio")
                        : t("spots", "espacios")}
                    </strong>
                    <small>
                      {t(
                        "Approved by the event team",
                        "Aprobados por el equipo del evento",
                      )}
                    </small>
                  </div>
                </div>
                {timeLeft !== null && (
                  <div
                    ref={timerRef}
                    className="booking-timer"
                    role={timerInHeader ? undefined : "timer"}
                    aria-hidden={timerInHeader}
                  >
                    {t("Time left", "Tiempo restante")}{" "}
                    {Math.floor(timeLeft / 60)}:
                    {String(timeLeft % 60).padStart(2, "0")}
                  </div>
                )}
                {reserved.length > 0 && (
                  <div className="booking-confirmed">
                    <strong>{t("Already reserved", "Ya reservados")}</strong>
                    <p>
                      {t("Spots", "Espacios")}{" "}
                      {reserved.map((spot) => spot.label ?? spot.id).join(", ")}
                    </p>
                  </div>
                )}
                <dialog
                  ref={adjacencyDialog}
                  className="booking-adjacency"
                  aria-labelledby="adjacency-title"
                  aria-describedby="adjacency-help"
                >
                  <h2 id="adjacency-title">
                    {t(
                      "Choose spots next to each other",
                      "Elige espacios uno al lado del otro",
                    )}
                  </h2>
                  <p id="adjacency-help">
                    {t(
                      "Keep your spots together in one row, with no gaps. You can add or remove a spot at either end.",
                      "Elige espacios seguidos en la misma fila, sin dejar huecos. Puedes agregar o quitar un espacio en cualquiera de los extremos.",
                    )}
                  </p>
                  <form method="dialog">
                    <button className="booking-primary">
                      {t("Got it", "Entendido")}
                    </button>
                  </form>
                </dialog>
                <div className="booking-grid-card">
                  <div className="booking-grid-title">
                    <div>
                      <h2>{t("Available spots", "Espacios disponibles")}</h2>
                      {!preview && !expires && (
                        <button
                          type="button"
                          className="booking-text-button"
                          disabled={busy}
                          onClick={() =>
                            void perform(async () => {
                              await load(session);
                            })
                          }
                        >
                          {t(
                            "Refresh availability and clear picks",
                            "Actualizar disponibilidad y borrar selección",
                          )}
                        </button>
                      )}
                    </div>
                    <div className="booking-actions">
                      <div>
                        <strong>
                          {t(
                            `${selected.length} of ${remaining} remaining selected`,
                            `${selected.length} de ${remaining} espacios restantes seleccionados`,
                          )}
                        </strong>
                        {selected.length > 0 && (
                          <div>
                            {t("Selected spots", "Espacios seleccionados")}:{" "}
                            {selected
                              .map(
                                (id) =>
                                  booking.spots.find((spot) => spot.id === id)
                                    ?.label ?? id,
                              )
                              .join(", ")}
                          </div>
                        )}
                        {expires && (
                          <p>
                            {seconds > 0
                              ? t(
                                  `Your hold expires in ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}.`,
                                  `Tu apartado vence en ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}.`,
                                )
                              : t(
                                  "Your hold has expired. Refresh availability and select again.",
                                  "Tu apartado venció. Actualiza la disponibilidad y selecciona de nuevo.",
                                )}
                          </p>
                        )}
                      </div>
                      {expires && seconds > 0 ? (
                        <button
                          className="booking-primary"
                          disabled={busy}
                          onClick={() =>
                            void perform(async () => {
                              let receiptNotice = "Reservation saved.";
                              if (!preview) {
                                try {
                                  const result = await request(
                                    "confirm",
                                    { spot_ids: selected },
                                    session,
                                  );
                                  receiptNotice =
                                    result?.email_status === "sent"
                                      ? "Reservation saved. Confirmation email sent."
                                      : "Reservation saved. You can print your receipt below.";
                                } catch (err) {
                                  if (
                                    err instanceof Error &&
                                    err.message === "access_expired"
                                  )
                                    throw err;
                                  const latest = await load(session);
                                  if (
                                    !selected.every((id) =>
                                      latest.spots.some(
                                        (spot) =>
                                          spot.id === id &&
                                          spot.status === "mine_reserved",
                                      ),
                                    )
                                  )
                                    throw err;
                                }
                              }
                              setStep("complete");
                              setNotice(receiptNotice);
                            })
                          }
                        >
                          <Check size={14} aria-hidden="true" />
                          {busy
                            ? t("Confirming…", "Confirmando…")
                            : t("Confirm reservation", "Confirmar reserva")}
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
                          <RotateCcw size={14} aria-hidden="true" />
                          {t(
                            "Refresh availability",
                            "Actualizar disponibilidad",
                          )}
                        </button>
                      ) : (
                        <button
                          className="booking-primary"
                          disabled={busy || selected.length === 0}
                          onClick={() =>
                            void perform(async () => {
                              if (preview)
                                setExpires(
                                  new Date(
                                    Math.min(
                                      Date.now() + 300000,
                                      deadline ?? Infinity,
                                    ),
                                  ).toISOString(),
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
                              setNotice(
                                "Spots held. Confirm before the timer expires.",
                              );
                            })
                          }
                        >
                          <Clock size={14} aria-hidden="true" />
                          {busy
                            ? t("Holding…", "Apartando…")
                            : t(
                                "Hold selected spots",
                                "Apartar espacios seleccionados",
                              )}
                        </button>
                      )}
                    </div>
                  </div>
                  <div
                    className={
                      markers.length ? "booking-picker" : "booking-list-only"
                    }
                  >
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
                              locked ||
                              (!isSelected && selected.length >= remaining)
                            }
                            aria-pressed={isSelected}
                            aria-label={`${t("Spot", "Espacio")} ${spot.label ?? spot.id}${available ? "" : t(", unavailable", ", no disponible")}`}
                            onClick={() => toggle(spot.id)}
                          >
                            {spot.label ?? spot.id}
                          </button>
                        );
                      })}
                    </div>
                    {markers.length > 0 && (
                      <div className="booking-map-panel">
                        <div className="spot-map-toolbar">
                          <h3>{t("Spot map", "Mapa de espacios")}</h3>
                          <div className="spot-map-controls">
                            <button
                              type="button"
                              className="button spot-reset"
                              aria-label={t("Reset map", "Restablecer mapa")}
                              onClick={() => {
                                setMapZoom(initialMapZoom);
                                setMapReset((count) => count + 1);
                              }}
                            >
                              <RotateCcw size={13} />
                              {t("Reset", "Restablecer")}
                            </button>
                            <div className="spot-zoom-group">
                              <button
                                type="button"
                                className="icon-button"
                                aria-label={t("Zoom out", "Alejar mapa")}
                                disabled={mapZoom <= 1}
                                onClick={() =>
                                  setMapZoom((value) =>
                                    Math.max(1, value - 0.25),
                                  )
                                }
                              >
                                <Minus size={14} />
                              </button>
                              <button
                                type="button"
                                className="icon-button"
                                aria-label={t("Zoom in", "Acercar mapa")}
                                disabled={mapZoom >= 3}
                                onClick={() =>
                                  setMapZoom((value) =>
                                    Math.min(3, value + 0.25),
                                  )
                                }
                              >
                                <Plus size={14} />
                              </button>
                            </div>
                          </div>
                        </div>
                        <div
                          ref={mapViewport}
                          className="booking-preview-map spot-map-viewport"
                          tabIndex={0}
                          onPointerDown={(event) => {
                            if (
                              !event.isPrimary ||
                              event.button !== 0 ||
                              (event.target as Element).closest(".spot-marker")
                            )
                              return;
                            const viewport = event.currentTarget;
                            viewport.setPointerCapture(event.pointerId);
                            drag.current = {
                              pointerId: event.pointerId,
                              x: viewport.scrollLeft + event.clientX,
                              y: viewport.scrollTop + event.clientY,
                            };
                          }}
                          onPointerMove={(event) => {
                            const start = drag.current;
                            if (start?.pointerId !== event.pointerId) return;
                            event.currentTarget.scrollTo(
                              start.x - event.clientX,
                              start.y - event.clientY,
                            );
                          }}
                          onLostPointerCapture={() => {
                            drag.current = null;
                          }}
                          aria-label={t("Spot map", "Mapa de espacios")}
                        >
                          <svg
                            viewBox={`${bounds.left} ${bounds.top} ${bounds.width} ${bounds.height}`}
                            role="img"
                            aria-label={
                              preview
                                ? "2027 park map with fictional spot availability"
                                : t(
                                    "Vendor spot map",
                                    "Mapa de espacios para vendedores",
                                  )
                            }
                            style={{ width: `${mapZoom * 100}%` }}
                          >
                            <image
                              href={parkMap}
                              x={bounds.left}
                              y={bounds.top}
                              width={bounds.width}
                              height={bounds.height}
                            />
                            <g ref={markerGroup}>
                              {markers.map((spot) => {
                                const state = spot.item;
                                const chosen = selected.includes(state.id);
                                const available =
                                  state?.status === "available" || chosen;
                                return (
                                  <g
                                    key={state.id}
                                    transform={`translate(${spot.left} ${spot.top}) rotate(${spot.rotateDeg ?? 0})`}
                                    className={`spot-marker ${chosen ? "assigned selected" : available ? "free" : "unavailable"}`}
                                    role="button"
                                    tabIndex={available && !locked ? 0 : -1}
                                    aria-label={`${t("Map spot", "Espacio en el mapa")} ${spot.label}${available ? "" : t(", unavailable", ", no disponible")}`}
                                    aria-disabled={
                                      !available ||
                                      locked ||
                                      (!chosen && selected.length >= remaining)
                                    }
                                    aria-pressed={chosen}
                                    onClick={() => {
                                      if (available && !locked)
                                        toggle(state.id);
                                    }}
                                    onKeyDown={(event) => {
                                      if (
                                        (event.key === "Enter" ||
                                          event.key === " ") &&
                                        available &&
                                        !locked
                                      ) {
                                        event.preventDefault();
                                        toggle(state.id);
                                      }
                                    }}
                                  >
                                    <rect
                                      width={spot.width}
                                      height={spot.height}
                                      rx="3"
                                    />
                                    <text
                                      x={spot.width / 2}
                                      y={spot.height / 2}
                                      textAnchor="middle"
                                      dominantBaseline="central"
                                      fontSize={spot.fontSize}
                                    >
                                      {spot.label}
                                    </text>
                                  </g>
                                );
                              })}
                            </g>
                          </svg>
                        </div>
                        <div className="spot-map-legend">
                          <span>
                            <i className="free" />{" "}
                            {t("Available", "Disponible")}
                          </span>
                          <span>
                            <i className="assigned" />{" "}
                            {t("Selected", "Seleccionado")}
                          </span>
                          <span>
                            <i className="unavailable" />{" "}
                            {t("Unavailable", "No disponible")}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </section>
            )}
          </div>
          {intro && (
            <div className="login-background" aria-hidden="true">
              <img src={background} alt="" />
            </div>
          )}
        </div>
        <footer className="booking-footer">
          CALPULLI TONALEHQUEH{" "}
          <span>
            {t(
              "Questions? Contact the event team.",
              "¿Preguntas? Comunícate con el equipo del evento.",
            )}
          </span>
        </footer>
      </div>
    </main>
  );
}
