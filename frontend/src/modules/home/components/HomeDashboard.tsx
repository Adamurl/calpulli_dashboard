import { ArrowUpRight, ChevronDown, Search } from "lucide-react";
import type { ReactNode } from "react";
import type { Page } from "../../../app/types";
import { Skeleton } from "../../../shared/components/Skeleton";
import { pacificDateKey } from "../../../shared/utils/reporting";
import type { LoadState } from "../../presentations/api/presentationApi";
import type { Inquiry } from "../../presentations/types";
import "../styles/home.css";

const number = new Intl.NumberFormat("en-US");
const homePeriods = ["Last 7 days", "Last 30 days", "This quarter"] as const;
export type HomePeriod = (typeof homePeriods)[number];

export function homePeriodDays(period: HomePeriod, now = new Date()) {
  if (period === "Last 7 days") return 7;
  if (period === "Last 30 days") return 30;
  const today = new Date(`${pacificDateKey(now)}T00:00:00Z`);
  const quarterMonth = Math.floor(today.getUTCMonth() / 3) * 3;
  const quarterStart = Date.UTC(today.getUTCFullYear(), quarterMonth, 1);
  return (today.getTime() - quarterStart) / 86_400_000 + 1;
}

type Count =
  | { kind: "loading" | "unavailable" }
  | {
      kind: "ready";
      value: number;
      comparison?: {
        daily: number[];
        previousDaily: number[];
        previous: number;
        label: string;
      };
    };

export function homeCount(value: number | null): Count {
  return value === null ? { kind: "unavailable" } : { kind: "ready", value };
}

export function homeActivity(
  current: number[],
  previous: number[],
  label = "previous period",
): Count {
  const sum = (values: number[]) =>
    values.reduce((total, value) => total + value, 0);
  return {
    kind: "ready",
    value: sum(current),
    comparison: {
      daily: current,
      previousDaily: previous,
      previous: sum(previous),
      label,
    },
  };
}

function CountValue({ count }: { count: Count }) {
  if (count.kind === "loading") {
    return (
      <span role="status" aria-label="Loading count">
        <Skeleton className="home-count-skeleton" />
      </span>
    );
  }
  return count.kind === "ready" ? (
    number.format(count.value)
  ) : (
    <span className="home-unavailable">
      <span aria-hidden="true">-</span>
      <span className="sr-only">Unavailable</span>
    </span>
  );
}

function HomeMetricCard({ count }: { count: Count }) {
  if (count.kind !== "ready" || !count.comparison) {
    return (
      <div className="home-metric-card">
        <strong>
          <CountValue count={count} />
        </strong>
      </div>
    );
  }
  const difference = count.value - count.comparison.previous;
  const trend = difference > 0 ? "up" : difference < 0 ? "down" : "flat";
  const change = count.comparison.previous
    ? `${difference > 0 ? "+" : ""}${number.format(Math.round((difference / count.comparison.previous) * 100))}%`
    : count.value
      ? "New"
      : "";
  const daily = count.comparison.daily;
  const values = Array.from(
    { length: Math.min(6, daily.length) },
    (_, index) => {
      const start = Math.floor((index * daily.length) / 6);
      const end = Math.floor(((index + 1) * daily.length) / 6);
      const segment = daily.slice(start, end);
      return segment.reduce((sum, value) => sum + value, 0) / segment.length;
    },
  );
  const maximum = Math.max(...values) || 1;
  const points = values
    .map(
      (value, index) =>
        `${1 + (index * 20) / Math.max(1, values.length - 1)},${10 - (value / maximum) * 8}`,
    )
    .join(" ");
  return (
    <div className="home-metric-card">
      <strong>
        <CountValue count={count} />
      </strong>
      <span
        className="home-metric-change"
        data-trend={trend}
        title={`${change} ${count.comparison.label}`}
      >
        <svg width="22" height="12" viewBox="0 0 22 12" aria-hidden="true">
          <polyline
            points={points}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        </svg>
        {change}
      </span>
    </div>
  );
}

