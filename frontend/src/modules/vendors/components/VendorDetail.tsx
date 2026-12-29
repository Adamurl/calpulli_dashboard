import {
  VendorEmailPreview,
  VendorPreviewSkeleton,
} from "./VendorEmailPreview";
import { fetchTemplate } from "../../outreach/outreachApi";
import { EmailBody } from "../../outreach/EmailBody";
import type { TemplateFile } from "../../outreach/attachmentFiles";
import {
  type SignatureOption,
  signatureOption,
  vendorDraftSchema,
} from "./VendorEmailBranding";
import { useVendorPayment } from "../hooks/useVendorPayment";
import { VendorActivityPanel } from "./VendorActivityPanel";
import { VendorBookingAccess } from "./VendorBookingAccess";
import { VendorProfileEditor } from "./VendorProfileEditor";
import {
  profileFields,
  contactFields,
  onlineFields,
} from "../types/vendorProfile";
import type { Profile, VendorPatch } from "../types/vendorProfile";
import { formatClientPhone, optionalText } from "../../../shared/utils/display";

import { useEmailEditor } from "../../outreach/useEmailEditor";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  ChevronDown,
  ChevronUp,
  Check,
  Circle,
  ClipboardList,
  Receipt,
  MapPin,
  MapPinCheck,
  CirclePause,
  CircleX,
  Facebook,
  Globe,
  Instagram,
  Mail,
  MoreHorizontal,
  Pencil,
  Phone,
  X,
} from "lucide-react";
import { ApiError, apiFetch } from "../../../shared/api/apiClient";
import {
  finishEmailToast,
  startEmailToast,
  toast,
} from "../../../shared/ui/toast";
import { Toaster } from "../../../shared/ui/toast";
import { z } from "zod";
import {
  vendorCommentSchema,
  vendorDetailSchema,
  vendorStages,
  vendorTypeLabel,
} from "../api/vendorApi";
import type { VendorDetail } from "../api/vendorApi";
import {
  vendorAddressLines,
  vendorCategoryOptions,
  vendorTypeOptions,
} from "../utils/vendorDisplay";

