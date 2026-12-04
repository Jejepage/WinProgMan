import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { demoData } from "../domain/demo";
import {
  AUTO_PROJECT_NUMBER,
  metadata,
  type AppData,
  type EventItem,
  type ExportEnvelope,
  type ProjectEvent,
  type Todo,
} from "../domain/types";
import { mergeData } from "../sync/merge";
import { findConflicts } from "../sync/conflicts";
import { IndexedDbProjectStore } from "./IndexedDbProjectStore";
import { validateData, validateImport } from "./validation";

const store = () => new IndexedDbProjectStore(`items-${crypto.randomUUID()}`);

/** Demo data plus one event for both projects with a task and two items. */
function fixture() {
  const data = demoData();
  const [a, b] = data.projects;
  const event: ProjectEvent = {
    ...metadata(),
    projectIds: [a.id, b.id],
    source: "manual",
    category: "Meeting",
    title: "Steuerungsrunde",
    date: "2026-12-04",
  };
  const task: Todo = {
    ...metadata(),
    projectId: a.id,
    title: "Angebot anfordern",
    completed: false,
    eventId: event.id,
    owner: "Thomas",
    order: 1,
  };
  const info: EventItem = {
    ...metadata(),
    eventId: event.id,
    projectId: a.id,
    kind: "info",
    text: "Budget ist freigegeben",
    order: 0,
  };
  const decision: EventItem = {
    ...metadata(),
    eventId: event.id,
    projectId: b.id,
    kind: "decision",
    text: "Pilot startet im Januar",
    decidedBy: "COPIL",
    order: 2,
  };
  data.events.push(event);
  data.todos.push(task);
  data.eventItems.push(info, decision);
  return { data, a, b, event, task, info, decision };
}
const envelope = (data: AppData): ExportEnvelope => ({
  ...data,
  schemaVersion: 7,
  exportedAt: new Date().toISOString(),
});
async function loaded(data: AppData) {
  const s = store();
  await s.importData(envelope(data));
  return s;
}

describe("Format 7", () => {
  it("hebt Format 6 an: projectIds aus projectId, leere eventItems, auch im Papierkorb", () => {
    const { data } = fixture();
    const v6 = {
      ...data,
      schemaVersion: 6,
      exportedAt: new Date().toISOString(),
      todos: data.todos.map(
        ({ eventId: _e, owner: _o, order: _r, ...todo }) => todo,
      ),
      events: data.events.map(({ projectIds, source: _s, ...event }) => ({
        ...event,
        projectId: projectIds[0],
      })),
      tombstones: [
        {
          kind: "event",
          id: "gone",
          rev: 1,
          deletedAt: new Date().toISOString(),
          record: { id: "gone", projectId: data.projects[0].id, title: "x" },
        },
      ],
    } as Record<string, unknown>;
    delete v6.eventItems;
    const migrated = validateImport(v6);
    expect(migrated.schemaVersion).toBe(7);
    expect(migrated.eventItems).toEqual([]);
    expect(migrated.events.every((e) => e.projectIds.length === 1)).toBe(true);
    expect(migrated.events[0]).not.toHaveProperty("projectId");
    expect(migrated.tombstones[0].record).toEqual({
      id: "gone",
      projectIds: [data.projects[0].id],
      title: "x",
    });
    // Stored data without eventItems counts as format 6 as well.
    const { eventItems: _items, ...stored } = v6 as unknown as AppData;
    expect(validateData(stored).eventItems).toEqual([]);
  });

  it("erhält Events mit mehreren Projekten, Elemente und neue Aufgabenfelder im Roundtrip", () => {
    const { data } = fixture();
    const value = envelope(data);
    expect(validateImport(JSON.parse(JSON.stringify(value)))).toEqual(value);
  });

  it.each([
    [
      "Event ohne Projekt",
      (f: ReturnType<typeof fixture>) => {
        f.event.projectIds = [];
      },
      "projectIds",
    ],
    [
      "doppeltes Projekt",
      (f: ReturnType<typeof fixture>) => {
        f.event.projectIds = [f.a.id, f.a.id];
      },
      "doppelt",
    ],
    [
      "unbekannte Quelle",
      (f: ReturnType<typeof fixture>) => {
        (f.event as { source: string }).source = "fax";
      },
      "source",
    ],
    [
      "Element mit Projekt außerhalb des Events",
      (f: ReturnType<typeof fixture>) => {
        f.event.projectIds = [f.a.id];
      },
      "Projekt gehört nicht zum Ereignis",
    ],
    [
      "Aufgabe mit unbekanntem Event",
      (f: ReturnType<typeof fixture>) => {
        f.task.eventId = "fehlt";
      },
      "Ereignis existiert nicht",
    ],
    [
      "Element ohne Text",
      (f: ReturnType<typeof fixture>) => {
        f.info.text = " ";
      },
      "text",
    ],
    [
      "unbekannte Elementart",
      (f: ReturnType<typeof fixture>) => {
        (f.info as { kind: string }).kind = "aufgabe";
      },
      "Elementart",
    ],
    [
      "Verantwortlicher mit Leerzeichen",
      (f: ReturnType<typeof fixture>) => {
        f.task.owner = " Thomas";
      },
      "owner",
    ],
  ])("weist %s ab", (_name, mutate, message) => {
    const f = fixture();
    mutate(f);
    expect(() => validateImport(envelope(f.data))).toThrow(message);
  });

  it("weist neue Felder in Format 6 ab", () => {
    const { data } = fixture();
    expect(() =>
      validateImport({ ...envelope(data), schemaVersion: 6 }),
    ).toThrow("Unbekanntes Feld");
  });
});

