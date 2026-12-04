import { useEffect, useMemo, useRef, useState } from "react";
import {
  looksLikeEventJson,
  matchProjects,
  parseEventJson,
} from "../../domain/eventImport";
import { findSimilarEvent } from "../../domain/outlookImport";
import { formatDate } from "../../domain/queries";
import type { Project, ProjectEvent } from "../../domain/types";
import { openNewItem } from "../../ui/itemNavigation";
import { eventCategoryLabels } from "../../ui/labels";
import { storePrefill } from "../outlook/pendingPrefill";
import {
  importedEventPrefill,
  NEW_PROJECT,
  type ProjectChoice,
} from "./importPrefill";
import "./eventImport.css";

const kindLabels = { info: "Info", task: "Task", decision: "Decision" };

/**
 * Preview of an event JSON (from Copilot): shows errors with field and line,
 * lets the user match unknown project names, and opens the prefilled event
 * editor. Nothing is saved here.
 */
export function EventImportDialog({
  initialText,
  projects,
  events,
  onClose,
}: {
  initialText: string;
  projects: Project[];
  events: ProjectEvent[];
  onClose: () => void;
}) {
  const [text, setText] = useState(initialText);
  const [choices, setChoices] = useState<Map<string, ProjectChoice>>(new Map());
  const area = useRef<HTMLTextAreaElement>(null);
  const result = useMemo(
    () => (text.trim() ? parseEventJson(text) : null),
    [text],
  );
  const matches = useMemo(
    () =>
      result?.ok
        ? matchProjects(result.event.projectNames, projects)
        : new Map<string, Project | undefined>(),
    [result, projects],
  );

  useEffect(() => {
    if (!initialText) area.current?.focus();
  }, [initialText]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const choiceOf = (name: string): ProjectChoice =>
    choices.get(name) ?? matches.get(name)?.id ?? NEW_PROJECT;

  function open() {
    if (!result?.ok) return;
    const chosen = new Map(
      result.event.projectNames.map((name) => [name, choiceOf(name)]),
    );
    const prefill = importedEventPrefill(result.event, chosen, result.warnings);
    const existing = prefill.projectIds.filter((id) =>
      projects.some((p) => p.id === id),
    );
    for (const id of existing) {
      const similar = findSimilarEvent(events, id, prefill.title, prefill.date);
      if (similar) {
        prefill.notices.push(
          `${projects.find((p) => p.id === id)?.name} already has an event “${similar.title}” on ${formatDate(similar.date)}.`,
        );
        break;
      }
    }
    onClose();
    const note = prefill.category === "Notiz";
    openNewItem(
      note ? "note" : "event",
      prefill.projectIds[0],
      note,
      storePrefill(prefill),
    );
  }

  const event = result?.ok ? result.event : null;
  const counts = event
    ? (["info", "task", "decision"] as const)
        .map((kind) => ({
          kind,
          n: event.elements.filter((e) => e.kind === kind).length,
        }))
        .filter(({ n }) => n > 0)
    : [];
  return (
    <div
      className="palette-backdrop event-import-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        className="panel event-import"
        role="dialog"
        aria-modal="true"
        aria-label="Import event"
      >
        <h2>Import event</h2>
        <label className="field">
          Event JSON
          <textarea
            ref={area}
            value={text}
            rows={event ? 4 : 10}
            spellCheck={false}
            placeholder="Paste the event JSON from Copilot here (Ctrl+V). A ```json code block is fine."
            onChange={(e) => {
              setText(e.target.value);
              setChoices(new Map());
            }}
          />
        </label>
        {result && !result.ok && (
          <p className="message error" role="alert">
            {result.error} Nothing was imported.
          </p>
        )}
        {event && result?.ok && (
          <div className="event-import-preview" aria-label="Event preview">
            <p className="event-import-title">
              <strong>{event.title}</strong>
              <span>
                {eventCategoryLabels[event.category]} · {formatDate(event.date)}
                {event.time && ` ${event.time}`}
              </span>
            </p>
            <table className="event-import-projects">
              <caption>Projects</caption>
              <tbody>
                {event.projectNames.map((name) => {
                  const match = matches.get(name);
                  return (
                    <tr key={name}>
                      <th scope="row">{name}</th>
                      <td>
                        <select
                          aria-label={`Project for “${name}”`}
                          value={choiceOf(name)}
                          onChange={(e) =>
                            setChoices(
                              new Map(choices).set(name, e.target.value),
                            )
                          }
                        >
                          {!match && (
                            <option value={NEW_PROJECT}>
                              Create new project “{name}”
                            </option>
                          )}
                          {projects
                            .slice()
                            .sort((a, b) =>
                              a.name.localeCompare(b.name, "de", {
                                sensitivity: "base",
                              }),
                            )
                            .map((project) => (
                              <option key={project.id} value={project.id}>
                                {project.name}
                              </option>
                            ))}
                        </select>
                        {!match && (
                          <span className="event-import-unknown">
                            Unknown project
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {event.elements.length > 0 ? (
              <>
                <p className="event-import-counts">
                  {counts
                    .map(
                      ({ kind, n }) =>
                        `${n} ${kindLabels[kind].toLowerCase()}${n === 1 ? "" : "s"}`,
                    )
                    .join(" · ")}
                </p>
                <ul className="event-import-elements">
                  {event.elements.map((element, index) => (
                    <li key={index} className={`is-${element.kind}`}>
                      <span className="event-import-kind">
                        {kindLabels[element.kind]}
                      </span>
                      <span>{element.text}</span>
                      <small>
                        {[
                          event.projectNames.length > 1 && element.projectName,
                          element.kind === "task" &&
                            (element.person ? `→ ${element.person}` : "me"),
                          element.kind === "decision" &&
                            element.person &&
                            `decided by ${element.person}`,
                          element.dueDate &&
                            `due ${formatDate(element.dueDate)}`,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="event-import-counts">
                No infos, tasks or decisions.
              </p>
            )}
            {result.warnings.length > 0 && (
              <ul
                className="event-import-warnings"
                aria-label="Notes on the import"
              >
                {result.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            )}
          </div>
        )}
        <div className="actions">
          <button
            type="button"
            className="button"
            disabled={!result?.ok}
            onClick={open}
          >
            Open in event editor
          </button>
          <button type="button" className="button secondary" onClick={onClose}>
            Cancel
          </button>
        </div>
        <p className="hint">
          You check and change everything in the editor; the event is saved only
          with Save.
        </p>
      </section>
    </div>
  );
}

/** Text from the clipboard if it holds an event JSON, else "". */
export async function clipboardEventJson(): Promise<string> {
  try {
    const text = await navigator.clipboard.readText();
    return looksLikeEventJson(text) ? text : "";
  } catch {
    return "";
  }
}
