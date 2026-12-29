import { z } from "zod";

export const jobs = "/api/v1/mny/outreach/jobs";
const count = z.number().int().nonnegative();
const totalsSchema = z.object({
  recipients: count,
  sent: count,
  failed: count,
  uncertain: count,
  pending: count,
});
export type Totals = z.infer<typeof totalsSchema>;
const jobSchema = z.object({
  id: z.guid(),
  template_name: z.string(),
  template_id: z.guid().nullable().optional(),
  template_revision: count,
  event_year: count,
  approved_at: z.iso.datetime({ offset: true }),
  last_sent_at: z.iso.datetime({ offset: true }).nullable(),
  intended_count: count,
  counts: z.object({
    sent: count,
    failed: count,
    uncertain: count,
    queued: count,
    claimed: count,
  }),
});
export type Job = z.infer<typeof jobSchema>;
export const recentSchema = z.object({ items: z.array(jobSchema) });
export const pageSchema = recentSchema.extend({
  total: count,
  has_pending: z.boolean(),
  totals: totalsSchema,
});
const deliverySchema = z.object({
  id: z.guid(),
  recipient: z.string(),
  vendor_name: z.string(),
  attempts: count,
  status: z.enum(["sent", "failed", "uncertain", "queued", "claimed"]),
  updated_at: z.iso.datetime({ offset: true }),
  error_code: z.string().nullable(),
  message_id: z.string(),
  subject: z.string().nullable(),
  body_text: z.string().nullable(),
});
export type Delivery = z.infer<typeof deliverySchema>;
export const historySchema = z.object({
  job: jobSchema,
  items: z.array(deliverySchema),
});

export function jobTotals(jobs: Job[]): Totals {
  return jobs.reduce(
    (sum, { counts, intended_count }) => ({
      recipients: sum.recipients + intended_count,
      sent: sum.sent + counts.sent,
      failed: sum.failed + counts.failed,
      uncertain: sum.uncertain + counts.uncertain,
      pending: sum.pending + counts.queued + counts.claimed,
    }),
    { recipients: 0, sent: 0, failed: 0, uncertain: 0, pending: 0 },
  );
}

export function hasPendingJob({ job }: z.infer<typeof historySchema>) {
  return job.counts.queued + job.counts.claimed > 0;
}
export function hasPendingPage(page: z.infer<typeof pageSchema>) {
  return page.has_pending;
}
export function hasPendingRecent({ items }: z.infer<typeof recentSchema>) {
  return jobTotals(items).pending > 0;
}
