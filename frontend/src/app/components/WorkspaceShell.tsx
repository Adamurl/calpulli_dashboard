import { staffDisplayName } from "../../shared/utils/staff";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import {
  Menu,
  ArrowLeft,
  Search,
  X,
  FileText,
  Home,
  Inbox,
  Mail,
  Send,
  Users,
  LayoutTemplate,
  Sun,
  Settings,
  ArrowUpRight,
  RefreshCw,
} from "lucide-react";
import type { Inquiry } from "../../modules/presentations/types";
import type { Page } from "../types";
import type { ReactNode } from "react";
import {
  errorMessage,
  fetchPresentations,
  toInquiry,
} from "../../modules/presentations/api/presentationApi";
import type {
  LoadState,
  Presentation,
} from "../../modules/presentations/api/presentationApi";
import { mexicaNewYearPages } from "../navigation";
import type { VendorRoute } from "../navigation";
import { VendorEmails } from "../../modules/vendors/pages/VendorEmails";
import { VendorsWorkspace } from "../../modules/vendors/pages/VendorsWorkspace";
import { SpotAssignments } from "../../modules/vendors/map/SpotAssignments";
import { Sidebar } from "./Sidebar";
import { LivePresentationIndex } from "../../modules/presentations/pages/PresentationIndexPage";
import { fetchPresentationIndex } from "../../modules/presentations/api/presentationIndexApi";
import { LiveDetail } from "../../modules/presentations/pages/PresentationDetailPage";
import { Clients } from "../../modules/clients/pages/ClientsPage";
import { LiveTemplates } from "../../modules/templates/pages/TemplatesPage";
import { Modal } from "../../shared/components/WorkspacePrimitives";
import {
  VendorOutreach,
  type OutreachNavigation,
} from "../../modules/outreach/VendorOutreach";
import { ContactMessages } from "../../modules/email/components/ContactMessagesPanel";
import { LiveHome } from "../../modules/home/pages/HomePage";
import { SettingsPage } from "../../modules/settings/pages/SettingsPage";

const icons = {
  Home,
  MNY: Sun,
  Presentations: FileText,
  Inbox,
  Drafts: Mail,
  Clients: Users,
  Templates: LayoutTemplate,
  Vendors: Users,
  Assignments: Sun,
  Outreach: Mail,
  Emails: Mail,
  Settings,
} satisfies Record<Page, typeof Home>;
const outreachHeadings = {
  template: { title: "Vendor Outreach", icon: Mail },
  segments: { title: "Segments", icon: Users },
  history: { title: "Bulk send history", icon: Send },
  batch: { title: "Bulk send details", icon: Send },
} satisfies Record<
  OutreachNavigation["section"],
  { title: string; icon: typeof Mail }
>;

