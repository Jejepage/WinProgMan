import { ClipboardPaste } from "lucide-react";
import { clipboardEventJson } from "./EventImportDialog";
import { requestEventImport } from "./importRequest";

/**
 * Opens the event import with the clipboard's event JSON, or an empty field
 * to paste into when the clipboard cannot be read.
 */
export function PasteEventButton({ disabled }: { disabled?: boolean }) {
  return (
    <button
      type="button"
      className="button secondary paste-event-button"
      disabled={disabled}
      aria-label="Paste event JSON"
      title="Paste event JSON (from Copilot) – Ctrl+V works too"
      onClick={() => void clipboardEventJson().then(requestEventImport)}
    >
      <ClipboardPaste size={16} aria-hidden="true" />
      <span className="button-label">Paste JSON</span>
    </button>
  );
}
