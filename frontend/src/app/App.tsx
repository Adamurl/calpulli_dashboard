import { useEffect, useRef, useState } from "react";
import PublicMap from "../modules/vendor-booking/PublicMap";
import { VendorBookingPage } from "../modules/vendor-booking/VendorBookingPage";
import {
  allowWorkspaceNavigation,
  workspaceLocationChanged,
} from "./navigationGuard";
import type { Session } from "@supabase/supabase-js";
import { z } from "zod";
import {
  Bell,
  Menu,
  Search,
  X,
  ArrowUpRight,
  Home as HomeIcon,
  Sun as SunIcon,
  FileText,
  Inbox as InboxIcon,
  Mail,
  Users,
  LayoutTemplate,
  Sun,
  Settings,
} from "lucide-react";
import {
  supabase,
  demoEnabled,
  passwordRecovery,
} from "../modules/auth/api/authClient";
import { apiFetch, ApiError } from "../shared/api/apiClient";
import { inquiries } from "../modules/demo/data/samplePresentations";
import {
  emptyWorkspace,
  workspaceSchema,
} from "../modules/demo/types/demoWorkspace";
import type { Draft, Workspace } from "../modules/demo/types/demoWorkspace";
import type { Inquiry } from "../modules/presentations/types";
import type { Page } from "./types";
import {
  pages,
  mexicaNewYearPages,
  pagePath,
  canonicalOutreachPath,
  outreachDetailPath,
  pageFromLocation,
  detailFromLocation,
  defaultVendorRoute,
  vendorFromLocation,
  vendorPath,
} from "./navigation";
import type { VendorRoute } from "./navigation";
import { Sidebar } from "./components/Sidebar";
import { Login } from "../modules/auth/pages/LoginPage";
import {
  PasswordReset,
  ForgotPassword,
} from "../modules/auth/pages/PasswordRecoveryPages";
import { DemoHome } from "../modules/home/pages/DemoHomePage";
import { Requests } from "../modules/demo/pages/DemoPresentationIndexPage";
import { Inbox } from "../modules/demo/pages/DemoInboxPage";
import { Detail } from "../modules/demo/pages/DemoPresentationDetailPage";
import { LiveWorkspace } from "./components/WorkspaceShell";
import { Composer } from "../modules/demo/components/DemoEmailComposer";
import { Clients } from "../modules/clients/pages/ClientsPage";
import { Templates } from "../modules/templates/pages/DemoTemplatesPage";
import { SettingsPage } from "../modules/settings/pages/SettingsPage";
import logo from "../assets/Calpulli_Logo.png";
import { Modal } from "../shared/components/WorkspacePrimitives";
function loadWorkspace(): Workspace {
  try {
    const value = localStorage.getItem("calpulli-demo-v1");
    return value ? workspaceSchema.parse(JSON.parse(value)) : emptyWorkspace;
  } catch {
    return emptyWorkspace;
  }
}
const pageIcons = {
  Home: HomeIcon,
  MNY: SunIcon,
  Presentations: FileText,
  Inbox: InboxIcon,
  Drafts: Mail,
  Clients: Users,
  Templates: LayoutTemplate,
  Vendors: Users,
  Assignments: Sun,
  Outreach: Mail,
  Emails: Mail,
  Settings,
} satisfies Record<Page, typeof HomeIcon>;
type Composition =
  { kind: "new"; inquiryId: string } | { kind: "edit"; draft: Draft };
type ApiAccess =
  | { kind: "checking" }
  | { kind: "allowed"; accessToken: string; userId: string }
  | { kind: "denied"; accessToken: string; message: string };
