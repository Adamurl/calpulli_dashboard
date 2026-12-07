import { useEffect, useState } from "react";
import type { Inquiry } from "../types";
import { errorMessage } from "../api/presentationApi";
import type { LoadState } from "../api/presentationApi";
import {
  fetchPresentationIndex,
  fetchPresentationStatistics,
} from "../api/presentationIndexApi";
import type {
  Analytics,
  IndexPage,
  IndexQuery,
  StatisticsDays,
} from "../api/presentationIndexApi";
import { Requests } from "../../demo/pages/DemoPresentationIndexPage";
import { RequestStats } from "../components/PresentationStatistics";

export function LivePresentationIndex({
  open,
  notify,
  exportTarget,
  revision = 0,
  initialStatus = null,
  visibleIdsChanged,
  detailMode,
}: {
  open: (id: string) => void;
  notify: (message: string) => void;
  exportTarget: HTMLElement | null;
  revision?: number;
  initialStatus?: IndexQuery["status"];
  visibleIdsChanged: (ids: string[]) => void;
  detailMode: boolean;
}) {
  const [filters, setFilters] = useState<IndexQuery>({
    query: "",
    status: initialStatus,
    ascending: false,
    index: 0,
    size: 10,
  });
  const [debounced, setDebounced] = useState("");
  const [days, setDays] = useState<StatisticsDays>(1);
  const [tableAttempt, retryTable] = useState(0);
  const [statsAttempt, retryStats] = useState(0);
  const normalizedQuery = filters.query.trim();
  const request = { ...filters, query: debounced };
  const key = JSON.stringify(request);
  const [table, setTable] = useState<{
    key: string;
    state: LoadState<IndexPage>;
  }>({ key: "", state: { kind: "loading" } });
  const [stats, setStats] = useState<{
    days: StatisticsDays;
    state: LoadState<Analytics>;
  }>({ days: 1, state: { kind: "loading" } });
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(filters.query.trim()), 200);
    return () => clearTimeout(timer);
  }, [filters.query]);
  useEffect(() => {
    if (normalizedQuery !== debounced) return;
    const controller = new AbortController();
    setTable({ key, state: { kind: "loading" } });
    fetchPresentationIndex({ ...filters, query: debounced }, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        if (data.total > 0 && filters.index * filters.size >= data.total) {
          setFilters((previous) => ({
            ...previous,
            index: Math.max(0, Math.ceil(data.total / previous.size) - 1),
          }));
          return;
        }
        setTable({ key, state: { kind: "ready", data } });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          setTable({
            key,
            state: { kind: "error", message: errorMessage(error) },
          });
      });
    return () => controller.abort();
  }, [key, normalizedQuery, tableAttempt, revision]);
  useEffect(() => {
    if (detailMode) return;
    const controller = new AbortController();
    setStats({ days, state: { kind: "loading" } });
    fetchPresentationStatistics(days, controller.signal, "year")
      .then((data) => {
        if (!controller.signal.aborted)
          setStats({ days, state: { kind: "ready", data } });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          setStats({
            days,
            state: { kind: "error", message: errorMessage(error) },
          });
      });
    return () => controller.abort();
  }, [days, statsAttempt, revision, detailMode]);
  const tableState: LoadState<IndexPage> =
    table.key === key && normalizedQuery === debounced
      ? table.state
      : { kind: "loading" };
  const visibleIdKey =
    tableState.kind === "ready"
      ? tableState.data.items.map((item) => item.id).join("\u0000")
      : "";
  useEffect(() => {
    visibleIdsChanged(visibleIdKey ? visibleIdKey.split("\u0000") : []);
  }, [visibleIdKey, visibleIdsChanged]);
  const statsState: LoadState<Analytics> =
    stats.days === days ? stats.state : { kind: "loading" };
  async function exportData(selected: string[], signal: AbortSignal) {
    const results: Inquiry[] = [];
    for (let index = 0; ; index++) {
      const page = await fetchPresentationIndex(
        { ...filters, query: debounced, size: 100, index },
        signal,
      );
      results.push(
        ...page.items.filter(
          (item) => !selected.length || selected.includes(item.id),
        ),
      );
      if ((index + 1) * 100 >= page.total) return results;
    }
  }
  return (
    <Requests
      items={tableState.kind === "ready" ? tableState.data.items : []}
      open={open}
      notify={notify}
      exportTarget={exportTarget}
      live
      statistics={
        <RequestStats
          remote={{
            days,
            state: statsState,
            change: setDays,
            retry: () => retryStats((value) => value + 1),
            comparison: "year",
          }}
        />
      }
      remote={{
        selectionRevision: revision,
        filters,
        total: tableState.kind === "ready" ? tableState.data.total : 0,
        totalAll: tableState.kind === "ready" ? tableState.data.total_all : 0,
        loading: tableState.kind === "loading",
        error: tableState.kind === "error" ? tableState.message : null,
        change: setFilters,
        retry: () => retryTable((value) => value + 1),
        exportData,
      }}
    />
  );
}
