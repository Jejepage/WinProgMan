import type { Category, ProjectStatus } from "../domain/types";

export const projectStatusLabels: Record<ProjectStatus, string> = {
  Geplant: "Planned",
  Aktiv: "In progress",
  Pausiert: "Paused",
  Abgeschlossen: "Completed",
};

export const eventCategoryLabels: Record<Category, string> = {
  Meeting: "Meeting",
  Telefonat: "Phone call",
  Milestone: "Milestone",
  Beschluss: "Decision",
  Mail: "Mail",
  Notiz: "Note",
};

export const projectNumberLabel = (number: number): string =>
  `P-${String(number).padStart(3, "0")}`;

export const statusLabel = (status: ProjectStatus): string =>
  projectStatusLabels[status];
export const categoryLabel = (category: Category): string =>
  eventCategoryLabels[category];

const errorTranslations: Record<string, string> = {
  "Objekt erwartet.": "Expected an object.",
  "Unbekanntes Feld.": "Unknown field.",
  "Gültiger Text erwartet.": "Expected valid text.",
  "UTC-Zeitstempel erwartet.": "Expected a UTC timestamp.",
  "Ungültiger Zeitstempel.": "Invalid timestamp.",
  "Gültiges Datum YYYY-MM-DD erwartet.": "Expected a valid YYYY-MM-DD date.",
  "Nur Sicherungsformat 1 bis 7 wird unterstützt.":
    "Only backup formats 1 to 7 are supported.",
  "Nichtnegative ganze Projektnummer erwartet.":
    "Expected a non-negative whole project number.",
  "Diese Projektnummer ist bereits vergeben.":
    "Project number is already in use.",
  "Nichtnegative ganze Revision erwartet.":
    "Expected a non-negative whole revision.",
  "Liste erwartet.": "Expected an array.",
  "Doppelte ID.": "Duplicate ID.",
  "Liegt vor dem Erstellungszeitpunkt.": "Precedes creation time.",
  "Doppelter Kategoriename.": "Duplicate topic name.",
  "Unbekannter Projektstatus.": "Unknown project status.",
  "Kategorie existiert nicht.": "Topic does not exist.",
  "Projekt existiert nicht.": "Project does not exist.",
  "Nicht unterstütztes Linkprotokoll.": "Unsupported link protocol.",
  "Ungültige URL.": "Invalid URL.",
  "Wahrheitswert erwartet.": "Expected a boolean.",
  "Unbekannte Ereigniskategorie.": "Unknown event category.",
  "Uhrzeit HH:mm erwartet.": "Expected HH:mm time.",
  "Unbekanntes Notizformat.": "Unknown note format.",
  "Mindestens ein Projekt erwartet.": "Expected at least one project.",
  "Projekt doppelt aufgeführt.": "Project listed twice.",
  "Unbekannte Quelle.": "Unknown source.",
  "Ereignis existiert nicht.": "Event does not exist.",
  "Projekt gehört nicht zum Ereignis.": "Project is not part of the event.",
  "Unbekannte Elementart.": "Unknown element kind.",
  "Zahl erwartet.": "Expected a number.",
  "Name ohne führende oder folgende Leerzeichen erwartet.":
    "Expected a name without leading or trailing spaces.",
  Sicherung: "Backup",
  "Lokaler Speicher konnte nicht geöffnet werden.":
    "Unable to open local storage.",
  "Lokaler Speicher ist durch ein anderes Fenster blockiert.":
    "Local storage is blocked by another window.",
  "Lesen des lokalen Speichers wurde abgebrochen.":
    "Reading local storage was cancelled.",
  "Änderung wurde nicht gespeichert.": "The change was not saved.",
};
export function errorLabel(error: unknown): string {
  let message = error instanceof Error ? error.message : String(error);
  for (const [source, target] of Object.entries(errorTranslations))
    message = message.replaceAll(source, target);
  return message;
}
