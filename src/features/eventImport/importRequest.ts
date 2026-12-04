/**
 * Asks the app to open the event import, from wherever the JSON arrives
 * (drop zone, paste, button). The app shows the dialog; nothing is saved
 * before the event editor's Save.
 */
const EVENT = "planb:event-import";

export function requestEventImport(text = "") {
  window.dispatchEvent(new CustomEvent<string>(EVENT, { detail: text }));
}

export function onEventImportRequest(listener: (text: string) => void) {
  const handle = (event: Event) =>
    listener((event as CustomEvent<string>).detail ?? "");
  window.addEventListener(EVENT, handle);
  return () => window.removeEventListener(EVENT, handle);
}
