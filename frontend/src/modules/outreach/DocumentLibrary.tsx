import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  FileText,
  Search,
  Trash2,
  Upload,
  X,
  ArrowUpDown,
  ArrowDown,
  ArrowUp,
} from "lucide-react";

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../shared/table/table";
import { ApiError } from "../../shared/api/apiClient";
import { Modal } from "../../shared/components/WorkspacePrimitives";
import {
  accept,
  byteSize,
  fileSize,
  fileError,
  readAttachment,
  thumbnail,
  type TemplateFile,
} from "./attachmentFiles";
import "./documentLibrary.css";

import {
  type LibraryDocument,
  listDocuments,
  deleteDocument,
  loadDocument,
  saveDocument,
} from "./documentApi";

type Choice =
  | { kind: "draft"; file: TemplateFile }
  | { kind: "upload"; file: File }
  | { kind: "library"; file: LibraryDocument };

// Keep the checkmark while the draft is open without adding storage IDs to mail payloads.
const sourceIds = new WeakMap<TemplateFile, string>();

function sourceId(choice: Choice) {
  if (choice.kind === "library") return choice.file.id;
  if (choice.kind === "draft") return sourceIds.get(choice.file);
}

function choiceSize(choice: Choice) {
  return choice.kind === "draft" ? byteSize(choice.file) : choice.file.size;
}
function checkLimits(count: number, bytes: number) {
  if (count > 8) return "Choose up to 8 attachments.";
  if (bytes > 2_500_000) return "Keep all attachments under 2.5 MB in total.";
}

function stagedUploads(files: File[]): Choice[] {
  return files.map((file) => ({ kind: "upload", file }));
}

function FileIcon({ choice }: { choice: Choice }) {
  const [preview, setPreview] = useState("");
  useEffect(() => {
    if (
      choice.kind !== "upload" ||
      !/^image\/(jpeg|png|gif|webp)$/.test(choice.file.type)
    )
      return;
    const url = URL.createObjectURL(choice.file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [choice]);
  const image = choice.kind === "draft" ? thumbnail(choice.file) : preview;
  return image ? (
    <img src={image} alt="" />
  ) : (
    <FileText size={15} aria-hidden="true" />
  );
}

type SortColumn = "name" | "size" | "created_at";
const columns = {
  name: "Name",
  size: "Size",
  created_at: "Date added",
} as const;
const addedDate = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  year: "numeric",
});

