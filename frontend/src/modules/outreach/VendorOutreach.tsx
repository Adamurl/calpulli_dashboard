import {
  allowWorkspaceNavigation,
  workspaceLocationChanged,
} from "../../app/navigationGuard";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Search, Plus, Users } from "lucide-react";
import { canonicalOutreachPath, pagePaths } from "../../app/navigation";
import {
  RecentSends,
  SendHistory,
  SendDetails,
  initialHistoryView,
} from "./SendHistory";
import { VendorSegments } from "./VendorSegments";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../shared/table/table";
import { useTableColumns } from "../../shared/hooks/useTableColumns";
import { TableColumnsMenu } from "../../shared/table/TableColumnsMenu";
import type { TableSort } from "../../shared/table/TableColumnsMenu";
import { TableStatusFilter } from "../../shared/table/TableStatusFilter";
import type { OutreachTemplate } from "./templates";
import {
  fetchTemplate,
  fetchTemplates,
  letterAudiences,
  saveOutreachTemplate,
} from "./outreachApi";
import { errorMessage } from "../presentations/api/presentationApi";
import { TemplateEditor } from "./TemplateEditor";
import {
  OutreachEditorSkeleton,
  OutreachRowsSkeleton,
} from "./OutreachSkeleton";
import "./outreach.css";
const templateColumns = [
  { id: "name", label: "Template name" },
  { id: "audience", label: "Intended audience" },
  { id: "edited", label: "Last edited" },
  { id: "status", label: "Status" },
] as const;
const letterPriority = new Map(
  [...letterAudiences.keys()].map((id, index) => [id, index]),
);
const templateSortOptions = [
  {
    id: "priority",
    label: "Outreach priority",
    directions: ["Highest first", "Lowest first"],
  },
  { id: "name", label: "Template name", directions: ["A to Z", "Z to A"] },
] as const;

const outreachPath = pagePaths.Outreach;
const historyRoute = "bulk-send-history";
export type OutreachNavigation = {
  back: () => void;
  section: "template" | "segments" | "history" | "batch";
};

function isSegmentRoute(id: string | null) {
  return id === "segments" || !!id?.startsWith("segments/");
}

function isSendRoute(id: string | null) {
  return id === historyRoute || !!id?.startsWith(historyRoute + "/");
}

function templateFromLocation() {
  const path = canonicalOutreachPath(window.location.pathname);
  const route = path.slice(outreachPath.length + 1);
  if (isSegmentRoute(route) || isSendRoute(route)) return route;
  return (
    /^\/mexica-new-year\/outreach\/templates\/([^/]+)$/.exec(
      window.location.pathname,
    )?.[1] ?? null
  );
}

