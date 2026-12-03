import { useState } from "react";
import type {
  Profile,
  ProfileFieldList,
  VendorPatch,
} from "../types/vendorProfile";
export function useVendorProfileForm(
  profile: Profile,
  fields: ProfileFieldList,
) {
  const [draft, setDraft] = useState(profile);
  const changed = fields.some(
    ([field]) => (draft[field] ?? "") !== (profile[field] ?? ""),
  );

  function getChanges() {
    const changes: VendorPatch = {};
    for (const [field] of fields) {
      const original = profile[field] ?? "";
      const value = draft[field]?.trim() || null;
      if ((value ?? "") === original) continue;
      if (field === "follower_count") {
        changes.follower_count = value === null ? null : Number(value);
      } else {
        changes[field] = value;
      }
    }
    return changes;
  }
  return { draft, setDraft, changed, getChanges };
}
