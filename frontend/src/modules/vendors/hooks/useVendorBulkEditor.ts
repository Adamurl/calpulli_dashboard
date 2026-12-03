import { useEffect, useRef, useState } from "react";
import { ApiError, apiFetch } from "../../../shared/api/apiClient";
import type { VendorYear } from "../../../app/navigation";
import type { VendorSummary } from "../api/vendorApi";
import {
  vendorCategoryOptions,
  vendorTypeOptions,
} from "../utils/vendorDisplay";
import { vendorBulkChanges } from "../utils/vendorBulkChanges";
import { beforeWorkspaceNavigation } from "../../../app/navigationGuard";
import { toast } from "../../../shared/ui/toast";
export type VendorBulkEditorOptions = {
  selected: VendorSummary[];
  categories: string[];
  year: VendorYear;
  close: () => void;
  saved: () => void;
};
export function useVendorBulkEditor({
  selected,
  categories,
  year,
  close,
  saved,
}: VendorBulkEditorOptions) {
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

  function discardAndLeave() {
    if (saving) return;
    approvedLeave.current = true;
    close();
    approvedLeave.current = false;
  }
  return {
    originals,
    drafts,
    saving,
    error,
    leaving,
    setLeaving,
    changes,
    dirty,
    options,
    update,
    discard,
    save,
    discardAndLeave,
  };
}
