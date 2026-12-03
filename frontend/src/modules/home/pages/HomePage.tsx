import type { VendorYear } from "../../../app/navigation";
import type { Page } from "../../../app/types";
import { Home, HomeSearch } from "../components/HomeDashboard";
import { useHomeDashboard } from "../hooks/useHomeDashboard";

export function LiveHome({
  vendorYear,
  navigate,
  newRequests,
  open,
}: {
  vendorYear: VendorYear;
  navigate: (page: Page) => void;
  newRequests: () => void;
  open: (id: string) => void;
}) {
  const {
    period,
    changePeriod,
    query,
    setQuery,
    results,
    emailCount,
    presentations,
    vendors,
    awaitingReply,
    pendingRequests,
  } = useHomeDashboard(vendorYear);
  return (
    <Home
      navigate={navigate}
      newRequests={newRequests}
      period={period}
      changePeriod={changePeriod}
      replyDescription="Inbox conversations from the last 30 days with no later reply in Sent Items"
      search={
        <HomeSearch
          query={query}
          change={setQuery}
          open={open}
          results={results}
        />
      }
      metrics={[
        {
          label: "New emails",
          page: "Inbox",
          count: emailCount,
        },
        {
          label: "Presentation requests",
          page: "Presentations",
          count: presentations,
        },
        {
          label: "MNY vendor applications",
          page: "Vendors",
          count: vendors,
          scope: String(vendorYear),
        },
      ]}
      tasks={{
        awaitingReply,
        newRequests: pendingRequests,
      }}
    />
  );
}