describe("Events mit Elementen im Speicher", () => {
  it("löscht ein Event mit Elementen gemeinsam und stellt es gemeinsam wieder her", async () => {
    const f = fixture();
    const s = await loaded(f.data);
    await s.apply({ type: "event.delete", id: f.event.id });
    let now = await s.load();
    expect(now.events.some((e) => e.id === f.event.id)).toBe(false);
    expect(now.todos.some((t) => t.id === f.task.id)).toBe(false);
    expect(now.eventItems).toEqual([]);
    const group = now.tombstones.filter((t) => t.group === f.event.id);
    expect(group.map((t) => t.kind).sort()).toEqual([
      "eventItem",
      "eventItem",
      "todo",
    ]);
    await s.apply({ type: "trash.restore", id: f.event.id });
    now = await s.load();
    expect(now.events.find((e) => e.id === f.event.id)?.projectIds).toEqual([
      f.a.id,
      f.b.id,
    ]);
    expect(now.todos.find((t) => t.id === f.task.id)?.eventId).toBe(f.event.id);
    expect(now.eventItems).toHaveLength(2);
    expect(now.tombstones.filter((t) => t.group === f.event.id)).toEqual([]);
  });

  it("entfernt beim Löschen eines Projekts nur dieses Projekt aus Events mit weiteren Projekten", async () => {
    const f = fixture();
    const s = await loaded(f.data);
    await s.apply({ type: "project.delete", id: f.a.id });
    const now = await s.load();
    const event = now.events.find((e) => e.id === f.event.id);
    expect(event?.projectIds).toEqual([f.b.id]);
    expect(now.eventItems.map((i) => i.id)).toEqual([f.decision.id]);
    expect(now.todos.some((t) => t.id === f.task.id)).toBe(false);
    // Events that only had this project went along, as before.
    expect(now.events.every((e) => e.projectIds.includes(f.b.id))).toBe(true);
    expect(now.tombstones.find((t) => t.id === f.info.id)?.group).toBe(f.a.id);

    // Restoring the project brings it back into the event of its elements.
    await s.apply({ type: "trash.restore", id: f.a.id });
    const back = await s.load();
    expect(back.events.find((e) => e.id === f.event.id)?.projectIds).toEqual([
      f.b.id,
      f.a.id,
    ]);
    expect(back.eventItems).toHaveLength(2);
    expect(back.todos.find((t) => t.id === f.task.id)?.eventId).toBe(
      f.event.id,
    );
  });

  it("verlangt das Event vor dem Wiederherstellen eines einzelnen Elements", async () => {
    const f = fixture();
    const s = await loaded(f.data);
    await s.apply({ type: "eventItem.delete", id: f.info.id });
    await s.apply({ type: "event.delete", id: f.event.id });
    await expect(
      s.apply({ type: "trash.restore", id: f.info.id }),
    ).rejects.toThrow("Restore the event first");
    await s.apply({ type: "trash.restore", id: f.event.id });
    await s.apply({ type: "trash.restore", id: f.info.id });
    expect((await s.load()).eventItems).toHaveLength(2);
  });

  it("speichert Event, Aufgaben und Elemente atomar und ersetzt die alte Menge", async () => {
    const f = fixture();
    const s = await loaded(f.data);
    const extra: EventItem = {
      ...metadata(),
      eventId: f.event.id,
      projectId: f.b.id,
      kind: "info",
      text: "Neue Info",
      order: 3,
    };
    await s.apply({
      type: "event.saveWithElements",
      value: { ...f.event, title: "Geändert" },
      todos: [{ ...f.task, completed: true }],
      items: [f.decision, extra],
    });
    const now = await s.load();
    expect(now.events.find((e) => e.id === f.event.id)?.title).toBe("Geändert");
    expect(now.todos.find((t) => t.id === f.task.id)?.completed).toBe(true);
    expect(now.eventItems.map((i) => i.text).sort()).toEqual([
      "Neue Info",
      "Pilot startet im Januar",
    ]);
    expect(now.tombstones.some((t) => t.id === f.info.id)).toBe(true);
  });

  it("lehnt das Entfernen eines Projekts ab, solange Elemente dazu gehören", async () => {
    const f = fixture();
    const s = await loaded(f.data);
    const before = await s.load();
    await expect(
      s.apply({
        type: "event.save",
        value: { ...f.event, projectIds: [f.b.id] },
      }),
    ).rejects.toThrow("Assign them to another project first");
    await expect(
      s.apply({
        type: "eventItem.save",
        value: { ...f.info, projectId: "fehlt" },
      }),
    ).rejects.toThrow("not part of the event");
    expect(await s.load()).toEqual(before);
    // With the elements moved along, removing the project is fine.
    await s.apply({
      type: "event.saveWithElements",
      value: { ...f.event, projectIds: [f.b.id] },
      todos: [{ ...f.task, projectId: f.b.id }],
      items: [{ ...f.info, projectId: f.b.id }, f.decision],
    });
    expect(
      (await s.load()).events.find((e) => e.id === f.event.id)?.projectIds,
    ).toEqual([f.b.id]);
  });

  it("legt neue Projekte eines importierten Events atomar mit an", async () => {
    const f = fixture();
    const s = await loaded(f.data);
    const project = (name: string) => ({
      ...metadata(),
      number: AUTO_PROJECT_NUMBER,
      name,
      description: "",
      status: "Aktiv" as const,
    });
    const neu = project("Neues Projekt");
    const unused = project("Nicht verwendet");
    const event: ProjectEvent = {
      ...metadata(),
      projectIds: [f.a.id, neu.id],
      source: "json",
      category: "Meeting",
      title: "Import",
      date: "2026-12-04",
    };
    const item: EventItem = {
      ...metadata(),
      eventId: event.id,
      projectId: neu.id,
      kind: "decision",
      text: "Beschlossen",
      order: 0,
    };
    // An unknown project without newProjects is rejected and nothing changes.
    const before = await s.load();
    await expect(
      s.apply({
        type: "event.saveWithElements",
        value: event,
        todos: [],
        items: [item],
      }),
    ).rejects.toThrow();
    expect(await s.load()).toEqual(before);

    await s.apply({
      type: "event.saveWithElements",
      value: event,
      todos: [],
      items: [item],
      newProjects: [neu, unused],
    });
    const now = await s.load();
    const created = now.projects.find((p) => p.id === neu.id);
    expect(created?.number).toBe(
      Math.max(...before.projects.map((p) => p.number)) + 1,
    );
    expect(created?.rev).toBeGreaterThan(0);
    expect(now.eventItems.find((i) => i.id === item.id)?.projectId).toBe(
      neu.id,
    );
    // Project numbers stay unique.
    expect(new Set(now.projects.map((p) => p.number)).size).toBe(
      now.projects.length,
    );
  });

  it("exportiert Format 7", async () => {
    const s = await loaded(fixture().data);
    expect((await s.exportData()).schemaVersion).toBe(7);
  });
});

