import { useEffect, useState } from "react";
import type { LoadState } from "../../presentations/api/presentationApi";
import type { ContactMessagePage } from "../api/contactMessagesApi";
import { fetchContactMessages } from "../api/contactMessagesApi";
export function useContactMessages() {
  const [offset, setOffset] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<LoadState<ContactMessagePage>>({
    kind: "loading",
  });

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const data = await fetchContactMessages(offset, controller.signal);
        if (!controller.signal.aborted) setResult({ kind: "ready", data });
      } catch {
        if (!controller.signal.aborted) {
          setResult({
            kind: "error",
            message: "Website contact messages couldn’t be loaded.",
          });
        }
      }
    }
    void load();
    return () => controller.abort();
  }, [offset, attempt]);

  function openPage(newOffset: number | null) {
    if (newOffset === null) return;
    setResult({ kind: "loading" });
    setOffset(newOffset);
  }

  function retry() {
    setResult({ kind: "loading" });
    setAttempt((value) => value + 1);
  }
  return { result, openPage, retry };
}
