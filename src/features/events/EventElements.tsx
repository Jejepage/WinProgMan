import { useId, useImperativeHandle, useRef, useState, type Ref } from "react";
import { Trash2 } from "lucide-react";
import { newDraftElement, type DraftElement } from "../../domain/eventElements";
import {
  parseQuickEntry,
  trailingMarker,
  type ElementKind,
} from "../../domain/quickEntry";
import type { Project } from "../../domain/types";

export interface EventElementsHandle {
  /** Turns text still in the quick-entry field into a row (on Save). */
  commitPending(): DraftElement[];
  hasPending(): boolean;
}

const kinds: { kind: ElementKind; label: string; group: string }[] = [
  { kind: "info", label: "Info", group: "Infos" },
  { kind: "task", label: "Task", group: "Tasks" },
  { kind: "decision", label: "Decision", group: "Decisions" },
];

/**
 * The "Elements" area of the event editor: infos, tasks and decisions as
 * editable rows plus a one-line quick entry. Works on the editor's draft;
 * nothing is stored before the event is saved.
 */
export function EventElements({
  ref,
  rows,
  projects,
  names,
  today,
  busy,
  onChange,
}: {
  ref?: Ref<EventElementsHandle>;
  rows: DraftElement[];
  /** The event's projects, first one first. */
  projects: Project[];
  names: string[];
  today: string;
  busy: boolean;
  onChange: (rows: DraftElement[]) => void;
}) {
  const prefix = useId();
  const input = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<ElementKind>("info");
  const [lastProject, setLastProject] = useState("");
  const [text, setText] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);
  const several = projects.length > 1;
  const project = projects.some((p) => p.id === lastProject)
    ? lastProject
    : (projects[0]?.id ?? "");
  const known = new Set(names.map((name) => name.toLocaleLowerCase("de")));

  /** Parses the quick entry; returns the new row or null when empty. */
  function parse(): DraftElement | null {
    if (!text.trim()) return null;
    const entry = parseQuickEntry(text, {
      defaultKind: kind,
      projects,
      names,
      today,
    });
    setWarnings(entry.warnings);
    if (!entry.text) return null;
    const projectId = entry.projectId ?? project;
    if (entry.projectId) setLastProject(entry.projectId);
    return {
      ...newDraftElement(entry.kind, projectId),
      text: entry.text,
      person: entry.person ?? "",
      dueDate: entry.dueDate ?? "",
    };
  }
  function add() {
    const row = parse();
    if (!row) return;
    onChange([...rows, row]);
    setText("");
    input.current?.focus();
  }
  useImperativeHandle(ref, () => ({
    hasPending: () => Boolean(text.trim()),
    commitPending: () => {
      const row = parse();
      if (!row) return rows;
      setText("");
      const next = [...rows, row];
      onChange(next);
      return next;
    },
  }));

  const marker = trailingMarker(text);
  const suggestions = marker
    ? (marker.marker === "@"
        ? names
        : several
          ? projects.map((p) => p.name)
          : []
      )
        .filter((name) =>
          name
            .toLocaleLowerCase("de")
            .startsWith(marker.query.toLocaleLowerCase("de")),
        )
        .filter(
          (name) =>
            name.toLocaleLowerCase("de") !==
            marker.query.toLocaleLowerCase("de"),
        )
        .slice(0, 6)
    : [];
  function accept(name: string) {
    if (!marker) return;
    setText(`${text.slice(0, marker.start + 1)}${name} `);
    input.current?.focus();
  }

  const update = (id: string, change: Partial<DraftElement>) =>
    onChange(rows.map((row) => (row.id === id ? { ...row, ...change } : row)));
  const remove = (id: string) => onChange(rows.filter((row) => row.id !== id));

  function renderRow(row: DraftElement) {
    const label = row.text || `New ${row.kind}`;
    return (
      <li
        key={row.id}
        className={`element-row element-${row.kind}${row.completed ? " is-done" : ""}`}
      >
        {row.kind === "task" && (
          <input
            type="checkbox"
            aria-label={`Done: ${label}`}
            checked={row.completed}
            disabled={busy}
            onChange={(event) =>
              update(row.id, { completed: event.target.checked })
            }
          />
        )}
        <input
          className="element-text"
          aria-label={`${kinds.find((k) => k.kind === row.kind)?.label} text`}
          value={row.text}
          disabled={busy}
          onChange={(event) => update(row.id, { text: event.target.value })}
        />
        {row.kind !== "info" && (
          <input
            className="element-person"
            list={`${prefix}-names`}
            aria-label={
              row.kind === "task"
                ? `Responsible for ${label}`
                : `Decided by for ${label}`
            }
            placeholder={row.kind === "task" ? "Me" : "Decided by"}
            title={
              row.kind === "task"
                ? "Responsible; empty means you. Someone else's task shows under Waiting for."
                : "Person or body that decided"
            }
            value={row.person}
            disabled={busy}
            onChange={(event) => update(row.id, { person: event.target.value })}
            onBlur={(event) => {
              // Use the known spelling of a name typed in other case.
              const value = event.target.value.trim();
              const match = names.find(
                (name) =>
                  name.toLocaleLowerCase("de") ===
                  value.toLocaleLowerCase("de"),
              );
              if (value !== row.person || (match && match !== value))
                update(row.id, { person: match ?? value });
            }}
          />
        )}
        {row.kind === "task" && (
          <input
            type="date"
            className="element-due"
            aria-label={`Due date of ${label}`}
            value={row.dueDate}
            disabled={busy}
            onChange={(event) =>
              update(row.id, { dueDate: event.target.value })
            }
          />
        )}
        {several && (
          <select
            className="element-project"
            aria-label={`Project of ${label}`}
            value={row.projectId}
            disabled={busy}
            onChange={(event) =>
              update(row.id, { projectId: event.target.value })
            }
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        )}
        <button
          type="button"
          className="icon-button"
          aria-label={`Remove ${label}`}
          title="Remove element"
          disabled={busy}
          onClick={() => remove(row.id)}
        >
          <Trash2 size={15} aria-hidden="true" />
        </button>
      </li>
    );
  }

  const newNames = rows
    .map((row) => row.person.trim())
    .filter((name) => name && !known.has(name.toLocaleLowerCase("de")));
  return (
    <section className="event-elements" aria-label="Elements">
      <h3>Elements</h3>
      <datalist id={`${prefix}-names`}>
        {[...new Set([...names, ...newNames])].map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <div className="element-entry">
        <div
          className="actions element-kinds"
          role="group"
          aria-label="Element kind"
        >
          {kinds.map((item) => (
            <button
              key={item.kind}
              type="button"
              className={`button ${kind === item.kind ? "" : "secondary"}`}
              aria-pressed={kind === item.kind}
              disabled={busy}
              onClick={() => {
                setKind(item.kind);
                input.current?.focus();
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
        {several && (
          <select
            aria-label="Project for new elements"
            value={project}
            disabled={busy}
            onChange={(event) => setLastProject(event.target.value)}
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        )}
        <div className="element-input">
          <input
            ref={input}
            aria-label="Add element"
            placeholder={`Add ${kinds.find((k) => k.kind === kind)?.label.toLowerCase()} … (Enter)`}
            autoComplete="off"
            value={text}
            disabled={busy}
            onChange={(event) => {
              setText(event.target.value);
              setWarnings([]);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                add();
              } else if (
                event.key === "Tab" &&
                suggestions.length &&
                !event.shiftKey
              ) {
                event.preventDefault();
                accept(suggestions[0]);
              }
            }}
          />
          {suggestions.length > 0 && (
            <ul className="element-suggestions" aria-label="Suggestions">
              {suggestions.map((name) => (
                <li key={name}>
                  <button
                    type="button"
                    className="text-button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => accept(name)}
                  >
                    {marker?.marker}
                    {name}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <button
          type="button"
          className="button secondary"
          disabled={busy || !text.trim()}
          onClick={add}
        >
          Add
        </button>
      </div>
      <p className="muted element-hint">
        Start with <kbd>i</kbd> info, <kbd>a</kbd> task or <kbd>e</kbd>{" "}
        decision; <kbd>@name</kbd> responsible / decided by, <kbd>!15.12.</kbd>{" "}
        due date
        {several ? (
          <>
            , <kbd>#project</kbd>
          </>
        ) : null}
        .
      </p>
      {warnings.map((warning) => (
        <p key={warning} className="message" role="status">
          {warning}
        </p>
      ))}
      {kinds.map((item) => {
        const group = rows.filter((row) => row.kind === item.kind);
        return (
          <div key={item.kind} className="element-group">
            <h4>
              {item.group} <span className="muted">({group.length})</span>
            </h4>
            {group.length > 0 ? (
              <ul aria-label={item.group}>{group.map(renderRow)}</ul>
            ) : (
              <p className="empty">No {item.group.toLowerCase()} yet.</p>
            )}
          </div>
        );
      })}
    </section>
  );
}
