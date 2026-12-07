import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../../shared/ui/collapsible";
import { CalendarDays, ChevronDown } from "lucide-react";
import { useRef, useState } from "react";
import type { Inquiry } from "../types";
import type { Analytics, StatisticsDays } from "../api/presentationIndexApi";
import { pacificDateKey } from "../../../shared/utils/reporting";
import type { LoadState } from "../api/presentationApi";
import { Skeleton } from "../../../shared/components/Skeleton";
import { TrendMetricCard } from "../../../shared/components/TrendMetricCard";

const periods = [
  {
    days: 1,
    label: "Today",
    comparison: "Compared to yesterday",
  },
  {
    days: 7,
    label: "Last 7 days",
    comparison: "Compared to the previous 7 days",
  },
  {
    days: 30,
    label: "Last 30 days",
    comparison: "Compared to the previous 30 days",
  },
] satisfies { days: StatisticsDays; label: string; comparison: string }[];
const metrics = [
  { label: "Presentations", key: "presentations" },
  { label: "In review", key: "reviewing" },
  { label: "Booked", key: "booked" },
  { label: "Completed", key: "completed" },
] as const;
export function localAnalytics(items: Inquiry[], days: number): Analytics {
  const today = pacificDateKey(new Date());
  const dates = Array.from({ length: days * 2 }, (_, index) => {
    const date = new Date(`${today}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() - (days * 2 - 1 - index));
    return date.toISOString().slice(0, 10);
  });
  const buckets = new Map(
    dates.map((date) => [
      date,
      { presentations: 0, reviewing: 0, booked: 0, completed: 0 },
    ]),
  );
  for (const item of items) {
    if (!item.receivedAt) continue;
    const date = new Date(item.receivedAt);
    if (!Number.isFinite(date.getTime())) continue;
    const bucket = buckets.get(pacificDateKey(date));
    if (!bucket) continue;
    bucket.presentations++;
    if (
      item.status === "reviewing" ||
      item.status === "booked" ||
      item.status === "completed"
    )
      bucket[item.status]++;
  }
  return {
    days,
    timezone: "America/Los_Angeles",
    start_date: dates[days],
    end_date: today,
    metrics: metrics.map((metric) => {
      const counts = dates.map((date) => buckets.get(date)?.[metric.key] ?? 0);
      return {
        key: metric.key,
        current: counts.slice(days),
        previous: counts.slice(0, days),
      };
    }),
  };
}
type Props =
  | { items: Inquiry[]; remote?: never }
  | {
      items?: never;
      remote: {
        days: StatisticsDays;
        state: LoadState<Analytics>;
        change: (days: StatisticsDays) => void;
        retry: () => void;
        comparison?: "year";
      };
    };
export function RequestStats(props: Props) {
  const [localDays, setLocalDays] = useState<StatisticsDays>(1);
  const menu = useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const days = props.remote ? props.remote.days : localDays;
  const period = periods.find((option) => option.days === days) ?? periods[0];
  const state = props.remote
    ? props.remote.state
    : ({
        kind: "ready",
        data: localAnalytics(props.items, days),
      } satisfies LoadState<Analytics>);
  return (
    <section
      className="request-stats"
      aria-label="Presentation statistics by received date"
      aria-busy={state.kind === "loading"}
    >
      <Collapsible
        className="period-menu"
        open={menuOpen}
        onOpenChange={setMenuOpen}
        onKeyDown={(event) => {
          if (event.key === "Escape" && menu.current) {
            setMenuOpen(false);
            menu.current.focus();
          }
        }}
      >
        <CollapsibleTrigger ref={menu}>
          <CalendarDays size={13} />
          <span>{days === 1 ? "Today" : `${days} days`}</span>
          <ChevronDown size={12} />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <fieldset>
            <legend className="sr-only">Statistics period</legend>
            {periods.map((option) => (
              <label key={option.days}>
                <input
                  type="radio"
                  name="stats-period"
                  value={option.days}
                  checked={days === option.days}
                  onChange={() => {
                    if (props.remote) props.remote.change(option.days);
                    else setLocalDays(option.days);
                    if (menu.current) {
                      setMenuOpen(false);
                      menu.current.focus();
                    }
                  }}
                />
                <span>
                  {option.label}
                  <small>
                    {props.remote?.comparison === "year"
                      ? "Compared to the same dates last year"
                      : option.comparison}
                  </small>
                </span>
              </label>
            ))}
          </fieldset>
        </CollapsibleContent>
      </Collapsible>
      {state.kind === "loading" && (
        <span className="sr-only" role="status">
          Loading presentation statistics…
        </span>
      )}
      {state.kind === "error" ? (
        <div className="stats-error" role="alert">
          <p>{state.message}</p>
          <button className="text-button" onClick={props.remote?.retry}>
            Retry statistics
          </button>
        </div>
      ) : (
        metrics.map((metric) => {
          const series =
            state.kind === "ready"
              ? state.data.metrics.find((series) => series.key === metric.key)
              : undefined;
          if (!series)
            return (
              <div className="request-stat" key={metric.key}>
                <div>
                  <Skeleton className="skeleton-stat-label" />
                  <Skeleton className="skeleton-stat-value" />
                </div>
                <Skeleton className="skeleton-chart" />
              </div>
            );
          const value = series.current.reduce((sum, count) => sum + count, 0),
            prior = series.previous.reduce((sum, count) => sum + count, 0);
          return (
            <TrendMetricCard
              key={metric.key}
              label={metric.label}
              value={value}
              currentTotal={value}
              previousTotal={prior}
              currentSeries={series.current}
              previousSeries={series.previous}
              comparisonLabel={
                props.remote?.comparison === "year"
                  ? "same period last year"
                  : "previous period"
              }
            />
          );
        })
      )}
    </section>
  );
}
