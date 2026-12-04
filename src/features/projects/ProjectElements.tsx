import { useState } from "react";
import { Plus } from "lucide-react";
import {
  projectItems,
  projectTimeline,
  type TimelineEntry,
} from "../../domain/projectView";
import { formatDate, relativeDate } from "../../domain/queries";
import type { AppData, EventItem, Project } from "../../domain/types";
import { EventRef, categoryIcon } from "../../ui/EventRef";
import { openItem, openNewItem } from "../../ui/itemNavigation";
import { eventCategoryLabels } from "../../ui/labels";
import { PasteEventButton } from "../eventImport/PasteEventButton";

type Data = Pick<AppData, "events" | "eventItems" | "todos" | "projects">;

const PREVIEW = 8;

/**
 * Decision log or infos of a project, newest first. Each entry shows the
 * event it came from as a small reference that opens the event.
 */
export function ProjectItemsPanel({
  data,
  projectId,
  kind,
  busy,
}: {
  data: Data;
  projectId: string;
  kind: EventItem["kind"];
  busy: boolean;
}) {
  const [all, setAll] = useState(false);
  const entries = projectItems(data, projectId, kind);
  const shown = all ? entries : entries.slice(0, PREVIEW);
  const heading = kind === "decision" ? "Decisions" : "Infos";
  return (
    <section
      className={`panel project-items project-${kind}s`}
      aria-label={heading}
    >
      <div className="section-heading">
        <h2>
          {heading} <span className="count">{entries.length}</span>
        </h2>
      </div>
      {entries.length === 0 ? (
        <p className="empty">
          {kind === "decision"
            ? "No decisions yet. Record them in an event (start a line with e)."
            : "No infos yet. Record them in an event (start a line with i)."}
        </p>
      ) : (
        <ol className="item-log">
          {shown.map(({ item, event }) => (
            <li key={item.id} className={`item-log-entry is-${kind}`}>
              <time dateTime={event.date} title={formatDate(event.date)}>
                {formatDate(event.date)}
              </time>
              <div className="item-log-body">
                <span className="item-log-text">{item.text}</span>
                <span className="item-log-meta">
                  {item.decidedBy && (
                    <span className="decided-by">
                      decided by {item.decidedBy}
                    </span>
                  )}
                  <EventRef event={event} disabled={busy} />
                </span>
              </div>
            </li>
          ))}
        </ol>
      )}
      {entries.length > PREVIEW && (
        <button
          type="button"
          className="text-button"
          aria-expanded={all}
          onClick={() => setAll(!all)}
        >
          {all ? "Show fewer" : `Show all ${entries.length}`}
        </button>
      )}
    </section>
  );
}

const kindLabels: Record<TimelineEntry["kind"], string> = {
  event: "Event",
  decision: "Decision",
  info: "Info",
  task: "Completed task",
};

/**
 * Timeline of a project: decisions as clearly visible marks, events as
 * small dots; infos and completed tasks on request. A click opens the
 * entry's event (or the task, if it has none).
 */
export function ProjectTimeline({
  data,
  project,
  today,
  busy,
}: {
  data: Data;
  project: Project;
  today: string;
  busy: boolean;
}) {
  const [infos, setInfos] = useState(false);
  const [completed, setCompleted] = useState(false);
  const entries = projectTimeline(data, project.id, { infos, completed });
  const future = entries.filter((entry) => entry.date >= today);
  const past = entries.filter((entry) => entry.date < today);
  const otherProjects = (entry: TimelineEntry) =>
    entry.kind === "event" && entry.event
      ? entry.event.projectIds
          .filter((id) => id !== project.id)
          .map((id) => data.projects.find((p) => p.id === id))
          .filter((p): p is Project => Boolean(p))
      : [];
  function open(entry: TimelineEntry) {
    if (entry.event) openItem("event", entry.event.id);
    else openItem("task", entry.id);
  }
  function renderEntry(entry: TimelineEntry) {
    const Icon = entry.event ? categoryIcon(entry.event.category) : null;
    return (
      <li
        key={`${entry.kind}-${entry.id}`}
        className={`timeline-entry is-${entry.kind}`}
      >
        <time
          dateTime={entry.date}
          title={formatDate(entry.date)}
          className="timeline-date"
        >
          {relativeDate(entry.date, today)}
        </time>
        <span className="timeline-mark" aria-hidden="true" />
        <div className="timeline-body">
          <button
            type="button"
            className="timeline-text"
            disabled={busy}
            aria-label={`${kindLabels[entry.kind]}: ${entry.text}`}
            title={
              entry.event && entry.kind !== "event"
                ? `${kindLabels[entry.kind]} from “${entry.event.title}”`
                : kindLabels[entry.kind]
            }
            onClick={() => open(entry)}
          >
            {entry.kind === "event" && Icon && entry.event && (
              <Icon
                size={12}
                aria-label={eventCategoryLabels[entry.event.category]}
              />
            )}
            {entry.text}
          </button>
          {entry.person && (
            <span className="timeline-person">
              {entry.kind === "decision" ? "decided by " : "→ "}
              {entry.person}
            </span>
          )}
          {otherProjects(entry).map((other) => (
            <span key={other.id} className="project-link timeline-project">
              {other.name}
            </span>
          ))}
          {entry.kind !== "event" && entry.event && (
            <EventRef event={entry.event} disabled={busy} />
          )}
        </div>
      </li>
    );
  }
  return (
    <section className="panel project-timeline" aria-label="Timeline">
      <div className="section-heading">
        <h2>Timeline</h2>
        <div className="heading-actions">
          <PasteEventButton disabled={busy} />
          <button
            className="button add-button"
            disabled={busy}
            aria-label="Add event"
            title="Add event"
            onClick={() => openNewItem("event", project.id)}
          >
            <Plus size={16} aria-hidden="true" />
            <span className="button-label">Event</span>
          </button>
        </div>
      </div>
      <div className="actions timeline-filters">
        <label className="show-completed-toggle">
          <input
            type="checkbox"
            role="switch"
            checked={infos}
            onChange={(event) => setInfos(event.target.checked)}
          />
          <span>Show infos</span>
        </label>
        <label className="show-completed-toggle">
          <input
            type="checkbox"
            role="switch"
            checked={completed}
            onChange={(event) => setCompleted(event.target.checked)}
          />
          <span>Show completed tasks</span>
        </label>
      </div>
      {entries.length === 0 ? (
        <p className="empty">
          No events yet. Add one, or drop an Outlook mail or appointment on this
          page.
        </p>
      ) : (
        <ol className="timeline-list">
          {future.map(renderEntry)}
          <li
            className="timeline-today"
            aria-label={`Today, ${formatDate(today)}`}
          >
            Today · {formatDate(today)}
          </li>
          {past.map(renderEntry)}
        </ol>
      )}
    </section>
  );
}
