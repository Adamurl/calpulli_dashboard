import { z } from "zod";
import { apiFetch } from "../../../shared/api/apiClient";
export const contactPageSchema = z.object({
  messages: z.array(
    z.object({
      id: z.string(),
      first_name: z.string().nullable(),
      last_name: z.string().nullable(),
      email: z.string().nullable(),
      phone: z.string().nullable(),
      message: z.string(),
      received_at: z.iso.datetime({ offset: true }),
    }),
  ),
  previous_offset: z.number().int().nonnegative().nullable(),
  next_offset: z.number().int().nonnegative().nullable(),
});
export type ContactMessagePage = z.infer<typeof contactPageSchema>;
export async function fetchContactMessages(
  offset: number,
  signal: AbortSignal,
) {
  const response = await apiFetch(`/api/v1/contact-messages?offset=${offset}`, {
    signal,
  });
  return contactPageSchema.parse(await response.json());
}
