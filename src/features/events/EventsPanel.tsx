import { createPortal } from "react-dom";
import { Plus } from "lucide-react";
import { PasteEventButton } from "../eventImport/PasteEventButton";
import { openItem, openNewItem } from "../../ui/itemNavigation";
import { useId, useRef, useState, type FormEvent } from "react";
import { useEditorShortcuts } from "../../ui/useEditorShortcuts";
import {
  categories,
  metadata,
  type Category,
  type AppData,
  type DomainChange,
  type EventSource,
  type Project,
  type ProjectEvent,
} from "../../domain/types";
import {
  formatDate,
  orderEventsForList,
  parseTime24,
  relativeDate,
  sortEvents,
} from "../../domain/queries";
import { MarkdownEditor, type MarkdownEditorHandle } from "./MarkdownEditor";
import { MarkdownNote } from "./MarkdownNote";
import { legacyNoteToMarkdown } from "./markdown";
import { SearchField } from "../../ui/components";
import { matchesSearch } from "../../domain/queries";
import {
  draftElements,
  elementRecords,
  elementsKey,
  eventProjects,
  type DraftElement,
} from "../../domain/eventElements";
import { personNames } from "../../domain/queries";
import { elementCounts } from "../../domain/projectView";
import { EventElements, type EventElementsHandle } from "./EventElements";
import { ProjectMultiSelect } from "../../ui/ProjectMultiSelect";

import { eventCategoryLabels as categoryLabels } from "../../ui/labels";

const eventCategories = categories.filter((category) => category !== "Notiz");

