import { supabase } from "../../modules/auth/api/authClient";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code?: string,
  ) {
    super(
      status === 401
        ? "Your session has expired. Please log in again."
        : status === 403
          ? "Your account does not have staff access. Contact an administrator."
          : status === 503
            ? "Unable to verify workspace access or load data. Please try again."
            : status === 409
              ? "This request changed. Reload it before saving again."
              : status === 404
                ? "This record was not found."
                : "Unable to load or save workspace data. Please try again.",
    );
  }
}

type ApiPath = `/api/v1/${string}` | "/api/gmail/status" | "/api/gmail/connect";

export async function apiFetch(
  path: ApiPath,
  options: RequestInit = {},
): Promise<Response> {
  const url = new URL(path, window.location.origin);
  const gmailPath =
    url.pathname === "/api/gmail/status" ||
    url.pathname === "/api/gmail/connect";
  if (
    url.origin !== window.location.origin ||
    (!url.pathname.startsWith("/api/v1/") && !gmailPath)
  ) {
    throw new Error("Invalid API path");
  }
  if (!supabase) throw new ApiError(401);
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session) throw new ApiError(401);
  const headers = new Headers(options.headers);
  headers.set("Authorization", `Bearer ${data.session.access_token}`);
  const response = await fetch(url, {
    ...options,
    headers,
    mode: "same-origin",
    redirect: "error",
    credentials: url.pathname === "/api/gmail/connect" ? "same-origin" : "omit",
    cache: "no-store",
  });
  if (!response.ok) {
    const detail =
      response.status === 503 ? await response.json().catch(() => null) : null;
    const code = detail?.error?.code;
    throw new ApiError(
      response.status,
      typeof code === "string" ? code : undefined,
    );
  }
  return response;
}