export function DocumentLibrary({
  initial,
  incoming,
  templateNames,
  reservedBytes,
  close,
  done,
  onBusyChange,
}: {
  initial: TemplateFile[];
  incoming: File[];
  templateNames: string[];
  reservedBytes: number;
  close: () => void;
  done: (files: TemplateFile[]) => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const [items, setItems] = useState<LibraryDocument[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ key: SortColumn; ascending: boolean }>({
    key: "created_at",
    ascending: false,
  });
  const [pending, setPending] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const tray = useRef<HTMLDivElement>(null);
  const busy = !!pending;
  const incomingError =
    checkLimits(
      templateNames.length + initial.length + incoming.length,
      reservedBytes +
        initial.reduce((n, file) => n + byteSize(file), 0) +
        incoming.reduce((n, file) => n + file.size, 0),
    ) || incoming.map(fileError).find(Boolean);
  const [error, setError] = useState(incomingError ?? "");
  const [choices, setChoices] = useState<Choice[]>(() => [
    ...initial.map((file) => ({ kind: "draft" as const, file })),
    ...stagedUploads(incomingError ? [] : incoming),
  ]);
  const count = templateNames.length + choices.length;
  const bytes =
    reservedBytes + choices.reduce((n, item) => n + choiceSize(item), 0);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    listDocuments(controller.signal).then(
      (records) => {
        if (!controller.signal.aborted) setItems(records);
      },
      () => {
        if (!controller.signal.aborted) setFailed(true);
      },
    );
    return () => controller.abort();
  }, [retry]);

  function add(next: Choice[]) {
    if (busy || !next.length) return;
    const issue =
      checkLimits(
        count + next.length,
        bytes + next.reduce((n, item) => n + choiceSize(item), 0),
      ) ||
      next
        .map((item) =>
          fileError({ name: item.file.name, size: choiceSize(item) }),
        )
        .find(Boolean);
    setError(issue ?? "");
    if (!issue) {
      setChoices([...choices, ...next]);
      requestAnimationFrame(() => {
        if (tray.current) tray.current.scrollTop = tray.current.scrollHeight;
      });
    }
  }
  function remove(choice: Choice) {
    setChoices(choices.filter((item) => item !== choice));
    setError("");
  }

  async function removeDocument(item: LibraryDocument) {
    if (
      !window.confirm(
        `Delete “${item.name}” from the library for all staff? This takes effect immediately. Saved templates keep their copies.`,
      )
    )
      return;
    setError("");
    setPending("Deleting file…");
    try {
      await deleteDocument(item);
      setItems(
        (current) => current?.filter((entry) => entry.id !== item.id) ?? [],
      );
      setChoices((current) =>
        current.filter(
          (choice) => choice.kind !== "library" || choice.file.id !== item.id,
        ),
      );
    } catch {
      setError("Could not delete this file. Try again.");
    } finally {
      setPending("");
    }
  }

  async function confirm() {
    if (busy) return;
    setError("");
    onBusyChange(true);
    let uploading = false;
    try {
      const files: TemplateFile[] = [];
      for (const choice of choices) {
        let file: TemplateFile;
        if (choice.kind === "draft") file = choice.file;
        else if (choice.kind === "library") {
          setPending(`Attaching ${choice.file.name}…`);
          file = await loadDocument(choice.file);
          sourceIds.set(file, choice.file.id);
        } else {
          setPending(`Reading ${choice.file.name}…`);
          file = await readAttachment(choice.file, (percent) =>
            setPending(`Reading ${choice.file.name} · ${percent}%`),
          );
        }
        if (
          files.some(
            (existing) => existing.content_base64 === file.content_base64,
          )
        ) {
          setError(
            `“${file.name}” is already attached. Remove the duplicate to continue.`,
          );
          return;
        }
        files.push(file);
      }
      const issue = checkLimits(
        count,
        reservedBytes + files.reduce((n, file) => n + byteSize(file), 0),
      );
      if (issue) {
        setError(issue);
        return;
      }
      for (const [index, choice] of choices.entries()) {
        if (choice.kind !== "upload") continue;
        uploading = true;
        setPending(`Uploading ${choice.file.name}…`);
        const file = files[index];
        const saved = await saveDocument(file);
        sourceIds.set(file, saved.id);
        setItems((current) => [saved, ...(current ?? [])]);
        setChoices((current) =>
          current.map((entry) =>
            entry === choice ? { kind: "draft", file } : entry,
          ),
        );
      }
      done(files);
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 422
          ? "Check that the file matches its type and is under 2.5 MB."
          : uploading
            ? "Could not confirm the upload. Check the library before retrying."
            : "Could not attach this file. Remove it or try again.",
      );
    } finally {
      setPending("");
      onBusyChange(false);
    }
  }

  const matches = items
    ?.filter((item) =>
      item.name.toLowerCase().includes(query.trim().toLowerCase()),
    )
    .sort((a, b) => {
      const order =
        sort.key === "size"
          ? a.size - b.size
          : sort.key === "name"
            ? a.name.localeCompare(b.name)
            : Date.parse(a.created_at) - Date.parse(b.created_at);
      return sort.ascending ? order : -order;
    });
  const selectedIds = new Set(choices.map(sourceId));
  const remaining = matches?.filter((item) => !selectedIds.has(item.id)) ?? [];
  const allSelected = !!matches?.length && !remaining.length;
  function toggleAll() {
    if (!matches) return;
    if (!allSelected) {
      add(remaining.map((file) => ({ kind: "library", file })));
      return;
    }
    const visible = new Set(matches.map((item) => item.id));
    setChoices(
      choices.filter((choice) => {
        const id = sourceId(choice);
        return !id || !visible.has(id);
      }),
    );
    setError("");
  }
  return createPortal(
    <Modal title="Select files" wide close={close} busy={busy}>
      <div className="document-library">
        <label className="document-search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            aria-label="Search files"
            placeholder="Search files"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <div className="document-scroll">
          <div
            className="document-drop"
            onDragOver={(event) => {
              event.preventDefault();
              event.stopPropagation();
              event.currentTarget.classList.add("dragging");
            }}
            onDragLeave={(event) =>
              event.currentTarget.classList.remove("dragging")
            }
            onDrop={(event) => {
              event.stopPropagation();
              event.preventDefault();
              event.currentTarget.classList.remove("dragging");
              add(stagedUploads(Array.from(event.dataTransfer.files)));
            }}
          >
            <input
              hidden
              type="file"
              multiple
              accept={accept}
              ref={picker}
              aria-label="Attachments"
              disabled={busy}
              onChange={(event) => {
                add(stagedUploads(Array.from(event.currentTarget.files ?? [])));
                event.currentTarget.value = "";
              }}
            />
            <button
              type="button"
              className="button compact"
              disabled={busy}
              onClick={() => picker.current?.click()}
            >
              <Upload size={14} />
              Upload files
            </button>
            <span>
              Drop files here. Done saves new files to the shared library.
            </span>
          </div>
          {failed ? (
            <div className="document-empty" role="alert">
              The document library is unavailable. Retry to save new files.{" "}
              <button
                type="button"
                className="text-button"
                onClick={() => setRetry((value) => value + 1)}
              >
                Try again
              </button>
            </div>
          ) : !matches ? (
            <p role="status" className="document-empty">
              Loading files…
            </p>
          ) : (
            <div className="workspace-table document-results">
              <Table className="document-table" aria-label="Document library">
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col">
                      <input
                        type="checkbox"
                        aria-label="Select all matching files"
                        checked={allSelected}
                        ref={(input) => {
                          if (input)
                            input.indeterminate =
                              !!matches.length &&
                              !allSelected &&
                              remaining.length < matches.length;
                        }}
                        disabled={busy || !matches.length}
                        onChange={toggleAll}
                      />
                    </TableHead>
                    {(Object.keys(columns) as SortColumn[]).map((key) => (
                      <TableHead
                        key={key}
                        scope="col"
                        aria-sort={
                          sort.key === key
                            ? sort.ascending
                              ? "ascending"
                              : "descending"
                            : "none"
                        }
                      >
                        <button
                          className="table-sort"
                          type="button"
                          onClick={() =>
                            setSort({
                              key,
                              ascending:
                                sort.key === key
                                  ? !sort.ascending
                                  : key !== "created_at",
                            })
                          }
                        >
                          {columns[key]}
                          {sort.key !== key ? (
                            <ArrowUpDown size={13} aria-hidden="true" />
                          ) : sort.ascending ? (
                            <ArrowUp size={13} />
                          ) : (
                            <ArrowDown size={13} />
                          )}
                        </button>
                      </TableHead>
                    ))}
                    <TableHead scope="col">
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {matches.map((item) => {
                    const selected = choices.find(
                      (entry) => sourceId(entry) === item.id,
                    );
                    function toggle() {
                      if (selected) remove(selected);
                      else add([{ kind: "library", file: item }]);
                    }
                    return (
                      <TableRow
                        key={item.id}
                        data-state={selected ? "selected" : undefined}
                        onClick={() => {
                          if (!busy) toggle();
                        }}
                      >
                        <TableCell>
                          <input
                            type="checkbox"
                            aria-label={`Select ${item.name}`}
                            onClick={(event) => event.stopPropagation()}
                            checked={!!selected}
                            disabled={busy}
                            onChange={toggle}
                          />
                        </TableCell>
                        <TableCell>
                          <div className="document-name">
                            <span className="document-icon">
                              <FileText size={16} aria-hidden="true" />
                            </span>
                            <span title={item.name}>{item.name}</span>
                          </div>
                        </TableCell>
                        <TableCell>{fileSize(item.size)}</TableCell>
                        <TableCell>
                          <time dateTime={item.created_at}>
                            {addedDate.format(new Date(item.created_at))}
                          </time>
                        </TableCell>
                        <TableCell>
                          <button
                            type="button"
                            className="icon-button"
                            disabled={busy}
                            aria-label={`Delete ${item.name}`}
                            onClick={(event) => {
                              event.stopPropagation();
                              void removeDocument(item);
                            }}
                          >
                            <Trash2 size={14} />
                          </button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                  {!matches.length && (
                    <TableRow>
                      <TableCell className="table-empty" colSpan={5}>
                        {items?.length
                          ? "No matching files."
                          : "No saved documents yet."}
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
        <div className="document-bottom">
          {count > 0 && (
            <div
              ref={tray}
              className="document-selection"
              role="group"
              aria-label="Selected files"
            >
              {templateNames.map((name, index) => (
                <div className="document-chip" key={`template-${index}`}>
                  <FileText size={15} />
                  <span title={name}>{name}</span>
                  <small>From template</small>
                </div>
              ))}
              {choices.map((choice, index) => (
                <div
                  className="document-chip"
                  key={`${index}-${choice.file.name}`}
                >
                  <FileIcon choice={choice} />
                  <span title={choice.file.name}>{choice.file.name}</span>
                  <button
                    className="icon-button"
                    type="button"
                    aria-label={`Remove ${choice.file.name}`}
                    disabled={busy}
                    onClick={() => remove(choice)}
                  >
                    <X size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}
          {error && <p role="alert">{error}</p>}
          <div className="document-actions">
            <span role="status">
              {pending || `${count} of 8 files · ${fileSize(bytes)} of 2.5 MB`}
            </span>
            <button
              className="button compact"
              type="button"
              disabled={busy}
              onClick={close}
            >
              Cancel
            </button>
            <button
              className="button compact primary"
              type="button"
              disabled={busy}
              onClick={() => void confirm()}
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </Modal>,
    document.body,
  );
}