const apiUserSchema = z.object({ id: z.uuid() });
export function App() {
  if (/^\/vendor-map\/?$/.test(location.pathname)) return <PublicMap />;
  if (location.pathname === "/vendor-spots") return <VendorBookingPage />;
  if (passwordRecovery) return <PasswordReset />;
  if (location.pathname === "/forgot-password") return <ForgotPassword />;
  return (
    <WorkspaceApp
      bookingPreview={/^\/vendor-spots\/preview\/?$/.test(location.pathname)}
    />
  );
}
function WorkspaceApp({ bookingPreview }: { bookingPreview: boolean }) {
  const committedLocation = useRef(
    `${location.pathname}${location.search}${location.hash}`,
  );
  const [session, setSession] = useState<Session | null>(null),
    [loading, setLoading] = useState(Boolean(supabase)),
    [demo, setDemo] = useState(false),
    [page, setPage] = useState<Page>(pageFromLocation),
    [detail, setDetail] = useState<string | null>(detailFromLocation),
    [workspace, setWorkspace] = useState(loadWorkspace),
    [composition, setComposition] = useState<Composition | null>(null),
    [search, setSearch] = useState(false),
    [query, setQuery] = useState(""),
    [mobile, setMobile] = useState(false),
    [sidebarHidden, setSidebarHidden] = useState(false),
    [toast, setToast] = useState(""),
    [notifications, setNotifications] = useState(false);
  const [vendor, setVendor] = useState(
    () => vendorFromLocation() ?? defaultVendorRoute,
  );
  useEffect(() => {
    const remember = () => {
      committedLocation.current = `${location.pathname}${location.search}${location.hash}`;
    };
    remember();
    window.addEventListener(workspaceLocationChanged, remember);
    return () => window.removeEventListener(workspaceLocationChanged, remember);
  }, [page, detail, vendor]);
  const [storageError, setStorageError] = useState(false);
  const [demoInitialStatus, setDemoInitialStatus] = useState<
    Inquiry["status"] | null
  >(null);
  const [exportTarget, setExportTarget] = useState<HTMLDivElement | null>(null);
  const [apiAccess, setApiAccess] = useState<ApiAccess>({ kind: "checking" });
  const [accessAttempt, setAccessAttempt] = useState(0);
  const signedIn = Boolean(session) || demo;
  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();
    const accessToken = session.access_token;
    const userId = session.user.id;
    setApiAccess((previous) =>
      previous.kind === "allowed" && previous.userId === userId
        ? previous
        : { kind: "checking" },
    );
    apiFetch(
      bookingPreview ? "/api/v1/auth/booking-preview" : "/api/v1/auth/me",
      { signal: controller.signal },
    )
      .then(async (response) => {
        const user = apiUserSchema.parse(await response.json());
        if (user.id !== userId) throw new ApiError(403);
        if (!controller.signal.aborted)
          setApiAccess({ kind: "allowed", accessToken, userId });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          setApiAccess({
            kind: "denied",
            accessToken,
            message:
              bookingPreview &&
              error instanceof ApiError &&
              error.status === 403
                ? "This account does not have access to the spot selection preview."
                : error instanceof ApiError
                  ? error.message
                  : "Unable to verify workspace access. Please try again.",
          });
      });
    return () => controller.abort();
  }, [session?.access_token, session?.user.id, accessAttempt, bookingPreview]);
  useEffect(() => {
    if (!supabase) return;
    const { data } = supabase.auth.onAuthStateChange((_event, current) => {
      if (!current) setApiAccess({ kind: "checking" });
      setSession(current);
      setLoading(false);
    });
    supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!error) setSession(data.session);
        setLoading(false);
      })
      .catch(() => setLoading(false));
    return () => data.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    if (!demo) return;
    try {
      localStorage.setItem("calpulli-demo-v1", JSON.stringify(workspace));
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
  }, [workspace, demo]);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setSearch((s) => !s);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);
  useEffect(() => {
    if (loading || bookingPreview) return;
    const handler = (event?: Event) => {
      if (event && !allowWorkspaceNavigation()) {
        history.pushState(null, "", committedLocation.current);
        return;
      }
      const next = pageFromLocation();
      const nextDetail = next === "Presentations" ? detailFromLocation() : null;
      const nextVendor =
        next === "Vendors"
          ? (vendorFromLocation() ?? defaultVendorRoute)
          : null;
      const outreachDestination = canonicalOutreachPath(
        location.pathname === "/login"
          ? (new URLSearchParams(location.search).get("next") ?? "")
          : location.pathname,
      );
      const jobId = new URLSearchParams(location.search).get("job");
      const jobQuery =
        jobId &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          jobId,
        )
          ? `?job=${jobId}`
          : "";
      const path = nextVendor
        ? vendorPath(nextVendor)
        : nextDetail
          ? `/presentations/${nextDetail}`
          : next === "Outreach" && outreachDetailPath.test(outreachDestination)
            ? `${outreachDestination}${jobQuery}`
            : pagePath(next);
      const destination = signedIn
        ? path
        : next === "Home"
          ? "/login"
          : `/login?next=${encodeURIComponent(path)}`;
      if (
        `${location.pathname}${location.search}${location.hash}` !== destination
      )
        history.replaceState(null, "", destination);
      setPage(next);
      setDetail(nextDetail);
      if (nextVendor) setVendor(nextVendor);
    };
    handler();
    window.addEventListener("popstate", handler);
    window.addEventListener("hashchange", handler);
    return () => {
      window.removeEventListener("popstate", handler);
      window.removeEventListener("hashchange", handler);
    };
  }, [loading, signedIn, bookingPreview]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 4500);
    return () => clearTimeout(timer);
  }, [toast]);
  const items = inquiries.map((i) => ({
    ...i,
    status: workspace.statuses[i.id] ?? i.status,
    unread: i.unread && !workspace.read.includes(i.id),
  }));
  const activeItems = items.filter((i) => !workspace.archived.includes(i.id));
  const name = session?.user.email?.split("@")[0] ?? "Alex";
  const email = session?.user.email ?? "alex@example.org";
  function navigate(
    next: Page,
    initialStatus: Inquiry["status"] | null = null,
  ) {
    setDemoInitialStatus(initialStatus);
    if (next === "Vendors") {
      navigateVendor({ year: vendor.year, id: null });
      return;
    }
    if (!allowWorkspaceNavigation()) return;
    setPage(next);
    setDetail(null);
    setMobile(false);
    const path = pagePath(next);
    if (location.pathname !== path) history.pushState(null, "", path);
  }
  function navigateVendor(next: VendorRoute) {
    if (!allowWorkspaceNavigation()) return;
    const path = vendorPath(next);
    setPage("Vendors");
    setDetail(null);
    setVendor(next);
    setMobile(false);
    if (`${location.pathname}${location.search}` !== path) {
      history.pushState(null, "", path);
      window.scrollTo(0, 0);
    }
  }
  function open(id: string) {
    if (!allowWorkspaceNavigation()) return;
    setPage("Presentations");
    setDetail(id);
    const path = `/presentations/${encodeURIComponent(id)}`;
    if (location.pathname !== path) history.pushState(null, "", path);
    setSearch(false);
    setMobile(false);
    if (demo)
      setWorkspace((w) => ({ ...w, read: [...new Set([...w.read, id])] }));
    window.scrollTo(0, 0);
  }
  function compose(inquiryId = detail ?? items[0].id) {
    setComposition({ kind: "new", inquiryId });
  }
  function save(draft: Draft) {
    setWorkspace((w) => ({
      ...w,
      drafts: [...w.drafts.filter((d) => d.id !== draft.id), draft],
    }));
    setToast(
      draft.status === "review"
        ? "Email saved for review. No email was sent."
        : "Draft saved in this browser.",
    );
  }
  async function logout() {
    if (!allowWorkspaceNavigation()) return "You have unsaved vendor changes.";
    if (session && supabase) {
      try {
        const { error } = await supabase.auth.signOut();
        if (error) {
          setToast("Unable to log out. Please try again.");
          return "Unable to log out. Please try again.";
        }
      } catch {
        setToast("Unable to log out. Please try again.");
        return "Unable to log out. Please try again.";
      }
    }
    setDemo(false);
    setApiAccess({ kind: "checking" });
    setSession(null);
    setDetail(null);
    setPage("Home");
    history.replaceState(null, "", "/login");
    return null;
  }
  if (loading)
    return (
      <div className="loading">
        <img className="loading-logo" src={logo} alt="Calpulli" />
        <p>Opening your workspace…</p>
      </div>
    );
  if (bookingPreview && !session) return <Login />;
  if (!session && !demo)
    return (
      <Login
        onDemo={() => {
          if (demoEnabled) setDemo(true);
        }}
      />
    );
  if (session && !demo) {
    if (
      apiAccess.kind === "checking" ||
      (apiAccess.kind === "allowed" &&
        (apiAccess.userId !== session.user.id ||
          (bookingPreview &&
            apiAccess.accessToken !== session.access_token))) ||
      (apiAccess.kind === "denied" &&
        apiAccess.accessToken !== session.access_token)
    )
      return <main className="loading">Checking workspace access…</main>;
    if (apiAccess.kind === "denied")
      return (
        <main className="login-page">
          <section className="login-card">
            <h1>Workspace access</h1>
            <p role="alert">{apiAccess.message}</p>
            <button onClick={() => setAccessAttempt((attempt) => attempt + 1)}>
              Try again
            </button>
            <button onClick={logout}>Log out</button>
          </section>
        </main>
      );
    if (bookingPreview)
      return <VendorBookingPage preview key={session.user.id} />;
  }
  if (session && !demo)
    return (
      <LiveWorkspace
        key={session.user.id}
        session={session}
        page={page}
        detail={detail}
        vendor={vendor}
        navigateVendor={navigateVendor}
        open={open}
        navigate={navigate}
        logout={logout}
      />
    );
  const PageIcon = pageIcons[detail ? "Presentations" : page];
  const selected = items.find((i) => i.id === detail);
  const composing = composition
    ? composition.kind === "edit"
      ? items.find((i) => i.id === composition.draft.inquiryId)
      : items.find((i) => i.id === composition.inquiryId)
    : null;
  return (
    <div className={`app-shell ${sidebarHidden ? "sidebar-hidden" : ""}`}>
      <Sidebar
        page={page}
        navigate={navigate}
        name={name}
        email={email}
        logout={() => {
          void logout();
        }}
        search={() => setSearch(true)}
        unread={activeItems.filter((i) => i.unread).length}
        drafts={workspace.drafts.length}
        open={mobile}
        collapsed={sidebarHidden}
        close={() => {
          if (innerWidth < 760) setMobile(false);
          else setSidebarHidden(!sidebarHidden);
        }}
      />
      <main className="workspace">
        <header className="topbar">
          <div>
            <button
              className="icon-button menu-toggle"
              onClick={() => {
                setSidebarHidden(false);
                setMobile(!mobile);
              }}
              aria-label="Open navigation"
            >
              <Menu size={18} />
            </button>
            {page === "Home" ? (
              <h1 className="sr-only">Home</h1>
            ) : (
              <h1 className="page-title">
                <PageIcon size={17} aria-hidden="true" />
                {selected ? `Presentation #${selected.id}` : page}
              </h1>
            )}
          </div>
          <div>
            <span className="pill">Demo</span>
            <div className="header-export" ref={setExportTarget} />
            {page !== "Home" && (
              <button
                className="icon-button"
                onClick={() => setSearch(true)}
                aria-label="Search workspace"
              >
                <Search size={17} />
              </button>
            )}
            <button
              className="icon-button notification-button"
              aria-label="Notifications"
              onClick={() => setNotifications(!notifications)}
            >
              <Bell size={17} />
              {activeItems.some((i) => i.unread) && <i />}
            </button>
          </div>
        </header>
        {storageError && (
          <p className="error storage-error" role="alert">
            Browser storage is unavailable. Changes will be lost when this page
            closes.
          </p>
        )}
        {selected ? (
          <Detail
            item={selected}
            drafts={workspace.drafts.filter((d) => d.inquiryId === selected.id)}
            notes={workspace.notes[selected.id] ?? []}
            back={() => navigate("Presentations")}
            compose={() => compose(selected.id)}
            edit={(draft) => setComposition({ kind: "edit", draft })}
            note={(text) => {
              setWorkspace((w) => ({
                ...w,
                notes: {
                  ...w.notes,
                  [selected.id]: [...(w.notes[selected.id] ?? []), text],
                },
              }));
              setToast("Internal note saved.");
            }}
            status={(value) => {
              setWorkspace((w) => ({
                ...w,
                statuses: { ...w.statuses, [selected.id]: value },
              }));
              setToast("Sample request status updated.");
            }}
            archive={() => {
              setWorkspace((w) => ({
                ...w,
                archived: [...w.archived, selected.id],
              }));
              navigate("Presentations");
              setToast(
                "Conversation archived. Reset the sample workspace to restore it.",
              );
            }}
          />
        ) : page === "Home" || page === "MNY" ? (
          <DemoHome
            items={activeItems}
            vendorYear={vendor.year}
            navigate={navigate}
            open={open}
            compose={() => compose()}
            newRequests={() => navigate("Presentations", "new")}
          />
        ) : page === "Presentations" ? (
          <Requests
            initialStatus={demoInitialStatus}
            items={items}
            open={open}
            notify={setToast}
            exportTarget={exportTarget}
          />
        ) : page === "Inbox" || page === "Drafts" ? (
          <Inbox
            key={page}
            items={activeItems}
            drafts={workspace.drafts}
            open={open}
            compose={() => compose()}
            edit={(draft) => setComposition({ kind: "edit", draft })}
            mode={page}
          />
        ) : page === "Clients" ? (
          <Clients items={items} open={open} />
        ) : page === "Vendors" || page === "Emails" ? (
          <div className="list-page">
            <p className="muted">
              Sign in with a staff account to view vendor records.
            </p>
          </div>
        ) : mexicaNewYearPages.includes(page) ? null : page === "Templates" ? (
          <Templates
            notify={setToast}
            useTemplate={(subject, body) =>
              setComposition({
                kind: "edit",
                draft: {
                  id: crypto.randomUUID(),
                  inquiryId: items[0].id,
                  to: items[0].email,
                  subject,
                  body: body.replaceAll("[Name]", items[0].name.split(" ")[0]),
                  status: "draft",
                  updated: new Date().toISOString(),
                },
              })
            }
          />
        ) : (
          <SettingsPage
            name={name}
            email={email}
            isDemo={!session}
            configured={Boolean(supabase)}
            notify={setToast}
          />
        )}
      </main>
      {composition && composing && (
        <Composer
          inquiry={composing}
          items={items}
          draft={composition.kind === "edit" ? composition.draft : undefined}
          save={save}
          close={() => setComposition(null)}
        />
      )}{" "}
      {search && (
        <Modal title="Search your workspace" close={() => setSearch(false)}>
          <div className="command-search">
            <Search size={18} />
            <input
              autoFocus
              aria-label="Search workspace records"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Find people, presentations, and pages…"
            />
          </div>
          <div className="command-results">
            {pages
              .filter((p) => p.toLowerCase().includes(query.toLowerCase()))
              .map((p) => (
                <button
                  key={p}
                  onClick={() => {
                    navigate(p);
                    setSearch(false);
                  }}
                >
                  <span>{p}</span>
                  <ArrowUpRight size={14} />
                </button>
              ))}
            {items
              .filter((i) =>
                `${i.name} ${i.organization} ${i.title}`
                  .toLowerCase()
                  .includes(query.toLowerCase()),
              )
              .slice(0, 6)
              .map((i) => (
                <button key={i.id} onClick={() => open(i.id)}>
                  <span>
                    {i.organization}
                    <small>
                      {i.name} · #{i.id}
                    </small>
                  </span>
                  <ArrowUpRight size={14} />
                </button>
              ))}
          </div>
        </Modal>
      )}
      {notifications && (
        <div className="notifications card">
          <div className="section-head">
            <h2>Needs your attention</h2>
            <button
              className="icon-button"
              onClick={() => setNotifications(false)}
              aria-label="Close notifications"
            >
              <X size={16} />
            </button>
          </div>
          {activeItems
            .filter((i) => i.unread)
            .map((i) => (
              <button
                key={i.id}
                onClick={() => {
                  open(i.id);
                  setNotifications(false);
                }}
              >
                <strong>{i.name}</strong>
                <p>{i.organization}</p>
              </button>
            ))}
          {!activeItems.some((i) => i.unread) && (
            <p className="muted">You're all caught up.</p>
          )}
        </div>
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
