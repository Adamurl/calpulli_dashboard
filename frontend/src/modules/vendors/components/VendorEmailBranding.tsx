import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, PenLine } from "lucide-react";
import { z } from "zod";
import logo from "../../../../../backend/app/modules/mny/email_logo.png";
import contact from "../../../../../backend/app/modules/mny/vendor_signature.json";
import {
  ErrorPopup,
  Modal,
} from "../../../shared/components/WorkspacePrimitives";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../../shared/ui/dropdown-menu";
import { supabase } from "../../auth/api/authClient";

const fields = z.object({
  logo: z.boolean(),
  name: z.string().trim().max(100),
  role: z.string().trim().max(100),
  phone: z
    .string()
    .trim()
    .max(30)
    .regex(/^[0-9 +().-]*$/)
    .refine((value) => !value || /^\d{7,15}$/.test(value.replace(/\D/g, ""))),
  email: z.union([
    z.literal(""),
    z
      .email()
      .max(254)
      .regex(/^[^?#%]+$/),
  ]),
  website: z
    .string()
    .trim()
    .max(253)
    .regex(/^$|^([a-zA-Z0-9-]+\.)+[a-zA-Z]{2,63}$/),
});
export const vendorDraftSchema = z.object({
  subject: z.string(),
  body_html: z.string(),
  revision: z.number().int().nonnegative(),
  signature: fields.nullable(),
  attachment_names: z.array(z.string()).default([]),
  attachment_bytes: z.number().default(0),
});

const savedSignature = z.object({
  label: z.string().trim().min(1).max(50),
  fields,
});
type SavedSignature = z.infer<typeof savedSignature>;
export type SignatureOption = {
  label: string;
  fields: SavedSignature["fields"] | null;
};
export const calpulli: SavedSignature = {
  label: "Calpulli",
  fields: {
    logo: true,
    name: "",
    role: contact.team_role,
    phone: "",
    email: contact.email,
    website: contact.website,
  },
};
const adriana: SavedSignature = {
  label: contact.name,
  fields: fields.parse({ ...contact, logo: true }),
};
const presets: SignatureOption[] = [
  calpulli,
  adriana,
  { label: "No signature", fields: null },
];
export function signatureOption(
  value: SignatureOption["fields"],
): SignatureOption {
  return (
    presets.find(
      (option) => JSON.stringify(option.fields) === JSON.stringify(value),
    ) ?? { label: "Custom signature", fields: value }
  );
}
const labels = {
  name: "Name",
  role: "Role",
  phone: "Phone",
  email: "Email",
  website: "Website",
};

export function VendorLogo() {
  return (
    <img
      className="vendor-email-logo"
      src={logo}
      alt={contact.organization}
      width={180}
    />
  );
}
export function VendorSignature({
  signature,
  hideLogo = false,
}: {
  signature: SignatureOption;
  hideLogo?: boolean;
}) {
  const value = signature.fields;
  if (!value) return null;
  const digits = value.phone.replace(/\D/g, "");
  const prefix = value.phone.startsWith("+")
    ? "+"
    : digits.length === 10
      ? "+1"
      : "";
  return (
    <div className="vendor-signature">
      {value.logo && !hideLogo && <VendorLogo />}
      {value.name && <strong>{value.name}</strong>}
      {value.role && <em>{value.role}</em>}
      {value.phone && <a href={`tel:${prefix}${digits}`}>{value.phone}</a>}
      {value.email && (
        <span>
          Email | <a href={`mailto:${value.email}`}>{value.email}</a>
        </span>
      )}
      {value.website && (
        <span>
          Website | <a href={`https://${value.website}`}>{value.website}</a>
        </span>
      )}
    </div>
  );
}

export function SignaturePicker({
  disabled,
  value,
  onChange,
}: {
  disabled: boolean;
  value: SignatureOption;
  onChange: (next: SignatureOption) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [container, setContainer] = useState<HTMLDialogElement | null>(null);
  const [storageKey, setStorageKey] = useState("");
  const [saved, setSaved] = useState<SavedSignature[]>([]);
  const [draft, setDraft] = useState<SavedSignature | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    setContainer(trigger.current?.closest("dialog") ?? null);
    let active = true;
    void supabase?.auth.getSession().then(({ data }) => {
      if (!active || !data.session) return;
      const key = "vendor-signatures:" + data.session.user.id;
      try {
        const result = savedSignature
          .array()
          .parse(JSON.parse(localStorage.getItem(key) ?? "[]"));
        setSaved(result);
        setStorageKey(key);
      } catch {
        setError("Saved signatures are unavailable in this browser.");
      }
    });
    return () => {
      active = false;
    };
  }, []);
  function edit(existing?: SavedSignature) {
    setEditing(existing?.label ?? null);
    setDraft(
      existing ?? { label: "", fields: value.fields ?? calpulli.fields },
    );
    setError("");
  }
  function persist(next: SavedSignature[], selected: SignatureOption) {
    try {
      const current = savedSignature
        .array()
        .parse(JSON.parse(localStorage.getItem(storageKey) ?? "[]"));
      if (JSON.stringify(current) !== JSON.stringify(saved)) {
        setSaved(current);
        setError(
          "Signatures changed in another tab. Reopen the signature editor to review them.",
        );
        setDraft(null);
        return;
      }
      localStorage.setItem(storageKey, JSON.stringify(next));
      setSaved(next);
      onChange(selected);
      setDraft(null);
    } catch {
      setError("Unable to save signatures in this browser.");
    }
  }
  function save() {
    const result = savedSignature.safeParse(draft);
    if (!result.success) {
      const key = result.error.issues[0].path.at(-1);
      setError(
        key === "website"
          ? "Use a domain such as aztecadancers.com."
          : key === "phone"
            ? "Use a phone number with 7 to 15 digits."
            : "Check the signature label and contact details.",
      );
      return;
    }
    const next = result.data;
    if (!Object.values(next.fields).some(Boolean)) {
      setError("Include a logo or at least one contact field.");
      return;
    }
    const others = saved.filter((item) => item.label !== editing);
    if (
      [...presets, ...others].some(
        (item) => item.label.toLowerCase() === next.label.toLowerCase(),
      )
    ) {
      setError("Choose a unique signature label.");
      return;
    }
    persist([...others, next], next);
  }
  const custom = saved.find(
    (item) => JSON.stringify(item.fields) === JSON.stringify(value.fields),
  );
  const activeLabel = custom?.label ?? value.label;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          ref={trigger}
          disabled={disabled}
          title={`Signature: ${activeLabel}`}
          className="button signature-trigger"
          aria-label={`Signature: ${activeLabel}`}
        >
          <PenLine size={14} />
          <span>{activeLabel}</span>
          <ChevronDown size={14} />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          container={container ?? undefined}
          align="end"
          aria-label="Choose signature"
        >
          {[...presets, ...saved].map((item) => (
            <DropdownMenuItem
              key={item.label}
              className="dropdown-menu-item"
              onClick={() => onChange(item)}
            >
              {item.label}
              {activeLabel === item.label && <Check size={14} />}
            </DropdownMenuItem>
          ))}
          {custom && (
            <DropdownMenuItem
              className="dropdown-menu-item"
              onClick={() => edit(custom)}
            >
              Edit signature
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            disabled={!storageKey}
            className="dropdown-menu-item"
            onClick={() => edit()}
          >
            New signature
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ErrorPopup
        title="Signature"
        message={error}
        close={() => setError("")}
      />
      {draft && (
        <Modal
          title={editing ? "Edit signature" : "New signature"}
          close={() => setDraft(null)}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              save();
            }}
          >
            <div className="composer-body signature-fields">
              <label>
                Signature label
                <input
                  required
                  maxLength={50}
                  value={draft.label}
                  onChange={(e) =>
                    setDraft({ ...draft, label: e.target.value })
                  }
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={draft.fields.logo}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      fields: { ...draft.fields, logo: e.target.checked },
                    })
                  }
                />{" "}
                Include Calpulli logo
              </label>
              {Object.entries(labels).map(([key, label]) => (
                <label key={key}>
                  {label}
                  <input
                    value={draft.fields[key as keyof typeof labels]}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        fields: { ...draft.fields, [key]: e.target.value },
                      })
                    }
                  />
                </label>
              ))}
              <p className="muted">
                Leave fields blank to omit them. Saved for your account in this
                browser.
              </p>
            </div>
            <div className="modal-footer">
              {editing && (
                <button
                  type="button"
                  className="button"
                  onClick={() => {
                    if (window.confirm("Delete this saved signature?"))
                      persist(
                        saved.filter((item) => item.label !== editing),
                        calpulli,
                      );
                  }}
                >
                  Delete signature
                </button>
              )}
              <button type="submit" className="button primary">
                Save signature
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
