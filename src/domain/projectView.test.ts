import { describe, expect, it } from "vitest";
import {
  elementCounts,
  matchesOwnerFilter,
  projectItems,
  projectListText,
  projectTimeline,
  waitingFor,
} from "./projectView";
import type { EventItem, Project, ProjectEvent, Todo } from "./types";

const at = "2026-12-01T00:00:00.000Z";
const event = (
  id: string,
  date: string,
  projectIds = ["p"],
  extra: Partial<ProjectEvent> = {},
): ProjectEvent => ({
  id,
  createdAt: at,
  updatedAt: at,
  projectIds,
  category: "Meeting",
  title: `Event ${id}`,
  date,
  ...extra,
});
const item = (
  id: string,
  eventId: string,
  kind: EventItem["kind"],
  projectId = "p",
  order = 0,
): EventItem => ({
  id,
  createdAt: at,
  updatedAt: at,
  eventId,
  projectId,
  kind,
  text: `Text ${id}`,
  order,
});
const todo = (id: string, extra: Partial<Todo> = {}): Todo => ({
  id,
  createdAt: at,
  updatedAt: "2026-11-20T10:00:00.000Z",
  projectId: "p",
  title: `Task ${id}`,
  completed: false,
  ...extra,
});

const data = {
  events: [
    event("old", "2026-10-01"),
    event("new", "2026-12-03", ["p", "q"], { time: "10:00" }),
    event("note", "2026-12-04", ["p"], { category: "Notiz" }),
    event("other", "2026-12-02", ["q"]),
  ],
  eventItems: [
    item("d-old", "old", "decision"),
    item("d-new-2", "new", "decision", "p", 2),
    item("d-new-1", "new", "decision", "p", 1),
    item("d-q", "new", "decision", "q"),
    item("i-new", "new", "info"),
  ],
  todos: [
    todo("open", { eventId: "new", owner: "Thomas" }),
    todo("done-event", { eventId: "old", completed: true }),
    todo("done-due", { completed: true, dueDate: "2026-11-01" }),
    todo("done-plain", { completed: true }),
  ],
};

describe("Entscheidungen und Infos pro Projekt", () => {
  it("zeigt neueste zuerst, im Event in Erfassungsreihenfolge, nur fürs Projekt", () => {
    expect(
      projectItems(data, "p", "decision").map(({ item }) => item.id),
    ).toEqual(["d-new-1", "d-new-2", "d-old"]);
    expect(projectItems(data, "q", "decision")[0].event.id).toBe("new");
    expect(projectItems(data, "p", "info").map(({ item }) => item.id)).toEqual([
      "i-new",
    ]);
  });
});

describe("Timeline", () => {
  it("zeigt Events und Entscheidungen, ohne Notizen und fremde Events", () => {
    const entries = projectTimeline(data, "p", {
      infos: false,
      completed: false,
    });
    expect(entries.map((e) => `${e.kind}:${e.id}`)).toEqual([
      "event:new",
      "decision:d-new-1",
      "decision:d-new-2",
      "event:old",
      "decision:d-old",
    ]);
  });

  it("schaltet Infos und erledigte Aufgaben dazu und datiert Aufgaben sinnvoll", () => {
    const entries = projectTimeline(data, "p", {
      infos: true,
      completed: true,
    });
    const date = (id: string) => entries.find((e) => e.id === id)?.date;
    expect(entries.some((e) => e.id === "i-new")).toBe(true);
    expect(date("done-event")).toBe("2026-10-01");
    expect(date("done-due")).toBe("2026-11-01");
    expect(date("done-plain")).toBe("2026-11-20");
    expect(entries.some((e) => e.id === "open")).toBe(false);
  });
});

describe("Waiting for und Zähler", () => {
  it("gruppiert fremde Aufgaben nach Person, unabhängig von der Schreibweise", () => {
    const groups = waitingFor([
      todo("a", { owner: "thomas" }),
      todo("b", { owner: "Anne" }),
      todo("c", { owner: "Thomas" }),
      todo("d"),
    ]);
    expect(groups.map((g) => [g.person, g.todos.length])).toEqual([
      ["Anne", 1],
      ["thomas", 2],
    ]);
    expect(matchesOwnerFilter("mine", todo("x"))).toBe(true);
    expect(matchesOwnerFilter("mine", todo("x", { owner: "A" }))).toBe(false);
    expect(matchesOwnerFilter("waiting", todo("x", { owner: "A" }))).toBe(true);
    expect(matchesOwnerFilter("all", todo("x"))).toBe(true);
  });

  it("zählt Elemente je Art und Event", () => {
    const counts = elementCounts(data);
    expect(counts.get("new")).toEqual({ info: 1, task: 1, decision: 3 });
    expect(counts.get("old")).toEqual({ info: 0, task: 1, decision: 1 });
    expect(counts.get("other")).toBeUndefined();
  });
});

describe("Projektliste für Copilot", () => {
  it("nennt nicht abgeschlossene Projekte sortiert, eines pro Zeile", () => {
    const project = (name: string, status: Project["status"]): Project => ({
      id: name,
      createdAt: at,
      updatedAt: at,
      number: 1,
      name,
      description: "",
      status,
    });
    expect(
      projectListText([
        project("Zeta", "Aktiv"),
        project("Alt", "Abgeschlossen"),
        project(" Ärzte ", "Geplant"),
        project("beta", "Pausiert"),
      ]),
    ).toBe("Ärzte\nbeta\nZeta");
  });
});
