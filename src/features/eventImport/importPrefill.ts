import { importedNote, type ImportedEvent } from "../../domain/eventImport";
import type { DraftElement } from "../../domain/eventElements";
import {
  AUTO_PROJECT_NUMBER,
  metadata,
  type Project,
} from "../../domain/types";
import type { EventPrefill } from "../outlook/outlookDraft";

/** Per imported project name: an existing project id, or "new". */
export type ProjectChoice = string;
export const NEW_PROJECT = "new";

/**
 * Turns a checked event JSON plus the user's project choices into the
 * prefill of the new-event editor. Projects to create only travel along in
 * the prefill; they are saved together with the event, or not at all.
 */
export function importedEventPrefill(
  event: ImportedEvent,
  choices: Map<string, ProjectChoice>,
  warnings: string[],
): EventPrefill {
  const newProjects: Project[] = [];
  const idOf = new Map<string, string>();
  for (const name of event.projectNames) {
    const choice = choices.get(name) ?? NEW_PROJECT;
    if (choice !== NEW_PROJECT) {
      idOf.set(name, choice);
      continue;
    }
    // Two names may both be "new" with the same spelling only once.
    const same = newProjects.find(
      (project) =>
        project.name.toLocaleLowerCase("de") === name.toLocaleLowerCase("de"),
    );
    if (same) {
      idOf.set(name, same.id);
      continue;
    }
    const project: Project = {
      ...metadata(),
      number: AUTO_PROJECT_NUMBER,
      name,
      description: "",
      status: "Aktiv",
    };
    newProjects.push(project);
    idOf.set(name, project.id);
  }
  const projectIds = [...new Set(event.projectNames.map((n) => idOf.get(n)!))];
  const elements: DraftElement[] = event.elements.map((element) => ({
    id: crypto.randomUUID(),
    kind: element.kind,
    projectId: idOf.get(element.projectName) ?? projectIds[0],
    text: element.text,
    person: element.person,
    dueDate: element.dueDate,
    completed: false,
  }));
  return {
    projectIds,
    source: "json",
    category: event.category,
    title: event.title,
    date: event.date,
    time: event.time,
    note: importedNote(event),
    notices: [
      ...newProjects.map(
        (project) =>
          `New project “${project.name}” is created when you save this event.`,
      ),
      ...warnings,
    ],
    elements,
    newProjects,
  };
}
