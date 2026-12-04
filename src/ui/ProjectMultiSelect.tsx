import { X } from "lucide-react";
import type { Project } from "../domain/types";

/**
 * Further projects as removable chips plus a dropdown to add another one.
 * `exclude` is the main project, chosen in its own field.
 */
export function ProjectMultiSelect({
  label,
  value,
  exclude,
  projects,
  disabled,
  onChange,
}: {
  label: string;
  value: string[];
  exclude?: string;
  projects: Project[];
  disabled?: boolean;
  onChange: (value: string[]) => void;
}) {
  const chosen = value
    .map((projectId) => projects.find((p) => p.id === projectId))
    .filter((project): project is Project => Boolean(project));
  const available = projects.filter(
    (p) => p.id !== exclude && !value.includes(p.id),
  );
  return (
    <div className="project-multi-select" role="group" aria-label={label}>
      {chosen.length > 0 && (
        <ul className="project-chips">
          {chosen.map((project) => (
            <li key={project.id} className="project-chip">
              <span>{project.name}</span>
              <button
                type="button"
                className="icon-button"
                aria-label={`Remove project ${project.name}`}
                title={`Remove ${project.name}`}
                disabled={disabled}
                onClick={() =>
                  onChange(
                    value.filter((projectId) => projectId !== project.id),
                  )
                }
              >
                <X size={14} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {available.length > 0 && (
        <select
          aria-label="Add project"
          value=""
          disabled={disabled}
          onChange={(event) => {
            if (event.target.value) onChange([...value, event.target.value]);
          }}
        >
          <option value="">Add project …</option>
          {available.map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
        </select>
      )}
      {available.length === 0 && chosen.length === 0 && (
        <span className="muted">No other projects</span>
      )}
    </div>
  );
}