/** First words of a note as plain text, for list previews. */
export function notePreview(note: string, length = 140): string {
  const text = note
    .replace(/<[^>]+>/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
    .replace(/[*_`~|]|\\(?=\S)/g, "")
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join(" · ");
  return text.length > length ? `${text.slice(0, length).trimEnd()} …` : text;
}

/** Values to prefill a new event with, e.g. from a dropped Outlook item. */
export interface EventDraftInput {
  category: Category;
  title: string;
  date: string;
  time: string;
  note: string;
  /** Further projects the event concerns besides the first one. */
  extraProjectIds?: string[];
  source?: EventSource;
  /** Imported infos, tasks and decisions (event JSON). */
  elements?: DraftElement[];
  /** Projects to create together with the event (event JSON). */
  newProjects?: Project[];
}

interface Props {
  initialEvent?: ProjectEvent;
  initialDraft?: EventDraftInput;
  /** Hints shown above the editor (not saved). */
  notices?: string[];
  initialProjectId?: string;
  detailOnly?: boolean;
  onClose?: () => void;
  events: ProjectEvent[];
  projects: Project[];
  projectId?: string;
  showHeading?: boolean;
  headerTarget?: HTMLElement | null;
  search?: string;
  onSearchChange?: (value: string) => void;
  initialMode?: "list" | "timeline";
  notesOnly?: boolean;
  compactPreview?: boolean;
  today: string;
  busy: boolean;
  onChange: (change: DomainChange) => Promise<boolean>;
  onProject: (id: string) => void;
  /** Tasks and items of all events; enables the "Elements" area in the editor. */
  elementData?: Pick<AppData, "projects" | "todos" | "eventItems">;
}

interface Draft {
  /** First project; further ones in extraProjectIds. */
  projectId: string;
  extraProjectIds: string[];
  category: Category;
  title: string;
  date: string;
  time: string;
  note: string;
}

export function EventsPanel({
  initialEvent,
  initialDraft,
  notices = [],
  initialProjectId,
  detailOnly = false,
  onClose,
  events,
  projects,
  projectId,
  showHeading = true,
  headerTarget,
  search = "",
  onSearchChange,
  initialMode = "list",
  notesOnly = false,
  compactPreview = false,
  today,
  busy,
  onChange,
  onProject,
  elementData,
}: Props) {
  const prefix = useId();
  const elementsArea = useRef<EventElementsHandle>(null);
  const withElements = Boolean(elementData) && !notesOnly;
  const [rows, setRows] = useState<DraftElement[]>(() =>
    elementData && initialEvent && !notesOnly
      ? draftElements(elementData, initialEvent.id)
      : !notesOnly && initialDraft?.elements
        ? initialDraft.elements
        : [],
  );
  // Imported elements count as a change, so Cancel asks before dropping them.
  const initialRows = useRef(
    elementsKey(initialEvent || !initialDraft?.elements ? rows : []),
  );
  const [removal, setRemoval] = useState<{
    change: Pick<Draft, "projectId" | "extraProjectIds">;
    removed: string[];
    target: string;
  } | null>(null);
  const noteEditor = useRef<MarkdownEditorHandle>(null);
  const [noteError, setNoteError] = useState("");
  const [category, setCategory] = useState<Category | "">("");
  const [timeline, setTimeline] = useState(
    !notesOnly && initialMode === "timeline",
  );
  const itemKind = notesOnly ? "note" : "event";
  const itemLabel = notesOnly ? "note" : "event";
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [showAll, setShowAll] = useState(false);
  const [editor, setEditor] = useState<{
    original?: ProjectEvent;
    draft: Draft;
  } | null>(
    initialEvent || detailOnly
      ? {
          original: initialEvent,
          draft: {
            projectId:
              initialEvent?.projectIds[0] ||
              initialProjectId ||
              projectId ||
              projects[0]?.id ||
              "",
            extraProjectIds: initialEvent
              ? initialEvent.projectIds.slice(1)
              : (initialDraft?.extraProjectIds ?? []),
            category: notesOnly
              ? "Notiz"
              : initialEvent?.category || initialDraft?.category || "Meeting",
            title: initialEvent?.title || initialDraft?.title || "",
            date: initialEvent?.date || initialDraft?.date || today,
            time: initialEvent?.time || initialDraft?.time || "",
            note: initialEvent?.note
              ? initialEvent.noteFormat === "markdown"
                ? initialEvent.note
                : legacyNoteToMarkdown(initialEvent.note)
              : initialDraft?.note || "",
          },
        }
      : null,
  );
  const [deleting, setDeleting] = useState<ProjectEvent | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const initialDraft_ = useRef(editor?.draft);
  useEditorShortcuts(form, {
    active: Boolean(editor) && !deleting,
    isDirty: () => {
      const start = initialDraft_.current;
      if (!editor || !start) return false;
      let note = editor.draft.note;
      try {
        note = noteEditor.current?.read() ?? note;
      } catch {
        return true;
      }
      return (
        note !== start.note ||
        elementsKey(rows) !== initialRows.current ||
        Boolean(elementsArea.current?.hasPending()) ||
        editor.draft.extraProjectIds.join() !== start.extraProjectIds.join() ||
        (Object.keys(start) as (keyof Draft)[]).some(
          (key) =>
            key !== "note" &&
            key !== "extraProjectIds" &&
            editor.draft[key] !== start[key],
        )
      );
    },
    onCancel: () => (detailOnly ? onClose?.() : setEditor(null)),
  });
  const filtered = sortEvents(
    events.filter(
      (event) =>
        (!projectId || event.projectIds.includes(projectId)) &&
        (!category || event.category === category) &&
        (notesOnly ? event.category === "Notiz" : event.category !== "Notiz") &&
        matchesSearch(
          search,
          event.title,
          ...eventProjects(event, projects).map((project) => project.name),
        ),
    ),
  );
  const preview = compactPreview && !showAll && !timeline;
  const counts =
    elementData && !notesOnly ? elementCounts(elementData) : undefined;
  const ordered = orderEventsForList(filtered, today);
  const visible = preview
    ? notesOnly
      ? filtered.slice(0, 3)
      : // The nearest three upcoming events, the next one first.
        ordered.upcoming.slice(0, 3)
    : filtered;
  const patch = (change: Partial<Draft>) =>
    setEditor((current) =>
      current
        ? { ...current, draft: { ...current.draft, ...change } }
        : current,
    );

  /**
   * Changes the event's projects. Elements of a removed project need a new
   * one first, so the editor asks which remaining project takes them.
   */
  function changeProjects(
    change: Pick<Draft, "projectId" | "extraProjectIds">,
  ) {
    if (!editor) return;
    const before = [editor.draft.projectId, ...editor.draft.extraProjectIds];
    const after = [change.projectId, ...change.extraProjectIds];
    const removed = before.filter((id) => !after.includes(id));
    if (rows.some((row) => removed.includes(row.projectId)))
      setRemoval({ change, removed, target: after[0] });
    else patch(change);
  }

  async function save(submit: FormEvent) {
    submit.preventDefault();
    if (!editor || busy || !editor.draft.projectId || removal) return;
    const { original } = editor;
    let note: string;
    try {
      note = noteEditor.current?.read() ?? editor.draft.note;
    } catch (error) {
      setNoteError(
        error instanceof Error ? error.message : "Unable to read the note.",
      );
      return;
    }
    const time = notesOnly ? editor.draft.time : parseTime24(editor.draft.time);
    if (time === null) {
      setNoteError("Enter the time in 24-hour format, e.g. 14:30.");
      return;
    }
    setNoteError("");
    const draft = { ...editor.draft, note, time };
    const value: ProjectEvent = {
      ...(original ?? metadata()),
      updatedAt: new Date().toISOString(),
      projectIds: [
        draft.projectId,
        ...draft.extraProjectIds.filter((id) => id !== draft.projectId),
      ],
      ...(original
        ? original.source
          ? { source: original.source }
          : {}
        : { source: initialDraft?.source ?? "manual" }),
      category: notesOnly ? "Notiz" : draft.category,
      title:
        draft.title.trim() || (notesOnly ? "Untitled note" : "Untitled event"),
      date: draft.date || today,
      ...(!notesOnly && draft.time ? { time: draft.time } : {}),
      ...(draft.note ? { note: draft.note } : {}),
    };
    // Explicitly remove optional fields when the user clears them while editing.
    // Notes do not expose time, but retain imported legacy times without data loss.
    if (!notesOnly && !draft.time) delete value.time;
    if (!draft.note) delete value.note;
    // Other event edits do not change the bytes or interpretation of legacy notes.
    if (
      original &&
      draft.note ===
        (original.noteFormat === "markdown"
          ? original.note || ""
          : legacyNoteToMarkdown(original.note || ""))
    ) {
      if (original.note !== undefined) value.note = original.note;
      else delete value.note;
      if (original.noteFormat) value.noteFormat = original.noteFormat;
      else delete value.noteFormat;
    } else if (draft.note) {
      value.noteFormat = "markdown";
    } else {
      delete value.noteFormat;
    }
    const elements = withElements
      ? elementRecords(
          elementsArea.current?.commitPending() ?? rows,
          value.id,
          value.updatedAt,
        )
      : null;
    // Projects of an imported event are created only if still used.
    const newProjects = (initialDraft?.newProjects ?? []).filter((project) =>
      value.projectIds.includes(project.id),
    );
    if (
      await onChange(
        elements || newProjects.length
          ? {
              type: "event.saveWithElements",
              value,
              ...(elements ?? { todos: [], items: [] }),
              ...(newProjects.length ? { newProjects } : {}),
            }
          : { type: "event.save", value },
      )
    ) {
      if (detailOnly) {
        onClose?.();
      } else setEditor(null);
    }
  }

  function renderEvent(event: ProjectEvent) {
    const shown = eventProjects(event, projects).filter(
      (item) => item.id !== projectId,
    );
    const isExpanded = expanded.has(event.id);
    const noteId = `${prefix}-note-${event.id}`;
    return (
      <li
        key={event.id}
        className={`event-item ${notesOnly ? "note-item" : event.date < today ? "is-past" : "is-upcoming"} ${isExpanded ? "is-expanded" : ""}`}
      >
        <div className="event-row">
          <button
            type="button"
            className="event-date event-date-button"
            disabled={busy}
            aria-label={`Open ${itemLabel} ${event.title}`}
            onClick={() => openItem(itemKind, event.id)}
          >
            <time
              dateTime={
                !notesOnly && event.time
                  ? `${event.date}T${event.time}`
                  : event.date
              }
              title={formatDate(event.date)}
            >
              {relativeDate(event.date, today)}
              {!notesOnly && event.time ? ` · ${event.time}` : ""}
            </time>
          </button>
          <div className="event-title-group">
            <button
              className="event-title"
              disabled={busy}
              onClick={() => openItem(itemKind, event.id)}
            >
              {event.title}
            </button>
            {event.note ? (
              <>
                <button
                  className="text-button event-note-toggle"
                  aria-label={`Show note ${event.title}`}
                  aria-expanded={isExpanded}
                  aria-controls={noteId}
                  onClick={() =>
                    setExpanded((current) => {
                      const next = new Set(current);
                      if (next.has(event.id)) next.delete(event.id);
                      else next.add(event.id);
                      return next;
                    })
                  }
                >
                  <span aria-hidden="true">{isExpanded ? "▾" : "▸"}</span>{" "}
                </button>
              </>
            ) : null}
            {notesOnly && event.note && !isExpanded && (
              <span className="note-preview">{notePreview(event.note)}</span>
            )}
          </div>
          {!notesOnly && (
            <span className="category" data-category={event.category}>
              {categoryLabels[event.category]}
            </span>
          )}
          {(() => {
            const count = counts?.get(event.id);
            if (!count) return null;
            const parts = (
              [
                ["info", count.info, "i", "infos"],
                ["task", count.task, "✓", "tasks"],
                ["decision", count.decision, "◆", "decisions"],
              ] as const
            ).filter(([, n]) => n > 0);
            return (
              <span
                className="element-counts"
                title={parts
                  .map(([, n, , label]) => `${n} ${label}`)
                  .join(", ")}
              >
                {parts.map(([kind, n, mark]) => (
                  <span key={kind} className={`element-count is-${kind}`}>
                    <span aria-hidden="true">{mark}</span> {n}
                  </span>
                ))}
              </span>
            );
          })()}
          {shown.length > 0 && (
            <span className="event-projects">
              {shown.map((project) => (
                <button
                  key={project.id}
                  className="project-link"
                  onClick={() => onProject(project.id)}
                >
                  {project.name}
                </button>
              ))}
            </span>
          )}
        </div>
        {event.note && (
          <div id={noteId} className="event-details" hidden={!isExpanded}>
            {event.noteFormat === "markdown" ? (
              <MarkdownNote text={event.note} />
            ) : (
              <p
                className="event-note"
                style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
              >
                {event.note}
              </p>
            )}
          </div>
        )}
      </li>
    );
  }

  const marker = (
    <li
      key="today-marker"
      className="today-marker"
      aria-label={`Today, ${formatDate(today)}`}
    >
      Today · {formatDate(today)}
    </li>
  );
  const past = visible.filter((event) => event.date < today);
  const future = visible.filter((event) => event.date >= today);

  const addButton = (
    <div className="heading-actions">
      {!notesOnly && <PasteEventButton disabled={busy} />}
      <button
        className="button add-button"
        disabled={busy || projects.length === 0}
        aria-label={notesOnly ? "Add note" : "Add event"}
        title={notesOnly ? "Add note (N)" : "Add event (N)"}
        onClick={() => openNewItem(itemKind, projectId)}
      >
        <Plus size={16} aria-hidden="true" />
        <span className="button-label">{notesOnly ? "Note" : "Event"}</span>
      </button>
    </div>
  );
  return (
    <section
      className={`panel events-panel${notesOnly ? " notes-panel" : ""}`}
      aria-label={notesOnly ? "Notes" : "Events"}
    >
      {!detailOnly && (
        <>
          <div
            className={`section-heading ${!showHeading && headerTarget ? "empty-heading" : ""}`}
          >
            {showHeading ? (
              <h2>
                {notesOnly ? "Notes" : preview ? "Upcoming events" : "Events"}{" "}
                <span className="muted">({visible.length})</span>
              </h2>
            ) : null}
            {headerTarget ? createPortal(addButton, headerTarget) : addButton}
          </div>
          <div className="actions event-filters">
            {compactPreview && (
              <button
                className="button secondary"
                aria-pressed={showAll || timeline}
                onClick={() => {
                  setShowAll(!(showAll || timeline));
                  setTimeline(false);
                }}
              >
                {showAll || timeline
                  ? notesOnly
                    ? "Recent notes"
                    : "Upcoming only"
                  : `All ${notesOnly ? "notes" : "events"} (${filtered.length})`}
              </button>
            )}
            {!notesOnly && (
              <label className="field" htmlFor={`${prefix}-filter`}>
                <span className="sr-only">Category</span>
                <select
                  id={`${prefix}-filter`}
                  aria-label="Category"
                  value={category}
                  onChange={(event) =>
                    setCategory(event.target.value as Category | "")
                  }
                >
                  <option value="">All categories</option>
                  {eventCategories.map((item) => (
                    <option key={item} value={item}>
                      {categoryLabels[item]}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {!notesOnly && (
              <div className="actions" aria-label="Event view">
                <button
                  className={`button ${timeline ? "secondary" : ""}`}
                  aria-pressed={!timeline}
                  onClick={() => setTimeline(false)}
                >
                  List
                </button>
                <button
                  className={`button ${timeline ? "" : "secondary"}`}
                  aria-pressed={timeline}
                  onClick={() => setTimeline(true)}
                >
                  Timeline
                </button>
              </div>
            )}
            {!showHeading && (
              <span className="muted filter-count">
                {visible.length} entries
              </span>
            )}
            {onSearchChange && (
              <SearchField
                label={notesOnly ? "Search notes" : "Search events"}
                value={search}
                onChange={onSearchChange}
              />
            )}
          </div>
          {projects.length === 0 && (
            <p className="empty">
              Create a project to add {notesOnly ? "notes" : "events"}.
            </p>
          )}
        </>
      )}
      {editor && !deleting && (
        <form ref={form} className="event-editor" onSubmit={save}>
          {!detailOnly && (
            <h3>
              {editor.original ? `Edit ${itemLabel}` : `New ${itemLabel}`}
            </h3>
          )}
          {notices.length > 0 && (
            <div className="event-editor-notices">
              {notices.map((notice) => (
                <p key={notice} className="message" role="status">
                  {notice}
                </p>
              ))}
            </div>
          )}
          <div className="form-grid">
            {!projectId && (
              <label className="field" htmlFor={`${prefix}-project`}>
                Project
                <select
                  id={`${prefix}-project`}
                  aria-label="Project"
                  value={editor.draft.projectId}
                  disabled={busy}
                  onChange={(event) =>
                    changeProjects({
                      projectId: event.target.value,
                      extraProjectIds: editor.draft.extraProjectIds.filter(
                        (id) => id !== event.target.value,
                      ),
                    })
                  }
                >
                  {projects.map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {projects.length > 1 && (
              <div className="field">
                <span>Also concerns</span>
                <ProjectMultiSelect
                  label="Also concerns"
                  value={editor.draft.extraProjectIds}
                  exclude={editor.draft.projectId}
                  projects={projects}
                  disabled={busy}
                  onChange={(extraProjectIds) =>
                    changeProjects({
                      projectId: editor.draft.projectId,
                      extraProjectIds,
                    })
                  }
                />
              </div>
            )}
            {removal && (
              <div
                className="message element-move"
                role="alertdialog"
                aria-label="Move elements"
              >
                <p>
                  {(() => {
                    const count = rows.filter((row) =>
                      removal.removed.includes(row.projectId),
                    ).length;
                    return count === 1
                      ? "1 element belongs to "
                      : `${count} elements belong to `;
                  })()}
                  {removal.removed
                    .map((id) => projects.find((p) => p.id === id)?.name)
                    .join(", ")}
                  . Move them to:
                </p>
                <div className="actions">
                  <select
                    aria-label="Move elements to"
                    value={removal.target}
                    onChange={(event) =>
                      setRemoval({ ...removal, target: event.target.value })
                    }
                  >
                    {[
                      removal.change.projectId,
                      ...removal.change.extraProjectIds,
                    ].map((id) => (
                      <option key={id} value={id}>
                        {projects.find((p) => p.id === id)?.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="button"
                    onClick={() => {
                      setRows(
                        rows.map((row) =>
                          removal.removed.includes(row.projectId)
                            ? { ...row, projectId: removal.target }
                            : row,
                        ),
                      );
                      patch(removal.change);
                      setRemoval(null);
                    }}
                  >
                    Move and remove project
                  </button>
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() => setRemoval(null)}
                  >
                    Keep project
                  </button>
                </div>
              </div>
            )}
            {!notesOnly && (
              <label className="field" htmlFor={`${prefix}-category`}>
                Category
                <select
                  id={`${prefix}-category`}
                  aria-label="Category"
                  value={editor.draft.category}
                  disabled={busy}
                  onChange={(event) =>
                    patch({ category: event.target.value as Category })
                  }
                >
                  {eventCategories.map((item) => (
                    <option key={item} value={item}>
                      {categoryLabels[item]}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="field" htmlFor={`${prefix}-title`}>
              Title
              <input
                id={`${prefix}-title`}
                autoFocus
                value={editor.draft.title}
                placeholder={notesOnly ? "Untitled note" : "Untitled event"}
                disabled={busy}
                onChange={(event) => patch({ title: event.target.value })}
              />
            </label>
            <label className="field" htmlFor={`${prefix}-date`}>
              Date
              <input
                id={`${prefix}-date`}
                type="date"
                value={editor.draft.date}
                disabled={busy}
                onChange={(event) => patch({ date: event.target.value })}
              />
            </label>
            {!notesOnly && (
              <label className="field" htmlFor={`${prefix}-time`}>
                Time (optional)
                <input
                  id={`${prefix}-time`}
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="HH:mm"
                  maxLength={5}
                  value={editor.draft.time}
                  disabled={busy}
                  onChange={(event) => patch({ time: event.target.value })}
                />
              </label>
            )}
          </div>
          {withElements && elementData && (
            <EventElements
              ref={elementsArea}
              rows={rows}
              projects={[
                editor.draft.projectId,
                ...editor.draft.extraProjectIds,
              ]
                .map((id) => projects.find((p) => p.id === id))
                .filter((p): p is Project => Boolean(p))}
              names={personNames(elementData)}
              today={today}
              busy={busy}
              onChange={setRows}
            />
          )}
          <MarkdownEditor
            ref={noteEditor}
            key={editor.original?.id || "new"}
            id={`${prefix}-note`}
            value={editor.draft.note}
            disabled={busy}
          />
          {noteError && <p role="alert">{noteError}</p>}
          <div className="actions">
            <button className="button" disabled={busy}>
              Save
            </button>
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={() => (detailOnly ? onClose?.() : setEditor(null))}
            >
              Cancel
            </button>
            {editor.original && (
              <button
                type="button"
                className="button danger"
                disabled={busy}
                aria-label={`Delete ${itemLabel} ${editor.original.title}`}
                onClick={() => {
                  try {
                    const note =
                      noteEditor.current?.read() ?? editor.draft.note;
                    patch({ note });
                    setDeleting(editor.original || null);
                  } catch (error) {
                    setNoteError(
                      error instanceof Error
                        ? error.message
                        : "Unable to read the note.",
                    );
                  }
                }}
              >
                Delete {itemLabel}
              </button>
            )}
          </div>
        </form>
      )}
      {deleting && (
        <div className="delete-confirm" role="alert">
          <p>
            Delete {itemLabel} “{deleting.title}”?
          </p>
          <div className="actions">
            <button
              className="button danger"
              disabled={busy}
              onClick={async () => {
                if (await onChange({ type: "event.delete", id: deleting.id })) {
                  setDeleting(null);
                  setEditor(null);
                  if (detailOnly) onClose?.();
                }
              }}
            >
              Move to trash
            </button>
            <button
              className="button secondary"
              disabled={busy}
              onClick={() => setDeleting(null)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
      {!detailOnly && (
        <>
          {visible.length === 0 && (
            <p className="empty">
              {search.trim()
                ? `No ${notesOnly ? "notes" : "events"} match this search and filter.`
                : preview && !notesOnly
                  ? "No upcoming events. Open All events to see past entries."
                  : notesOnly
                    ? "No notes yet."
                    : category
                      ? `No events in ${categoryLabels[category]}.`
                      : "No events yet."}
              {!search.trim() &&
                !events.some(
                  (e) => (e.category === "Notiz") === Boolean(notesOnly),
                ) &&
                projects.length > 0 && (
                  <>
                    {" "}
                    <button
                      className="button secondary"
                      onClick={() => openNewItem(itemKind, projectId)}
                    >
                      {notesOnly
                        ? "Add your first note"
                        : "Add your first event"}
                    </button>
                  </>
                )}
            </p>
          )}
          <ul className={timeline ? "item-list timeline" : "item-list"}>
            {timeline ? (
              <>
                {future.map(renderEvent)}
                {marker}
                {past.map(renderEvent)}
              </>
            ) : notesOnly || preview ? (
              visible.map(renderEvent)
            ) : (
              // Upcoming first (next entry on top), then a divider, then the past.
              <>
                {ordered.upcoming.map(renderEvent)}
                {ordered.past.length > 0 && (
                  <li key="past-divider" className="today-marker past-divider">
                    Past · before {formatDate(today)}
                  </li>
                )}
                {ordered.past.map(renderEvent)}
              </>
            )}
          </ul>
        </>
      )}
    </section>
  );
}
