import { z } from "zod";
export const requestSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.union([z.email(), z.literal("")]),
  organization: z.string(),
  title: z.string(),
  date: z.string(),
  status: z.enum([
    "new",
    "reviewing",
    "proposal_sent",
    "booked",
    "completed",
    "declined",
    "cancelled",
    "unknown",
  ]),
  source: z.enum(["wix", "manual", "legacy_csv"]),
  guests: z.number().nullable(),
  receivedAt: z.string().nullable().optional(),
  location: z.string(),
  unread: z.boolean(),
  preview: z.string(),
});
export type Inquiry = z.infer<typeof requestSchema>;
export const statusLabels: Record<Inquiry["status"], string> = {
  new: "New inquiry",
  reviewing: "In review",
  proposal_sent: "Proposal sent",
  booked: "Booked",
  completed: "Completed",
  declined: "Declined",
  cancelled: "Cancelled",
  unknown: "Unknown",
};
