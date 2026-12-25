import { useRef, useState } from "react";
import {
  Bold,
  Italic,
  Underline,
  List,
  ListOrdered,
  IndentIncrease,
  IndentDecrease,
} from "lucide-react";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "../../shared/ui/format-toggle-group";
import { EmailLink, selectedLink } from "./EmailLink";
import "./outreach.css";

export function useEmailEditor(
  labelId: string,
  onChange: (input: HTMLDivElement) => void,
  disabled: boolean,
) {
  const editor = useRef<HTMLDivElement>(null);
  const [formats, setFormats] = useState<string[]>([]);
  const savedRange = useRef<Range | null>(null);
  const [canLink, setCanLink] = useState(false);
  const formatTools = [
    { command: "bold", label: "Bold", Icon: Bold },
    { command: "italic", label: "Italic", Icon: Italic },
    { command: "underline", label: "Underline", Icon: Underline },
    { command: "insertUnorderedList", label: "Bulleted list", Icon: List },
    { command: "insertOrderedList", label: "Numbered list", Icon: ListOrdered },
  ];
  function rememberSelection() {
    const selection = window.getSelection();
    if (
      selection?.rangeCount &&
      editor.current?.contains(selection.getRangeAt(0).commonAncestorContainer)
    ) {
      const range = selection.getRangeAt(0).cloneRange();
      savedRange.current = range;
      const text = range.toString().trim();
      setCanLink(
        (!!text || !!selectedLink(range)) &&
          !/\{(selection_link|verification_code)\}/.test(text),
      );
      setFormats(
        [
          "bold",
          "italic",
          "underline",
          "insertUnorderedList",
          "insertOrderedList",
        ].filter((command) => document.queryCommandState(command)),
      );
    }
  }
  function applyCommand(command: string, value?: string, target?: Range) {
    const input = editor.current;
    if (!input || disabled) return;
    const selection = window.getSelection();
    const range =
      target ?? (document.activeElement !== input ? savedRange.current : null);
    if (target && !input.contains(target.commonAncestorContainer)) return;
    input.focus();
    if (range && input.contains(range.commonAncestorContainer)) {
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
    document.execCommand(command, false, value);
    for (const element of input.querySelectorAll("[style], [class]")) {
      element.removeAttribute("style");
      element.removeAttribute("class");
    }
    onChange(input);
    rememberSelection();
  }
  function resetEditor() {
    setFormats([]);
    setCanLink(false);
    savedRange.current = null;
  }
  const formatting = {
    text: (
      <ToggleGroup
        multiple
        value={formats}
        onValueChange={() => {}}
        aria-label="Text formatting"
      >
        {formatTools.slice(0, 3).map(({ command, label, Icon }) => (
          <ToggleGroupItem
            disabled={disabled}
            key={command}
            value={command}
            aria-label={label}
            title={label}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => applyCommand(command)}
          >
            <Icon size={16} />
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    ),
    link: (
      <EmailLink
        disabled={disabled || !canLink}
        selection={() => savedRange.current?.cloneRange() ?? null}
        apply={applyCommand}
      />
    ),
    lists: (
      <div
        className="outreach-list-tools"
        role="group"
        aria-label="Lists and indentation"
      >
        <ToggleGroup
          multiple
          value={formats}
          onValueChange={() => {}}
          aria-label="List formatting"
        >
          {formatTools.slice(3).map(({ command, label, Icon }) => (
            <ToggleGroupItem
              disabled={disabled}
              key={command}
              value={command}
              aria-label={label}
              title={label}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => applyCommand(command)}
            >
              <Icon size={16} />
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <button
          type="button"
          disabled={disabled}
          className="icon-button"
          aria-label="Decrease indent"
          title="Decrease indent"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => applyCommand("outdent")}
        >
          <IndentDecrease size={16} />
        </button>
        <button
          type="button"
          disabled={disabled}
          className="icon-button"
          aria-label="Increase indent"
          title="Increase indent"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => applyCommand("indent")}
        >
          <IndentIncrease size={16} />
        </button>
      </div>
    ),
  };
  const editorContent = (
    <div
      ref={editor}
      className="outreach-rich-editor"
      contentEditable={!disabled}
      suppressContentEditableWarning
      role="textbox"
      aria-multiline="true"
      aria-labelledby={labelId}
      onSelect={rememberSelection}
      onMouseUp={rememberSelection}
      onKeyUp={rememberSelection}
      onInput={(event) => {
        onChange(event.currentTarget);
        rememberSelection();
      }}
      onPaste={(event) => {
        event.preventDefault();
        applyCommand("insertText", event.clipboardData.getData("text/plain"));
      }}
      onDrop={(event) => event.preventDefault()}
    />
  );
  return { editor, resetEditor, applyCommand, formatting, editorContent };
}
