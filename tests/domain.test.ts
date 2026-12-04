import { describe, expect, it } from "vitest";
import {
  activeProjects,
  formatDate,
  parseTime24,
  groupProjects,
  matchesOwner,
  ownerNames,
  localToday,
  overdue,
  sortEvents,
  relativeDate,
  dayDistance,
  dueGroup,
  orderEventsForList,
  sortTodos,
  upcoming,
} from "../src/domain/queries";
import { projectReport } from "../src/domain/report";
import { emptyData, type ProjectEvent, type Todo } from "../src/domain/types";

const base = {
  createdAt: "2026-10-13T00:00:00.000Z",
  updatedAt: "2026-10-13T00:00:00.000Z",
  projectId: "p",
};
const todo = (id: string, dueDate?: string, completed = false): Todo => ({
  ...base,
  id,
  title: id,
  completed,
  ...(dueDate ? { dueDate } : {}),
});
const event = (id: string, date: string, time?: string): ProjectEvent => ({
  createdAt: base.createdAt,
  updatedAt: base.updatedAt,
  projectIds: [base.projectId],
  id,
  title: id,
  date,
  category: "Meeting",
  ...(time ? { time } : {}),
});

describe("fachliche Kalendergrenzen", () => {
  it("nutzt den lokalen Kalendertag statt UTC", () => {
    const date = new Date(2026, 9, 13, 0, 15);
    expect(localToday(date)).toBe("2026-10-13");
  });
  it("markiert nur offene Aufgaben vor heute als überfällig", () => {
    expect(overdue(todo("yesterday", "2026-10-12"), "2026-10-13")).toBe(true);
    for (const value of [
      todo("today", "2026-10-13"),
      todo("tomorrow", "2026-10-14"),
      todo("no-date"),
      todo("done", "2026-10-12", true),
    ]) {
      expect(overdue(value, "2026-10-13")).toBe(false);
    }
  });
  it("behält heutige Ereignisse unabhängig von verstrichener Uhrzeit", () => {
    expect(upcoming(event("past", "2026-10-12"), "2026-10-13")).toBe(false);
    expect(upcoming(event("today", "2026-10-13", "00:01"), "2026-10-13")).toBe(
      true,
    );
    expect(upcoming(event("future", "2026-10-14"), "2026-10-13")).toBe(true);
  });
  it("zählt Notizen auch mit künftigem Datum nicht als kommende Ereignisse", () => {
    const note = { ...event("note", "2099-10-16"), category: "Notiz" as const };
    expect(upcoming(note, "2026-10-16")).toBe(false);
    const data = emptyData();
    data.projects = [
      {
        ...base,
        id: "p",
        number: 1,
        name: "Notes only",
        description: "",
        status: "Aktiv",
      },
    ];
    data.events = [note];
    expect(activeProjects(data, "2026-10-16")).toEqual([]);
    data.todos = [todo("no-date")];
    expect(activeProjects(data, "2026-10-16")).toHaveLength(1);
  });
  it("gruppiert nur gefilterte Projekte nach Topic, ohne leere Gruppen oder Änderungen an IDs", () => {
    const topics = [
      { ...base, id: "z", name: "Zulu" },
      { ...base, id: "a", name: "Alpha" },
      { ...base, id: "empty", name: "Empty" },
      { ...base, id: "named-none", name: "No topic" },
    ];
    const projects = [
      {
        ...base,
        id: "p1",
        number: 1,
        name: "First",
        description: "",
        status: "Aktiv" as const,
        categoryId: "z",
      },
      {
        ...base,
        id: "p2",
        number: 2,
        name: "Second",
        description: "",
        status: "Aktiv" as const,
      },
      {
        ...base,
        id: "p3",
        number: 3,
        name: "Third",
        description: "",
        status: "Aktiv" as const,
        categoryId: "a",
      },
      {
        ...base,
        id: "p4",
        number: 4,
        name: "Fourth",
        description: "",
        status: "Aktiv" as const,
        categoryId: "named-none",
      },
    ];
    expect(
      groupProjects(projects, topics).map((group) => [
        group.id,
        group.projects.map((project) => project.id),
      ]),
    ).toEqual([
      ["a", ["p3"]],
      ["named-none", ["p4"]],
      ["z", ["p1"]],
      ["", ["p2"]],
    ]);
    expect(
      groupProjects(
        projects.filter((project) => project.id === "p1"),
        topics,
      ).map((group) => group.id),
    ).toEqual(["z"]);
    expect(projects[0].id).toBe("p1");
    expect(topics[0].id).toBe("z");
  });
  it("leitet ruhend ab und zählt offene Aufgaben ohne Datum", () => {
    const data = emptyData();
    data.projects = ["p", "q", "r", "s"].map((id, index) => ({
      number: index + 1,
      ...base,
      id,
      name: id,
      description: "",
      status: "Abgeschlossen",
    }));
    data.todos = [
      todo("no-date"),
      { ...todo("done", "2026-10-12", true), projectId: "q" },
    ];
    data.events = [
      { ...event("past", "2026-10-12"), projectIds: ["r"] },
      { ...event("today", "2026-10-13", "00:00"), projectIds: ["s"] },
    ];
    expect(activeProjects(data, "2026-10-13").map((p) => p.id)).toEqual([
      "p",
      "s",
    ]);
    expect(activeProjects(data, "2026-10-14").map((p) => p.id)).toEqual(["p"]);
  });
  it("sortiert chronologisch, offene Aufgaben zuerst und Ereignisse ohne Uhrzeit zuerst; verändert keine Eingaben", () => {
    const todos = [
      todo("done", "2026-10-01", true),
      todo("none"),
      todo("future", "2026-10-14"),
      todo("past", "2026-10-12"),
    ];
    expect(sortTodos(todos).map((t) => t.id)).toEqual([
      "past",
      "future",
      "none",
      "done",
    ]);
    expect(todos[0].id).toBe("done");
    const events = [
      event("late", "2026-10-13", "15:00"),
      event("next", "2026-10-14"),
      event("all-day", "2026-10-13"),
      event("early", "2026-10-13", "09:00"),
    ];
    // Newest first; within a day later times first, all-day entries last.
    expect(sortEvents(events).map((e) => e.id)).toEqual([
      "next",
      "late",
      "early",
      "all-day",
    ]);
    expect(events[0].id).toBe("late");
  });
  it("sortiert offene Do-next-Aufgaben zuerst und erledigte weiterhin ans Ende", () => {
    const todos = [
      todo("early", "2026-10-12"),
      { ...todo("next-later", "2026-10-15"), doNext: true },
      { ...todo("next-earlier", "2026-10-14"), doNext: true },
      { ...todo("done-next", "2026-10-01", true), doNext: true },
    ];
    expect(sortTodos(todos).map((value) => value.id)).toEqual([
      "next-earlier",
      "next-later",
      "early",
      "done-next",
    ]);
  });
});

