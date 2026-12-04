import type { AppData, DomainChange, Project } from "../domain/types";

export type View =
  | "Dashboard"
  | "Projects"
  | "Tasks"
  | "Events"
  | "Notes"
  | "Brainstorm"
  | "Project"
  | "Settings";

/** Entries of the main navigation, in display order. */
export const navigationViews = [
  "Dashboard",
  "Projects",
  "Tasks",
  "Events",
  "Notes",
  "Brainstorm",
  "Settings",
] as View[];

/** Props shared by the task and event panels. */
export interface PanelShared {
  compactSections: boolean;
  /** Task tables show the "Created" column. */
  showCreated: boolean;
  projects: Project[];
  today: string;
  busy: boolean;
  onChange: (change: DomainChange) => Promise<boolean>;
  onProject: (id: string) => void;
  /** Events, tasks and items for origin links, counters and the editor. */
  elementData: Pick<AppData, "projects" | "todos" | "events" | "eventItems">;
}

export interface Detail {
  kind: "task" | "event" | "note" | "project";
  id: string;
  creating: boolean;
  projectId?: string;
  notesOnly: boolean;
  /** Token of a prefill held in memory, e.g. from an Outlook drop. */
  prefill?: string;
}

/** Reads the open task/event/note editor (or the new-project page) from the URL hash. */
export function readDetail(): Detail | null {
  const params = new URLSearchParams(window.location.hash.slice(1));
  const kind = params.get("detail");
  if (kind === "project" && params.get("mode") !== "new") return null;
  return kind === "task" ||
    kind === "event" ||
    kind === "note" ||
    kind === "project"
    ? {
        kind,
        id: params.get("id") || "",
        creating: params.get("mode") === "new",
        projectId: params.get("project") || undefined,
        notesOnly: params.get("note") === "1",
        prefill: params.get("prefill") || undefined,
      }
    : null;
}