export function Home({
  search,
  period,
  changePeriod,
  metrics,
  tasks,
  navigate,
  newRequests,
  replyDescription,
  extra,
  showPeriod = true,
}: {
  search: ReactNode;
  period: HomePeriod;
  changePeriod: (period: HomePeriod) => void;
  metrics: {
    label: string;
    page: Page;
    count: Count;
    scope?: string;
    detail?: ReactNode;
  }[];
  tasks: { awaitingReply: Count; newRequests: Count };
  navigate: (page: Page) => void;
  newRequests: () => void;
  replyDescription?: string;
  extra?: ReactNode;
  showPeriod?: boolean;
}) {
  return (
    <div className="home-overview">
      <div className="home-summary">
        {showPeriod && (
          <label className="home-period">
            <span className="sr-only">Analytics period</span>
            <select
              value={period}
              onChange={(event) => {
                const selected = homePeriods.find(
                  (option) => option === event.target.value,
                );
                if (selected) changePeriod(selected);
              }}
            >
              {homePeriods.map((option) => (
                <option key={option}>{option}</option>
              ))}
            </select>
            <ChevronDown size={12} aria-hidden="true" />
          </label>
        )}
        <section className="home-analytics" aria-label="Workspace analytics">
          {metrics.map(({ label, page, count, scope, detail }) => (
            <button
              className="home-analytics-item"
              key={page}
              type="button"
              onClick={() => navigate(page)}
            >
              <span className="home-analytics-label">
                {label}
                {scope && <span> · {scope}</span>}
              </span>
              <HomeMetricCard count={count} />
              {detail && <small className="home-metric-detail">{detail}</small>}
            </button>
          ))}
        </section>
      </div>
      <section
        className="home-center"
        aria-label="Workspace search and shortcuts"
      >
        {search}
        <div
          className="home-shortcuts"
          role="group"
          aria-label="Needs attention"
        >
          <button
            className="home-shortcut"
            type="button"
            title={replyDescription}
            aria-description={replyDescription}
            onClick={() => navigate("Inbox")}
          >
            Reply to emails{" "}
            <span className="home-shortcut-count">
              <CountValue count={tasks.awaitingReply} />
            </span>
          </button>
          <button className="home-shortcut" type="button" onClick={newRequests}>
            New presentation requests{" "}
            <span className="home-shortcut-count">
              <CountValue count={tasks.newRequests} />
            </span>
          </button>
          {extra}
        </div>
      </section>
    </div>
  );
}

export function HomeSearch({
  query,
  change,
  results,
  open,
}: {
  query: string;
  change: (query: string) => void;
  results: LoadState<Inquiry[]>;
  open: (id: string) => void;
}) {
  return (
    <search className="home-search" aria-label="Search presentations">
      <div className="search-field home-search-field">
        <Search size={16} aria-hidden="true" />
        <input
          type="search"
          aria-label="Search workspace records"
          placeholder="Search presentations, clients, and organizations…"
          value={query}
          onChange={(event) => change(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") change("");
          }}
          maxLength={200}
        />
      </div>
      {query.trim() && (
        <div className="command-results home-search-results">
          {results.kind === "loading" ? (
            <p role="status">Searching presentations…</p>
          ) : results.kind === "error" ? (
            <p role="alert">{results.message}</p>
          ) : results.data.length ? (
            results.data.map((item) => (
              <button key={item.id} type="button" onClick={() => open(item.id)}>
                <span>
                  {item.organization}
                  <small>
                    {item.name} · {item.title}
                  </small>
                </span>
                <ArrowUpRight size={14} aria-hidden="true" />
              </button>
            ))
          ) : (
            <p role="status">No matching presentations.</p>
          )}
        </div>
      )}
    </search>
  );
}
