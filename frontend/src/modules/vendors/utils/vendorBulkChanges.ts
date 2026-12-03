import type { VendorStage, VendorSummary } from "../api/vendorApi";
import { vendorTypeLabel } from "./vendorDisplay.ts";

export type VendorBulkChange = {
  id: string;
  expected_stage: VendorStage;
  expected_category: string | null;
  stage?: "applied" | "accepted" | "declined";
  category?: string | null;
  business_name?: string | null;
  expected_business_name?: string | null;
  contact_name?: string | null;
  expected_contact_name?: string | null;
  follower_count?: number | null;
  expected_follower_count?: number | null;
  requested_spot_count?: number | null;
  expected_requested_spot_count?: number | null;
};

export function vendorBulkChanges(
  originals: VendorSummary[],
  drafts: VendorSummary[],
): VendorBulkChange[] {
  const byId = new Map(originals.map((vendor) => [vendor.id, vendor]));
  return drafts.flatMap((vendor) => {
    const original = byId.get(vendor.id);
    if (!original) return [];
    const stageChanged =
      vendor.stage !== original.stage && vendor.stage !== "unknown";
    const categoryChanged =
      vendorTypeLabel(vendor.category) !== vendorTypeLabel(original.category);
    const businessName = vendor.business_name?.trim() || null;
    const contactName = vendor.contact_name?.trim() || null;
    const businessChanged =
      businessName !== (original.business_name?.trim() || null);
    const contactChanged =
      contactName !== (original.contact_name?.trim() || null);
    const followersChanged = vendor.follower_count !== original.follower_count;
    const requestedChanged =
      vendor.requested_spot_count !== original.requested_spot_count;
    if (
      !stageChanged &&
      !categoryChanged &&
      !businessChanged &&
      !contactChanged &&
      !followersChanged &&
      !requestedChanged
    )
      return [];
    return [
      {
        id: vendor.id,
        expected_stage: original.stage,
        expected_category: original.category,
        ...(stageChanged && vendor.stage !== "unknown"
          ? { stage: vendor.stage }
          : {}),
        ...(categoryChanged ? { category: vendor.category } : {}),
        ...(businessChanged
          ? {
              business_name: businessName,
              expected_business_name: original.business_name,
            }
          : {}),
        ...(contactChanged
          ? {
              contact_name: contactName,
              expected_contact_name: original.contact_name,
            }
          : {}),
        ...(followersChanged
          ? {
              follower_count: vendor.follower_count,
              expected_follower_count: original.follower_count,
            }
          : {}),
        ...(requestedChanged
          ? {
              requested_spot_count: vendor.requested_spot_count,
              expected_requested_spot_count: original.requested_spot_count,
            }
          : {}),
      },
    ];
  });
}
