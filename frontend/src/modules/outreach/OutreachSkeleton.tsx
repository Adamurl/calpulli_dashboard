import { Skeleton } from "../../shared/components/Skeleton";
import { TableCell, TableRow } from "../../shared/table/table";

export function OutreachRowsSkeleton({ columns }: { columns: number }) {
  return Array.from({ length: 6 }, (_, row) => (
    <TableRow key={row} aria-hidden="true" className="skeleton-row">
      <TableCell>
        <Skeleton className="skeleton-checkbox" />
      </TableCell>
      {Array.from({ length: columns }, (_, column) => (
        <TableCell key={column}>
          <Skeleton className="skeleton-cell" />
        </TableCell>
      ))}
    </TableRow>
  ));
}

export function OutreachEditorSkeleton() {
  return (
    <div
      className="detail-page live-detail outreach-detail"
      aria-busy="true"
      aria-label="Loading template editor"
    >
      <span className="sr-only" role="status">
        Loading template…
      </span>
      <div className="detail-grid">
        <div className="detail-main">
          <div className="detail-title">
            <div>
              <Skeleton className="outreach-skeleton-title" />
              <Skeleton className="outreach-skeleton-line short" />
            </div>
          </div>
          <section className="outreach-email-card">
            <div className="outreach-subject">
              <Skeleton className="outreach-skeleton-label" />
              <Skeleton className="outreach-skeleton-input" />
            </div>
            <div className="outreach-body-label">
              <Skeleton className="outreach-skeleton-label" />
            </div>
            <div className="outreach-body-card">
              <div className="outreach-toolbar">
                <Skeleton className="outreach-skeleton-tools" />
              </div>
              <div className="outreach-rich-editor outreach-body-skeleton">
                <Skeleton className="outreach-skeleton-line" />
                <Skeleton className="outreach-skeleton-line short" />
              </div>
            </div>
          </section>
        </div>
        <aside className="client-sidebar outreach-sidebar" aria-hidden="true">
          <Skeleton className="outreach-skeleton-subject" />
          <Skeleton className="outreach-skeleton-line" />
          <Skeleton className="outreach-skeleton-line short" />
        </aside>
      </div>
    </div>
  );
}