import { EditConfirmationBar } from "../../../shared/components/EditConfirmationBar";
import { beforeWorkspaceNavigation } from "../../../app/navigationGuard";
import {
  ErrorPopup,
  Modal,
} from "../../../shared/components/WorkspacePrimitives";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuRadioItemIndicator,
  DropdownMenuTrigger,
} from "../../../shared/ui/dropdown-menu";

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
  const moveRef = useRef(move);
  moveRef.current = move;
  const [editOpen, setEditOpen] = useState(false);
  const [sectionEdit, setSectionEdit] = useState<"contact" | "online" | null>(
    null,
  );
  const [categoryDraft, setCategoryDraft] = useState<string | null | undefined>(
    undefined,
  );
  const [stageDraft, setStageDraft] = useState<
    "accepted" | "hold" | "declined" | null
  >(null);
  const [saving, setSaving] = useState(false);
  const [paymentDraft, setPaymentDraft] = useState<VendorPatch | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [letterOpen, setLetterOpen] = useState(false);
  const [letterKey, setLetterKey] = useState<
    "approval" | "individual" | "declined" | "payment"
  >("individual");
  const [editingLetter, setEditingLetter] = useState(false);
  const approvalDraft = letterKey === "approval";
  const [draft, setDraft] = useState<z.infer<typeof vendorDraftSchema> | null>(
    null,
  );
  const [signatureOverride, setSignatureOverride] = useState<SignatureOption>();
  const [letterSubject, setLetterSubject] = useState("");
  const [letterBody, setLetterBody] = useState("");
  const [templateFiles, setTemplateFiles] = useState<TemplateFile[]>([]);
  const [files, setFiles] = useState<TemplateFile[]>([]);
  const [reading, setReading] = useState(false);
  const [letterSending, setLetterSending] = useState(false);
  const [letterResult, setLetterResult] = useState("");
  const [letterBlocked, setLetterBlocked] = useState(false);
  const {
    editor: letterEditor,
    formatting,
    resetEditor,
    editorContent,
  } = useEmailEditor(
    "vendor-email-body-label",
    (input) => setLetterBody(input.innerText),
    letterSending || letterBlocked,
  );
  const decision = record(vendor.responses.decision);
  const legacy = record(vendor.responses.legacy_vendor);
  const staff = record(vendor.responses.staff_details);
  const assumedPaidInFull =
    vendor.assumed_paid_in_full === true || staff.assumed_paid_in_full === true;
  const submitted = timestamp(vendor.submitted_at ?? legacy.submitted_at);
  const accepted = timestamp(legacy.acceptance_email_sent_at);
  const [approvalSentNow, setApprovalSentNow] = useState(false);
  useEffect(() => setApprovalSentNow(false), [vendor.id]);
  const approvalSent = vendor.approval_email_sent || approvalSentNow;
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
  const requestedCount = vendor.requested_spot_count;
  const merchandise = optionalText(
    text(vendor.responses.merchandise ?? legacy.merchandise),
  );
  const tribalAffiliation = optionalText(
    text(
      vendor.responses.tribal_affiliation ??
        legacy.tribal_affiliation ??
        legacy.tribe,
    ),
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
  const {
    paymentEdit,
    setPaymentEdit,
    paymentDiscount,
    paymentPaid,
    setPaymentPaid,
    subtotal,
    discount,
    total,
    paidCents,
    displayCents,
    openPayment: initializePayment,
  } = useVendorPayment(vendor, profile.requested_space, staff, legacy);
  const [invoice, setInvoice] = useState("");
  const fullyPaid = vendor.booth_payment_status
    ? vendor.booth_payment_status === "paid"
    : (paidCents !== null && total !== null && paidCents >= total) ||
      assumedPaidInFull ||
      (legacy.payment_status === "paid" && paidCents !== null);
  const outstandingPayment = vendor.booth_payment_status
    ? vendor.booth_payment_status === "partial"
    : total !== null &&
      paidCents !== null &&
      paidCents > 0 &&
      paidCents < total;
  const hasAssignedSpots =
    spots.size > 0 || (vendor.assigned_spot_labels?.length ?? 0) > 0;
  const selectionStep =
    vendor.stage === "accepted" && approvalSent && fullyPaid;
  function openPayment(mode: "details" | "partial") {
    setError("");
    setInvoice(
      typeof staff.payment_subtotal_cents === "number"
        ? (staff.payment_subtotal_cents / 100).toFixed(2)
        : "",
    );
    initializePayment(mode);
  }
  const stage = vendorStages[vendor.stage];
  const displayedStage = stageDraft ?? vendor.stage;
  const statusDisplay =
    displayedStage === "hold"
      ? { label: "On hold", icon: CirclePause, color: "amber" }
      : displayedStage === "declined"
        ? { label: "Denied", icon: CircleX, color: "red" }
        : displayedStage !== "accepted"
          ? {
              label: "Awaiting decision",
              icon: ClipboardList,
              color: "neutral",
            }
          : stageDraft === "accepted" || !approvalSent
            ? { label: "Approval email pending", icon: Mail, color: "green" }
            : hasAssignedSpots
              ? { label: "Spot assigned", icon: MapPinCheck, color: "green" }
              : fullyPaid
                ? {
                    label: "Ready for spot selection",
                    icon: MapPin,
                    color: "neutral",
                  }
                : {
                    label:
                      vendor.booth_payment_status === "review"
                        ? "Payment needs review"
                        : "Payment due",
                    icon: Receipt,
                    color: "amber",
                  };
  const StatusIcon = statusDisplay.icon;

  useEffect(() => {
    setHeaderActions(
      <div className="detail-actions">
        {vendor.event_year === 9999 &&
          vendor.responses.test_fixture === true && (
            <DropdownMenu>
              <DropdownMenuTrigger
                className="button vendor-testing-button"
                disabled={saving}
              >
                Testing <ChevronDown size={14} />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" aria-label="Test vendor reset">
                {(["applied", "accepted", "hold", "declined"] as const).map(
                  (value) => (
                    <DropdownMenuItem
                      key={value}
                      className="dropdown-menu-item"
                      onClick={() => void resetTestVendor(value)}
                    >
                      Reset test history to {value}
                    </DropdownMenuItem>
                  ),
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        <button
          className="button vendor-compose-button"
          aria-label="Email vendor"
          title="Email vendor"
          type="button"
          onClick={composeEmail}
          disabled={!contactEmail || letterSending || saving || categoryChanged}
        >
          <Mail size={14} /> <span>Email vendor</span>
        </button>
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
    contactEmail,
    letterSending,
    saving,
    categoryChanged,
    vendor.previous_id,
    vendor.next_id,
    vendor.id,
    vendor.event_year,
    vendor.responses.test_fixture,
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
      setPaymentDraft(null);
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

  async function decide(status: "accepted" | "declined" | "hold") {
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
      setStageDraft(null);
      setNotice(
        status === "hold"
          ? "Application placed on hold. Follow up with this vendor later."
          : status === "accepted"
            ? "Application accepted."
            : "Application denied.",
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

  async function resetTestVendor(
    stage: "applied" | "accepted" | "hold" | "declined",
  ) {
    if (
      !window.confirm(
        `Reset this test vendor's history and set its stage to ${stage}?`,
      )
    )
      return;
    setSaving(true);
    try {
      const response = await apiFetch(
        `/api/v1/mny/vendors/${vendor.id}/test-reset`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ stage }),
        },
      );
      setVendor(vendorDetailSchema.parse(await response.json()));
      setApprovalSentNow(false);
      window.dispatchEvent(new Event("vendor-events-changed"));
      toast.add({ title: `Test vendor reset to ${stage}`, type: "success" });
      onSaved();
    } catch {
      toast.add({ title: "Could not reset test vendor", type: "error" });
    } finally {
      setSaving(false);
    }
  }

  function composeEmail() {
    openLetter("individual");
  }
  function openDecisionDraft() {
    openLetter(vendor.stage === "accepted" ? "approval" : "declined");
  }
  function openLetter(key: typeof letterKey) {
    resetEditor();
    setFiles([]);
    setTemplateFiles([]);
    setReading(false);
    setLetterKey(key);
    setEditingLetter(false);
    setSignatureOverride(undefined);
    setDraft(null);
    setLetterSubject("");
    setLetterBody("");
    setLetterBlocked(false);
    setLetterResult("");
    setLetterOpen(true);
  }

  useEffect(() => {
    if (!letterOpen) return;
    const controller = new AbortController();
    async function loadDraft() {
      try {
        const response = await apiFetch(
          `/api/v1/mny/vendor-templates/${letterKey}/draft?vendor_id=${vendor.id}&event_year=${vendor.event_year}`,
          { signal: controller.signal },
        );
        const data = vendorDraftSchema.parse(await response.json());
        if (controller.signal.aborted) return;
        setLetterSubject(data.subject);
        setDraft(data);
        if (
          data.attachment_names.some((name) =>
            /\.(pdf|png|jpe?g|gif|webp)$/i.test(name),
          )
        ) {
          const saved = await fetchTemplate(letterKey, controller.signal).catch(
            () => null,
          );
          if (
            !controller.signal.aborted &&
            saved?.revision === data.revision &&
            data.attachment_names.every(
              (name, i) => saved.attachments[i]?.name === name,
            )
          ) {
            setTemplateFiles(saved.attachments);
          }
        }
      } catch {
        if (!controller.signal.aborted)
          setLetterResult(
            "Unable to load the email template. Close and try again.",
          );
      }
    }
    void loadDraft();
    return () => controller.abort();
  }, [letterOpen, letterKey, vendor.id, vendor.event_year]);
  useEffect(() => {
    if (editingLetter && draft && letterEditor.current) {
      letterEditor.current.innerHTML = draft.body_html;
      setLetterBody(letterEditor.current.innerText);
    }
  }, [draft, letterEditor, editingLetter]);

  async function sendVendorEmail() {
    if (
      !contactEmail ||
      reading ||
      !draft ||
      !letterSubject.trim() ||
      (editingLetter && !letterBody.trim()) ||
      letterSending ||
      letterBlocked
    )
      return;
    const bodyHtml = editingLetter
      ? letterEditor.current?.innerHTML || ""
      : draft.body_html;
    setLetterSending(true);
    setLetterResult("");

    const toastId = startEmailToast();
    try {
      const response = await apiFetch(
        `/api/v1/mny/vendors/${vendor.id}/email?event_year=${vendor.event_year}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            request_id: crypto.randomUUID(),
            purpose: approvalDraft ? "approval" : "individual",
            template_key: letterKey,
            template_revision: draft.revision,
            signature: signatureOverride?.fields,
            attachments: files,
            recipient: contactEmail,
            subject: letterSubject,
            body_html: bodyHtml,
          }),
        },
      );
      const result = z
        .object({ status: z.enum(["sent", "failed", "uncertain"]) })
        .parse(await response.json());
      window.dispatchEvent(new Event("vendor-events-changed"));
      if (result.status === "sent") {
        if (approvalDraft) setApprovalSentNow(true);
        setLetterOpen(false);
        setLetterBlocked(true);
        finishEmailToast(toastId, true);
        onSaved();
      } else if (result.status === "failed") {
        toast.close(toastId);
        setLetterResult(
          "Gmail did not accept the message. Review the settings and try again.",
        );
      } else {
        toast.close(toastId);
        setLetterResult(
          "Delivery could not be confirmed. Check the Gmail sent folder before taking further action.",
        );
        setLetterBlocked(true);
      }
    } catch (error) {
      toast.close(toastId);
      if (error instanceof ApiError && error.status === 503) {
        setLetterResult(
          "Live Gmail sending is unavailable. Check Gmail settings and test mode.",
        );
      } else if (error instanceof ApiError && error.status === 409) {
        setLetterResult(
          "The vendor, template or delivery status changed. Review the record and reopen the draft.",
        );
        setLetterBlocked(true);
      } else if (error instanceof ApiError && error.status === 422) {
        setLetterResult(
          "Check the recipient, subject, and message formatting before sending.",
        );
      } else {
        setLetterResult(
          "Could not confirm delivery. Check Gmail and refresh before trying again.",
        );
        setLetterBlocked(true);
      }
    } finally {
      setLetterSending(false);
    }
  }

  return (
    <div className="detail-page live-detail vendor-detail">
      <Toaster />
      <div className="detail-grid">
        <div className="detail-main">
          <div className="detail-title">
            <div>
              <h2>
                {optionalText(vendor.business_name) ?? "-"}
                <span className={`badge ${stage.color}`}>
                  <Circle size={8} aria-hidden="true" />
                  {vendor.stage === "unknown"
                    ? "-"
                    : vendor.event_year === 2026 &&
                        vendor.assumed_paid_in_full &&
                        vendor.stage === "accepted" &&
                        !decision.created_at
                      ? "Accepted (assumed)"
                      : vendor.stage === "accepted" && fullyPaid
                        ? "Paid"
                        : stage.label}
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
              <span className={`vendor-decision-icon ${statusDisplay.color}`}>
                <StatusIcon size={19} aria-hidden="true" />
              </span>
              <h3>{statusDisplay.label}</h3>
            </div>
            <div className="vendor-decision-actions">
              {!(vendor.stage === "accepted" && approvalSent) && (
                <DropdownMenu>
                  <DropdownMenuTrigger
                    className="icon-button"
                    aria-label="More application actions"
                    disabled={saving}
                  >
                    <MoreHorizontal size={17} aria-hidden="true" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent aria-label="Application actions">
                    <DropdownMenuItem
                      className="dropdown-menu-item"
                      disabled={
                        saving ||
                        vendor.stage === "accepted" ||
                        stageDraft === "accepted"
                      }
                      onClick={() => setStageDraft("accepted")}
                    >
                      Accepted
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      className="dropdown-menu-item"
                      disabled={
                        saving ||
                        vendor.stage === "hold" ||
                        stageDraft === "hold"
                      }
                      onClick={() => setStageDraft("hold")}
                    >
                      Hold
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      className="dropdown-menu-item"
                      disabled={
                        saving ||
                        vendor.stage === "declined" ||
                        stageDraft === "declined"
                      }
                      onClick={() => setStageDraft("declined")}
                    >
                      Denied
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              {(vendor.stage === "applied" || vendor.stage === "unknown") && (
                <>
                  <button
                    type="button"
                    className="button vendor-decision-button"
                    disabled={saving}
                    onClick={() => setStageDraft("accepted")}
                  >
                    <Check size={14} aria-hidden="true" /> Accept
                  </button>
                  <button
                    type="button"
                    className="button vendor-decision-button"
                    disabled={saving}
                    onClick={() => setStageDraft("declined")}
                  >
                    <X size={14} aria-hidden="true" /> Deny
                  </button>
                </>
              )}
              {vendor.stage === "accepted" && approvalSent && !fullyPaid && (
                <button
                  type="button"
                  className="button primary vendor-letter-button"
                  onClick={() => openPayment("partial")}
                >
                  Update payment
                </button>
              )}
              {selectionStep && (
                <VendorBookingAccess
                  key={vendor.id}
                  vendorId={vendor.id}
                  eventYear={vendor.event_year}
                  email={vendor.email}
                  requestedCount={requestedCount}
                  onAssigned={(labels) => {
                    setVendor((current) => ({
                      ...current,
                      assigned_spot_labels: labels,
                    }));
                    onSaved();
                  }}
                />
              )}
              {!stageDraft &&
                (vendor.stage === "declined" ||
                  (vendor.stage === "accepted" && !approvalSent)) && (
                  <button
                    type="button"
                    className="button primary vendor-letter-button"
                    disabled={!contactEmail}
                    onClick={openDecisionDraft}
                  >
                    <Mail size={14} aria-hidden="true" /> Send email
                  </button>
                )}
            </div>
          </section>
          <ErrorPopup
            title="Vendor update"
            message={error}
            close={() => setError("")}
          />
          <ErrorPopup
            title="Vendor email"
            message={letterResult}
            close={() => {
              setLetterResult("");
              if (!draft) setLetterOpen(false);
            }}
          />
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
              {tribalAffiliation && (
                <FactRows rows={[["Tribal affiliation", tribalAffiliation]]} />
              )}
            </section>
            <section className="card detail-facts" aria-label="Payment">
              <div className="vendor-payment-heading">
                <h3>Payment</h3>
                {vendor.booth_payment_status === "review" && (
                  <span className="vendor-partial-badge">
                    Verify payment and invoice
                  </span>
                )}
                {outstandingPayment && (
                  <span className="vendor-partial-badge">Partial payment</span>
                )}
              </div>
              {vendor.event_year === 2027 && vendor.category !== "FOOD" && (
                <p className="muted">
                  {fullyPaid && paidCents === 95000
                    ? "Paid layout · 20 ft facing the public aisle × 10 ft deep. Two front spots."
                    : !fullyPaid
                      ? "Verify the chosen frontage, depth and price before recording payment. The requested size alone doesn’t confirm a layout."
                      : "Check the paid frontage and depth under Authorized spots."}
                </p>
              )}
              <div className="vendor-payment-summary">
                <div>
                  <span className="vendor-payment-label">Subtotal</span>
                  <span>
                    {vendor.event_year === 2027 &&
                    fullyPaid &&
                    paidCents === 95000 &&
                    vendor.category !== "FOOD"
                      ? "2 front spots"
                      : requestedCount === null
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
                  <span
                    title={
                      assumedPaidInFull
                        ? "Historical payment assumed paid in full per staff instruction; exact amount was not recorded."
                        : undefined
                    }
                  >
                    {assumedPaidInFull
                      ? "Paid in full (assumed)"
                      : vendor.booth_payment_status === "review" &&
                          paidCents === null
                        ? "Unknown"
                        : displayCents(paidCents ?? 0)}
                  </span>
                </div>
              </div>
            </section>
            <div className="vendor-payment-control">
              {fullyPaid ? (
                <>
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      className="icon-button"
                      aria-label="Payment actions"
                      disabled={saving}
                    >
                      <MoreHorizontal size={17} />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align="end"
                      aria-label="Payment actions"
                    >
                      {vendor.event_year === 2027 &&
                        vendor.stage === "accepted" &&
                        vendor.booth_payment_status === "paid" &&
                        !hasAssignedSpots && (
                          <DropdownMenuItem
                            className="dropdown-menu-item"
                            disabled={!contactEmail}
                            onClick={() => openLetter("payment")}
                          >
                            Review payment email
                          </DropdownMenuItem>
                        )}
                      <DropdownMenuItem
                        className="dropdown-menu-item"
                        onClick={() => openPayment("partial")}
                      >
                        Edit payment
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <button
                    type="button"
                    className="button vendor-payment-action"
                    disabled
                  >
                    Paid
                  </button>
                </>
              ) : (
                <div className="vendor-payment-split">
                  <button
                    type="button"
                    className="button vendor-payment-main"
                    disabled={saving || total === null}
                    onClick={() =>
                      total !== null &&
                      setPaymentDraft({
                        payment_paid_cents: total,
                        payment_subtotal_cents: subtotal,
                      })
                    }
                  >
                    Mark as paid
                  </button>
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      className="button vendor-payment-arrow"
                      aria-label="Payment options"
                      disabled={saving}
                    >
                      <ChevronDown size={14} />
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
                          setPaymentDraft({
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
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              )}
            </div>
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
          <VendorActivityPanel
            key={vendor.id}
            vendorId={vendor.id}
            eventYear={vendor.event_year}
            eventVersion={JSON.stringify([
              vendor.responses.decision,
              staff.payment_paid_cents,
              staff.payment_subtotal_cents,
              staff.payment_discount_cents,
            ])}
            submitted={submitted}
            created={timestamp(legacy.created_at)}
            accepted={accepted}
            comments={comments}
            importedNotes={importedNotes}
            staffName={staffName}
            commentPath={commentPath}
          />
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
        <VendorProfileEditor
          title="Edit vendor"
          fields={profileFields}
          profile={profile}
          close={() => setEditOpen(false)}
          save={(changes) => void save(changes)}
          saving={saving}
        />
      )}
      {paymentEdit && (
        <Modal
          title={
            paymentEdit === "partial" && !vendor.booth_payment_status
              ? "Partial payment"
              : "Edit payment"
          }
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
                setPaymentDraft({
                  payment_paid_cents: paid,
                  payment_discount_cents: nextDiscount,
                  payment_subtotal_cents: vendor.booth_payment_status
                    ? cents(invoice)
                    : paid !== null && nextTotal !== null && paid >= nextTotal
                      ? subtotal
                      : null,
                });
                setPaymentEdit(null);
              } else
                void save({
                  payment_discount_cents: cents(paymentDiscount),
                });
            }}
          >
            <div className="composer-body vendor-payment-form">
              {paymentEdit === "partial" && vendor.booth_payment_status && (
                <label>
                  Confirmed invoice subtotal before discounts
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    max="21474836.47"
                    value={invoice}
                    required
                    onChange={(e) => setInvoice(e.target.value)}
                  />
                  <span>
                    Enter the agreed price. A $0 invoice with $0 received counts
                    as paid. For an unpaid booth, enter the price and $0
                    received.
                  </span>
                </label>
              )}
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
        <VendorProfileEditor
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
        />
      )}
      {letterOpen && (
        <Modal
          title={
            approvalDraft
              ? "Review approval email"
              : letterKey === "payment"
                ? "Review payment email"
                : "Email vendor"
          }
          close={() => setLetterOpen(false)}
          busy={letterSending}
          wide
        >
          <div className="vendor-access-form">
            {!draft && !letterResult && <VendorPreviewSkeleton />}
            {draft && !editingLetter && (
              <VendorEmailPreview
                email={contactEmail}
                draft={draft}
                files={templateFiles}
              />
            )}
            {draft && editingLetter && (
              <div className="vendor-selection-edit outreach-detail vendor-message">
                <p>
                  <strong>To:</strong> {contactEmail}
                </p>
                <label className="vendor-email-field">
                  <span>Subject</span>
                  <div className="vendor-email-editor">
                    <input
                      value={letterSubject}
                      maxLength={500}
                      readOnly={letterSending || letterBlocked}
                      onChange={(event) => setLetterSubject(event.target.value)}
                    />
                  </div>
                </label>
                <span className="sr-only" id="vendor-email-body-label">
                  Body
                </span>
                <EmailBody
                  formatting={formatting}
                  signature={
                    signatureOverride ?? signatureOption(draft.signature)
                  }
                  onSignatureChange={
                    approvalDraft ? undefined : setSignatureOverride
                  }
                  files={files}
                  templateNames={draft.attachment_names}
                  templateFiles={templateFiles}
                  reservedBytes={draft.attachment_bytes}
                  onChange={setFiles}
                  disabled={letterBlocked}
                  saving={letterSending}
                  onBusyChange={setReading}
                >
                  {editorContent}
                </EmailBody>
              </div>
            )}
          </div>
          <div className="modal-footer vendor-access-actions">
            {draft && (
              <button
                type="button"
                className="button vendor-email-action"
                disabled={letterSending || reading || letterBlocked}
                onClick={() => {
                  resetEditor();
                  setLetterSubject(draft.subject);
                  setSignatureOverride(undefined);
                  setFiles([]);
                  setEditingLetter(!editingLetter);
                }}
              >
                {editingLetter ? "Cancel edit" : "Edit email"}
              </button>
            )}
            <button
              type="button"
              className="button primary vendor-email-action"
              disabled={
                letterSending ||
                reading ||
                letterBlocked ||
                !letterSubject.trim() ||
                (editingLetter && !letterBody.trim())
              }
              onClick={() => void sendVendorEmail()}
            >
              {letterSending
                ? "Sending…"
                : approvalDraft
                  ? "Send approval email"
                  : "Send email"}
            </button>
          </div>
        </Modal>
      )}
      {categoryChanged && (
        <EditConfirmationBar
          message="Unsaved changes"
          saving={saving}
          onCancel={() => {
            setCategoryDraft(undefined);
            setError("");
          }}
          onSave={() => void saveCategory()}
        />
      )}
      {stageDraft && (
        <EditConfirmationBar
          message={`Change application status to ${stageDraft === "declined" ? "denied" : stageDraft}?`}
          cancelLabel="Cancel"
          saving={saving}
          onCancel={() => {
            setStageDraft(null);
            setError("");
          }}
          onSave={() => void decide(stageDraft)}
        />
      )}
      {paymentDraft && (
        <EditConfirmationBar
          message={`Confirm payment of ${displayCents(paymentDraft.payment_paid_cents ?? null)}${vendor.booth_payment_status ? " against a subtotal of " + displayCents(paymentDraft.payment_subtotal_cents ?? null) : ""}?`}
          saving={saving}
          onCancel={() => {
            setPaymentDraft(null);
            setError("");
          }}
          onSave={() => void save(paymentDraft)}
        />
      )}
    </div>
  );
}
