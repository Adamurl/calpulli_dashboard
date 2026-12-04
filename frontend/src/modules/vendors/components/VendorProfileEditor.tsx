import type { FormEvent } from "react";
import type {
  ProfileFieldList,
  Profile,
  VendorPatch,
} from "../types/vendorProfile";
import { Modal } from "../../../shared/components/WorkspacePrimitives";
import { useVendorProfileForm } from "../hooks/useVendorProfileForm";
import { vendorCategoryOptions, vendorTypeLabel } from "../utils/vendorDisplay";
export function VendorProfileEditor({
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
  const { draft, setDraft, changed, getChanges } = useVendorProfileForm(
    profile,
    fields,
  );
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const changes = getChanges();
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
              {field === "category" ? (
                <select
                  name={field}
                  value={vendorTypeLabel(draft.category) ?? ""}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      category: event.currentTarget.value || null,
                    })
                  }
                >
                  <option value="">Not specified</option>
                  {vendorTypeLabel(draft.category) &&
                    !vendorCategoryOptions.some(
                      ([, label]) => label === vendorTypeLabel(draft.category),
                    ) && (
                      <option
                        value={vendorTypeLabel(draft.category) ?? ""}
                        disabled
                      >
                        {vendorTypeLabel(draft.category)}
                      </option>
                    )}
                  {vendorCategoryOptions.map(([, label]) => (
                    <option key={label} value={label}>
                      {label}
                    </option>
                  ))}
                </select>
              ) : field === "mailing_address" ? (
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
