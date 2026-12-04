import { z } from "zod";
import { apiFetch } from "../../../shared/api/apiClient";

const eventSchema = z.object({
  id: z.guid(),
  vendor_id: z.guid(),
  event_year: z.number().int(),
  occurred_at: z.iso.datetime({ offset: true }),
  actor_id: z.guid().nullable(),
  actor_kind: z.enum(["staff", "worker", "import"]),
  kind: z.string(),
  details: z.record(z.string(), z.unknown()),
});
export type VendorEvent = z.infer<typeof eventSchema>;
export async function fetchVendorEvents(
  vendorId: string,
  year: number,
  offset: number,
  signal: AbortSignal,
) {
  const response = await apiFetch(
    `/api/v1/mny/vendors/${vendorId}/events?event_year=${year}&limit=50&offset=${offset}`,
    { signal },
  );
  return z
    .object({
      items: z.array(eventSchema),
      total: z.number().int(),
      limit: z.number().int(),
      offset: z.number().int(),
    })
    .parse(await response.json());
}