describe("Sync mit Elementen", () => {
  const now = new Date();
  const stamped = async (data: AppData) => (await loaded(data)).load();

  it("übernimmt neue Elemente von einem anderen Rechner", async () => {
    const f = fixture();
    const local = await stamped(f.data);
    const remote = structuredClone(local);
    remote.eventItems.push({
      ...metadata(),
      eventId: f.event.id,
      projectId: f.a.id,
      kind: "decision",
      text: "Remote",
      order: 5,
      rev: 1,
    });
    const merged = mergeData(local, [remote], now);
    expect(merged.eventItems).toHaveLength(3);
    expect(validateData(merged).eventItems).toHaveLength(3);
  });

  it("Bearbeitung schlägt Löschung: ein bearbeitetes Element belebt sein gelöschtes Event", async () => {
    const f = fixture();
    const s = await loaded(f.data);
    const base = await s.load();
    await s.apply({ type: "event.delete", id: f.event.id });
    const local = await s.load();
    const remote = structuredClone(base);
    const item = remote.eventItems.find((i) => i.id === f.info.id)!;
    item.text = "Später ergänzt";
    item.rev = (item.rev ?? 0) + 5;
    const merged = validateData(mergeData(local, [remote], now));
    expect(merged.events.some((e) => e.id === f.event.id)).toBe(true);
    expect(merged.eventItems.find((i) => i.id === f.info.id)?.text).toBe(
      "Später ergänzt",
    );
  });

  it("nimmt das Projekt eines Elements wieder ins Event auf, wenn es dort entfernt wurde", async () => {
    const f = fixture();
    const base = await stamped(f.data);
    const local = structuredClone(base);
    const event = local.events.find((e) => e.id === f.event.id)!;
    event.projectIds = [f.a.id];
    event.rev = (event.rev ?? 0) + 1;
    local.eventItems = local.eventItems.filter((i) => i.projectId === f.a.id);
    const remote = structuredClone(base);
    const decision = remote.eventItems.find((i) => i.id === f.decision.id)!;
    decision.text = "Bearbeitet";
    decision.rev = (decision.rev ?? 0) + 2;
    const merged = validateData(mergeData(local, [remote], now));
    expect(merged.events.find((e) => e.id === f.event.id)?.projectIds).toEqual([
      f.a.id,
      f.b.id,
    ]);
  });

  it("entfernt ein gelöschtes Projekt aus Events eines anderen Rechners", async () => {
    const f = fixture();
    const s = await loaded(f.data);
    const base = await s.load();
    await s.apply({ type: "project.delete", id: f.a.id });
    const local = await s.load();
    // The other computer still has the old state without new edits.
    const merged = validateData(mergeData(local, [base], now));
    expect(merged.projects.some((p) => p.id === f.a.id)).toBe(false);
    expect(merged.events.find((e) => e.id === f.event.id)?.projectIds).toEqual([
      f.b.id,
    ]);
    expect(merged.eventItems.map((i) => i.id)).toEqual([f.decision.id]);
  });

  it("meldet Konflikte auch für Elemente", async () => {
    const f = fixture();
    const base = await stamped(f.data);
    const local = structuredClone(base);
    const mine = local.eventItems.find((i) => i.id === f.info.id)!;
    mine.text = "Meine Fassung";
    mine.rev = (mine.rev ?? 0) + 1;
    const remote = structuredClone(base);
    const theirs = remote.eventItems.find((i) => i.id === f.info.id)!;
    theirs.text = "Andere Fassung";
    theirs.rev = (theirs.rev ?? 0) + 2;
    const found = findConflicts(
      local,
      base,
      [{ deviceName: "Laptop", data: remote }],
      now,
      "device-a",
    );
    expect(found.map((t) => t.kind)).toEqual(["eventItem"]);
  });
});
