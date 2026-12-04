import { AUTO_PROJECT_NUMBER } from "./types";
import type { AppData, Base, RecordKind, Tombstone } from "./types";

/** Deletions are kept this long so they can be restored and reach other devices. */
export const TOMBSTONE_RETENTION_DAYS = 60;
const DAY = 24 * 60 * 60 * 1000;

type Collection =
  | "projectCategories"
  | "projects"
  | "links"
  | "quickLinks"
  | "todos"
  | "events"
  | "eventItems";
export const collectionByKind: Record<RecordKind, Collection> = {
  category: "projectCategories",
  project: "projects",
  link: "links",
  quicklink: "quickLinks",
  todo: "todos",
  event: "events",
  eventItem: "eventItems",
};
export const kindOrder: RecordKind[] = [
  "category",
  "project",
  "link",
  "quicklink",
  "todo",
  "event",
  "eventItem",
];

/** Structural comparison that ignores the sync version counter. */
export function sameContent(a: unknown, b: unknown, ignoreRev = true): boolean {
  const strip = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(strip)
      : value && typeof value === "object"
        ? Object.fromEntries(
            Object.entries(value as Record<string, unknown>)
              .filter(
                ([key, v]) => (!ignoreRev || key !== "rev") && v !== undefined,
              )
              .sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))
              .map(([key, v]) => [key, strip(v)]),
          )
        : value;
  return JSON.stringify(strip(a)) === JSON.stringify(strip(b));
}

/** A purged tombstone no longer holds the record, only the fact of deletion. */
export const isRestorable = (tombstone: Tombstone) =>
  Object.keys(tombstone.record).length > 1;

export function dropExpired(tombstones: Tombstone[], now: Date): Tombstone[] {
  const limit = now.getTime() - TOMBSTONE_RETENTION_DAYS * DAY;
  return tombstones.filter((item) => Date.parse(item.deletedAt) >= limit);
}

/**
 * Turns the difference between two states into sync metadata: changed records
 * get a higher version, removed ones leave a tombstone. Restored records
 * continue above their tombstone so that they win over the deletion.
 */
export function stamp(before: AppData, after: AppData, now: Date): AppData {
  const stamp = now.toISOString();
  const tombstones = new Map(after.tombstones.map((item) => [item.id, item]));
  const previous = new Map(before.tombstones.map((item) => [item.id, item]));
  const removedProjects = new Set(
    before.projects
      .filter((p) => !after.projects.some((q) => q.id === p.id))
      .map((p) => p.id),
  );
  const removedEvents = new Set(
    before.events
      .filter((e) => !after.events.some((f) => f.id === e.id))
      .map((e) => e.id),
  );
  /** Project or event whose removal took this record along. */
  const groupOf = (item: Base): string | undefined => {
    const row = item as Base & {
      projectId?: string;
      projectIds?: string[];
      eventId?: string;
    };
    if (row.projectId && removedProjects.has(row.projectId))
      return row.projectId;
    const project = row.projectIds?.find((id) => removedProjects.has(id));
    if (project) return project;
    if (row.eventId && removedEvents.has(row.eventId)) return row.eventId;
    return undefined;
  };
  const result: AppData = { ...after };
  for (const kind of kindOrder) {
    const name = collectionByKind[kind];
    const old = new Map<string, Base>(
      (before[name] as Base[]).map((item) => [item.id, item]),
    );
    const next = new Map<string, Base>();
    for (const item of after[name] as Base[]) {
      const existing = old.get(item.id);
      if (existing && sameContent(existing, item)) {
        next.set(item.id, existing);
        continue;
      }
      const dead = previous.get(item.id);
      const rev = existing
        ? (existing.rev ?? 0) + 1
        : dead
          ? dead.rev + 1
          : (item.rev ?? 1);
      next.set(item.id, { ...item, rev });
      tombstones.delete(item.id);
    }
    for (const [id, item] of old) {
      if (next.has(id)) continue;
      const known = tombstones.get(id);
      if (known && known.rev >= (item.rev ?? 0)) continue;
      const group = groupOf(item);
      tombstones.set(id, {
        kind,
        id,
        rev: item.rev ?? 0,
        deletedAt: stamp,
        ...(group ? { group } : {}),
        record: item as unknown as Record<string, unknown>,
      });
    }
    (result as unknown as Record<string, unknown>)[name] = [...next.values()];
  }
  result.tombstones = dropExpired([...tombstones.values()], now);
  return result;
}

