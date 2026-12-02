import { formatClientPhone, optionalText } from "../display";
import { vendorBoothPrice } from "../vendorPricing";
import { useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import {
  ChevronDown,
  ChevronUp,
  Check,
  Circle,
  ClipboardCheck,
  Facebook,
  Globe,
  Instagram,
  Mail,
  MoreHorizontal,
  Pencil,
  Phone,
  X,
} from "lucide-react";
import { ApiError, apiFetch } from "../api";
import {
  spotCountForSpace,
  vendorCommentSchema,
  vendorDetailSchema,
  vendorStages,
  vendorTypeLabel,
} from "../vendorData";
import type { VendorComment, VendorDetail } from "../vendorData";
import {
  vendorAddressLines,
  vendorCategoryOptions,
  vendorTypeOptions,
} from "../vendorDisplay";
import { CommentComposer } from "./CommentComposer";
import { EditConfirmationBar } from "./EditConfirmationBar";
import { beforeWorkspaceNavigation } from "../navigationGuard";
import { OutlookMailbox } from "./OutlookMailbox";
import { Modal } from "./ui";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuRadioItemIndicator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";

const profileFields = [
  ["business_name", "Business name"],
  ["category", "Vendor type"],
  ["requested_space", "Requested space"],
  ["contact_name", "Contact name"],
  ["email", "Email"],
  ["phone", "Phone"],
  ["mailing_address", "Business address"],
  ["website", "Website"],
  ["instagram", "Instagram"],
  ["facebook", "Facebook"],
  ["follower_count", "Total followers"],
] as const;
type ProfileField = (typeof profileFields)[number][0];
type Profile = Record<ProfileField, string | null>;
type VendorPatch = Partial<Omit<Profile, "follower_count">> & {
  follower_count?: number | null;
  expected_category?: string | null;
  payment_subtotal_cents?: number | null;
  payment_discount_cents?: number | null;
  payment_paid_cents?: number | null;
};
type ProfileFieldList = readonly (readonly [ProfileField, string])[];
const contactFields = [
  ["contact_name", "Contact name"],
  ["email", "Email"],
  ["phone", "Phone"],
  ["mailing_address", "Business address"],
] as const satisfies ProfileFieldList;
const onlineFields = [
  ["website", "Website"],
  ["instagram", "Instagram"],
  ["facebook", "Facebook"],
  ["follower_count", "Total followers"],
] as const satisfies ProfileFieldList;

const submittedDateTime = new Intl.DateTimeFormat("en-US", {
  dateStyle: "long",
  timeStyle: "short",
});

const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {};
}

function text(value: unknown) {
  return typeof value === "string" ? value.trim() || null : null;
}

function amount(value: unknown) {
  const raw = typeof value === "number" ? value : text(value);
  return raw !== null && Number.isFinite(Number(raw))
    ? money.format(Number(raw))
    : null;
}