describe("Darstellung, Projektreihenfolge und Bericht", () => {
  it("formatiert Daten als dd.mm.yy", () => {
    expect(formatDate("2026-10-05")).toBe("05.10.26");
  });
  it("zeigt relative Tage über Monats- und Jahresgrenzen", () => {
    expect(relativeDate("2026-12-31", "2026-12-31")).toBe("Today");
    expect(relativeDate("2027-01-01", "2026-12-31")).toBe("Tomorrow");
    expect(relativeDate("2026-11-30", "2026-12-01")).toBe("Yesterday");
    // 2026-12-07 is a Monday, six days after 2026-12-01.
    expect(relativeDate("2026-12-07", "2026-12-01")).toBe("Mon 07.12.");
    expect(relativeDate("2026-12-08", "2026-12-01")).toBe("08.12.26");
    expect(relativeDate("2026-11-29", "2026-12-01")).toBe("29.11.26");
    // Daylight saving change in late March does not shift the distance.
    expect(dayDistance("2027-03-29", "2027-03-27")).toBe(2);
  });
  it("ordnet Aufgaben Fälligkeitsgruppen zu", () => {
    const today = "2026-11-21";
    expect(dueGroup(todo("a", "2026-11-20"), today)).toBe("overdue");
    expect(dueGroup(todo("b", "2026-11-21"), today)).toBe("today");
    expect(dueGroup(todo("c", "2026-11-27"), today)).toBe("week");
    expect(dueGroup(todo("d", "2026-11-28"), today)).toBe("later");
    expect(dueGroup(todo("e"), today)).toBe("none");
    expect(dueGroup(todo("f", "2026-11-01", true), today)).toBe("later");
  });
  it("listet kommende Ereignisse aufsteigend und vergangene absteigend", () => {
    const events = [
      event("past-old", "2026-11-10"),
      event("today-late", "2026-11-21", "15:00"),
      event("future", "2026-11-24", "10:00"),
      event("today-all-day", "2026-11-21"),
      event("past-new", "2026-11-18"),
      event("today-early", "2026-11-21", "09:00"),
    ];
    const ordered = orderEventsForList(events, "2026-11-21");
    expect(ordered.upcoming.map((e) => e.id)).toEqual([
      "today-all-day",
      "today-early",
      "today-late",
      "future",
    ]);
    expect(ordered.past.map((e) => e.id)).toEqual(["past-new", "past-old"]);
  });
  it("sortiert Projekte je Thema aufsteigend nach Nummer", () => {
    const project = (id: string, number: number) => ({
      ...base,
      id,
      number,
      status: "Aktiv" as const,
      name: id,
      description: "",
    });
    const groups = groupProjects(
      [project("c", 12), project("a", 3), project("b", 7)],
      [],
    );
    expect(groups[0].projects.map((p) => p.id)).toEqual(["a", "b", "c"]);
  });
  it("listet im Bericht nur offene Aufgaben der übergebenen Projekte", () => {
    const data = {
      ...emptyData(),
      projects: [
        {
          ...base,
          id: "p",
          number: 4,
          status: "Aktiv" as const,
          name: "Alpha",
          description: "",
          important: true,
        },
        {
          ...base,
          id: "q",
          number: 5,
          status: "Aktiv" as const,
          name: "Beta",
          description: "",
        },
      ],
      todos: [todo("open", "2026-10-01"), todo("done", undefined, true)].map(
        (item) => ({ ...item, title: item.id }),
      ),
    };
    const report = projectReport(data, [data.projects[0]], "2026-10-13");
    expect(report).toContain("P-004 Alpha ★");
    expect(report).toContain("- [ ] open (due 01.10.26, overdue)");
    expect(report).not.toContain("done");
    expect(report).not.toContain("Beta");
  });
});

