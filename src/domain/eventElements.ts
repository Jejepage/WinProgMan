import type { AppData, EventItem, Project, ProjectEvent, Todo } from "./types";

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
