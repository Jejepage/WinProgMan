import { describe, expect, it } from "vitest";
import {
  importedNote,
  isBackupJson,
  looksLikeEventJson,
  matchProjects,
  parseEventJson,
  stripCodeFence,
} from "./eventImport";
import type { Project } from "./types";

// Example from the spec.
const example = `{
  "typ": "Meeting",
  "datum": "2026-12-04T10:00",
  "titel": "Steuerungsrunde Digitalisierung",
  "projekte": ["Projekt A", "Projekt B"],
  "teilnehmer": ["Thomas", "Anne"],
  "notizen": "## Agenda\\n- Punkt 1\\n- Punkt 2",
  "elemente": [
    { "art": "info", "projekt": "Projekt A", "text": "Budget ist freigegeben" },
    { "art": "aufgabe", "projekt": "Projekt A", "text": "Angebot anfordern",
      "verantwortlich": "Thomas", "faellig": "2026-12-15" },
    { "art": "entscheidung", "projekt": "Projekt B", "text": "Pilot startet im Januar",
      "entschieden_von": "COPIL" }
  ]
}`;

const errorOf = (text: string) => {
  const result = parseEventJson(text);
  if (result.ok) throw new Error("expected an error");
  return result.error;
};

describe("Event-JSON lesen", () => {
  it("liest das Spec-Beispiel vollständig", () => {
    const result = parseEventJson(example);
    if (!result.ok) throw new Error(result.error);
    expect(result.warnings).toEqual([]);
    expect(result.event).toMatchObject({
      category: "Meeting",
      date: "2026-12-04",
      time: "10:00",
      title: "Steuerungsrunde Digitalisierung",
      projectNames: ["Projekt A", "Projekt B"],
      participants: ["Thomas", "Anne"],
    });
    expect(result.event.elements).toEqual([
      {
        kind: "info",
        projectName: "Projekt A",
        text: "Budget ist freigegeben",
        person: "",
        dueDate: "",
      },
      {
        kind: "task",
        projectName: "Projekt A",
        text: "Angebot anfordern",
        person: "Thomas",
        dueDate: "2026-12-15",
      },
      {
        kind: "decision",
        projectName: "Projekt B",
        text: "Pilot startet im Januar",
        person: "COPIL",
        dueDate: "",
      },
    ]);
    expect(importedNote(result.event)).toBe(
      "Teilnehmer: Thomas, Anne\n\n## Agenda\n- Punkt 1\n- Punkt 2",
    );
  });

  it("entfernt eine Codeblock-Hülle und erkennt Event und Sicherung", () => {
    const fenced = "```json\r\n" + example.replace(/\n/g, "\r\n") + "\r\n```";
    expect(stripCodeFence(fenced).startsWith("{")).toBe(true);
    expect(parseEventJson(fenced).ok).toBe(true);
    expect(looksLikeEventJson(fenced)).toBe(true);
    expect(looksLikeEventJson('{"schemaVersion": 7, "titel": "x"}')).toBe(
      false,
    );
    expect(isBackupJson('{"schemaVersion": 7}')).toBe(true);
    expect(errorOf('{"schemaVersion": 7, "titel": "x"}')).toMatch(
      /full backup/,
    );
  });

  it("nennt bei Syntaxfehlern Zeile und Spalte", () => {
    expect(
      errorOf(
        '{\n  "titel": "A",\n  "datum": "2026-12-04"\n  "typ": "Meeting"\n}',
      ),
    ).toBe(
      'Invalid JSON in line 4, column 3: Expected “,” or “}”, but unexpected “"”.',
    );
    expect(errorOf('{\n  "titel": "A",\n}')).toMatch(/line 3.*Comma before/);
    expect(errorOf("{'titel': 'A'}")).toMatch(/line 1/);
  });

  it("nennt bei fehlenden oder falschen Feldern Feld und Zeile", () => {
    const base = {
      typ: "Meeting",
      datum: "2026-12-04",
      titel: "A",
      projekte: ["P"],
    };
    const json = (value: object) => JSON.stringify(value, null, 2);
    expect(errorOf(json({ ...base, titel: " " }))).toBe(
      "Field “titel” (line 4): must not be empty.",
    );
    expect(errorOf(json({ ...base, datum: "04.12.2026" }))).toMatch(
      /^Field “datum” \(line 3\)/,
    );
    expect(errorOf(json({ ...base, datum: "2026-02-30" }))).toMatch(/datum/);
    expect(errorOf(json({ ...base, projekte: [] }))).toMatch(
      /at least one project/,
    );
    const { projekte: _, ...withoutProjects } = base;
    expect(errorOf(json(withoutProjects))).toBe(
      "Field “projekte”: is missing.",
    );
    expect(
      errorOf(json({ ...base, elemente: [{ art: "todo", text: "x" }] })),
    ).toMatch(/^Field “elemente\[0\]\.art” \(line 10\): must be info/);
    expect(
      errorOf(
        json({
          ...base,
          elemente: [{ art: "aufgabe", text: "x", faellig: "morgen" }],
        }),
      ),
    ).toMatch(/elemente\[0\]\.faellig/);
    expect(errorOf("[]")).toMatch(/one event at a time/);
  });

  it("macht Korrigierbares zu Hinweisen", () => {
    const result = parseEventJson(
      JSON.stringify(
        {
          typ: "Workshop",
          datum: "2026-12-04",
          titel: "A",
          projekte: ["P", "Q", "p"],
          extra: 1,
          elemente: [
            { art: "info", text: "ohne Projekt" },
            {
              art: "Aufgabe",
              text: "Mache",
              projekt: "X",
              verantwortlich: "ich",
            },
            { art: "info", text: "y", entschieden_von: "Z" },
          ],
        },
        null,
        2,
      ),
    );
    if (!result.ok) throw new Error(result.error);
    // Duplicate project names count once.
    expect(result.event.projectNames).toEqual(["P", "Q"]);
    // Unknown type would be a note, but notes hold no elements.
    expect(result.event.category).toBe("Meeting");
    expect(result.event.elements.map((e) => e.projectName)).toEqual([
      "P",
      "P",
      "P",
    ]);
    expect(result.event.elements[1]).toMatchObject({
      kind: "task",
      person: "",
    });
    expect(result.warnings).toHaveLength(6);
    expect(result.warnings[0]).toMatch(
      /^Unknown type “Workshop” \(line 2\): notes cannot/,
    );
    expect(result.warnings[1]).toMatch(/Unknown field “extra” \(line 10\)/);
  });

  it("macht einen unbekannten Typ ohne Elemente zur Notiz", () => {
    const result = parseEventJson(
      '{"typ":"Workshop","datum":"2026-12-04","titel":"A","projekte":"P"}',
    );
    expect(result.ok && result.event.category).toBe("Notiz");
  });
});

describe("Projektabgleich", () => {
  it("ignoriert Groß-/Kleinschreibung und Leerzeichen am Rand", () => {
    const project = (id: string, name: string) =>
      ({ id, name }) as unknown as Project;
    const matches = matchProjects(
      [" website überarbeiten ", "Neu"],
      [project("w", "Website Überarbeiten"), project("x", "Andere")],
    );
    expect(matches.get(" website überarbeiten ")?.id).toBe("w");
    expect(matches.get("Neu")).toBeUndefined();
  });
});
