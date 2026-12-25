import type { SignatureOption } from "../vendors/components/VendorEmailBranding";
import type { TemplateFile } from "./attachmentFiles";
export const emailFields = [
  { key: "contact_name", label: "Contact name" },
  { key: "vendor_name", label: "Vendor name" },
  { key: "recipient_email", label: "Recipient email" },
  { key: "money_owed", label: "Money owed" },
  { key: "spot_assignment", label: "Spot assignment" },
] as const;

export type OutreachTemplate = {
  id: string;
  name: string;
  audience: string;
  edited: string;
  subject: string;
  body: string;
  fields: string[];
  workflow?: { required: string[] };
  signature: SignatureOption["fields"];
  attachments: TemplateFile[];
  revision: number;
};