type Row = Record<string, unknown>;
const idsOf = (value: unknown) =>
  Array.isArray(value) ? (value as string[]) : [];

/**
 * Moves a deleted record (and, for a project or an event, its dependants)
 * back. Dependants that no longer fit (their event or project is gone) stay
 * in the trash; a restored project rejoins the events its elements belong to.
 */
export function restore(data: AppData, id: string, now: Date): AppData {
  const dead = data.tombstones.find((item) => item.id === id);
  if (!dead) throw new Error("This item is no longer in the trash.");
  if (!isRestorable(dead))
    throw new Error("This item was permanently deleted.");
  if (dead.conflict) return restoreConflict(data, dead, now);
  if (dead.kind === "brainstorm") throw new Error("Unknown trash entry.");
  const projectIds = new Set(data.projects.map((p) => p.id));
  if (dead.kind === "project") projectIds.add(dead.id);
  if (
    (dead.kind === "link" ||
      dead.kind === "todo" ||
      dead.kind === "eventItem") &&
    !projectIds.has(String(dead.record.projectId))
  )
    throw new Error("Restore the project first.");
  if (
    dead.kind === "event" &&
    !idsOf(dead.record.projectIds).some((p) => projectIds.has(p))
  )
    throw new Error("Restore the project first.");
  if (dead.kind === "eventItem") {
    const event = data.events.find((e) => e.id === dead.record.eventId);
    if (!event) throw new Error("Restore the event first.");
    if (!event.projectIds.includes(String(dead.record.projectId)))
      throw new Error("The project is no longer part of the event.");
  }
  if (
    dead.kind === "category" &&
    data.projectCategories.some(
      (c) =>
        c.name.trim().toLocaleLowerCase("de") ===
        String(dead.record.name).trim().toLocaleLowerCase("de"),
    )
  )
    throw new Error("A category with this name already exists.");
  const group =
    dead.kind === "project" || dead.kind === "event"
      ? data.tombstones.filter(
          (item) => item.group === id && isRestorable(item),
        )
      : [];
  const stamp = now.toISOString();
  const fresh = (item: Tombstone): Row => ({
    ...item.record,
    updatedAt: stamp,
  });

  // Events: the live ones plus those coming back, limited to live projects.
  const events = new Map<string, Row>(
    data.events.map((e) => [e.id, e as unknown as Row]),
  );
  const back: Tombstone[] = [dead];
  for (const item of [dead, ...group].filter((t) => t.kind === "event")) {
    const record = fresh(item);
    record.projectIds = idsOf(record.projectIds).filter((p) =>
      projectIds.has(p),
    );
    if (!idsOf(record.projectIds).length) continue;
    events.set(item.id, record);
    if (item !== dead) back.push(item);
  }
  const rest = [dead, ...group].filter((t) => t !== dead && t.kind !== "event");
  const restored = new Map<string, Row>();
  for (const item of [dead, ...rest]) {
    if (item.kind === "event") continue;
    const record = fresh(item);
    if (item.kind === "eventItem" || item.kind === "todo") {
      const eventId = record.eventId as string | undefined;
      const event = eventId ? events.get(eventId) : undefined;
      if (eventId && !event) {
        if (item.kind === "eventItem") continue; // its event stays deleted
        delete record.eventId;
      }
      if (
        event &&
        !idsOf(event.projectIds).includes(String(record.projectId))
      ) {
        if (dead.kind !== "project" || record.projectId !== dead.id) {
          if (item.kind === "eventItem") continue;
          delete record.eventId;
        } else {
          // The restored project rejoins the event its element belongs to.
          events.set(event.id as string, {
            ...event,
            projectIds: [...idsOf(event.projectIds), dead.id],
            updatedAt: stamp,
          });
        }
      }
    }
    restored.set(item.id, record);
    if (item !== dead) back.push(item);
  }

  const taken = new Set(data.projects.map((p) => p.number));
  const result: AppData = {
    ...data,
    tombstones: data.tombstones.filter(
      (item) => !back.some((b) => b.id === item.id),
    ),
    events: [...events.values()] as never,
  };
  for (const item of back) {
    if (item.kind === "event") continue;
    const name = collectionByKind[item.kind as RecordKind];
    const record = restored.get(item.id)!;
    if (item.kind === "project" && taken.has(Number(record.number))) {
      record.number = Math.max(AUTO_PROJECT_NUMBER, ...taken) + 1;
    }
    if (
      item.kind === "project" &&
      record.categoryId !== undefined &&
      !result.projectCategories.some((c) => c.id === record.categoryId)
    )
      delete record.categoryId;
    if (item.kind === "project") taken.add(Number(record.number));
    (result as unknown as Record<string, unknown[]>)[name] = [
      ...(result[name] as unknown[]),
      record,
    ];
  }
  return result;
}