describe("Verantwortliche", () => {
  const project = (id: string, owner?: string) => ({
    id,
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    number: 1,
    status: "Aktiv" as const,
    name: id,
    description: "",
    ...(owner ? { owner } : {}),
  });
  it("listet Namen einmalig ohne Groß-/Kleinschreibung und filtert nach Name oder ohne Eintrag", () => {
    const projects = [
      project("a", "Zoe"),
      project("b", "anna"),
      project("c", "Anna"),
      project("d"),
    ];
    expect(ownerNames(projects)).toEqual(["anna", "Zoe"]);
    expect(
      projects.filter((p) => matchesOwner("ANNA", p)).map((p) => p.id),
    ).toEqual(["b", "c"]);
    expect(
      projects.filter((p) => matchesOwner("none", p)).map((p) => p.id),
    ).toEqual(["d"]);
    expect(projects.filter((p) => matchesOwner("", p))).toHaveLength(4);
  });
});

describe("Uhrzeit im 24-Stunden-Format", () => {
  it("normalisiert Eingaben und weist ungültige Zeiten ab", () => {
    expect(parseTime24("")).toBe("");
    expect(parseTime24("9:30")).toBe("09:30");
    expect(parseTime24("0930")).toBe("09:30");
    expect(parseTime24("23:59")).toBe("23:59");
    expect(parseTime24("24:00")).toBeNull();
    expect(parseTime24("12:60")).toBeNull();
    expect(parseTime24("2 pm")).toBeNull();
  });
});
