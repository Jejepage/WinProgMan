import type { AppData, EventItem, Project, ProjectEvent, Todo } from "./types";

type Data = Pick<AppData, "events" | "eventItems" | "todos">;

/** An info or decision together with the event it was recorded in. */
export interface ItemWithEvent {
  item: EventItem;
  event: ProjectEvent;
}

const newestFirst = (a: ItemWithEvent, b: ItemWithEvent) =>
  b.event.date.localeCompare(a.event.date) ||
  (b.event.time ?? "").localeCompare(a.event.time ?? "") ||
  b.event.id.localeCompare(a.event.id) ||
  a.item.order - b.item.order;

/**
 * Infos or decisions of a project, newest event first; within an event in
 * the order they were recorded. The decision date is the event date.
 */
export function projectItems(
  data: Data,
  projectId: string,
  kind: EventItem["kind"],
): ItemWithEvent[] {
  const events = new Map(data.events.map((event) => [event.id, event]));
  return data.eventItems
    .filter((item) => item.projectId === projectId && item.kind === kind)
    .flatMap((item) => {
      const event = events.get(item.eventId);
      return event ? [{ item, event }] : [];
    })
    .sort(newestFirst);
}

/** "Waiting for": open tasks someone else is responsible for, by person. */
export function waitingFor(todos: Todo[]): { person: string; todos: Todo[] }[] {
  const groups = new Map<string, { person: string; todos: Todo[] }>();
  for (const todo of todos) {
    const person = todo.owner?.trim();
    if (!person) continue;
    const key = person.toLocaleLowerCase("de");
    const group = groups.get(key) ?? { person, todos: [] };
    group.todos.push(todo);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) =>
    a.person.localeCompare(b.person, "de", { sensitivity: "base" }),
  );
}

/** Owner filter of task lists: mine = no owner, waiting = someone else. */
export type OwnerFilter = "mine" | "waiting" | "all";
export const matchesOwnerFilter = (filter: OwnerFilter, todo: Todo) =>
  filter === "all" || (filter === "mine" ? !todo.owner : Boolean(todo.owner));

export type TimelineKind = "event" | "decision" | "info" | "task";
export interface TimelineEntry {
  kind: TimelineKind;
  /** Record id (event, item or task). */
  id: string;
  date: string;
  time?: string;
  text: string;
  /** Event the entry belongs to; for events the event itself. */
  event?: ProjectEvent;
  /** Decided by / responsible person. */
  person?: string;
}

/**
 * Timeline of a project, newest first: decisions as the prominent marks,
 * events as small dots, and on request infos and completed tasks. Notes are
 * left out. A completed task is placed at its event's date, otherwise at
 * its due date or, failing that, the day it was last changed.
 */
export function projectTimeline(
  data: Data,
  projectId: string,
  options: { infos: boolean; completed: boolean },
): TimelineEntry[] {
  const entries: TimelineEntry[] = [];
  const events = new Map(data.events.map((event) => [event.id, event]));
  for (const event of data.events) {
    if (event.category === "Notiz" || !event.projectIds.includes(projectId))
      continue;
    entries.push({
      kind: "event",
      id: event.id,
      date: event.date,
      ...(event.time ? { time: event.time } : {}),
      text: event.title,
      event,
    });
  }
  for (const kind of options.infos
    ? (["decision", "info"] as const)
    : (["decision"] as const))
    for (const { item, event } of projectItems(data, projectId, kind))
      entries.push({
        kind,
        id: item.id,
        date: event.date,
        ...(event.time ? { time: event.time } : {}),
        text: item.text,
        event,
        ...(item.decidedBy ? { person: item.decidedBy } : {}),
      });
  if (options.completed)
    for (const todo of data.todos) {
      if (todo.projectId !== projectId || !todo.completed) continue;
      const event = todo.eventId ? events.get(todo.eventId) : undefined;
      entries.push({
        kind: "task",
        id: todo.id,
        date: event?.date ?? todo.dueDate ?? todo.updatedAt.slice(0, 10),
        ...(event?.time ? { time: event.time } : {}),
        text: todo.title,
        ...(event ? { event } : {}),
        ...(todo.owner ? { person: todo.owner } : {}),
      });
    }
  // Within one moment the event comes first, then what was recorded in it.
  const rank: Record<TimelineKind, number> = {
    event: 0,
    decision: 1,
    info: 2,
    task: 3,
  };
  return entries.sort(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      (b.time ?? "").localeCompare(a.time ?? "") ||
      (a.event?.id ?? a.id).localeCompare(b.event?.id ?? b.id) ||
      rank[a.kind] - rank[b.kind],
  );
}

/** Number of infos, tasks and decisions recorded in each event. */
export function elementCounts(
  data: Pick<AppData, "eventItems" | "todos">,
): Map<string, { info: number; task: number; decision: number }> {
  const counts = new Map<
    string,
    { info: number; task: number; decision: number }
  >();
  const of = (id: string) => {
    let entry = counts.get(id);
    if (!entry) counts.set(id, (entry = { info: 0, task: 0, decision: 0 }));
    return entry;
  };
  for (const item of data.eventItems) of(item.eventId)[item.kind] += 1;
  for (const todo of data.todos) if (todo.eventId) of(todo.eventId).task += 1;
  return counts;
}

/**
 * Names of all projects that are not completed, one per line and sorted, as
 * the project list for the Copilot agent.
 */
export function projectListText(projects: Project[]): string {
  return projects
    .filter((project) => project.status !== "Abgeschlossen")
    .map((project) => project.name.trim())
    .sort((a, b) => a.localeCompare(b, "de", { sensitivity: "base" }))
    .join("\n");
}
