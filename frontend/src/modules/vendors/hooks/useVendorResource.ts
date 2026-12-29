import { useEffect, useState } from "react";
import type { z } from "zod";
import { ApiError, apiFetch } from "../../../shared/api/apiClient";
import type { LoadState } from "../../presentations/api/presentationApi";
export function useVendorResource<T>(
  path: `/api/v1/${string}`,
  schema: z.ZodType<T>,
  delay = 0,
  revision = 0,
  pollWhile?: (data: T) => boolean,
) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    path: string;
    attempt: number;
    revision: number;
    state: LoadState<T>;
  }>();
  useEffect(() => {
    const controller = new AbortController();
    let timer = window.setTimeout(load, delay);
    function load() {
      apiFetch(path, { signal: controller.signal })
        .then(async (response) => schema.parse(await response.json()))
        .then((data) => {
          if (controller.signal.aborted) return;
          setResult({
            path,
            attempt,
            revision,
            state: { kind: "ready", data },
          });
          if (pollWhile?.(data)) timer = window.setTimeout(load, 10000);
        })
        .catch((error: unknown) => {
          if (!controller.signal.aborted)
            setResult({
              path,
              attempt,
              revision,
              state: {
                kind: "error",
                message:
                  error instanceof ApiError
                    ? error.message
                    : "Unable to load vendor data. Please try again.",
              },
            });
        });
    }
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [path, schema, attempt, delay, revision, pollWhile]);
  const state: LoadState<T> =
    result?.path === path &&
    result.attempt === attempt &&
    result.revision === revision
      ? result.state
      : { kind: "loading" };
  return { state, retry: () => setAttempt((value) => value + 1) };
}
