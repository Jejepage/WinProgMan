import { metadata } from "./types";
import type { AppData, EventItem, Project, ProjectEvent, Todo } from "./types";
import type { ElementKind } from "./quickEntry";

/** Events that concern the project (one of their projects). */
export const eventsOfProject = (events: ProjectEvent[], projectId: string) =>
  events.filter((event) => event.projectIds.includes(projectId));

export const concerns = (event: ProjectEvent, projectId: string) =>
  event.projectIds.includes(projectId);

/** The event's projects in its own order; unknown ids are skipped. */
export function eventProjects(
  event: ProjectEvent,
  projects: Project[],
): Project[] {
  return event.projectIds
    .map((id) => projects.find((project) => project.id === id))
    .filter((project): project is Project => Boolean(project));
}

/** An event needs at least one existing project, each named once. */
export function checkEventProjects(event: ProjectEvent, projects: Project[]) {
  if (!event.projectIds.length)
    throw new Error("Choose at least one project for the event.");
  if (new Set(event.projectIds).size !== event.projectIds.length)
    throw new Error("A project is listed twice for the event.");
  if (event.projectIds.some((id) => !projects.some((p) => p.id === id)))
    throw new Error("A project of the event no longer exists.");
}

/** Every element of an event must belong to one of the event's projects. */
export function checkEventElements(
  event: ProjectEvent,
  todos: Todo[],
  items: EventItem[],
) {
  if (
    [...todos, ...items].some(
      (element) => !event.projectIds.includes(element.projectId),
    )
  )
    throw new Error(
      "Some elements still belong to a project that was removed from the event. Assign them to another project first.",
    );
}

/** Elements (tasks and items) of the event that belong to the given project. */
export function elementsOfProjectInEvent(
  data: Pick<AppData, "todos" | "eventItems">,
  eventId: string,
  projectId: string,
) {
  return {
    todos: data.todos.filter(
      (todo) => todo.eventId === eventId && todo.projectId === projectId,
    ),
    items: data.eventItems.filter(
      (item) => item.eventId === eventId && item.projectId === projectId,
    ),
  };
}

/**
 * Removes a project with everything that belongs to it. Events that concern
 * further projects stay and only lose this project; events that concerned
 * only this project go along with their elements.
 */
export function removeProjectFromData(
  data: AppData,
  projectId: string,
  now: string,
): AppData {
  const removedEvents = new Set(
    data.events
      .filter(
        (event) =>
          event.projectIds.length === 1 && event.projectIds[0] === projectId,
      )
      .map((event) => event.id),
  );
  const gone = (element: { projectId: string; eventId?: string }) =>
    element.projectId === projectId ||
    (element.eventId !== undefined && removedEvents.has(element.eventId));
  return {
    ...data,
    projects: data.projects.filter((value) => value.id !== projectId),
    links: data.links.filter((value) => value.projectId !== projectId),
    todos: data.todos.filter((value) => !gone(value)),
    eventItems: data.eventItems.filter((value) => !gone(value)),
    events: data.events
      .filter((event) => !removedEvents.has(event.id))
      .map((event) =>
        event.projectIds.includes(projectId)
          ? {
              ...event,
              projectIds: event.projectIds.filter((id) => id !== projectId),
              updatedAt: now,
            }
          : event,
      ),
  };
}

/** One row of the editor's "Elements" area: a task, info or decision. */
export interface DraftElement {
  /** Stable id; new rows get theirs on creation. */
  id: string;
  kind: ElementKind;
  projectId: string;
  text: string;
  /** Task: responsible person ("" = me). Decision: decided by. */
  person: string;
  /** Tasks only, YYYY-MM-DD or "". */
  dueDate: string;
  completed: boolean;
  /** Stored record the row came from; absent for new rows. */
  original?: Todo | EventItem;
}

const byOrder = <T extends { order?: number; createdAt: string; id: string }>(
  a: T,
  b: T,
) =>
  (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER) ||
  a.createdAt.localeCompare(b.createdAt) ||
  a.id.localeCompare(b.id);

/** The event's stored tasks and items as editor rows, in their order. */
export function draftElements(
  data: Pick<AppData, "todos" | "eventItems">,
  eventId: string,
): DraftElement[] {
  const todos = data.todos.filter((todo) => todo.eventId === eventId);
  const items = data.eventItems.filter((item) => item.eventId === eventId);
  return [...todos, ...items].sort(byOrder).map((record) =>
    "title" in record
      ? {
          id: record.id,
          kind: "task",
          projectId: record.projectId,
          text: record.title,
          person: record.owner ?? "",
          dueDate: record.dueDate ?? "",
          completed: record.completed,
          original: record,
        }
      : {
          id: record.id,
          kind: record.kind,
          projectId: record.projectId,
          text: record.text,
          person: record.decidedBy ?? "",
          dueDate: "",
          completed: false,
          original: record,
        },
  );
}

/** A new, empty row; the id is fixed now so React keys stay stable. */
export const newDraftElement = (
  kind: ElementKind,
  projectId: string,
): DraftElement => ({
  id: crypto.randomUUID(),
  kind,
  projectId,
  text: "",
  person: "",
  dueDate: "",
  completed: false,
});

/**
 * Turns editor rows into records for event.saveWithElements. Rows without
 * text are dropped; unchanged rows keep their record (and timestamp), and a
 * row whose kind switched between task and item becomes a new record.
 */
export function elementRecords(
  rows: DraftElement[],
  eventId: string,
  now: string,
): { todos: Todo[]; items: EventItem[] } {
  const todos: Todo[] = [];
  const items: EventItem[] = [];
  rows
    .filter((row) => row.text.trim())
    .forEach((row, order) => {
      const text = row.text.trim();
      const person = row.person.trim();
      if (row.kind === "task") {
        const before =
          row.original && "title" in row.original ? row.original : undefined;
        const value: Todo = {
          ...(before ?? {
            ...metadata(),
            createdAt: now,
            ...(row.original ? {} : { id: row.id }),
          }),
          updatedAt: now,
          projectId: row.projectId,
          title: text,
          completed: row.completed,
          eventId,
          order,
        };
        if (person) value.owner = person;
        else delete value.owner;
        if (row.dueDate) value.dueDate = row.dueDate;
        else delete value.dueDate;
        if (row.completed) delete value.doNext;
        todos.push(before && sameRecord(before, value) ? before : value);
      } else {
        const before =
          row.original && "kind" in row.original ? row.original : undefined;
        const value: EventItem = {
          ...(before ?? {
            ...metadata(),
            createdAt: now,
            ...(row.original ? {} : { id: row.id }),
          }),
          updatedAt: now,
          eventId,
          projectId: row.projectId,
          kind: row.kind,
          text,
          order,
        };
        if (person && row.kind === "decision") value.decidedBy = person;
        else delete value.decidedBy;
        items.push(before && sameRecord(before, value) ? before : value);
      }
    });
  return { todos, items };
}

const sameRecord = (a: object, b: object) => {
  const strip = ({
    updatedAt: _u,
    rev: _r,
    ...rest
  }: Record<string, unknown>) =>
    JSON.stringify(Object.entries(rest).sort(([x], [y]) => (x < y ? -1 : 1)));
  return (
    strip(a as Record<string, unknown>) === strip(b as Record<string, unknown>)
  );
};

/** Comparable form of editor rows, to tell whether the user changed any. */
export const elementsKey = (rows: DraftElement[]) =>
  JSON.stringify(rows.map(({ original: _o, ...row }) => row));
