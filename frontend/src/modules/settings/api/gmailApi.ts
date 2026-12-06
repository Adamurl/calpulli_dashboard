import { z } from "zod";
import { apiFetch } from "../../../shared/api/apiClient";

const gmailStatus = z.object({
  connected: z.boolean(),
  mailbox: z.string().nullable(),
  can_connect: z.boolean(),
  missing_settings: z.array(z.string()),
  email_provider: z.enum(["mock", "gmail", "microsoft"]),
  test_mode: z.boolean(),
  custom_test_recipients: z.boolean(),
});
export type GmailStatus = z.infer<typeof gmailStatus>;

export async function fetchGmailStatus(signal: AbortSignal) {
  const response = await apiFetch("/api/gmail/status", { signal });
  return gmailStatus.parse(await response.json());
}

export async function connectGmail() {
  const response = await apiFetch("/api/gmail/connect", { method: "POST" });
  const { authorization_url } = z
    .object({ authorization_url: z.url() })
    .parse(await response.json());
  const url = new URL(authorization_url);
  if (
    url.origin !== "https://accounts.google.com" ||
    url.pathname !== "/o/oauth2/v2/auth" ||
    url.username ||
    url.password ||
    url.hash
  ) {
    throw new Error("Gmail returned an invalid authorization destination.");
  }
  return url.href;
}
