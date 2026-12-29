import { z } from "zod";

export const segmentPath = "/api/v1/mny/outreach/segments";
export const segmentId = z.string().regex(/^[a-z0-9-]+$/);
export const segmentCatalog = z.object({
  contacts: z.array(
    z.object({
      id: z.guid(),
      name: z.string(),
      email: z.string(),
      year: z.union([z.literal(2027), z.literal(2026)]),
      phone: z.string().nullable(),
    }),
  ),
  segments: z.array(
    z.object({
      id: segmentId,
      name: z.string(),
      created_at: z.iso.datetime({ offset: true }),
      automatic: z.boolean(),
      member_ids: z.array(z.guid()),
      excluded_ids: z.array(z.guid()),
    }),
  ),
});

export type SegmentCatalog = z.infer<typeof segmentCatalog>;
export const invitationQuery = "?audience=invitation";
