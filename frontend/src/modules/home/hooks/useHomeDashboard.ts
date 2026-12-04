import { useEffect, useState } from "react";
import type { VendorYear } from "../../../app/navigation";
import type { LoadState } from "../../presentations/api/presentationApi";
import { errorMessage } from "../../presentations/api/presentationApi";
import {
  fetchPresentationIndex,
  fetchPresentationStatistics,
} from "../../presentations/api/presentationIndexApi";
import type { Inquiry } from "../../presentations/types";
import { fetchVendorActivity } from "../../vendors/api/vendorApi";
import type { HomePeriod } from "../components/HomeDashboard";
import {
  homeActivity,
  homeCount,
  homePeriodDays,
} from "../components/HomeDashboard";

type MetricCount = ReturnType<typeof homeCount>;
const loading = { kind: "loading" } as const;
export function useHomeDashboard(vendorYear: VendorYear) {
  const [period, setPeriod] = useState<HomePeriod>("Last 30 days");
  const days = homePeriodDays(period);
  const emailCount = homeCount(null);
  const [presentations, setPresentations] = useState<MetricCount>(loading);
  const [pendingRequests, setPendingRequests] = useState<MetricCount>(loading);
  const awaitingReply = homeCount(null);
  const [vendors, setVendors] = useState<MetricCount>(loading);
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<{
    query: string;
    results: LoadState<Inquiry[]>;
  }>({ query: "", results: loading });
  const term = query.trim();

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load<T>(
      read: Promise<T>,
      success: (data: T) => void,
      fail: () => void,
    ) {
      try {
        const data = await read;
        if (!signal.aborted) success(data);
      } catch {
        if (!signal.aborted) fail();
      }
    }
    void load(
      fetchPresentationStatistics(days, signal),
      (data) => {
        const activity = data.metrics.find(
          (metric) => metric.key === "presentations",
        );
        setPresentations(
          activity
            ? homeActivity(activity.current, activity.previous)
            : homeCount(null),
        );
      },
      () => setPresentations(homeCount(null)),
    );
    void load(
      fetchVendorActivity(vendorYear, days, signal),
      (data) => setVendors(homeActivity(data.current, data.previous)),
      () => setVendors(homeCount(null)),
    );
    return () => controller.abort();
  }, [days, vendorYear]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void fetchPresentationIndex(
      { query: "", status: "new", ascending: false, index: 0, size: 1 },
      signal,
    ).then(
      (data) => {
        if (!signal.aborted) setPendingRequests(homeCount(data.total));
      },
      () => {
        if (!signal.aborted) setPendingRequests(homeCount(null));
      },
    );
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!term) return;
    const controller = new AbortController();
    setMatches({ query: term, results: loading });
    const timer = window.setTimeout(async () => {
      try {
        const page = await fetchPresentationIndex(
          { query: term, status: null, ascending: false, index: 0, size: 10 },
          controller.signal,
        );
        if (!controller.signal.aborted)
          setMatches({
            query: term,
            results: { kind: "ready", data: page.items },
          });
      } catch (error) {
        if (!controller.signal.aborted)
          setMatches({
            query: term,
            results: { kind: "error", message: errorMessage(error) },
          });
      }
    }, 200);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [term]);

  function changePeriod(next: HomePeriod) {
    if (homePeriodDays(next) !== days) {
      setPresentations(loading);
      setVendors(loading);
    }
    setPeriod(next);
  }
  return {
    period,
    changePeriod,
    query,
    setQuery,
    results: matches.query === term ? matches.results : loading,
    emailCount,
    presentations,
    vendors,
    awaitingReply,
    pendingRequests,
  };
}
