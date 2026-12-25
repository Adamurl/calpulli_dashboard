import { useRef, useState } from "react";
import {
  Bold,
  Italic,
  Underline,
  List,
  ListOrdered,
  IndentIncrease,
  IndentDecrease,
  Paperclip,
  X,
  FileText,
} from "lucide-react";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "../../shared/ui/format-toggle-group";
import {
  Attachment,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentContent,
  AttachmentTitle,
  AttachmentDescription,
  AttachmentActions,
  AttachmentAction,
} from "../../shared/ui/attachment";
import { Modal } from "../../shared/components/WorkspacePrimitives";
import "./outreach.css";

export function useEmailEditor(
  labelId: string,
  onChange: (input: HTMLDivElement) => void,
  disabled: boolean,
) {
  const editor = useRef<HTMLDivElement>(null);
  const [attachmentsOpen, setAttachmentsOpen] = useState(false);
  const [formats, setFormats] = useState<string[]>([]);
  const savedRange = useRef<Range | null>(null);
  const [files, setFiles] = useState<{ id: string; file: File }[]>([]);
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
      selection.anchorNode &&
      editor.current?.contains(selection.anchorNode)
    ) {
      savedRange.current = selection.getRangeAt(0).cloneRange();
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
  function applyCommand(command: string, value?: string) {
    const input = editor.current;
    if (!input) return;
    const selection = window.getSelection();
    const editorHasFocus = document.activeElement === input;
    input.focus();
    if (
      !editorHasFocus &&
      savedRange.current &&
      input.contains(savedRange.current.startContainer)
    ) {
      selection?.removeAllRanges();
      selection?.addRange(savedRange.current);
    }
    document.execCommand(command, false, value);
    for (const element of input.querySelectorAll("[style], [class]")) {
      element.removeAttribute("style");
      element.removeAttribute("class");
    }
    onChange(input);
    rememberSelection();
  }
  function addFiles(incoming: FileList | null) {
    if (!incoming) return;
    const entries = Array.from(incoming, (file) => ({
      id: crypto.randomUUID(),
      file,
    }));
    setFiles((items) => [...items, ...entries]);
  }

  function resetEditor() {
    setFiles([]);
    setFormats([]);
    savedRange.current = null;
  }
  const editorContent = (
    <>
      <div className="outreach-toolbar">
        <ToggleGroup
          multiple
          value={formats}
          onValueChange={() => {}}
          aria-label="Text formatting"
        >
          {formatTools.slice(0, 3).map(({ command, label, Icon }) => (
            <ToggleGroupItem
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
        <span className="outreach-toolbar-separator" aria-hidden="true" />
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
            className="icon-button"
            aria-label="Decrease indent"
            title="Decrease indent"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => applyCommand("outdent")}
          >
            <IndentDecrease size={16} />
          </button>
          <button
            className="icon-button"
            aria-label="Increase indent"
            title="Increase indent"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => applyCommand("indent")}
          >
            <IndentIncrease size={16} />
          </button>
        </div>
        <span className="outreach-toolbar-separator" aria-hidden="true" />
        <button
          className="icon-button"
          aria-label="Add attachments"
          title="Add attachments"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setAttachmentsOpen(true)}
        >
          <Paperclip size={16} />
        </button>
      </div>
      <div
        ref={editor}
        className="outreach-rich-editor"
        contentEditable={!disabled}
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-labelledby={labelId}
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
      {files.length > 0 && (
        <AttachmentGroup
          className="outreach-attachments"
          aria-label="Selected attachments"
        >
          {files.map(({ id, file }) => (
            <Attachment key={id} size="sm">
              <AttachmentMedia>
                <FileText size={18} />
              </AttachmentMedia>
              <AttachmentContent>
                <AttachmentTitle>{file.name}</AttachmentTitle>
                <AttachmentDescription>
                  {Math.ceil(file.size / 1024)} KB · Local only
                </AttachmentDescription>
              </AttachmentContent>
              <AttachmentActions>
                <AttachmentAction
                  aria-label={`Remove ${file.name}`}
                  onClick={() =>
                    setFiles((items) => items.filter((item) => item.id !== id))
                  }
                >
                  <X size={14} />
                </AttachmentAction>
              </AttachmentActions>
            </Attachment>
          ))}
        </AttachmentGroup>
      )}
      {attachmentsOpen && (
        <Modal title="Add attachments" close={() => setAttachmentsOpen(false)}>
          <div className="composer-body">
            <section
              className="outreach-drop-zone"
              aria-label="Attachment drop zone"
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                addFiles(event.dataTransfer.files);
              }}
            >
              <Paperclip size={24} />
              <p>Drop files here or choose files</p>
              <label>
                Attachments
                <input
                  type="file"
                  multiple
                  onChange={(event) => {
                    addFiles(event.target.files);
                    event.target.value = "";
                  }}
                />
              </label>
              <p>Local preview only. Files are never uploaded or delivered.</p>
            </section>
          </div>
          <div className="modal-footer">
            <button
              className="button primary"
              onClick={() => setAttachmentsOpen(false)}
            >
              Done
            </button>
          </div>
        </Modal>
      )}
    </>
  );
  return { editor, resetEditor, applyCommand, editorContent };
}
