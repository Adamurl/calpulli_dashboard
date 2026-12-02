import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  RotateCcw,
  Tags,
} from "lucide-react";
import { ApiError, apiFetch } from "../api";
import type { VendorYear } from "../navigation";
import type { VendorSummary } from "../vendorData";
import {
  vendorCategoryOptions,
  vendorTypeLabel,
  vendorTypeOptions,
} from "../vendorDisplay";
import { vendorBulkChanges } from "../vendorBulk";
import { beforeWorkspaceNavigation } from "../navigationGuard";
import { toast, Toaster } from "./ui/toast";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuRadioItemIndicator,
} from "./ui/dropdown-menu";

function CellDropdown({
  label,
  value,
  options,
  disabled,
  change,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  disabled: boolean;
  change: (value: string) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="vendor-cell-dropdown"
        aria-label={label}
        disabled={disabled}
      >
        <span>
          {options.find((option) => option.value === value)?.label ??
            "Not recorded"}
        </span>
        <ChevronDown size={13} aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent aria-label={label}>
        <DropdownMenuRadioGroup value={value} onValueChange={change}>
          {options.map((option) => (
            <DropdownMenuRadioItem
              key={option.value}
              value={option.value}
              className="dropdown-menu-item"
              closeOnClick
            >
              {option.label}
              <DropdownMenuRadioItemIndicator>
                <Check size={14} aria-hidden="true" />
              </DropdownMenuRadioItemIndicator>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function VendorBulkEditor({
  selected,
  categories,
  year,
  close,
  saved,
}: {
  selected: VendorSummary[];
  categories: string[];
  year: VendorYear;
  close: () => void;
  saved: () => void;
}) {
  const [originals, setOriginals] = useState(selected);
  const [drafts, setDrafts] = useState(selected);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [leaving, setLeaving] = useState(false);
  const approvedLeave = useRef(false);
  const changes = vendorBulkChanges(originals, drafts);
  const dirty = changes.length > 0;
  const options = vendorTypeOptions([
    ...vendorCategoryOptions.map(([key]) => key),
    ...categories,
    ...originals.map((vendor) => vendor.category),
  ]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  useEffect(() => {
    const guard = (event: Event) => {
      if (
        saving ||
        (dirty &&
          !approvedLeave.current &&
          !window.confirm(
            "Discard unsaved vendor changes and leave this page?",
          ))
      )
        event.preventDefault();
    };
    window.addEventListener(beforeWorkspaceNavigation, guard);
    return () => window.removeEventListener(beforeWorkspaceNavigation, guard);
  }, [dirty, saving]);

  function update(
    id: string,
    change: Partial<
      Pick<
        VendorSummary,
        | "category"
        | "stage"
        | "business_name"
        | "contact_name"
        | "follower_count"
        | "requested_spot_count"
      >
    >,
  ) {
    setDrafts((current) =>
      current.map((vendor) =>
        vendor.id === id ? { ...vendor, ...change } : vendor,
      ),
    );
    setError("");
  }

  function discard() {
    setDrafts(originals);
    setError("");
    setLeaving(false);
  }

  async function save() {
    if (!changes.length || changes.length > 100 || saving) return;
    setSaving(true);
    setError("");
    try {
      await apiFetch(`/api/v1/mny/vendors/bulk-edit?event_year=${year}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: changes }),
      });
      const byId = new Map(changes.map((item) => [item.id, item]));
      const updated = originals.map((vendor) => {
        const change = byId.get(vendor.id);
        return change
          ? {
              ...vendor,
              ...(change.stage ? { stage: change.stage } : {}),
              ...("category" in change
                ? { category: change.category ?? null }
                : {}),
              ...("business_name" in change
                ? { business_name: change.business_name ?? null }
                : {}),
              ...("contact_name" in change
                ? { contact_name: change.contact_name ?? null }
                : {}),
              ...("follower_count" in change
                ? { follower_count: change.follower_count ?? null }
                : {}),
              ...("requested_spot_count" in change
                ? { requested_spot_count: change.requested_spot_count ?? null }
                : {}),
            }
          : vendor;
      });
      setOriginals(updated);
      setDrafts(updated);
      setLeaving(false);
      toast.add({
        title: `Saved changes to ${changes.length} ${changes.length === 1 ? "vendor" : "vendors"}.`,
        type: "success",
      });
      saved();
    } catch (failure) {
      setError(
        failure instanceof ApiError
          ? failure.message
          : "Unable to save changes. Your edits are still here. Try again.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      className="vendor-bulk-page"
      aria-label={`Bulk edit ${drafts.length} vendors`}
    >
      <Toaster />
      <header className="vendor-bulk-header">
        <button
          className="button vendor-bulk-back"
          aria-label="Back to vendors"
          disabled={saving}
          onClick={() => (dirty ? setLeaving(true) : close())}
        >
          <ArrowLeft size={17} />
          <Tags size={17} />
        </button>
        <h1>
          Editing {drafts.length} {drafts.length === 1 ? "vendor" : "vendors"}
        </h1>
        <button
          className="icon-button vendor-bulk-reset"
          aria-label="Discard all changes"
          disabled={!dirty || saving}
          onClick={discard}
        >
          <RotateCcw size={17} />
        </button>
      </header>
      {dirty && (
        <div
          className="vendor-unsaved-bar"
          role="region"
          aria-label="Unsaved changes"
        >
          <span role="status">
            {saving ? "Saving changes…" : "Unsaved changes"}
          </span>
          <span className="vendor-change-count">
            {changes.length} {changes.length === 1 ? "vendor" : "vendors"}
          </span>
          <button
            className="vendor-discard"
            disabled={saving}
            onClick={discard}
          >
            Discard
          </button>
          <button
            className="vendor-save"
            disabled={saving || changes.length > 100}
            onClick={() => void save()}
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      )}
      {leaving && (
        <div className="vendor-bulk-leave" role="alert">
          <span>You have unsaved changes.</span>
          <button
            className="button"
            disabled={saving}
            onClick={() => setLeaving(false)}
          >
            Keep editing
          </button>
          <button
            className="button"
            disabled={saving}
            onClick={() => {
              if (saving) return;
              approvedLeave.current = true;
              close();
              approvedLeave.current = false;
            }}
          >
            Discard and leave
          </button>
        </div>
      )}
      {error && (
        <p className="vendor-bulk-error" role="alert">
          {error}
        </p>
      )}
      <div className="vendor-bulk-sheet" aria-busy={saving}>
        <table
          aria-label="Bulk edit vendors"
          className="vendor-bulk-table"
          onKeyDown={(event) => {
            const cell = event.target;
            if (!(cell instanceof HTMLTableCellElement)) return;
            if (event.key === "Enter") {
              cell.querySelector<HTMLElement>("input, button")?.focus();
              return;
            }
            const row = cell.parentElement;
            const table = event.currentTarget;
            if (!(row instanceof HTMLTableRowElement)) return;
            const nextRow =
              row.rowIndex +
              (event.key === "ArrowDown"
                ? 1
                : event.key === "ArrowUp"
                  ? -1
                  : 0);
            const nextColumn =
              cell.cellIndex +
              (event.key === "ArrowRight"
                ? 1
                : event.key === "ArrowLeft"
                  ? -1
                  : 0);
            if (
              ["ArrowDown", "ArrowUp", "ArrowRight", "ArrowLeft"].includes(
                event.key,
              )
            ) {
              event.preventDefault();
              if (nextRow > 0) table.rows[nextRow]?.cells[nextColumn]?.focus();
            }
          }}
        >
          <thead>
            <tr>
              <th scope="col">Vendor</th>
              <th scope="col">Application status</th>
              <th scope="col">Vendor type</th>
              <th scope="col">Contact name</th>
              <th scope="col">Total followers</th>
              <th scope="col">Requested spots</th>
              <th scope="col">Assigned spots</th>
              <th scope="col">Paid before deadline</th>
            </tr>
          </thead>
          <tbody>
            {drafts.map((vendor, index) => {
              const original = originals[index];
              const name = vendor.business_name || "Unnamed vendor";
              const stageChanged = vendor.stage !== original.stage;
              const typeChanged =
                vendorTypeLabel(vendor.category) !==
                vendorTypeLabel(original.category);
              return (
                <tr key={vendor.id}>
                  <th
                    scope="row"
                    tabIndex={0}
                    className={
                      vendor.business_name !== original.business_name
                        ? "vendor-cell-changed"
                        : ""
                    }
                  >
                    <input
                      className="vendor-cell-input"
                      aria-label={`Business name for ${original.business_name || vendor.id}`}
                      value={vendor.business_name ?? ""}
                      maxLength={500}
                      disabled={saving}
                      onChange={(event) =>
                        update(vendor.id, { business_name: event.target.value })
                      }
                    />
                  </th>
                  <td
                    tabIndex={0}
                    className={stageChanged ? "vendor-cell-changed" : ""}
                  >
                    <div className="vendor-cell-editor">
                      <CellDropdown
                        label={`Application status for ${name}`}
                        value={vendor.stage}
                        disabled={saving}
                        options={[
                          { value: "applied", label: "Applied" },
                          { value: "accepted", label: "Accepted" },
                          { value: "declined", label: "Denied" },
                        ]}
                        change={(stage) => {
                          if (
                            stage === "applied" ||
                            stage === "accepted" ||
                            stage === "declined"
                          )
                            update(vendor.id, { stage });
                        }}
                      />
                    </div>
                  </td>
                  <td
                    tabIndex={0}
                    className={typeChanged ? "vendor-cell-changed" : ""}
                  >
                    <div className="vendor-cell-editor">
                      <CellDropdown
                        label={`Vendor category for ${name}`}
                        value={vendorTypeLabel(vendor.category) ?? ""}
                        disabled={saving}
                        options={[
                          { value: "", label: "Not recorded" },
                          ...options.map((label) => ({ value: label, label })),
                        ]}
                        change={(category) =>
                          update(vendor.id, { category: category || null })
                        }
                      />
                    </div>
                  </td>
                  <td
                    tabIndex={0}
                    className={
                      vendor.contact_name !== original.contact_name
                        ? "vendor-cell-changed"
                        : ""
                    }
                  >
                    <input
                      className="vendor-cell-input"
                      aria-label={`Contact name for ${name}`}
                      value={vendor.contact_name ?? ""}
                      maxLength={500}
                      disabled={saving}
                      onChange={(event) =>
                        update(vendor.id, { contact_name: event.target.value })
                      }
                    />
                  </td>
                  {(["follower_count", "requested_spot_count"] as const).map(
                    (field) => (
                      <td
                        key={field}
                        tabIndex={0}
                        className={`vendor-bulk-number ${vendor[field] !== original[field] ? "vendor-cell-changed" : ""}`}
                      >
                        <div className="vendor-cell-editor">
                          {vendor[field] !== original[field] && (
                            <span className="vendor-cell-before">
                              {original[field]?.toLocaleString("en-US") ?? "-"}
                              <ArrowRight size={11} aria-label="changed to" />
                            </span>
                          )}
                          <input
                            className="vendor-cell-input"
                            type="number"
                            min={0}
                            step={1}
                            max={2147483647}
                            aria-label={`${field === "follower_count" ? "Total followers" : "Requested spots"} for ${name}`}
                            value={vendor[field] ?? ""}
                            disabled={saving}
                            onChange={(event) => {
                              const value =
                                event.target.value === ""
                                  ? null
                                  : Number(event.target.value);
                              if (
                                value === null ||
                                (Number.isSafeInteger(value) &&
                                  value >= 0 &&
                                  value <= 2147483647)
                              )
                                update(vendor.id, { [field]: value });
                            }}
                          />
                        </div>
                      </td>
                    ),
                  )}
                  <td tabIndex={0}>
                    {vendor.assigned_spot_labels?.join(", ") || "-"}
                  </td>
                  <td tabIndex={0}>
                    {vendor.paid_before_deadline === null
                      ? "-"
                      : vendor.paid_before_deadline
                        ? "Yes"
                        : "No"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="vendor-bulk-footnote">
        {drafts.length} vendors · Select a cell to edit. Changes save together.
      </p>
    </section>
  );
}