export function LiveWorkspace({
  session,
  page,
  detail,
  vendor,
  navigateVendor,
  open: openPresentation,
  navigate,
  logout,
}: {
  session: Session;
  page: Page;
  detail: string | null;
  vendor: VendorRoute;
  navigateVendor: (route: VendorRoute) => void;
  open: (id: string) => void;
  navigate: (page: Page) => void;
  logout: () => Promise<string | null>;
}) {
  const [records, setRecords] = useState<LoadState<Inquiry[]>>({
    kind: "loading",
  });
  const [attempt, setAttempt] = useState(0);
  const [indexVisited, setIndexVisited] = useState(page === "Presentations");
  const [mobile, setMobile] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    if (page === "Vendors" && vendor.bulkIds) setCollapsed(true);
  }, [page, vendor.bulkIds]);
  const [search, setSearch] = useState(false);
  const [query, setQuery] = useState("");
  const [toast, setToast] = useState("");
  const [indexRevision, setIndexRevision] = useState(0);
  const [indexOrder, setIndexOrder] = useState<string[]>([]);
  const [savedPresentation, setSavedPresentation] =
    useState<Presentation | null>(null);
  const [searchRecords, setSearchRecords] = useState<LoadState<Inquiry[]>>({
    kind: "loading",
  });
  const needsOverview = !detail && page === "Inbox";
  const [newRequestsOnly, setNewRequestsOnly] = useState(false);
  const [exportTarget, setExportTarget] = useState<HTMLDivElement | null>(null);
  const [headerActions, setHeaderActions] = useState<ReactNode>(null);
  const detailOrigin = useRef<Page>("Presentations");
  const vendorOrigin = useRef<{
    page: "Vendors" | "Assignments";
    year: VendorRoute["year"];
  }>({ page: "Vendors", year: vendor.year });
  useEffect(() => {
    if (!needsOverview) return;
    const controller = new AbortController();
    setRecords({ kind: "loading" });
    fetchPresentations(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setRecords({ kind: "ready", data });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          setRecords({ kind: "error", message: errorMessage(error) });
      });
    return () => controller.abort();
  }, [session.user.id, attempt, needsOverview]);
  useEffect(() => {
    if (!search) return;
    const controller = new AbortController();
    setSearchRecords({ kind: "loading" });
    const timer = setTimeout(() => {
      fetchPresentationIndex(
        {
          query: query.trim(),
          status: null,
          ascending: false,
          index: 0,
          size: 20,
        },
        controller.signal,
      )
        .then((page) => {
          if (!controller.signal.aborted)
            setSearchRecords({ kind: "ready", data: page.items });
        })
        .catch((error: unknown) => {
          if (!controller.signal.aborted)
            setSearchRecords({ kind: "error", message: errorMessage(error) });
        });
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [search, query, session.user.id]);
  useEffect(() => {
    if (page === "Presentations") setIndexVisited(true);
  }, [page, detail]);
  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "k") {
        event.preventDefault();
        setSearch((value) => !value);
      }
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 4500);
    return () => clearTimeout(timer);
  }, [toast]);
  const items = records.kind === "ready" ? records.data : [];
  const email = session.user.email || "Staff account";
  const name = staffDisplayName(session.user);
  const rememberIndexIds = useCallback(
    (ids: string[]) => setIndexOrder(ids),
    [],
  );
  const [templateNavigation, setTemplateNavigation] =
    useState<OutreachNavigation | null>(null);
  const currentIndex = detail ? indexOrder.indexOf(detail) : -1;
  const previousId = currentIndex > 0 ? indexOrder[currentIndex - 1] : null;
  const nextId =
    currentIndex >= 0 ? (indexOrder[currentIndex + 1] ?? null) : null;
  function go(next: Page) {
    if (next !== "Presentations") setNewRequestsOnly(false);
    setMobile(false);
    navigate(next);
  }
  function open(id: string) {
    if (!detail) detailOrigin.current = page;
    openPresentation(id);
    setSearch(false);
    setMobile(false);
    window.scrollTo(0, 0);
  }
  const outreach = outreachHeadings[templateNavigation?.section ?? "template"];
  const Icon =
    page === "Outreach"
      ? outreach.icon
      : icons[detail ? "Presentations" : page];
  const detailView = detail ? (
    <LiveDetail
      key={detail}
      id={detail}
      staffName={name}
      saved={savedPresentation?.id === detail ? savedPresentation : null}
      setHeaderActions={setHeaderActions}
      previousId={previousId}
      nextId={nextId}
      move={open}
      notify={setToast}
      updated={(data) => {
        setSavedPresentation(data);
        const item = toInquiry(data);
        setIndexRevision((value) => value + 1);
        setRecords((state) =>
          state.kind === "ready"
            ? {
                kind: "ready",
                data: state.data.map((existing) =>
                  existing.id === item.id ? item : existing,
                ),
              }
            : state,
        );
      }}
    />
  ) : null;
  return (
    <div className={`app-shell ${collapsed ? "sidebar-hidden" : ""}`}>
      <Sidebar
        page={page}
        navigate={go}
        name={name}
        email={email}
        logout={() => {
          void logout().then((message) => {
            if (message) setToast(message);
          });
        }}
        search={() => setSearch(true)}
        unread={0}
        drafts={0}
        open={mobile}
        collapsed={collapsed}
        close={() => {
          if (innerWidth < 760) setMobile(false);
          else setCollapsed(!collapsed);
        }}
      />
      <main className="workspace">
        {!(page === "Vendors" && vendor.bulkIds) && (
          <header
            className={`topbar ${!detail && page === "Templates" ? "templates-topbar" : ""}${page === "Home" || page === "MNY" ? " home-topbar" : ""}`}
          >
            <div>
              <button
                className="icon-button menu-toggle"
                aria-label="Open navigation"
                onClick={() => {
                  setCollapsed(false);
                  setMobile(!mobile);
                }}
              >
                <Menu size={18} />
              </button>
              {!detail && page === "Templates" ? (
                <div className="templates-heading">
                  <h1>Email templates</h1>
                  <p>Manage vendor and presentation emails.</p>
                </div>
              ) : page === "Home" || page === "MNY" ? (
                <h1 className="sr-only">
                  {page === "MNY" ? "Mexica New Year" : "Home"}
                </h1>
              ) : page === "Vendors" && vendor.bulkIds ? null : (
                <div className="topbar-page-heading">
                  {(detail ||
                    (page === "Vendors" && vendor.id) ||
                    (page === "Outreach" && templateNavigation)) && (
                    <button
                      className="topbar-back-button"
                      aria-label="Go back"
                      onClick={() =>
                        page === "Outreach" && templateNavigation
                          ? templateNavigation.back()
                          : detail
                            ? go(detailOrigin.current)
                            : vendorOrigin.current.page === "Assignments"
                              ? go("Assignments")
                              : navigateVendor({ year: vendor.year, id: null })
                      }
                    >
                      <ArrowLeft size={17} aria-hidden="true" />
                    </button>
                  )}
                  <h1 className="page-title">
                    <Icon size={17} aria-hidden="true" />
                    {detail
                      ? `Presentation #${detail.slice(0, 8)}`
                      : page === "Vendors" && vendor.id
                        ? "Vendor details"
                        : page === "Assignments"
                          ? "Spot Assignments"
                          : page === "Outreach"
                            ? outreach.title
                            : page}
                  </h1>
                </div>
              )}
            </div>
            <div className="topbar-right">
              {headerActions}
              <div className="header-export" ref={setExportTarget} />
            </div>
          </header>
        )}
        {page === "Presentations" ? (
          <>
            {indexVisited && (
              <div hidden={Boolean(detail)}>
                <LivePresentationIndex
                  key={newRequestsOnly ? "new" : "all"}
                  initialStatus={newRequestsOnly ? "new" : null}
                  open={open}
                  notify={setToast}
                  exportTarget={detail ? null : exportTarget}
                  revision={indexRevision}
                  visibleIdsChanged={rememberIndexIds}
                  detailMode={Boolean(detail)}
                />
              </div>
            )}
            {detail && detailView}
          </>
        ) : detail ? (
          detailView
        ) : page === "Clients" ? (
          <Clients items={items} open={open} live />
        ) : page === "Home" || page === "MNY" ? (
          <LiveHome
            key={vendor.year}
            vendorYear={vendor.year}
            mny={page === "MNY"}
            navigate={(next) => {
              setNewRequestsOnly(false);
              go(next);
            }}
            newRequests={() => {
              setNewRequestsOnly(true);
              go("Presentations");
            }}
            open={open}
          />
        ) : page === "Inbox" ? (
          <div className="list-page">
            <ContactMessages />
            <section className="card live-request-list">
              <h2>Presentation conversations</h2>
              <p>
                Open a request to view its stored conversation. Historical
                submissions may have no email history.
              </p>
              {records.kind === "loading" ? (
                <p role="status">Loading presentations…</p>
              ) : records.kind === "error" ? (
                <>
                  <p role="alert">{records.message}</p>
                  <button
                    className="button"
                    onClick={() => setAttempt((value) => value + 1)}
                  >
                    <RefreshCw size={14} aria-hidden="true" /> Try again
                  </button>
                </>
              ) : (
                items.slice(0, 20).map((item) => (
                  <button key={item.id} onClick={() => open(item.id)}>
                    <span>
                      <strong>{item.organization}</strong>
                      <small>{item.name}</small>
                    </span>
                    <ArrowUpRight size={14} />
                  </button>
                ))
              )}
              <button
                className="text-button"
                onClick={() => go("Presentations")}
              >
                Browse all presentations
                <ArrowUpRight size={14} />
              </button>
            </section>
          </div>
        ) : page === "Settings" ? (
          <SettingsPage
            name={name}
            email={email}
            isDemo={false}
            configured={true}
            notify={setToast}
          />
        ) : page === "Vendors" ? (
          <VendorsWorkspace
            route={vendor}
            staffName={name}
            navigate={(route) => {
              if (!vendor.id && route.id)
                vendorOrigin.current = { page: "Vendors", year: route.year };
              navigateVendor(route);
            }}
            setHeaderActions={setHeaderActions}
          />
        ) : page === "Assignments" ? (
          <SpotAssignments
            initialYear={
              vendorOrigin.current.page === "Assignments"
                ? vendorOrigin.current.year
                : undefined
            }
            navigateVendor={(route) => {
              vendorOrigin.current = { page: "Assignments", year: route.year };
              navigateVendor(route);
            }}
          />
        ) : page === "Emails" ? (
          <VendorEmails />
        ) : page === "Outreach" ? (
          <VendorOutreach
            onEditorChange={setTemplateNavigation}
            headerTarget={exportTarget}
          />
        ) : mexicaNewYearPages.includes(page) ? null : page === "Templates" ? (
          <LiveTemplates notify={setToast} />
        ) : (
          <div className="list-page">
            <section className="card detail-facts">
              <h2>{page === "Drafts" ? "Email drafts" : "Email templates"}</h2>
              <p>
                {page === "Drafts"
                  ? "Saved backend messages appear in the conversation tab of their presentation. Draft editing and email delivery are not enabled in this workspace yet."
                  : "Template editing and email delivery will be connected in a separate email workflow update."}
              </p>
              <button className="button" onClick={() => go("Presentations")}>
                View presentations
              </button>
            </section>
          </div>
        )}
      </main>
      {search && (
        <Modal title="Search your workspace" close={() => setSearch(false)}>
          <div className="command-search">
            <Search size={18} />
            <input
              autoFocus
              aria-label="Search workspace records"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Find presentations, clients, and organizations…"
              maxLength={200}
            />
          </div>
          <div className="command-results">
            {searchRecords.kind === "loading" ? (
              <p role="status">Searching presentations…</p>
            ) : searchRecords.kind === "error" ? (
              <p role="alert">{searchRecords.message}</p>
            ) : searchRecords.data.length ? (
              searchRecords.data.map((item) => (
                <button key={item.id} onClick={() => open(item.id)}>
                  <span>
                    {item.organization}
                    <small>{item.name}</small>
                  </span>
                  <ArrowUpRight size={14} />
                </button>
              ))
            ) : (
              <p>No matching presentations.</p>
            )}
          </div>
        </Modal>
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
          <button
            onClick={() => setToast("")}
            aria-label="Dismiss notification"
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
