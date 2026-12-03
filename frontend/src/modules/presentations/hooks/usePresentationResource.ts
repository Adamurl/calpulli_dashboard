import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage } from "../api/presentationApi";
import type { LoadState } from "../api/presentationApi";
export function usePresentationResource<T>(
  id: string,
  fetchData: (id: string, signal: AbortSignal) => Promise<T>,
  enabled = true,
) {
  const [state, setState] = useState<LoadState<T>>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const activeController = useRef<AbortController | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    activeController.current = controller;
    setState({ kind: "loading" });
    fetchData(id, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setState({ kind: "ready", data });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          setState({ kind: "error", message: errorMessage(error) });
      });
    return () => controller.abort();
  }, [id, fetchData, enabled, attempt]);
  const replace = useCallback((data: T) => {
    activeController.current?.abort();
    setState({ kind: "ready", data });
  }, []);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  return { state, replace, retry };
}
