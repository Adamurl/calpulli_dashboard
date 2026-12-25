import { z } from "zod";
import { apiFetch } from "../../shared/api/apiClient";
import { attachmentType, type TemplateFile } from "./attachmentFiles";

const library = "/api/v1/mny/vendor-documents";
const summary = z.object({
  id: z
    .string()
    .min(1)
    .refine((id) => id !== "." && id !== ".."),
  name: z.string(),
  size: z.number().int().positive(),
  created_at: z.iso.datetime({ offset: true }),
});
const page = z.object({
  items: z.array(summary),
  next_offset: z.number().int().nonnegative().nullable(),
});
const attachment = z.object({
  name: z.string(),
  content_type: z.string().min(1),
  content_base64: z.string().min(1),
});
export type LibraryDocument = z.infer<typeof summary>;

export async function listDocuments(signal: AbortSignal) {
  const entries = new Map<string, LibraryDocument>();
  let offset = 0;
  while (true) {
    const response = await apiFetch(`${library}?offset=${offset}`, { signal });
    const { items, next_offset } = page.parse(await response.json());
    for (const item of items) entries.set(item.id, item);
    if (next_offset === null) return [...entries.values()];
    if (next_offset <= offset) throw new Error("Invalid document page");
    offset = next_offset;
  }
}

export async function saveDocument(file: TemplateFile) {
  const response = await apiFetch(library, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(file),
  });
  return summary.parse(await response.json());
}

export async function loadDocument(item: LibraryDocument) {
  const response = await apiFetch(`${library}/${encodeURIComponent(item.id)}`);
  const file = attachment.parse(await response.json());
  if (
    file.name !== item.name ||
    file.content_type !== attachmentType(item.name)
  )
    throw new Error("Unexpected document");
  return file;
}

export async function deleteDocument(item: LibraryDocument) {
  await apiFetch(`${library}/${encodeURIComponent(item.id)}`, {
    method: "DELETE",
  });
}
