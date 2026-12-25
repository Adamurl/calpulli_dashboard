import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../shared/ui/collapsible";
import {
  Home,
  Inbox,
  FileText,
  Sun,
  Settings,
  Search,
  PanelLeft,
  ChevronDown,
  LogOut,
  CircleHelp,
  ArrowUpRight,
  X,
} from "lucide-react";
import { useState } from "react";
import { mexicaNewYearPages, presentationChildren } from "../navigation";
import type { Page } from "../types";
import logo from "../../assets/CT_logo.png";
import { Avatar } from "../../shared/components/WorkspacePrimitives";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../shared/ui/dropdown-menu";

const pageLabels: Partial<Record<Page, string>> = {
  MNY: "Mexica New Year",
  Vendors: "Applications",
  Assignments: "Spot Assignments",
  Outreach: "Vendor Outreach",
};
function pageLabel(page: Page) {
  return pageLabels[page] ?? page;
}

function SidebarModuleMenu({
  label,
  active,
  children,
  navigate,
}: {
  label: "Presentations" | "Mexica New Year";
  active: boolean;
  children: Page[];
  navigate: (page: Page) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        openOnHover
        delay={100}
        className={`nav-item sidebar-module-icon ${active ? "active" : ""}`}
        aria-label={label}
      >
        {label === "Presentations" ? <FileText size={16} /> : <Sun size={16} />}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="right"
        sideOffset={17}
        align="start"
        className="dropdown-menu-content sidebar-module-menu"
        aria-label={`${label} pages`}
      >
        {children.map((child) => (
          <DropdownMenuItem
            key={child}
            className="dropdown-menu-item"
            onClick={() => navigate(child)}
          >
            {pageLabel(child)}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
export function Sidebar({
  page,
  navigate,
  name,
  email,
  logout,
  search,
  unread,
  drafts,
  open,
  close,
  collapsed,
}: {
  page: Page;
  navigate: (p: Page) => void;
  name: string;
  email: string;
  logout: () => void;
  search: () => void;
  unread: number;
  drafts: number;
  open: boolean;
  close: () => void;
  collapsed: boolean;
}) {
  const mnyActive = page === "MNY" || mexicaNewYearPages.includes(page);
  const mnyOpen = mnyActive && (!collapsed || open);
  const [account, setAccount] = useState(false);
  const childActive = presentationChildren.includes(page);
  const presentationActive = page === "Presentations" || childActive;
  const presentationOpen = presentationActive && (!collapsed || open);
  return (
    <>
      <button
        className={`mobile-overlay ${open ? "visible" : ""}`}
        aria-label="Close navigation"
        onClick={close}
      />
      <aside className={`sidebar ${open ? "open" : ""}`}>
        <div className="sidebar-brand">
          {collapsed && !open ? (
            <button
              className="sidebar-logo-toggle"
              onClick={close}
              aria-label="Expand sidebar"
              title="Expand sidebar"
              aria-expanded={false}
            >
              <img className="sidebar-logo" src={logo} alt="Calpulli" />
              <PanelLeft size={17} aria-hidden="true" />
            </button>
          ) : (
            <img className="sidebar-logo" src={logo} alt="Calpulli" />
          )}
          <b>calpulli</b>
          {(!collapsed || open) && (
            <button
              className="icon-button sidebar-toggle"
              onClick={close}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-expanded={!collapsed}
            >
              <PanelLeft size={17} />
            </button>
          )}
          <button
            className="icon-button mobile-close"
            onClick={close}
            aria-label="Close menu"
          >
            <X size={18} />
          </button>
        </div>
        <button
          className="sidebar-search"
          onClick={search}
          aria-label="Search navigation"
          title="Search"
        >
          <Search size={14} />
          <span>Search</span>
          <kbd>⌘ K</kbd>
        </button>
        <nav aria-label="Main navigation">
          <button
            className={`nav-item ${page === "Home" ? "active" : ""}`}
            aria-label="Home"
            title="Home"
            aria-current={page === "Home" ? "page" : undefined}
            onClick={() => navigate("Home")}
          >
            <Home size={16} />
            <span>Home</span>
          </button>
          {collapsed && !open ? (
            <SidebarModuleMenu
              label="Presentations"
              active={presentationActive}
              children={["Presentations", ...presentationChildren]}
              navigate={navigate}
            />
          ) : (
            <Collapsible
              className="presentation-module"
              open={presentationOpen}
            >
              <div className="module-nav-row">
                <button
                  className={`nav-item ${presentationActive ? "active" : ""}`}
                  aria-label="Presentations"
                  title="Presentations"
                  aria-current={page === "Presentations" ? "page" : undefined}
                  aria-expanded={presentationOpen}
                  aria-controls="presentation-tools"
                  onClick={() => {
                    if (collapsed) close();
                    navigate("Presentations");
                  }}
                >
                  <FileText size={16} />
                  <span>Presentations</span>
                </button>
              </div>
              <CollapsibleContent
                keepMounted
                className="presentation-children"
                id="presentation-tools"
                role="group"
                aria-label="Presentation tools"
              >
                {presentationChildren.map((child) => (
                  <button
                    key={child}
                    className={`nav-item nav-child ${page === child ? "active" : ""}`}
                    aria-label={child}
                    title={`Presentation ${child.toLowerCase()}`}
                    aria-current={page === child ? "page" : undefined}
                    onClick={() => navigate(child)}
                  >
                    <span>{child}</span>
                    {child === "Drafts" && drafts > 0 && <b>{drafts}</b>}
                  </button>
                ))}
              </CollapsibleContent>
            </Collapsible>
          )}
          {collapsed && !open ? (
            <SidebarModuleMenu
              label="Mexica New Year"
              active={mnyActive}
              children={["MNY", ...mexicaNewYearPages]}
              navigate={navigate}
            />
          ) : (
            <Collapsible className="mny-module" open={mnyOpen}>
              <div className="module-nav-row">
                <button
                  className={`nav-item ${mnyActive ? "active" : ""}`}
                  aria-label="Mexica New Year"
                  title="Mexica New Year"
                  aria-expanded={mnyOpen}
                  aria-controls="mny-tools"
                  onClick={() => {
                    if (collapsed) close();
                    navigate("MNY");
                  }}
                >
                  <Sun size={16} />
                  <span>Mexica New Year</span>
                </button>
              </div>
              <CollapsibleContent
                keepMounted
                className="mny-children"
                id="mny-tools"
                role="group"
                aria-label="Mexica New Year tools"
              >
                {mexicaNewYearPages.map((child) => (
                  <button
                    key={child}
                    className={`nav-item nav-child ${page === child ? "active" : ""}`}
                    aria-label={
                      child === "Vendors"
                        ? "Vendor Applications"
                        : pageLabel(child)
                    }
                    aria-current={page === child ? "page" : undefined}
                    onClick={() => navigate(child)}
                  >
                    <span>{pageLabel(child)}</span>
                  </button>
                ))}
              </CollapsibleContent>
            </Collapsible>
          )}
          <button
            className={`nav-item ${page === "Inbox" ? "active" : ""}`}
            aria-label="Inbox"
            title="Inbox"
            aria-current={page === "Inbox" ? "page" : undefined}
            onClick={() => navigate("Inbox")}
          >
            <Inbox size={16} />
            <span>Inbox</span>
            {unread > 0 && <b>{unread}</b>}
          </button>
        </nav>
        <div className="sidebar-bottom">
          <button
            className={`nav-item ${page === "Settings" ? "active" : ""}`}
            onClick={() => navigate("Settings")}
            aria-current={page === "Settings" ? "page" : undefined}
            aria-label="Settings"
            title="Settings"
          >
            <Settings size={16} />
            <span>Settings</span>
          </button>
          <a
            className="nav-item"
            aria-label="Visit Calpulli"
            title="Visit Calpulli"
            href="https://www.calpullitonalehqueh.org"
            target="_blank"
            rel="noreferrer"
          >
            <CircleHelp size={16} />
            <span>Visit Calpulli</span>
            <ArrowUpRight size={13} />
          </a>
          {collapsed && !open ? (
            <DropdownMenu>
              <DropdownMenuTrigger
                openOnHover
                delay={100}
                className="account-button"
                aria-label={`${name} Calpulli Tonalehqueh`}
              >
                <Avatar name={name} small />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                side="right"
                sideOffset={17}
                align="end"
                aria-label="Account"
                className="dropdown-menu-content sidebar-module-menu"
              >
                <DropdownMenuItem
                  className="dropdown-menu-item"
                  onClick={() => navigate("Settings")}
                >
                  Account & workspace <Settings size={14} />
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="dropdown-menu-item"
                  onClick={logout}
                >
                  Log out <LogOut size={14} />
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <Collapsible open={account} onOpenChange={setAccount}>
              <CollapsibleContent className="account-menu">
                <strong>{name}</strong>
                <small>{email}</small>
                <button
                  onClick={() => {
                    setAccount(false);
                    navigate("Settings");
                  }}
                >
                  <Settings size={14} /> Account & workspace
                </button>
                <button onClick={logout}>
                  <LogOut size={14} /> Log out
                </button>
              </CollapsibleContent>
              <CollapsibleTrigger
                className="account-button"
                aria-label={`${name} Calpulli Tonalehqueh`}
                title="Account"
              >
                <Avatar name={name} small />
                <span>
                  <b>{name}</b>
                  <small>Calpulli Tonalehqueh</small>
                </span>
                <ChevronDown size={13} />
              </CollapsibleTrigger>
            </Collapsible>
          )}
        </div>
      </aside>
    </>
  );
}
