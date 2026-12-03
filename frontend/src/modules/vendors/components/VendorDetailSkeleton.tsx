import { Skeleton } from "../../../shared/components/Skeleton";

export function VendorDetailSkeleton() {
  return (
    <div
      className="detail-grid vendor-detail-skeleton"
      role="status"
      aria-label="Loading vendor details"
    >
      <span className="sr-only">Loading vendor details…</span>
      <div className="detail-main" aria-hidden="true">
        <div className="detail-title">
          <div>
            <Skeleton className="detail-skeleton-title" />
            <Skeleton className="detail-skeleton-value" />
          </div>
        </div>
        <div className="vendor-skeleton-decision">
          <Skeleton className="detail-skeleton-control" />
          <Skeleton className="detail-skeleton-edit" />
        </div>
        <div className="presentation-overview presentation-overview--stacked">
          <section className="card detail-facts vendor-skeleton-card">
            <h3>Business overview</h3>
            <Skeleton className="detail-skeleton-value" />
            <Skeleton className="detail-skeleton-meta" />
          </section>
          <section className="card detail-facts vendor-skeleton-card">
            <h3>Payment</h3>
            <Skeleton className="detail-skeleton-value" />
            <Skeleton className="detail-skeleton-value" />
            <Skeleton className="detail-skeleton-value" />
          </section>
          <section className="card detail-facts vendor-skeleton-card">
            <h3>Assigned spots</h3>
            <Skeleton className="detail-skeleton-label" />
            <Skeleton className="detail-skeleton-value" />
          </section>
        </div>
        <div className="detail-tabs">
          <Skeleton className="detail-skeleton-tab" />
          <Skeleton className="detail-skeleton-tab" />
        </div>
        <section className="card vendor-skeleton-activity">
          <Skeleton className="detail-skeleton-value" />
          <Skeleton className="detail-skeleton-meta" />
        </section>
      </div>
      <aside
        className="client-sidebar vendor-skeleton-sidebar"
        aria-hidden="true"
      >
        <section>
          <h2>Vendor type</h2>
          <Skeleton className="detail-skeleton-control" />
        </section>
        <section>
          <h2>Contact</h2>
          <Skeleton className="detail-skeleton-value" />
          <Skeleton className="detail-skeleton-value" />
          <Skeleton className="detail-skeleton-meta" />
          <h2>Business address</h2>
          <Skeleton className="detail-skeleton-value" />
        </section>
        <section>
          <h2>Online Presence</h2>
          <Skeleton className="detail-skeleton-label" />
          <Skeleton className="detail-skeleton-value" />
        </section>
      </aside>
    </div>
  );
}
