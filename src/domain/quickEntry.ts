import type { Project } from "./types";

/** Kind of element in the event editor; tasks are stored as Todo records. */
export type ElementKind = "info" | "task" | "decision";

/** Prefixes at the start of a quick-entry line (German letters, plus t/d). */
const prefixes: Record<string, ElementKind> = {
  i: "info",
  a: "task",
  t: "task",
  e: "decision",
  d: "decision",
};

export interface QuickEntry {
  kind: ElementKind;
  text: string;
  /** Responsible person (task) or decided by (decision); "" = me / none. */
  person?: string;
  /** Due date YYYY-MM-DD (tasks). */
  dueDate?: string;
  /** Project chosen with #name. */
  projectId?: string;
  /** Problems the user should see; the element can still be created. */
  warnings: string[];
}

export interface QuickEntryOptions {
  /** Kind used when the line has no prefix. */
  defaultKind: ElementKind;
  /** Projects of the event (for #name). */
  projects: Project[];
  /** Known person names, matched longest first so names may contain spaces. */
  names: string[];
  /** Local today, YYYY-MM-DD, for dates without a year. */
  today: string;
}

/** Names that mean "me": the task is mine, not waiting for anyone. */
const selfNames = new Set(["ich", "me", "mir", "moi"]);

const pad = (value: number) => String(value).padStart(2, "0");
const validDate = (y: number, m: number, d: number) => {
  const date = new Date(Date.UTC(y, m - 1, d));
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  );
};

/**
 * Reads a typed due date: "15.12.", "15.12.2026", "15.12.26" or
 * "2026-12-15". Without a year it is the next such date from today on.
 * Returns null for something that is not a valid date.
 */
export function parseDueDate(raw: string, today: string): string | null {
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(raw);
  if (iso) {
    const [y, m, d] = iso.slice(1).map(Number);
    return validDate(y, m, d) ? `${y}-${pad(m)}-${pad(d)}` : null;
  }
  const match = /^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})?$/.exec(raw);
  if (!match) return null;
  const d = Number(match[1]);
  const m = Number(match[2]);
  if (match[3]) {
    const y =
      match[3].length === 2 ? 2000 + Number(match[3]) : Number(match[3]);
    return validDate(y, m, d) ? `${y}-${pad(m)}-${pad(d)}` : null;
  }
  const year = Number(today.slice(0, 4));
  for (const y of [year, year + 1, year + 2, year + 3, year + 4]) {
    if (!validDate(y, m, d)) continue; // 29.02. waits for a leap year
    const value = `${y}-${pad(m)}-${pad(d)}`;
    if (value >= today) return value;
  }
  return null;
}

const fold = (value: string) => value.toLocaleLowerCase("de");

/**
 * Takes a known name that starts right after a marker (@ or #) at
 * `position`, longest first, so that "Projekt A" wins over "Projekt".
 * Falls back to the next word. Returns the value and the consumed length.
 */
function takeName(
  line: string,
  position: number,
  known: string[],
): { value: string; known: boolean; length: number } {
  const rest = line.slice(position);
  const lower = fold(rest);
  const match = [...known]
    .sort((a, b) => b.length - a.length)
    .find((name) => {
      if (!lower.startsWith(fold(name))) return false;
      const after = rest.charAt(name.length);
      return !after || /[\s,;.]/.test(after);
    });
  if (match) return { value: match, known: true, length: match.length };
  const word = /^[^\s]+/.exec(rest)?.[0] ?? "";
  const value = word.replace(/[,;.]+$/, "");
  return { value, known: false, length: word.length };
}

/**
 * Parses one quick-entry line, e.g. "a Angebot anfordern @Thomas !15.12.
 * #Projekt A". @ and ! only count for kinds that use them; otherwise they
 * stay part of the text.
 */
export function parseQuickEntry(
  input: string,
  options: QuickEntryOptions,
): QuickEntry {
  let line = input.trim();
  let kind = options.defaultKind;
  const prefix = /^([iatedIATED])\s+/.exec(line);
  if (prefix) {
    kind = prefixes[prefix[1].toLowerCase()];
    line = line.slice(prefix[0].length);
  }
  const warnings: string[] = [];
  const result: QuickEntry = { kind, text: "", warnings };
  const projectNames = options.projects.map((p) => p.name);
  let text = "";
  let index = 0;
  while (index < line.length) {
    const char = line[index];
    const atWordStart = index === 0 || /\s/.test(line[index - 1]);
    if (atWordStart && char === "@" && kind !== "info") {
      const name = takeName(line, index + 1, options.names);
      if (name.value) {
        result.person = selfNames.has(fold(name.value)) ? "" : name.value;
        index += 1 + name.length;
        continue;
      }
    }
    if (atWordStart && char === "!" && kind === "task") {
      const word = /^[^\s]+/.exec(line.slice(index + 1))?.[0] ?? "";
      if (word) {
        const date = parseDueDate(word, options.today);
        if (date) result.dueDate = date;
        else
          warnings.push(`“${word}” is not a date (use 15.12. or 15.12.2026).`);
        index += 1 + word.length;
        continue;
      }
    }
    if (atWordStart && char === "#" && options.projects.length > 1) {
      const name = takeName(line, index + 1, projectNames);
      if (name.value) {
        const project = options.projects.find(
          (p) => fold(p.name) === fold(name.value),
        );
        if (project) result.projectId = project.id;
        else warnings.push(`“${name.value}” is not a project of this event.`);
        index += 1 + name.length;
        continue;
      }
    }
    text += char;
    index += 1;
  }
  result.text = text.replace(/\s+/g, " ").trim();
  return result;
}

/** The marker word being typed at the end of the input, for suggestions. */
export function trailingMarker(
  input: string,
): { marker: "@" | "#"; query: string; start: number } | null {
  const match = /(^|\s)([@#])([^\s@#]*)$/.exec(input);
  if (!match) return null;
  return {
    marker: match[2] as "@" | "#",
    query: match[3],
    start: input.length - match[3].length - 1,
  };
}
