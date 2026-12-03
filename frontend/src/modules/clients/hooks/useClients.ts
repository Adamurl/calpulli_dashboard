import { useEffect, useState } from "react";
import { optionalText } from "../../../shared/utils/display";
import type { LoadState } from "../../presentations/api/presentationApi";
import { errorMessage } from "../../presentations/api/presentationApi";
import type { IndexPage } from "../../presentations/api/presentationIndexApi";
import { fetchPresentationIndex } from "../../presentations/api/presentationIndexApi";
import type { Inquiry } from "../../presentations/types";

export function useClients(items: Inquiry[], live: boolean) {
  const [query, setQuery] = useState("");
  const [pageIndex, setPageIndex] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [records, setRecords] = useState<LoadState<IndexPage>>({
    kind: "loading",
  });
  useEffect(() => {
    if (!live) return;
    const controller = new AbortController();
    setRecords({ kind: "loading" });
    const timer = setTimeout(
      () => {
        fetchPresentationIndex(
          {
            query: query.trim(),
            status: null,
            ascending: false,
            index: pageIndex,
            size: 10,
          },
          controller.signal,
        )
          .then((data) => {
            if (!controller.signal.aborted) setRecords({ kind: "ready", data });
          })
          .catch((error: unknown) => {
            if (!controller.signal.aborted)
              setRecords({ kind: "error", message: errorMessage(error) });
          });
      },
      query ? 200 : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [live, query, pageIndex, attempt]);
  const matches = live
    ? []
    : items.filter((item) =>
        `${optionalText(item.name) ?? "-"} ${optionalText(item.organization) ?? "-"} ${item.email}`
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
      );
  const loading = live && records.kind === "loading";
  const failed = live && records.kind === "error";
  const rows = live
    ? records.kind === "ready"
      ? records.data.items
      : []
    : matches.slice(pageIndex * 10, (pageIndex + 1) * 10);
  const total = live
    ? records.kind === "ready"
      ? records.data.total
      : 0
    : matches.length;
  const pageCount = Math.ceil(total / 10);
  return {
    query,
    setQuery,
    pageIndex,
    setPageIndex,
    records,
    loading,
    failed,
    rows,
    total,
    pageCount,
    retry: () => setAttempt((value) => value + 1),
  };
}
