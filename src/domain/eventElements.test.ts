import { describe, expect, it } from "vitest";
import {
  draftElements,
  elementRecords,
  newDraftElement,
} from "./eventElements";
import type { EventItem, Todo } from "./types";

const at = "2026-12-01T00:00:00.000Z";
const task: Todo = {
  id: "t",
  createdAt: at,
  updatedAt: at,
  rev: 3,
  projectId: "p",
  title: "Angebot anfordern",
  completed: false,
  doNext: true,
  eventId: "e",
  owner: "Thomas",
  order: 1,
};
const info: EventItem = {
  id: "i",
  createdAt: at,
  updatedAt: at,
  eventId: "e",
  projectId: "p",
  kind: "info",
  text: "Budget frei",
  order: 0,
};
const data = { todos: [task], eventItems: [info] };

describe("Elemente im Editor", () => {
  it("liest Aufgaben und Items des Events in ihrer Reihenfolge", () => {
    const rows = draftElements(data, "e");
    expect(rows.map((row) => [row.kind, row.text, row.person])).toEqual([
      ["info", "Budget frei", ""],
      ["task", "Angebot anfordern", "Thomas"],
    ]);
    expect(draftElements(data, "other")).toEqual([]);
  });

  it("lässt unveränderte Datensätze unberührt und nummeriert neu", () => {
    const rows = draftElements(data, "e");
    const result = elementRecords(rows, "e", "2026-12-04T00:00:00.000Z");
    expect(result.items[0]).toBe(info);
    expect(result.todos[0]).toBe(task);
  });

  it("übernimmt Änderungen, entfernt leere Zeilen und setzt Felder sauber", () => {
    const rows = draftElements(data, "e");
    rows[1] = {
      ...rows[1],
      completed: true,
      person: " ",
      dueDate: "2026-12-15",
    };
    const decision = {
      ...newDraftElement("decision", "p"),
      text: " Pilot im Januar ",
      person: "COPIL",
    };
    const empty = newDraftElement("info", "p");
    const now = "2026-12-04T00:00:00.000Z";
    const result = elementRecords([...rows, empty, decision], "e", now);
    const saved = result.todos[0];
    expect(saved).toMatchObject({
      id: "t",
      rev: 3,
      completed: true,
      dueDate: "2026-12-15",
      updatedAt: now,
      order: 1,
    });
    expect(saved).not.toHaveProperty("owner");
    expect(saved).not.toHaveProperty("doNext");
    expect(result.items).toHaveLength(2);
    expect(result.items[1]).toMatchObject({
      id: decision.id,
      kind: "decision",
      text: "Pilot im Januar",
      decidedBy: "COPIL",
      eventId: "e",
      order: 2,
      // Never created after its own update time.
      createdAt: now,
      updatedAt: now,
    });
  });

  it("macht aus einer Info, deren Art zur Aufgabe wechselt, eine neue Aufgabe", () => {
    const [row] = draftElements(data, "e");
    const result = elementRecords([{ ...row, kind: "task" }], "e", at);
    expect(result.items).toEqual([]);
    expect(result.todos[0].id).not.toBe(row.id);
    expect(result.todos[0]).toMatchObject({
      title: "Budget frei",
      eventId: "e",
    });
  });
});
