export const profileFields = [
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
export type ProfileField = (typeof profileFields)[number][0];
export type Profile = Record<ProfileField, string | null>;
export type VendorPatch = Partial<Omit<Profile, "follower_count">> & {
  follower_count?: number | null;
  expected_category?: string | null;
  payment_subtotal_cents?: number | null;
  payment_discount_cents?: number | null;
  payment_paid_cents?: number | null;
};
export type ProfileFieldList = readonly (readonly [ProfileField, string])[];
export const contactFields = [
  ["contact_name", "Contact name"],
  ["email", "Email"],
  ["phone", "Phone"],
  ["mailing_address", "Business address"],
] as const satisfies ProfileFieldList;
export const onlineFields = [
  ["website", "Website"],
  ["instagram", "Instagram"],
  ["facebook", "Facebook"],
  ["follower_count", "Total followers"],
] as const satisfies ProfileFieldList;
