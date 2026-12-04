import {
  Calendar,
  Flag,
  Gavel,
  Mail,
  Phone,
  StickyNote,
  Users,
  type LucideIcon,
} from "lucide-react";
import { formatDate } from "../domain/queries";
import type { Category, ProjectEvent } from "../domain/types";
import { openItem } from "./itemNavigation";
import { eventCategoryLabels } from "./labels";

const icons: Record<Category, LucideIcon> = {
  Meeting: Users,
  Telefonat: Phone,
  Milestone: Flag,
  Beschluss: Gavel,
  Mail: Mail,
  Notiz: StickyNote,
};

export const categoryIcon = (category: Category): LucideIcon =>
  icons[category] ?? Calendar;

/**
 * Small, unobtrusive reference to the event an element came from: type
 * icon, date and title. A click opens the event with all its elements.
 */
export function EventRef({
  event,
  disabled,
}: {
  event: ProjectEvent;
  disabled?: boolean;
}) {
  const Icon = categoryIcon(event.category);
  return (
    <button
      type="button"
      className="event-ref"
      disabled={disabled}
      title={`${eventCategoryLabels[event.category]} on ${formatDate(event.date)}: open event`}
      aria-label={`Open event ${event.title}`}
      onClick={() => openItem("event", event.id)}
    >
      <Icon size={12} aria-hidden="true" />
      <span className="event-ref-date">{formatDate(event.date)}</span>
      <span className="event-ref-title">{event.title}</span>
    </button>
  );
}
