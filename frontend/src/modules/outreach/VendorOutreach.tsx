import {
  allowWorkspaceNavigation,
  workspaceLocationChanged,
} from "../../app/navigationGuard";
import { useCallback, useEffect, useState } from "react";
import { Search } from "lucide-react";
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
const templateSortOptions = [
  { id: "name", label: "Template name", directions: ["A to Z", "Z to A"] },
] as const;

function templateFromLocation() {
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
  onEditorChange?: (navigation: { back: () => void } | null) => void;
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
  }, [retry]);
  useEffect(() => {
    setDetail(null);
    setDetailError("");
    if (!activeId || activeId === "new") return;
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
  }, [activeId, detailRetry]);
  const navigateToTemplate = useCallback((id: string | null) => {
    window.history.pushState(
      {},
      "",
      id
        ? `/mexica-new-year/outreach/templates/${id}`
        : "/mexica-new-year/outreach",
    );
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
    onEditorChange?.(activeId ? { back: () => openTemplate(null) } : null);
    return () => onEditorChange?.(null);
  }, [activeId, onEditorChange, openTemplate]);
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
    };
    setPendingTemplate(item);
    openTemplate(item.id);
  }
  const [search, setSearch] = useState("");
  const columnSettings = useTableColumns(templateColumns);
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState<TableSort<"name">>({
    field: "name",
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
    .sort((a, b) => (sort.ascending ? 1 : -1) * a.name.localeCompare(b.name));
  async function update(draft: OutreachTemplate) {
    const saved = await saveOutreachTemplate(draft);
    setTemplates((items) => [
      ...items.filter((item) => item.id !== saved.id),
      saved,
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
  return (
    <div className={activeId ? "outreach-page" : "list-page outreach-page"}>
      {activeId ? (
        <>
          {active ? (
            <TemplateEditor
              key={active.id}
              template={active}
              update={update}
              isNew={pendingTemplate?.id === active.id}
              discardNew={() => {
                setPendingTemplate(null);
                navigateToTemplate(null);
              }}
              headerTarget={headerTarget}
              previous={() => {
                const index = templates.findIndex(
                  (item) => item.id === active.id,
                );
                const item = templates[index - 1];
                if (item) openTemplate(item.id);
              }}
              next={() => {
                const index = templates.findIndex(
                  (item) => item.id === active.id,
                );
                const item = templates[index + 1];
                if (item) openTemplate(item.id);
              }}
              hasPrevious={
                templates.findIndex((item) => item.id === active.id) > 0
              }
              hasNext={
                templates.findIndex((item) => item.id === active.id) >= 0 &&
                templates.at(-1)?.id !== active.id
              }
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
            <button className="button primary compact" onClick={newTemplate}>
              New template
            </button>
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
