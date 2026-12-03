import { requestSchema } from "../../presentations/types";
import { z } from "zod";

export const draftSchema = z.object({
  id: z.string(),
  inquiryId: z.string(),
  to: z.email(),
  subject: z
    .string()
    .min(1)
    .max(998)
    .regex(/^[^\r\n\x00]+$/),
  body: z.string().min(1).max(30000),
  status: z.enum(["draft", "review"]),
  updated: z.string(),
});
export type Draft = z.infer<typeof draftSchema>;
export const workspaceSchema = z.object({
  drafts: z.array(draftSchema),
  notes: z.record(z.string(), z.array(z.string())),
  archived: z.array(z.string()),
  read: z.array(z.string()),
  statuses: z.record(z.string(), requestSchema.shape.status),
});
export type Workspace = z.infer<typeof workspaceSchema>;
export const emptyWorkspace: Workspace = {
  drafts: [],
  notes: {},
  archived: [],
  read: [],
  statuses: {},
};
