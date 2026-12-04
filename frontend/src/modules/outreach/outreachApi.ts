import { z } from "zod";
import type { OutreachTemplate } from "./templates";
import { apiFetch } from "../../shared/api/apiClient";

const candidateSchema = z.object({
  id: z.guid(),
  business_name: z.string().nullable(),
  contact_name: z.string().nullable(),
  email: z.string(),
  previous_event_year: z.number().int(),
  status: z.enum(["ready", "sending", "sent", "failed", "delivery_unknown"]),
});
export type OutreachCandidate = z.infer<typeof candidateSchema>;
const outreachSchema = z.object({
  event_year: z.number().int(),
  candidates: z.array(candidateSchema),
  total: z.number().int().nonnegative(),
  capabilities: z.object({
    delivery_mode: z.string(),
    can_send: z.boolean(),
    can_test: z.boolean(),
    test_recipient: z.string().nullable(),
    can_choose_test_recipient: z.boolean().default(false),
  }),
});
export type OutreachData = z.infer<typeof outreachSchema>;
const base = "/api/v1/mny/outreach";
export async function fetchOutreach(year: number, signal: AbortSignal) {
  const response = await apiFetch(`${base}?event_year=${year}`, { signal });
  return outreachSchema.parse(await response.json());
}
export async function sendOutreachTest(
  subject: string,
  body_text: string,
  recipient?: string,
  body_html?: string,
) {
  const response = await apiFetch(`${base}/test`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ subject, body_text, recipient, body_html }),
  });
  return z
    .object({ status: z.enum(["test_sent", "mock"]), recipient: z.string() })
    .parse(await response.json());
}

const fieldSchema = z.enum([
  "contact_name",
  "vendor_name",
  "recipient_email",
  "money_owed",
  "spot_assignment",
]);
const templateSchema = z.object({
  id: z.guid(),
  name: z.string(),
  audience: z.string(),
  subject: z.string(),
  body_html: z.string(),
  fields: z.array(fieldSchema),
  revision: z.number().int().positive(),
  created_at: z.iso.datetime({ offset: true }),
  updated_at: z.iso.datetime({ offset: true }),
  created_by: z.guid(),
  updated_by: z.guid(),
});
function editorTemplate(
  record: z.infer<typeof templateSchema>,
): OutreachTemplate {
  return {
    id: record.id,
    name: record.name,
    audience: record.audience,
    subject: record.subject,
    body: record.body_html,
    fields: record.fields,
    revision: record.revision,
    edited: new Date(record.updated_at).toLocaleString(),
  };
}
export async function fetchTemplates(signal: AbortSignal) {
  const items: OutreachTemplate[] = [];
  let offset = 0;
  while (true) {
    const response = await apiFetch(
      `${base}/templates?limit=100&offset=${offset}`,
      { signal },
    );
    const page = z
      .object({
        items: z.array(templateSchema),
        total: z.number().int().nonnegative(),
        limit: z.number().int().positive(),
        offset: z.number().int().nonnegative(),
      })
      .parse(await response.json());
    items.push(...page.items.map(editorTemplate));
    offset += page.items.length;
    if (offset >= page.total || !page.items.length) return items;
  }
}
export async function fetchTemplate(id: string, signal: AbortSignal) {
  const response = await apiFetch(
    `${base}/templates/${encodeURIComponent(id)}`,
    { signal },
  );
  return editorTemplate(templateSchema.parse(await response.json()));
}
export async function saveOutreachTemplate(template: OutreachTemplate) {
  const isNew = template.revision === 0;
  const response = await apiFetch(
    isNew ? `${base}/templates` : `${base}/templates/${template.id}`,
    {
      method: isNew ? "POST" : "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: template.name,
        audience: template.audience,
        subject: template.subject,
        body_html: template.body,
        fields: template.fields,
        ...(isNew ? {} : { revision: template.revision }),
      }),
    },
  );
  return editorTemplate(templateSchema.parse(await response.json()));
}
export const renderedSchema = z.object({
  subject: z.string(),
  body_html: z.string(),
  body_text: z.string(),
});
export type RenderedOutreach = z.infer<typeof renderedSchema>;
export async function renderOutreach(
  template: OutreachTemplate,
  vendor_id: string,
  event_year: number,
  signal?: AbortSignal,
) {
  const response = await apiFetch(`${base}/render`, {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      subject: template.subject,
      body_html: template.body,
      fields: template.fields,
      vendor_id,
      event_year,
    }),
  });
  return renderedSchema.parse(await response.json());
}
export async function testSavedTemplate(
  template: OutreachTemplate,
  vendor_id: string,
  event_year: number,
  recipient?: string,
) {
  const response = await apiFetch(`${base}/templates/${template.id}/test`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      revision: template.revision,
      vendor_id,
      event_year,
      recipient,
    }),
  });
  return z
    .object({ status: z.enum(["test_sent", "mock"]), recipient: z.string() })
    .parse(await response.json());
}
const deliveryState = z.enum([
  "queued",
  "claimed",
  "sent",
  "failed",
  "uncertain",
]);
const jobSchema = z.object({
  id: z.guid(),
  template_id: z.guid(),
  template_revision: z.number().int(),
  event_year: z.number().int(),
  approved_by: z.guid(),
  approved_at: z.iso.datetime({ offset: true }),
  intended_count: z.number().int(),
  counts: z.object({
    queued: z.number().int(),
    claimed: z.number().int(),
    sent: z.number().int(),
    failed: z.number().int(),
    uncertain: z.number().int(),
  }),
  status: z.enum(["queued", "running", "complete", "needs_attention"]),
});
export type OutreachJob = z.infer<typeof jobSchema>;
const jobItemSchema = z.object({
  id: z.guid(),
  vendor_id: z.guid(),
  status: deliveryState,
  attempts: z.number().int(),
  error_code: z.string().nullable(),
  updated_at: z.iso.datetime({ offset: true }),
});
export type OutreachJobItem = z.infer<typeof jobItemSchema>;
export async function approveOutreachJob(
  template: OutreachTemplate,
  event_year: number,
  vendor_ids: string[],
  idempotency_key: string,
) {
  const response = await apiFetch(`${base}/jobs`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      template_id: template.id,
      revision: template.revision,
      event_year,
      vendor_ids,
      approved: true,
      idempotency_key,
    }),
  });
  return jobSchema.parse(await response.json());
}
export async function fetchOutreachJob(id: string, signal: AbortSignal) {
  const response = await apiFetch(`${base}/jobs/${id}`, { signal });
  return jobSchema.parse(await response.json());
}
export async function fetchOutreachJobItems(id: string, signal: AbortSignal) {
  const response = await apiFetch(
    `${base}/jobs/${id}/items?limit=100&offset=0`,
    { signal },
  );
  return z
    .object({
      items: z.array(jobItemSchema),
      total: z.number().int(),
      limit: z.number().int(),
      offset: z.number().int(),
    })
    .parse(await response.json());
}
