import type { VendorYear } from "../../../app/navigation";
import type { Page } from "../../../app/types";
import { Home, HomeSearch } from "../components/HomeDashboard";
import { useHomeDashboard } from "../hooks/useHomeDashboard";

export function LiveHome({
  vendorYear,
  navigate,
  newRequests,
  open,
  mny = false,
}: {
  vendorYear: VendorYear;
  navigate: (page: Page) => void;
  newRequests: () => void;
  open: (id: string) => void;
  mny?: boolean;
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
    vendorTotal,
    awaitingReply,
    pendingRequests,
  } = useHomeDashboard(vendorYear);
  return (
    <Home
      navigate={navigate}
      newRequests={newRequests}
      period={period}
      changePeriod={changePeriod}
      replyDescription="Open the inbox to review contact messages and presentation conversations"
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
          label: mny ? "Applications" : "MNY vendor applications",
          page: "Vendors",
          count: mny ? vendorTotal : vendors,
          scope: String(vendorYear),
        },
      ]}
      tasks={{
        awaitingReply,
        newRequests: pendingRequests,
      }}
      showPeriod={!mny}
    />
  );
}
