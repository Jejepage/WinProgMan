import { describe, expect, it } from "vitest";
import { parseEventJson } from "../../domain/eventImport";
import { importedEventPrefill, NEW_PROJECT } from "./importPrefill";

const parsed = (projekte: string[], elemente: object[] = []) => {
  const result = parseEventJson(
    JSON.stringify({
      typ: "Meeting",
      datum: "2026-12-04",
      titel: "Runde",
      projekte,
      elemente,
    }),
  );
  if (!result.ok) throw new Error(result.error);
  return result;
};

describe("Vorbelegung aus Event-JSON", () => {
  it("ordnet Namen bestehenden oder neuen Projekten zu", () => {
    const { event, warnings } = parsed(
      ["Alt", "Neu A", "Neu B"],
      [
        { art: "aufgabe", projekt: "Neu A", text: "Tun" },
        { art: "entscheidung", projekt: "Neu B", text: "Beschluss" },
      ],
    );
    const prefill = importedEventPrefill(
      event,
      new Map([
        ["Alt", "id-alt"],
        ["Neu A", NEW_PROJECT],
        // Mapping a new name to an existing project merges it there.
        ["Neu B", "id-alt"],
      ]),
      warnings,
    );
    expect(prefill.newProjects?.map((p) => p.name)).toEqual(["Neu A"]);
    const neu = prefill.newProjects![0].id;
    expect(prefill.projectIds).toEqual(["id-alt", neu]);
    expect(prefill.elements?.map((e) => [e.kind, e.projectId])).toEqual([
      ["task", neu],
      ["decision", "id-alt"],
    ]);
    expect(prefill.source).toBe("json");
    expect(prefill.notices[0]).toMatch(/New project “Neu A”/);
  });

  it("legt einen neuen Namen nur einmal an", () => {
    const { event, warnings } = parsed(["Neu"]);
    const prefill = importedEventPrefill(event, new Map(), warnings);
    expect(prefill.newProjects).toHaveLength(1);
    expect(prefill.projectIds).toEqual([prefill.newProjects![0].id]);
  });
});