/** Label of the field that names a record, used for copies and the trash list. */
const nameField = ["title", "name", "label", "text"] as const;

/**
 * Brings a replaced local version back as a copy next to the version that won:
 * records get a new id, the brainstorm text is appended to the current one.
 */
function restoreConflict(data: AppData, dead: Tombstone, now: Date): AppData {
  const tombstones = data.tombstones.filter((item) => item.id !== dead.id);
  const stamp = now.toISOString();
  if (dead.kind === "brainstorm") {
    const lost = String(dead.record.text ?? "");
    const text = data.brainstorm.text.trim()
      ? `${data.brainstorm.text.replace(/\s+$/, "")}\n\n---\n\n${lost}`
      : lost;
    return {
      ...data,
      tombstones,
      brainstorm: {
        text,
        revision: data.brainstorm.revision + 1,
        updatedAt: stamp,
      },
    };
  }
  const projectId = dead.record.projectId;
  const live = new Set(data.projects.map((p) => p.id));
  if (dead.kind === "link" || dead.kind === "todo" || dead.kind === "eventItem")
    if (!live.has(String(projectId)))
      throw new Error("The project of this item no longer exists.");
  const extra: Record<string, unknown> = {};
  if (dead.kind === "event") {
    const ids = idsOf(dead.record.projectIds).filter((p) => live.has(p));
    if (!ids.length)
      throw new Error("The project of this item no longer exists.");
    extra.projectIds = ids;
  }
  if (dead.kind === "eventItem" || dead.kind === "todo") {
    const event = data.events.find((e) => e.id === dead.record.eventId);
    const fits = event?.projectIds.includes(String(projectId));
    if (dead.kind === "eventItem" && !fits)
      throw new Error("The event of this item no longer exists.");
    if (dead.kind === "todo" && dead.record.eventId !== undefined && !fits)
      extra.eventId = undefined;
  }
  const record: Record<string, unknown> = {
    ...dead.record,
    ...extra,
    id: crypto.randomUUID(),
    createdAt: stamp,
    updatedAt: stamp,
  };
  delete record.rev;
  if ("eventId" in extra) delete record.eventId;
  const field = nameField.find((key) => typeof record[key] === "string");
  if (field) record[field] = `${record[field]} (other version)`;
  if (dead.kind === "project")
    record.number =
      Math.max(AUTO_PROJECT_NUMBER, ...data.projects.map((p) => p.number)) + 1;
  const name = collectionByKind[dead.kind];
  return {
    ...data,
    tombstones,
    [name]: [...(data[name] as unknown[]), record],
  };
}
