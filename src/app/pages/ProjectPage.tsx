import { EventsPanel } from "../../features/events/EventsPanel";
import { OutlookDropZone } from "../../features/outlook/OutlookDropZone";
import { ProjectHeader } from "../../features/projects/ProjectHeader";
import { TodosPanel } from "../../features/todos/TodosPanel";
import { projectNumberLabel } from "../../ui/labels";
import { formatDate } from "../../domain/queries";
import { eventsOfProject } from "../../domain/eventElements";
import {
  ProjectItemsPanel,
  ProjectTimeline,
} from "../../features/projects/ProjectElements";
import type { AppData, DomainChange, Project } from "../../domain/types";
import type { QuickProjectFields } from "../../domain/projectFields";
import type { PanelShared } from "../types";

export function ProjectPage({
  data,
  projectId,
  busy,
  compact,
  shared,
  onChange,
  onDelete,
  onProjectFields,
  backLabel,
  onBack,
}: {
  data: AppData;
  projectId: string;
  busy: boolean;
  compact: boolean;
  shared: PanelShared;
  onChange: (change: DomainChange) => Promise<boolean>;
  onDelete: () => Promise<void>;
  onProjectFields: (project: Project, fields: QuickProjectFields) => void;
  /** Name of the view the page was opened from, e.g. "Dashboard". */
  backLabel: string;
  onBack: () => void;
}) {
  const project = data.projects.find((p) => p.id === projectId);
  if (!project)
    return (
      <section className="panel empty">
        This project no longer exists.
        <button className="text-button" onClick={onBack}>
          Back to {backLabel}
        </button>
      </section>
    );
  return (
    <>
      <button className="text-button breadcrumb" onClick={onBack}>
        ← {backLabel}
      </button>
      <OutlookDropZone
        projectId={project.id}
        events={data.events}
        today={shared.today}
        busy={busy}
      >
        <div className="project-workspace">
          <ProjectHeader
            key={project.id}
            project={project}
            projects={data.projects}
            projectCategories={data.projectCategories}
            links={data.links.filter((l) => l.projectId === project.id)}
            busy={busy}
            onChange={onChange}
            onDelete={onDelete}
            onQuickFields={(fields) => onProjectFields(project, fields)}
          />
          <div className="project-metadata">
            <span>{projectNumberLabel(project.number)}</span>
            <span>Created {formatDate(project.createdAt.slice(0, 10))}</span>
            <span>Updated {formatDate(project.updatedAt.slice(0, 10))}</span>
            <span>
              {
                data.todos.filter(
                  (t) => t.projectId === project.id && t.completed,
                ).length
              }{" "}
              / {data.todos.filter((t) => t.projectId === project.id).length}{" "}
              tasks completed
            </span>
          </div>
          <div className="detail-columns project-elements">
            <TodosPanel
              key={`todo-${project.id}`}
              {...shared}
              heading="Open tasks"
              projectId={project.id}
              todos={data.todos.filter((t) => t.projectId === project.id)}
            />
            <ProjectItemsPanel
              key={`decisions-${project.id}`}
              data={data}
              projectId={project.id}
              kind="decision"
              busy={busy}
            />
            <ProjectItemsPanel
              key={`infos-${project.id}`}
              data={data}
              projectId={project.id}
              kind="info"
              busy={busy}
            />
            <ProjectTimeline
              key={`timeline-${project.id}`}
              data={data}
              project={project}
              today={shared.today}
              busy={busy}
            />
            <EventsPanel
              key={`notes-${project.id}`}
              {...shared}
              compactPreview={compact}
              notesOnly
              projectId={project.id}
              events={eventsOfProject(data.events, project.id)}
            />
          </div>
        </div>
      </OutlookDropZone>
    </>
  );
}
