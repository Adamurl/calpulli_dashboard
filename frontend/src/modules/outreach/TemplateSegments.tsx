import { useState } from "react";
import { Dialog } from "@base-ui/react/dialog";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  MoreHorizontal,
  Pencil,
  Plus,
  Users,
  X,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuRadioItemIndicator,
  DropdownMenuTrigger,
} from "../../shared/ui/dropdown-menu";
import { useVendorResource } from "../vendors/hooks/useVendorResource";
import { VendorSegments } from "./VendorSegments";
import { segmentCatalog, segmentPath, invitationQuery } from "./segmentCatalog";

const automatic = new Map([
  ["application_invitation", "apply"],
  ["booth_reminder", "unpaid"],
  ["returning_spot", "paid"],
]);

const storagePrefix = "mny:template-segment:";

function rememberSegment(templateId: string, segmentId: string) {
  if (templateId === "new") return;
  try {
    sessionStorage.setItem(storagePrefix + templateId, segmentId);
  } catch {
    // The current selection still works when browser storage is disabled.
  }
}

export function useTemplateSegments(templateId: string) {
  const invitation = templateId === "application_invitation";
  const defaultId = automatic.get(templateId);
  const [id, setId] = useState(() => {
    if (templateId === "new") return "";
    try {
      return (
        sessionStorage.getItem(storagePrefix + templateId) ?? defaultId ?? ""
      );
    } catch {
      return defaultId ?? "";
    }
  });
  const { state, retry } = useVendorResource(
    invitation ? `${segmentPath}${invitationQuery}` : segmentPath,
    segmentCatalog,
  );
  const options =
    state.kind === "ready"
      ? state.data.segments.filter(
          (item) => !defaultId || !item.automatic || item.id === defaultId,
        )
      : [];
  const selected = options.find((item) => item.id === id);
  function choose(next: string) {
    setId(next);
    rememberSegment(templateId, next);
  }
  const members =
    state.kind === "ready" && selected ? new Set(selected.member_ids) : null;
  const contacts =
    state.kind === "ready" && members
      ? state.data.contacts.filter((item) => members.has(item.id))
      : [];
  return {
    id,
    selected,
    options,
    choose,
    rememberFor: (savedId: string) => rememberSegment(savedId, id),
    contacts,
    invitation,
    defaultId,
    status: state.kind,
    retry,
  };
}

type SegmentPicker = ReturnType<typeof useTemplateSegments>;

export function TemplateSegments({
  picker,
  disabled,
  workflow,
}: {
  picker: SegmentPicker;
  disabled: boolean;
  workflow: boolean;
}) {
  const { selected, options, id, status, defaultId } = picker;
  const [view, setView] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [actions, setActions] = useState<HTMLDivElement | null>(null);
  function finish(selectedId?: string) {
    if (selectedId) picker.choose(selectedId);
    setView(null);
    picker.retry();
  }
  const title =
    view === "new" ? "New segment" : view ? "Edit segment" : "Segments";
  const canChoose = view && options.some((item) => item.id === view);
  return (
    <section className="template-segments" aria-label="Recipient segment">
      <div className="section-head">
        <h2 className="outreach-section-title">Segment</h2>
        <DropdownMenu>
          <DropdownMenuTrigger
            className="icon-button"
            aria-label="Segment actions"
            disabled={disabled}
          >
            <MoreHorizontal size={17} aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" aria-label="Segment actions">
            <DropdownMenuItem
              className="dropdown-menu-item"
              onClick={() => setView("new")}
            >
              New segment <Plus size={14} aria-hidden />
            </DropdownMenuItem>
            <DropdownMenuItem
              className="dropdown-menu-item"
              disabled={!selected}
              onClick={() => setView(id)}
            >
              Edit segment <Pencil size={14} aria-hidden />
            </DropdownMenuItem>
            <DropdownMenuItem
              className="dropdown-menu-item"
              onClick={() => setView("")}
            >
              View segments <Users size={14} aria-hidden />
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger
          className="button segment-picker"
          aria-label="Select recipient segment"
          disabled={disabled || status !== "ready"}
        >
          <Users size={14} aria-hidden />
          <span title={selected?.name}>
            {selected?.name ??
              (status === "loading" ? "Loading segments…" : "Select segment")}
          </span>
          {selected && (
            <span className="segment-count" title="Total members">
              {selected.member_ids.length}
            </span>
          )}
          <ChevronDown size={14} aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          className="dropdown-menu-content segment-picker-menu"
          aria-label="Recipient segments"
        >
          <DropdownMenuRadioGroup
            value={id}
            onValueChange={(next) => {
              if (typeof next === "string") picker.choose(next);
            }}
          >
            {!defaultId && (
              <DropdownMenuRadioItem
                className="dropdown-menu-item"
                value=""
                closeOnClick
              >
                No segment{" "}
                <DropdownMenuRadioItemIndicator>
                  <Check size={14} />
                </DropdownMenuRadioItemIndicator>
              </DropdownMenuRadioItem>
            )}
            {options.map((item) => (
              <DropdownMenuRadioItem
                key={item.id}
                className="dropdown-menu-item"
                value={item.id}
                closeOnClick
              >
                <span>{item.name}</span>
                <span className="segment-count">{item.member_ids.length}</span>
                <DropdownMenuRadioItemIndicator>
                  <Check size={14} />
                </DropdownMenuRadioItemIndicator>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      {status === "error" ? (
        <small>
          Unable to load segments.{" "}
          <button className="text-button" onClick={picker.retry}>
            Try again
          </button>
        </small>
      ) : status === "ready" && id && !selected ? (
        <small role="alert">This segment is unavailable. Choose another.</small>
      ) : defaultId ? (
        <small>
          The count includes all members. Choose Preview email to see who’s
          eligible.
        </small>
      ) : workflow ? (
        <small>
          Review members here. Delivery follows each vendor’s workflow.
        </small>
      ) : (
        <small>Use a segment to select sample vendors for test emails.</small>
      )}
      {view !== null && (
        <Dialog.Root
          open
          onOpenChange={(open) => {
            if (!open && !busy) finish();
          }}
        >
          <Dialog.Portal>
            <Dialog.Backdrop className="segment-backdrop" />
            <Dialog.Popup className="modal segment-dialog">
              <div className="modal-head">
                {view && (
                  <button
                    type="button"
                    className="icon-button"
                    aria-label="Back to segments"
                    disabled={busy}
                    onClick={() => setView("")}
                  >
                    <ArrowLeft size={15} />
                  </button>
                )}
                <Dialog.Title>{title}</Dialog.Title>
                <div className="segment-dialog-actions" ref={setActions} />
                <Dialog.Close
                  className="icon-button"
                  aria-label="Close segments"
                  disabled={busy}
                >
                  <X size={16} />
                </Dialog.Close>
              </div>
              {picker.invitation && (
                <Dialog.Description className="segment-scope">
                  2026 vendors eligible to apply for 2027
                </Dialog.Description>
              )}
              <VendorSegments
                key={view}
                id={view || undefined}
                open={setView}
                invitation={picker.invitation}
                headerTarget={actions}
                onCreated={finish}
                onChoose={canChoose ? finish : undefined}
                onBusyChange={setBusy}
              />
            </Dialog.Popup>
          </Dialog.Portal>
        </Dialog.Root>
      )}
    </section>
  );
}
