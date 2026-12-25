import { useRef, useState } from "react";
import { Popover } from "@base-ui/react/popover";
import { Link2 } from "lucide-react";
import { ModalHeader } from "../../shared/components/WorkspacePrimitives";

export function selectedLink(range: Range) {
  const node = range.commonAncestorContainer;
  const parent = node instanceof Element ? node : node.parentElement;
  return parent?.closest("a");
}

function webAddress(value: string) {
  const address = value.trim();
  if (!address || /[\s\\{}\p{Cc}\p{Cf}]/u.test(address)) return;
  const url = /^[a-z][\w+.-]*:/i.test(address) ? address : `https://${address}`;
  const authority = url.match(/^https?:\/\/([^/?#]+)/i)?.[1];
  if (!authority || /[@<>"']/.test(authority)) return;
  try {
    const parsed = new URL(url);
    if (
      !parsed.hostname ||
      (!parsed.hostname.includes(".") && !address.includes("://"))
    )
      return;
    return parsed.href;
  } catch {
    return;
  }
}

export function EmailLink({
  disabled,
  selection,
  apply,
}: {
  disabled: boolean;
  selection: () => Range | null;
  apply: (command: string, value: string, range: Range) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [target, setTarget] = useState<Range | null>(null);
  const [address, setAddress] = useState("");
  const [error, setError] = useState("");
  function toggle(open: boolean) {
    setError("");
    const range = open ? selection() : null;
    const link = range && selectedLink(range);
    if (link) range.selectNodeContents(link);
    setTarget(range);
    setAddress(link?.getAttribute("href") ?? "");
  }
  function submit() {
    if (!target) return;
    const remove = !address.trim() && selectedLink(target);
    const href = webAddress(address);
    if (!remove && !href) {
      setError("Enter an HTTP or HTTPS web address.");
      input.current?.focus();
      return;
    }
    apply(remove ? "unlink" : "createLink", href ?? "", target);
    setTarget(null);
  }
  return (
    <Popover.Root open={!!target} onOpenChange={toggle}>
      <Popover.Trigger
        type="button"
        className="icon-button"
        aria-label="Link"
        title={disabled ? "Select text to add a link" : "Link"}
        disabled={disabled}
        onMouseDown={(event) => event.preventDefault()}
      >
        <Link2 size={16} />
      </Popover.Trigger>
      <Popover.Portal
        container={
          target?.commonAncestorContainer.parentElement?.closest("dialog") ??
          undefined
        }
      >
        <Popover.Positioner sideOffset={5} className="email-link-positioner">
          <Popover.Popup
            aria-label="Edit link"
            className="email-link-popup"
            initialFocus={input}
            finalFocus={false}
          >
            <ModalHeader
              title="Edit link"
              closeLabel="Close link editor"
              close={() => toggle(false)}
            />
            <form
              onSubmit={(event) => {
                event.preventDefault();
                event.stopPropagation();
                submit();
              }}
            >
              <input
                ref={input}
                aria-label="Link URL"
                type="text"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                placeholder="https://example.com"
                value={address}
                aria-invalid={!!error}
                onChange={(event) => {
                  setAddress(event.target.value);
                  setError("");
                }}
              />
              <button type="submit" className="button compact primary">
                Apply
              </button>
            </form>
            {error && <p role="alert">{error}</p>}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
