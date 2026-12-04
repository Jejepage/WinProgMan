import { describe, expect, it } from "vitest";
import {
  parseDueDate,
  parseQuickEntry,
  trailingMarker,
  type QuickEntryOptions,
} from "./quickEntry";
import type { Project } from "./types";

const project = (id: string, name: string): Project => ({
  id,
  name,
  number: 1,
  status: "Aktiv",
  description: "",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
});
const options: QuickEntryOptions = {
  defaultKind: "info",
  projects: [
    project("a", "Projekt A"),
    project("ab", "Projekt AB"),
    project("p", "Projekt"),
  ],
  names: ["Thomas", "Anne Müller"],
  today: "2026-12-04",
};

describe("Schnelleingabe", () => {
  it("liest das Beispiel aus der Spec vollständig", () => {
    expect(
      parseQuickEntry(
        "a Angebot anfordern @Thomas !15.12. #Projekt A",
        options,
      ),
    ).toEqual({
      kind: "task",
      text: "Angebot anfordern",
      person: "Thomas",
      dueDate: "2026-12-15",
      projectId: "a",
      warnings: [],
    });
  });

  it("erkennt die Präfixe i, a, e (und t, d) nur mit Leerzeichen", () => {
    expect(parseQuickEntry("i Budget frei", options).kind).toBe("info");
    expect(parseQuickEntry("e Pilot im Januar", options).kind).toBe("decision");
    expect(parseQuickEntry("d Pilot", options).kind).toBe("decision");
    expect(parseQuickEntry("t Call", options).kind).toBe("task");
    const plain = parseQuickEntry("ein Satz ohne Präfix", options);
    expect(plain).toMatchObject({ kind: "info", text: "ein Satz ohne Präfix" });
    expect(
      parseQuickEntry("Ohne Präfix", { ...options, defaultKind: "decision" })
        .kind,
    ).toBe("decision");
  });

  it("nimmt bekannte Namen mit Leerzeichen und den längsten Projektnamen", () => {
    const entry = parseQuickEntry(
      "e Freigabe @anne müller #projekt ab",
      options,
    );
    expect(entry).toMatchObject({
      kind: "decision",
      text: "Freigabe",
      person: "Anne Müller",
      projectId: "ab",
    });
    expect(parseQuickEntry("a X #Projekt", options).projectId).toBe("p");
  });

  it("übernimmt unbekannte Namen als einzelnes Wort und behandelt ich als mich", () => {
    expect(parseQuickEntry("a Anrufen @Paul morgen", options)).toMatchObject({
      text: "Anrufen morgen",
      person: "Paul",
    });
    expect(parseQuickEntry("a Anrufen @ich", options).person).toBe("");
  });

  it("lässt @ und ! bei Infos und ! bei Entscheidungen im Text", () => {
    expect(parseQuickEntry("i Mail an @Thomas !wichtig", options).text).toBe(
      "Mail an @Thomas !wichtig",
    );
    expect(parseQuickEntry("e Gilt ab !1.1.", options).text).toBe(
      "Gilt ab !1.1.",
    );
    // Mid-word markers are plain text.
    expect(parseQuickEntry("a mail@example.com prüfen", options).text).toBe(
      "mail@example.com prüfen",
    );
  });

  it("meldet ungültige Daten und fremde Projekte, legt aber trotzdem an", () => {
    const entry = parseQuickEntry("a Tun !31.02. #Unbekannt", options);
    expect(entry.text).toBe("Tun");
    expect(entry.dueDate).toBeUndefined();
    expect(entry.projectId).toBeUndefined();
    expect(entry.warnings).toHaveLength(2);
  });

  it("wertet # nur bei mehreren Projekten aus", () => {
    const single = { ...options, projects: [project("a", "Projekt A")] };
    expect(parseQuickEntry("i Thema #1 klären", single).text).toBe(
      "Thema #1 klären",
    );
  });
});

describe("Fälligkeit", () => {
  it("wählt ohne Jahr das nächste passende Datum ab heute", () => {
    expect(parseDueDate("15.12.", "2026-12-04")).toBe("2026-12-15");
    expect(parseDueDate("4.12.", "2026-12-04")).toBe("2026-12-04");
    expect(parseDueDate("3.12.", "2026-12-04")).toBe("2027-12-03");
    expect(parseDueDate("29.02.", "2026-12-04")).toBe("2028-02-29");
  });
  it("liest volle, kurze und ISO-Jahre und lehnt Unsinn ab", () => {
    expect(parseDueDate("15.12.2026", "2026-01-01")).toBe("2026-12-15");
    expect(parseDueDate("1.2.27", "2026-01-01")).toBe("2027-02-01");
    expect(parseDueDate("2026-12-15", "2026-01-01")).toBe("2026-12-15");
    expect(parseDueDate("32.1.", "2026-01-01")).toBeNull();
    expect(parseDueDate("morgen", "2026-01-01")).toBeNull();
  });
});

describe("Vorschläge beim Tippen", () => {
  it("findet das angefangene @- oder #-Wort am Ende", () => {
    expect(trailingMarker("a Tun @Th")).toEqual({
      marker: "@",
      query: "Th",
      start: 6,
    });
    expect(trailingMarker("a Tun #")).toEqual({
      marker: "#",
      query: "",
      start: 6,
    });
    expect(trailingMarker("a Tun @Thomas ")).toBeNull();
    expect(trailingMarker("mail@x")).toBeNull();
  });
});
