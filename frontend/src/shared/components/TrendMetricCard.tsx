import type { ReactNode } from "react";

type Props = {
  label?: string;
  value: ReactNode;
  currentTotal?: number;
  previousTotal?: number;
  currentSeries?: number[];
  previousSeries?: number[];
  comparisonLabel?: string;
  detail?: ReactNode;
};

function points(values: number[], max: number) {
  const line = values.length === 1 ? [values[0], values[0]] : values;
  return line
    .map(
      (value, index) =>
        `${2 + (index / Math.max(1, line.length - 1)) * 92},${30 - (value / max) * 26}`,
    )
    .join(" ");
}

export function TrendMetricCard({
  label,
  value,
  currentTotal,
  previousTotal,
  currentSeries,
  previousSeries,
  comparisonLabel = "same period last year",
  detail,
}: Props) {
  const hasComparison =
    currentTotal !== undefined && previousTotal !== undefined;
  const difference = hasComparison ? currentTotal - previousTotal : 0;
  const trend = difference > 0 ? "up" : difference < 0 ? "down" : "flat";
  const change = !hasComparison
    ? null
    : previousTotal === 0
      ? currentTotal > 0
        ? "New"
        : "—"
      : `${difference > 0 ? "↑" : difference < 0 ? "↓" : ""} ${Math.round((Math.abs(difference) / previousTotal) * 100)}%`.trim();
  const max = Math.max(1, ...(currentSeries ?? []), ...(previousSeries ?? []));
  const description = hasComparison
    ? `${currentTotal} ${label?.toLowerCase() ?? "items"}, ${change} compared with ${previousTotal} in the ${comparisonLabel}`
    : (label ?? "Metric");

  return (
    <div className="request-stat trend-metric-card">
      {label && <span className="stat-label">{label}</span>}
      <div className="trend-metric-row">
        <strong className="trend-metric-value">{value}</strong>
        {change !== null && (
          <span
            className="trend-metric-change"
            data-trend={trend}
            title={description}
          >
            {change}
          </span>
        )}
        {currentSeries && previousSeries && (
          <svg
            viewBox="0 0 96 34"
            role="img"
            aria-label={`${description}. The graph compares daily counts.`}
          >
            <polyline
              className="stat-previous"
              points={points(previousSeries, max)}
            />
            <polyline
              className="stat-current"
              points={points(currentSeries, max)}
            />
          </svg>
        )}
      </div>
      {detail}
    </div>
  );
}