export function VendorOutreach({
  onEditorChange,
  headerTarget,
}: {
  headerTarget?: HTMLElement | null;
  onEditorChange?: (navigation: OutreachNavigation | null) => void;
}) {
  const [templates, setTemplates] = useState<OutreachTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [retry, setRetry] = useState(0);
  const [detailError, setDetailError] = useState("");
  const [detailRetry, setDetailRetry] = useState(0);
  const [detail, setDetail] = useState<OutreachTemplate | null>(null);
  const [pendingTemplate, setPendingTemplate] =
    useState<OutreachTemplate | null>(null);
  const [activeId, setActiveId] = useState<string | null>(templateFromLocation);
  const showingSegments = isSegmentRoute(activeId);
  const showingHistory = isSendRoute(activeId);
  const skipTemplates = showingSegments || showingHistory;
  const [historyView, setHistoryView] = useState(initialHistoryView);
  const [selectedTemplates, setSelectedTemplates] = useState<Set<string>>(
    new Set(),
  );
  useEffect(() => {
    const sync = () =>
      queueMicrotask(() => setActiveId(templateFromLocation()));
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  useEffect(() => {
    if (skipTemplates) return;
    const controller = new AbortController();
    setLoading(true);
    setLoadError("");
    fetchTemplates(controller.signal).then(
      (items) => {
        if (!controller.signal.aborted) {
          setTemplates(items);
          setLoading(false);
        }
      },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          setLoadError(errorMessage(error));
          setLoading(false);
        }
      },
    );
    return () => controller.abort();
  }, [retry, skipTemplates]);
  useEffect(() => {
    setDetail((current) => (current?.id === activeId ? current : null));
    setDetailError("");
    if (!activeId || activeId === "new" || skipTemplates) return;
    const controller = new AbortController();
    fetchTemplate(activeId, controller.signal).then(
      (item) => {
        if (!controller.signal.aborted) setDetail(item);
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setDetailError(errorMessage(error));
      },
    );
    return () => controller.abort();
  }, [activeId, detailRetry, skipTemplates]);
  const navigateToTemplate = useCallback((id: string | null) => {
    const path =
      isSegmentRoute(id) || isSendRoute(id)
        ? `${outreachPath}/${id}`
        : id
          ? `${outreachPath}/templates/${id}`
          : outreachPath;
    if (
      window.location.pathname === `${outreachPath}/segments/new` &&
      id?.startsWith("segments/")
    ) {
      window.history.replaceState({}, "", path);
    } else {
      window.history.pushState({}, "", path);
    }
    setActiveId(id);
    window.dispatchEvent(new Event(workspaceLocationChanged));
  }, []);
  const openTemplate = useCallback(
    (id: string | null) => {
      if (allowWorkspaceNavigation()) navigateToTemplate(id);
    },
    [navigateToTemplate],
  );
  useEffect(() => {
    onEditorChange?.(
      activeId
        ? {
            section: showingSegments
              ? "segments"
              : activeId === historyRoute
                ? "history"
                : showingHistory
                  ? "batch"
                  : "template",
            back: () =>
              openTemplate(
                activeId.startsWith("segments/")
                  ? "segments"
                  : activeId.startsWith(historyRoute + "/")
                    ? historyRoute
                    : null,
              ),
          }
        : null,
    );
    return () => onEditorChange?.(null);
  }, [activeId, onEditorChange, openTemplate, showingSegments, showingHistory]);
  function newTemplate() {
    const item: OutreachTemplate = {
      id: "new",
      revision: 0,
      name: "Untitled template",
      audience: "Eligible past vendors",
      edited: "Not saved yet",
      subject: "",
      body: "",
      fields: [],
      signature: null,
      attachments: [],
    };
    setPendingTemplate(item);
    openTemplate(item.id);
  }
  const [search, setSearch] = useState("");
  const columnSettings = useTableColumns(templateColumns);
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState<TableSort<"priority" | "name">>({
    field: "priority",
    ascending: true,
  });
  const active =
    pendingTemplate?.id === activeId
      ? pendingTemplate
      : detail?.id === activeId
        ? detail
        : null;
  const matches = templates
    .filter((item) =>
      `${item.name} ${item.audience}`
        .toLowerCase()
        .includes(search.toLowerCase()),
    )
    .sort((a, b) => {
      const direction = sort.ascending ? 1 : -1;
      if (sort.field === "priority") {
        const first = letterPriority.get(a.id) ?? letterPriority.size;
        const second = letterPriority.get(b.id) ?? letterPriority.size;
        return direction * (first - second) || a.name.localeCompare(b.name);
      }
      return direction * a.name.localeCompare(b.name);
    });
  const index = matches.findIndex((item) => item.id === activeId);
  async function update(draft: OutreachTemplate) {
    const saved = await saveOutreachTemplate(draft);
    setTemplates((items) => [
      ...items.filter((item) => item.id !== saved.id),
      { ...saved, attachments: [] },
    ]);
    setDetail(saved);
    setPendingTemplate(null);
    if (activeId !== saved.id) {
      window.history.replaceState(
        {},
        "",
        `/mexica-new-year/outreach/templates/${saved.id}`,
      );
      setActiveId(saved.id);
      window.dispatchEvent(new Event(workspaceLocationChanged));
    }
    return saved;
  }
  if (showingHistory) {
    const jobId = activeId?.split("/")[1];
    return jobId ? (
      <SendDetails key={jobId} id={jobId} />
    ) : (
      <SendHistory
        view={historyView}
        setView={setHistoryView}
        open={(id) => openTemplate(historyRoute + "/" + id)}
      />
    );
  }
  if (showingSegments)
    return (
      <VendorSegments
        key={activeId}
        id={activeId?.split("/")[1]}
        headerTarget={headerTarget}
        open={(id) => openTemplate("segments/" + id)}
      />
    );
  return (
    <div className={activeId ? "outreach-page" : "list-page outreach-page"}>
      {!activeId && (
        <RecentSends
          open={() => {
            setHistoryView(initialHistoryView);
            openTemplate(historyRoute);
          }}
        />
      )}
      {!activeId &&
        headerTarget &&
        createPortal(
          <div className="detail-actions">
            <button className="button" onClick={() => openTemplate("segments")}>
              <Users size={14} aria-hidden="true" /> Segments
            </button>
            <button
              className="button outreach-new-template"
              onClick={newTemplate}
            >
              <Plus size={14} aria-hidden="true" /> New template
            </button>
          </div>,
          headerTarget,
        )}
      {activeId ? (
        <>
          {active ? (
            <TemplateEditor
              key={active.id}
              template={active}
              openBatch={(id) => openTemplate(historyRoute + "/" + id)}
              update={update}
              isNew={pendingTemplate?.id === active.id}
              discardNew={() => {
                setPendingTemplate(null);
                navigateToTemplate(null);
              }}
              headerTarget={headerTarget}
              previous={() => openTemplate(matches[index - 1].id)}
              next={() => openTemplate(matches[index + 1].id)}
              hasPrevious={index > 0}
              hasNext={index >= 0 && index < matches.length - 1}
            />
          ) : !detailError && activeId !== "new" ? (
            <OutreachEditorSkeleton />
          ) : (
            <div>
              <p role={detailError ? "alert" : "status"}>
                {detailError ||
                  (activeId === "new"
                    ? "This unsaved draft is no longer available. Return to templates to start again."
                    : "Loading template…")}
              </p>
              {detailError && (
                <button
                  className="button"
                  onClick={() => setDetailRetry((value) => value + 1)}
                >
                  Try again
                </button>
              )}
              <button className="button" onClick={() => openTemplate(null)}>
                Return to templates
              </button>
            </div>
          )}
        </>
      ) : (
        <section
          className="card table-card workspace-table outreach-templates"
          aria-label="Message templates"
          aria-busy={loading}
        >
          <div className="table-tools table-filter-bar">
            <TableStatusFilter
              label="Filter templates by status"
              value={status}
              options={[
                { label: "All", value: "" },
                { label: "Saved", value: "saved" },
              ]}
              onChange={setStatus}
            />
            <label className="search-field">
              <Search size={15} aria-hidden="true" />
              <input
                type="search"
                aria-label="Search templates"
                placeholder="Search and filter templates"
                maxLength={200}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>

            <TableColumnsMenu
              columns={columnSettings}
              options={templateSortOptions}
              sort={sort}
              onSort={setSort}
            />
          </div>
          {loading && (
            <span className="sr-only" role="status">
              Loading templates…
            </span>
          )}
          {loadError && (
            <p role="alert">
              {loadError}{" "}
              <button
                className="button"
                onClick={() => setRetry((value) => value + 1)}
              >
                Try again
              </button>
            </p>
          )}
          <Table aria-label="Outreach templates">
            <TableHeader>
              <TableRow>
                <TableHead scope="col">
                  <input
                    type="checkbox"
                    aria-label="Select all templates"
                    checked={
                      matches.length > 0 &&
                      matches.every((item) => selectedTemplates.has(item.id))
                    }
                    ref={(element) => {
                      if (element)
                        element.indeterminate =
                          matches.some((item) =>
                            selectedTemplates.has(item.id),
                          ) &&
                          !matches.every((item) =>
                            selectedTemplates.has(item.id),
                          );
                    }}
                    disabled={loading || !!loadError || !matches.length}
                    onChange={(event) => {
                      const checked = event.target.checked;
                      setSelectedTemplates((current) => {
                        const next = new Set(current);
                        for (const item of matches) {
                          if (checked) next.add(item.id);
                          else next.delete(item.id);
                        }
                        return next;
                      });
                    }}
                  />
                </TableHead>
                {columnSettings.visible.map((column) => (
                  <TableHead key={column.id} scope="col">
                    {column.label}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <OutreachRowsSkeleton columns={columnSettings.visible.length} />
              ) : (
                !loadError &&
                matches.map((item) => (
                  <TableRow
                    key={item.id}
                    className="request-row"
                    onClick={(event) => {
                      if (
                        event.target instanceof Element &&
                        event.target.closest("button, input")
                      )
                        return;
                      openTemplate(item.id);
                    }}
                  >
                    <TableCell>
                      <input
                        type="checkbox"
                        aria-label={`Select ${item.name || "Untitled template"}`}
                        checked={selectedTemplates.has(item.id)}
                        onChange={(event) => {
                          const checked = event.target.checked;
                          setSelectedTemplates((current) => {
                            const next = new Set(current);
                            if (checked) next.add(item.id);
                            else next.delete(item.id);
                            return next;
                          });
                        }}
                      />
                    </TableCell>
                    {columnSettings.visible.map((column) => (
                      <TableCell key={column.id}>
                        {column.id === "name" ? (
                          <button
                            className="table-link normal"
                            onClick={() => openTemplate(item.id)}
                          >
                            {item.name || "Untitled template"}
                          </button>
                        ) : column.id === "status" ? (
                          "Saved"
                        ) : (
                          item[column.id]
                        )}
                      </TableCell>
                    ))}
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
          {!loading && !loadError && !matches.length && (
            <p>No matching templates.</p>
          )}
        </section>
      )}
    </div>
  );
}
