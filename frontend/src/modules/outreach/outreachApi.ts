import { vendorDraftSchema } from "../vendors/components/VendorEmailBranding";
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
  recipient: string | undefined,
  template: OutreachTemplate,
  body_html: string,
) {
  const response = await apiFetch(`${base}/test`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      subject,
      body_text,
      recipient,
      body_html,
      signature: template.signature,
      attachments: template.attachments,
    }),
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
export const attachmentList = z
  .array(
    z.object({
      name: z.string(),
      content_type: z.string(),
      content_base64: z.string(),
    }),
  )
  .default([]);
const workflowBase = "/api/v1/mny/vendor-templates";
const workflowSchema = vendorDraftSchema.extend({
  key: z.string(),
  name: z.string(),
  fields: z.array(z.string()),
  required: z.array(z.string()),
  updated_at: z.string().nullable(),
  attachments: attachmentList,
});
export const letterAudiences = new Map([
  ["booth_reminder", "Accepted 2027 vendors with verified zero payment"],
  ["application_invitation", "2026 vendors without a 2027 application"],
  ["returning_spot", "Paid returning vendors with a matching 2026 location"],
]);

function workflowTemplate(
  record: z.infer<typeof workflowSchema>,
): OutreachTemplate {
  return {
    id: record.key,
    name: record.name,
    subject: record.subject,
    body: record.body_html,
    fields: record.fields,
    workflow: { required: record.required },
    revision: record.revision,
    audience: letterAudiences.get(record.key) ?? "Vendor applicants",
    signature: record.signature,
    attachments: record.attachments,
    edited: record.updated_at
      ? new Date(record.updated_at).toLocaleString()
      : "Default",
  };
}
const templateSchema = z.object({
  signature: vendorDraftSchema.shape.signature.default(null),
  attachments: attachmentList,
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
    signature: record.signature,
    attachments: record.attachments,
    name: record.name,
    audience: record.audience,
    subject: record.subject,
    body: record.body_html,
    fields: record.fields,
    revision: record.revision,
    edited: new Date(record.updated_at).toLocaleString(),
  };
}
const previousInvitations = new Map([
  ["Invitation to apply", "Join us for Mexica New Year"],
  ["Application reminder", "A reminder for {vendor_name}"],
]);

export async function fetchTemplates(signal: AbortSignal) {
  const [workflow, custom] = await Promise.all([
    apiFetch(workflowBase, { signal })
      .then((response) => response.json())
      .then((data) => workflowSchema.array().parse(data).map(workflowTemplate)),
    fetchCustomTemplates(signal),
  ]);
  const hasInvitation = workflow.some(
    (item) => item.id === "application_invitation",
  );
  return [
    ...workflow,
    ...custom.filter(
      (item) =>
        !hasInvitation ||
        item.audience !== "Eligible past vendors" ||
        previousInvitations.get(item.name) !== item.subject,
    ),
  ];
}
async function fetchCustomTemplates(signal: AbortSignal) {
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
  if (!z.guid().safeParse(id).success) {
    if (!/^[a-z_]+$/.test(id)) throw new Error("Invalid template");
    const response = await apiFetch(`${workflowBase}/${id}`, { signal });
    return workflowTemplate(workflowSchema.parse(await response.json()));
  }
  const response = await apiFetch(
    `${base}/templates/${encodeURIComponent(id)}`,
    { signal },
  );
  return editorTemplate(templateSchema.parse(await response.json()));
}
export async function saveOutreachTemplate(template: OutreachTemplate) {
  const message = {
    subject: template.subject,
    body_html: template.body,
    signature: template.signature,
    attachments: template.attachments,
  };
  if (template.workflow) {
    const response = await apiFetch(`${workflowBase}/${template.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...message, revision: template.revision }),
    });
    return workflowTemplate(workflowSchema.parse(await response.json()));
  }
  const isNew = template.revision === 0;
  const response = await apiFetch(
    isNew ? `${base}/templates` : `${base}/templates/${template.id}`,
    {
      method: isNew ? "POST" : "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: template.name,
        audience: template.audience,
        ...message,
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