function timestamp(value: unknown) {
  const raw = text(value);
  if (!raw) return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

function webLink(value: string, platform?: "instagram" | "facebook") {
  const handle = /^@?[\w.]+$/.test(value);
  const candidate =
    platform && handle
      ? `https://www.${platform}.com/${value.replace(/^@/, "")}`
      : /^[a-z][a-z\d+.-]*:/i.test(value)
        ? value
        : `https://${value}`;
  try {
    const url = new URL(candidate);
    return ["http:", "https:"].includes(url.protocol) &&
      url.hostname.includes(".") &&
      !url.username &&
      !url.password
      ? url.href
      : undefined;
  } catch {
    return undefined;
  }
}

function instagramDisplay(value: string) {
  if (/^@?[\w.]+$/.test(value)) return `@${value.replace(/^@/, "")}`;
  const href = webLink(value, "instagram");
  if (!href) return value;
  const url = new URL(href);
  const match = url.pathname.match(/^\/([\w.]+)\/?$/);
  return /^(?:www\.)?instagram\.com$/i.test(url.hostname) && match
    ? `@${match[1]}`
    : value;
}

function FactRows({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl>
      {rows.map(([label, value]) => (
        <div className="fact-pair" key={label}>
          <dt>{label}</dt>
          <dd>
            {(typeof value === "string" ? optionalText(value) : value) ?? "-"}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function VendorEdit({
  title,
  fields,
  profile,
  close,
  save,
  saving,
  error,
}: {
  title: string;
  fields: ProfileFieldList;
  profile: Profile;
  close: () => void;
  save: (changes: VendorPatch) => void;
  saving: boolean;
  error: string;
}) {
  const [draft, setDraft] = useState(profile);
  const changed = fields.some(
    ([field]) => (draft[field] ?? "") !== (profile[field] ?? ""),
  );

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const changes: VendorPatch = {};
    for (const [field] of fields) {
      const original = profile[field] ?? "";
      const value = text(draft[field]);
      if ((value ?? "") === original) continue;
      if (field === "follower_count") {
        changes.follower_count = value === null ? null : Number(value);
      } else {
        changes[field] = value;
      }
    }
    if (Object.keys(changes).length) save(changes);
    else close();
  }

  return (
    <Modal title={title} close={close} wide>
      <form onSubmit={submit}>
        <fieldset
          className="composer-body vendor-edit-fields"
          disabled={saving}
        >
          {fields.map(([field, label]) => (
            <label key={field}>
              {label}
              {field === "mailing_address" ? (
                <textarea
                  name={field}
                  value={draft[field] ?? ""}
                  onChange={(event) =>
                    setDraft({ ...draft, [field]: event.currentTarget.value })
                  }
                  maxLength={500}
                  rows={3}
                />
              ) : (
                <input
                  name={field}
                  type={field === "follower_count" ? "number" : "text"}
                  min={field === "follower_count" ? 0 : undefined}
                  max={field === "follower_count" ? 2147483647 : undefined}
                  step={field === "follower_count" ? 1 : undefined}
                  value={draft[field] ?? ""}
                  onChange={(event) =>
                    setDraft({ ...draft, [field]: event.currentTarget.value })
                  }
                  inputMode={
                    field === "email"
                      ? "email"
                      : field === "phone"
                        ? "tel"
                        : undefined
                  }
                  maxLength={500}
                />
              )}
            </label>
          ))}
        </fieldset>
        <div className="modal-footer">
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div>
            <button
              className="button vendor-modal-cancel"
              type="button"
              onClick={close}
            >
              Cancel
            </button>
            <button
              className="button vendor-modal-save"
              disabled={saving || !changed}
            >
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

function VendorActivity({
  submitted,
  created,
  accepted,
  comments,
  importedNotes,
  staffName,
  commentPath,
}: {
  submitted: Date | null;
  created: Date | null;
  accepted: Date | null;
  comments: VendorComment[];
  importedNotes: string[];
  staffName: string;
  commentPath: `/api/v1/${string}`;
}) {
  const [posted, setPosted] = useState<VendorComment[]>([]);
  const [draft, setDraft] = useState("");
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState("");
  const entries = [
    {
      id: "submitted",
      title: "Application received",
      at: submitted,
      kind: "created",
      body: null,
    },
    {
      id: "created",
      title: "Vendor record created",
      at: created,
      kind: "created",
      body: null,
    },
    {
      id: "accepted",
      title: "Acceptance email sent",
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
    .sort((a, b) => b.at.getTime() - a.at.getTime());

  async function post(body: string) {
    setError("");
    setPosting(true);
    try {
      const response = await apiFetch(commentPath, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body }),
      });
      const comment = vendorCommentSchema.parse(await response.json());
      setPosted((current) => [...current, comment]);
      setDraft("");
    } catch (failure) {
      setError(
        failure instanceof ApiError
          ? failure.message
          : "Unable to post the comment. Try again.",
      );
    } finally {
      setPosting(false);
    }
  }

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
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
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
    </div>
  );
}

export function VendorRecord({
  initial,
  categories,
  staffName,
  path,
  decisionPath,
  commentPath,
  move,
  setHeaderActions,
  onSaved,
}: {
  initial: VendorDetail;
  categories: string[];
  staffName: string;
  path: `/api/v1/${string}`;
  decisionPath: `/api/v1/${string}`;
  commentPath: `/api/v1/${string}`;
  move: (id: string) => void;
  setHeaderActions: (actions: ReactNode) => void;
  onSaved: () => void;
}) {
  const [vendor, setVendor] = useState(initial);
  const [pricingTime, setPricingTime] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setPricingTime(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);
  const moveRef = useRef(move);
  moveRef.current = move;
  const [view, setView] = useState<"Activity" | "Email thread">("Activity");
  const [editOpen, setEditOpen] = useState(false);
  const [paymentEdit, setPaymentEdit] = useState<"details" | "partial" | null>(
    null,
  );
  const [paymentDiscount, setPaymentDiscount] = useState("");
  const [paymentPaid, setPaymentPaid] = useState("");
  const [sectionEdit, setSectionEdit] = useState<"contact" | "online" | null>(
    null,
  );
  const [categoryDraft, setCategoryDraft] = useState<string | null | undefined>(
    undefined,
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const decision = record(vendor.responses.decision);
  const legacy = record(vendor.responses.legacy_vendor);
  const staff = record(vendor.responses.staff_details);
  const submitted = timestamp(vendor.submitted_at ?? legacy.submitted_at);
  const accepted = timestamp(legacy.acceptance_email_sent_at);
  const importedNotes = [
    ...new Set(
      [
        text(staff.staff_note),
        text(legacy.internal_notes),
        text(legacy.additional_notes),
      ].filter((note) => note !== null),
    ),
  ];
  const comments = Array.isArray(initial.responses.comments)
    ? initial.responses.comments.flatMap((entry) => {
        const parsed = vendorCommentSchema.safeParse(entry);
        return parsed.success ? [parsed.data] : [];
      })
    : [];
  const contactName = optionalText(vendor.contact_name);
  const contactEmail = optionalText(vendor.email);
  const contactPhone = optionalText(vendor.phone);
  const mailingAddress = optionalText(
    "mailing_address" in staff
      ? text(staff.mailing_address)
      : text(vendor.responses.mailing_address ?? legacy.mailing_address),
  );
  const addressLines = vendorAddressLines(mailingAddress);
  const activeCategory =
    categoryDraft === undefined ? vendor.category : categoryDraft;
  const displayedType = vendorTypeLabel(activeCategory) ?? "Not specified";
  const categoryChanged =
    categoryDraft !== undefined && categoryDraft !== vendor.category;
  useEffect(() => {
    if (!categoryChanged) return;
    const guard = (event: Event) => {
      if (!window.confirm("Discard the unsaved vendor type change?"))
        event.preventDefault();
    };
    const unload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener(beforeWorkspaceNavigation, guard);
    window.addEventListener("beforeunload", unload);
    return () => {
      window.removeEventListener(beforeWorkspaceNavigation, guard);
      window.removeEventListener("beforeunload", unload);
    };
  }, [categoryChanged]);
  const typeOptions = vendorTypeOptions([
    ...vendorCategoryOptions.map(([key]) => key),
    ...categories,
    vendor.category,
  ]);
  const phoneLink = contactPhone?.replace(/[^+\d]/g, "");
  const profile: Profile = {
    business_name: vendor.business_name,
    category: vendor.category,
    contact_name: vendor.contact_name,
    email: vendor.email,
    phone: vendor.phone,
    requested_space:
      "requested_space" in staff
        ? text(staff.requested_space)
        : text(vendor.responses.booth_size_requested ?? legacy.requested_space),
    website:
      "website" in staff
        ? text(staff.website)
        : text(vendor.responses.website ?? legacy.website),
    instagram:
      "instagram" in staff
        ? text(staff.instagram)
        : text(vendor.responses.instagram ?? legacy.instagram),
    facebook:
      "facebook" in staff
        ? text(staff.facebook)
        : text(vendor.responses.facebook ?? legacy.facebook),
    mailing_address:
      "mailing_address" in staff
        ? text(staff.mailing_address)
        : text(vendor.responses.mailing_address ?? legacy.mailing_address),
    follower_count:
      vendor.follower_count === null ? null : String(vendor.follower_count),
  };
  const requestedCount =
    "requested_spot_count" in staff
      ? vendor.requested_spot_count
      : (spotCountForSpace(profile.requested_space) ??
        vendor.requested_spot_count);
  const merchandise = optionalText(
    text(vendor.responses.merchandise ?? legacy.merchandise),
  );
  const links = [
    {
      label: "Instagram",
      Icon: Instagram,
      value: profile.instagram
        ? instagramDisplay(profile.instagram)
        : undefined,
      href: profile.instagram
        ? webLink(profile.instagram, "instagram")
        : undefined,
    },
    {
      label: "Facebook",
      Icon: Facebook,
      value: optionalText(profile.facebook),
      href: profile.facebook
        ? webLink(profile.facebook, "facebook")
        : undefined,
    },
    {
      label: "Website",
      Icon: Globe,
      value: optionalText(profile.website),
      href: profile.website ? webLink(profile.website) : undefined,
    },
  ];
  const spots = new Map<string, Record<string, unknown>>(
    (vendor.assigned_spot_labels ?? []).map((label) => [label, {}]),
  );
  const linked = vendor.responses.linked_spots;
  if (Array.isArray(linked)) {
    for (const entry of linked) {
      const spot = record(record(entry).spot);
      const label =
        typeof spot.label === "number" ? String(spot.label) : text(spot.label);
      if (label) spots.set(label, spot);
    }
  }
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(pricingTime));
  const boothPrice = vendorBoothPrice(
    vendor.category,
    profile.requested_space,
    vendor.event_year,
    today,
  );
  const subtotal =
    typeof staff.payment_subtotal_cents === "number"
      ? staff.payment_subtotal_cents
      : legacy.amount_paid != null && !("payment_paid_cents" in staff)
        ? null
        : boothPrice;
  const discount =
    typeof staff.payment_discount_cents === "number"
      ? staff.payment_discount_cents
      : null;
  const total =
    subtotal === null ? null : Math.max(0, subtotal - (discount ?? 0));
  const legacyPaid =
    legacy.amount_paid == null || legacy.amount_paid === ""
      ? null
      : Number(legacy.amount_paid);
  const paidCents =
    typeof staff.payment_paid_cents === "number"
      ? staff.payment_paid_cents
      : legacyPaid !== null && Number.isFinite(legacyPaid)
        ? Math.round(legacyPaid * 100)
        : null;
  const displayCents = (value: number | null) =>
    value === null ? "-" : money.format(value / 100);
  function openPayment(mode: "details" | "partial") {
    setError("");
    setPaymentDiscount(discount === null ? "" : (discount / 100).toFixed(2));
    setPaymentPaid(paidCents === null ? "" : (paidCents / 100).toFixed(2));
    setPaymentEdit(mode);
  }
  const stage = vendorStages[vendor.stage];

  useEffect(() => {
    setHeaderActions(
      <div className="detail-actions">
        <button
          className="button"
          onClick={openEditor}
          disabled={saving || categoryChanged}
        >
          <Pencil size={14} aria-hidden="true" /> Edit
        </button>
        <button
          className="icon-button"
          aria-label="Previous vendor"
          title="Previous vendor"
          disabled={!vendor.previous_id || saving || categoryChanged}
          onClick={() =>
            vendor.previous_id && moveRef.current(vendor.previous_id)
          }
        >
          <ChevronUp size={17} aria-hidden="true" />
        </button>
        <button
          className="icon-button"
          aria-label="Next vendor"
          title="Next vendor"
          disabled={!vendor.next_id || saving || categoryChanged}
          onClick={() => vendor.next_id && moveRef.current(vendor.next_id)}
        >
          <ChevronDown size={17} aria-hidden="true" />
        </button>
      </div>,
    );
    return () => setHeaderActions(null);
  }, [
    setHeaderActions,
    saving,
    categoryChanged,
    vendor.previous_id,
    vendor.next_id,
  ]);

  function openEditor() {
    setError("");
    setEditOpen(true);
  }
  async function save(changes: VendorPatch) {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await apiFetch(path, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(changes),
      });
      setVendor(vendorDetailSchema.parse(await response.json()));
      setEditOpen(false);
      setSectionEdit(null);
      setPaymentEdit(null);
      setNotice("Vendor updated.");
      onSaved();
    } catch (failure) {
      setError(
        failure instanceof ApiError
          ? failure.message
          : "Unable to save vendor changes. Try again.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function saveCategory() {
    if (!categoryChanged || categoryDraft === undefined || saving) return;
    setSaving(true);
    setError("");
    try {
      const response = await apiFetch(path, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: categoryDraft,
          expected_category: vendor.category,
        }),
      });
      setVendor(vendorDetailSchema.parse(await response.json()));
      setCategoryDraft(undefined);
      setNotice("");
      onSaved();
    } catch (failure) {
      setError(
        failure instanceof ApiError
          ? failure.message
          : "Unable to save vendor type. Try again.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function decide(status: "accepted" | "declined") {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await apiFetch(decisionPath, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, expected_stage: vendor.stage }),
      });
      setVendor(vendorDetailSchema.parse(await response.json()));
      setNotice(
        status === "accepted" ? "Application accepted." : "Application denied.",
      );
      onSaved();
    } catch (failure) {
      setError(
        failure instanceof ApiError
          ? failure.message
          : "Unable to update application status. Try again.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="detail-page live-detail vendor-detail">
      <div className="detail-grid">
        <div className="detail-main">
          <div className="detail-title">
            <div>
              <h2>
                {optionalText(vendor.business_name) ?? "-"}
                <span className={`badge ${stage.color}`}>
                  <Circle size={8} aria-hidden="true" />
                  {vendor.stage === "unknown" ? "-" : stage.label}
                </span>
              </h2>
              <p className="presentation-source">
                {submitted ? (
                  <>
                    Submitted{" "}
                    <time dateTime={submitted.toISOString()}>
                      {submittedDateTime.format(submitted)}
                    </time>{" "}
                    from MNY ’{String(vendor.event_year).slice(-2)}
                  </>
                ) : (
                  <>MNY ’{String(vendor.event_year).slice(-2)}</>
                )}
              </p>
            </div>
          </div>
          <section
            className="vendor-decision-bar"
            aria-label="Application review"
          >
            <div className="vendor-decision-heading">
              <span className={`vendor-decision-icon ${vendor.stage}`}>
                <ClipboardCheck size={19} aria-hidden="true" />
              </span>
              <h3>
                {vendor.stage === "accepted"
                  ? "Accepted"
                  : vendor.stage === "declined"
                    ? "Denied"
                    : "Awaiting decision"}
              </h3>
            </div>
            <div className="vendor-decision-actions">
              <button
                type="button"
                className="button vendor-decision-button"
                disabled={saving || vendor.stage === "accepted"}
                onClick={() => void decide("accepted")}
              >
                <Check size={14} aria-hidden="true" /> Accept
              </button>
              <button
                type="button"
                className="button vendor-decision-button"
                disabled={saving || vendor.stage === "declined"}
                onClick={() => void decide("declined")}
              >
                <X size={14} aria-hidden="true" /> Deny
              </button>
              <DropdownMenu>
                <DropdownMenuTrigger className="button primary vendor-letter-button">
                  <Mail size={14} aria-hidden="true" /> Send letter
                  <ChevronDown size={13} aria-hidden="true" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" aria-label="Decision letter">
                  <DropdownMenuItem className="dropdown-menu-item" disabled>
                    Send acceptance letter
                  </DropdownMenuItem>
                  <DropdownMenuItem className="dropdown-menu-item" disabled>
                    Send denial letter
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </section>
          {!editOpen && !sectionEdit && !categoryChanged && error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {notice && !categoryChanged && (
            <p className="vendor-save-notice" role="status">
              {notice}
            </p>
          )}
          <div className="presentation-overview presentation-overview--stacked">
            <section
              className="card detail-facts"
              aria-label="Business overview"
            >
              <h3>Business overview</h3>
              <p className="vendor-business-description">
                {merchandise ?? "-"}
              </p>
            </section>
            <section className="card detail-facts" aria-label="Payment">
              <div className="vendor-payment-heading">
                <h3>Payment</h3>
              </div>
              <div className="vendor-payment-summary">
                <div>
                  <span className="vendor-payment-label">Subtotal</span>
                  <span>
                    {requestedCount === null
                      ? ""
                      : `${requestedCount} ${requestedCount === 1 ? "booth" : "booths"}`}
                  </span>
                  <span>{displayCents(subtotal)}</span>
                </div>
                {discount !== null && discount > 0 && (
                  <div>
                    <span>Discount</span>
                    <span />
                    <span>−{displayCents(discount)}</span>
                  </div>
                )}
                <div className="vendor-payment-total">
                  <span>Total</span>
                  <span />
                  <span>{displayCents(total)}</span>
                </div>
                <div className="vendor-payment-paid">
                  <span className="vendor-payment-label">Paid</span>
                  <span />
                  <span>{displayCents(paidCents)}</span>
                  <div className="vendor-payment-control">
                    {paidCents !== null &&
                    (paidCents > 0 ||
                      typeof staff.payment_subtotal_cents === "number") ? (
                      <button
                        className="button vendor-payment-action"
                        disabled={saving}
                        onClick={() => openPayment("partial")}
                      >
                        Update
                      </button>
                    ) : (
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          className="button vendor-payment-action"
                          disabled={saving}
                        >
                          Mark as paid <ChevronDown size={14} />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                          align="end"
                          aria-label="Payment options"
                        >
                          <DropdownMenuItem
                            className="dropdown-menu-item"
                            disabled={total === null}
                            onClick={() =>
                              total !== null &&
                              void save({
                                payment_paid_cents: total,
                                payment_subtotal_cents: subtotal,
                              })
                            }
                          >
                            Paid in full
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            className="dropdown-menu-item"
                            onClick={() => openPayment("partial")}
                          >
                            Partial payment
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            className="dropdown-menu-item"
                            onClick={() => openPayment("details")}
                          >
                            Add or edit discount
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </div>
                </div>
              </div>
            </section>
          </div>
          <section
            className="card detail-facts vendor-spots"
            aria-label="Assigned spots"
          >
            <h3>Assigned spots</h3>
            <FactRows rows={[["Requested space", profile.requested_space]]} />
            <div className="template-table-wrap">
              <table className="template-table" aria-label="Assigned spots">
                <thead>
                  <tr>
                    <th scope="col">Spot</th>
                    <th scope="col">Ring</th>
                    <th scope="col">Spot status</th>
                    <th scope="col">Price</th>
                  </tr>
                </thead>
                <tbody>
                  {[...spots].map(([label, spot]) => (
                    <tr key={label}>
                      <th scope="row">{label}</th>
                      <td>
                        {typeof spot.ring === "number"
                          ? spot.ring
                          : (optionalText(text(spot.ring)) ?? "-")}
                      </td>
                      <td>{optionalText(text(spot.status)) ?? "-"}</td>
                      <td>{amount(spot.price) ?? "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <div
            className="detail-tabs"
            role="tablist"
            aria-label="Vendor sections"
          >
            {(["Activity", "Email thread"] as const).map((name, index) => (
              <button
                key={name}
                role="tab"
                id={`vendor-tab-${index}`}
                aria-controls={`vendor-panel-${index}`}
                aria-selected={view === name}
                className={view === name ? "selected" : ""}
                onClick={() => setView(name)}
              >
                {name}
              </button>
            ))}
          </div>
          <div
            role="tabpanel"
            id={`vendor-panel-${view === "Activity" ? 0 : 1}`}
            aria-labelledby={`vendor-tab-${view === "Activity" ? 0 : 1}`}
          >
            {view === "Activity" ? (
              <VendorActivity
                submitted={submitted}
                created={timestamp(legacy.created_at)}
                accepted={accepted}
                comments={comments}
                importedNotes={importedNotes}
                staffName={staffName}
                commentPath={commentPath}
              />
            ) : (
              <OutlookMailbox
                key={vendor.email}
                contact={{ address: vendor.email ?? "", kind: "vendor" }}
              />
            )}
          </div>
        </div>
        <aside className="client-sidebar vendor-sidebar">
          <section
            className="presentation-status vendor-type-section"
            aria-label="Vendor type"
          >
            <div className="status-picker">
              <h2 className="status-picker-label">Vendor type</h2>
              <DropdownMenu>
                <DropdownMenuTrigger
                  className="status-picker-trigger vendor-type-trigger"
                  aria-label={`Vendor type: ${displayedType}`}
                  disabled={saving}
                >
                  <span>{displayedType}</span>
                  <ChevronDown size={14} aria-hidden="true" />
                </DropdownMenuTrigger>
                <DropdownMenuContent aria-label="Vendor type">
                  <DropdownMenuRadioGroup
                    value={displayedType}
                    onValueChange={(category) => {
                      if (category !== displayedType) {
                        setError("");
                        setNotice("");
                        setCategoryDraft(
                          vendorTypeLabel(category) ===
                            vendorTypeLabel(vendor.category)
                            ? undefined
                            : category,
                        );
                      }
                    }}
                  >
                    {typeOptions.map((label) => (
                      <DropdownMenuRadioItem
                        key={label}
                        value={label}
                        className="dropdown-menu-item"
                        closeOnClick
                      >
                        {label}
                        <DropdownMenuRadioItemIndicator>
                          <Check size={14} aria-hidden="true" />
                        </DropdownMenuRadioItemIndicator>
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </section>
          {text(decision.status) && (
            <section>
              <h2>Application decision</h2>
              <p>
                {text(decision.status) === "accepted" ? "Accepted" : "Denied"}.
                No email was sent by this action.
              </p>
            </section>
          )}
          <section className="vendor-contact-section">
            <div className="vendor-sidebar-section-head">
              <h2>Contact</h2>
              <button
                className="icon-button vendor-section-edit"
                aria-label="Edit contact and business address"
                title="Edit contact and business address"
                disabled={saving || categoryChanged}
                onClick={() => {
                  setError("");
                  setSectionEdit("contact");
                }}
              >
                <MoreHorizontal size={17} aria-hidden="true" />
              </button>
            </div>
            <h3>{contactName ?? "-"}</h3>
            {contactEmail && (
              <a
                className="contact-link"
                href={`mailto:${encodeURIComponent(contactEmail).replace(/%40/g, "@")}`}
              >
                <Mail size={14} aria-hidden="true" />{" "}
                {contactEmail.toLowerCase()}
              </a>
            )}
            {contactPhone && (
              <a
                className="contact-link"
                href={phoneLink ? `tel:${phoneLink}` : undefined}
              >
                <Phone size={14} aria-hidden="true" />{" "}
                {formatClientPhone(contactPhone)}
              </a>
            )}
            {addressLines.length > 0 && (
              <div className="vendor-business-address">
                <h2>Business address</h2>
                <address>
                  {addressLines.map((line, index) => (
                    <span key={index}>{line}</span>
                  ))}
                </address>
              </div>
            )}
          </section>
          <section aria-label="Online Presence">
            <div className="vendor-sidebar-section-head">
              <h2>Online Presence</h2>
              <button
                className="icon-button vendor-section-edit"
                aria-label="Edit online presence"
                title="Edit online presence"
                disabled={saving || categoryChanged}
                onClick={() => {
                  setError("");
                  setSectionEdit("online");
                }}
              >
                <MoreHorizontal size={17} aria-hidden="true" />
              </button>
            </div>
            <dl className="vendor-followers">
              <dt>Total followers</dt>
              <dd>{vendor.follower_count?.toLocaleString("en-US") ?? "-"}</dd>
            </dl>
            {links.map(({ label, Icon, value, href }) =>
              value ? (
                <div className="vendor-link" key={label}>
                  <Icon size={14} aria-hidden="true" />
                  <span>
                    {href ? (
                      <a
                        href={href}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`${label}: ${value}`}
                      >
                        {value}
                      </a>
                    ) : (
                      value
                    )}
                  </span>
                </div>
              ) : null,
            )}
          </section>
        </aside>
      </div>
      {editOpen && (
        <VendorEdit
          title="Edit vendor"
          fields={profileFields}
          profile={profile}
          close={() => setEditOpen(false)}
          save={(changes) => void save(changes)}
          saving={saving}
          error={error}
        />
      )}
      {paymentEdit && (
        <Modal
          title={paymentEdit === "partial" ? "Partial payment" : "Edit payment"}
          close={() => setPaymentEdit(null)}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const cents = (value: string) =>
                value === "" ? null : Math.round(Number(value) * 100);
              if (paymentEdit === "partial") {
                const paid = cents(paymentPaid);
                const nextDiscount = cents(paymentDiscount);
                const nextTotal =
                  subtotal === null
                    ? null
                    : Math.max(0, subtotal - (nextDiscount ?? 0));
                void save({
                  payment_paid_cents: paid,
                  payment_discount_cents: nextDiscount,
                  ...(paid !== null && nextTotal !== null && paid >= nextTotal
                    ? { payment_subtotal_cents: subtotal }
                    : { payment_subtotal_cents: null }),
                });
              } else
                void save({
                  payment_discount_cents: cents(paymentDiscount),
                });
            }}
          >
            <div className="composer-body vendor-payment-form">
              {paymentEdit === "details" || paidCents !== null ? (
                <>
                  <label>
                    Discount (optional)
                    <input
                      type="number"
                      min="0"
                      max={subtotal === null ? undefined : subtotal / 100}
                      step="0.01"
                      value={paymentDiscount}
                      onChange={(event) =>
                        setPaymentDiscount(event.target.value)
                      }
                    />
                  </label>
                </>
              ) : null}
              {paymentEdit === "partial" && (
                <label>
                  Total amount paid
                  <input
                    type="number"
                    min="0"
                    max="21474836.47"
                    step="0.01"
                    required
                    value={paymentPaid}
                    onChange={(event) => setPaymentPaid(event.target.value)}
                  />
                </label>
              )}
              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="button"
                onClick={() => setPaymentEdit(null)}
              >
                Cancel
              </button>
              <button className="button primary" disabled={saving}>
                Save
              </button>
            </div>
          </form>
        </Modal>
      )}
      {sectionEdit && (
        <VendorEdit
          title={
            sectionEdit === "contact"
              ? "Edit contact and business address"
              : "Edit online presence"
          }
          fields={sectionEdit === "contact" ? contactFields : onlineFields}
          profile={profile}
          close={() => setSectionEdit(null)}
          save={(changes) => void save(changes)}
          saving={saving}
          error={error}
        />
      )}
      {categoryChanged && (
        <EditConfirmationBar
          message={error || "Unsaved changes"}
          saving={saving}
          onCancel={() => {
            setCategoryDraft(undefined);
            setError("");
          }}
          onSave={() => void saveCategory()}
        />
      )}
    </div>
  );
}
