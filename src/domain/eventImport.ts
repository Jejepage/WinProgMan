import { categories, type Category, type Project } from "./types";

/**
 * Import of one event from the JSON a Copilot agent writes (German field
 * names, see "Importformat Event-JSON" in the spec). Pure functions: parsing
 * with line numbers, validation and project matching. Nothing is saved here.
 */

export type ImportedElementKind = "info" | "task" | "decision";

export interface ImportedElement {
  kind: ImportedElementKind;
  /** Project name as written in the JSON (one of `projectNames`). */
  projectName: string;
  text: string;
  /** Task: responsible ("" = me). Decision: decided by. */
  person: string;
  /** Tasks only, YYYY-MM-DD or "". */
  dueDate: string;
}

export interface ImportedEvent {
  category: Category;
  date: string;
  time: string;
  title: string;
  projectNames: string[];
  participants: string[];
  notes: string;
  elements: ImportedElement[];
}

export type EventImportResult =
  | { ok: true; event: ImportedEvent; warnings: string[] }
  | { ok: false; error: string };

// ---------------------------------------------------------------------------
// A small JSON parser that remembers the line of every value, so messages
// can say where the problem is.

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

class JsonSyntaxError extends Error {
  constructor(
    message: string,
    readonly line: number,
    readonly column: number,
  ) {
    super(message);
  }
}

function parseWithLines(text: string): {
  value: Json;
  lines: Map<string, number>;
} {
  const lines = new Map<string, number>();
  let pos = 0;
  const lineAt = (at: number) => text.slice(0, at).split("\n").length;
  const fail = (message: string, at = pos): never => {
    const before = text.slice(0, at);
    throw new JsonSyntaxError(
      message,
      before.split("\n").length,
      at - before.lastIndexOf("\n"),
    );
  };
  const skip = () => {
    while (pos < text.length && /\s/.test(text[pos])) pos += 1;
  };
  const describe = () =>
    pos >= text.length
      ? "the text ends too early"
      : `unexpected “${text[pos]}”`;

  function string(): string {
    const start = pos;
    pos += 1;
    let out = "";
    while (pos < text.length) {
      const char = text[pos];
      if (char === '"') {
        pos += 1;
        return out;
      }
      if (char === "\n") fail("Line break inside a text; use \\n", pos);
      if (char === "\\") {
        const next = text[pos + 1];
        const simple: Record<string, string> = {
          '"': '"',
          "\\": "\\",
          "/": "/",
          b: "\b",
          f: "\f",
          n: "\n",
          r: "\r",
          t: "\t",
        };
        if (next in simple) {
          out += simple[next];
          pos += 2;
        } else if (
          next === "u" &&
          /^[0-9a-fA-F]{4}$/.test(text.slice(pos + 2, pos + 6))
        ) {
          out += String.fromCharCode(
            parseInt(text.slice(pos + 2, pos + 6), 16),
          );
          pos += 6;
        } else fail("Invalid escape sequence in a text", pos);
        continue;
      }
      out += char;
      pos += 1;
    }
    return fail('A text is not closed with "', start);
  }

  function value(path: string): Json {
    skip();
    lines.set(path, lineAt(pos));
    const char = text[pos];
    if (char === "{") {
      pos += 1;
      const object: { [key: string]: Json } = {};
      skip();
      if (text[pos] === "}") {
        pos += 1;
        return object;
      }
      for (;;) {
        skip();
        if (text[pos] !== '"')
          fail(`Expected a field name in quotes, but ${describe()}`);
        const key = string();
        skip();
        if (text[pos] !== ":")
          fail(`Expected “:” after “${key}”, but ${describe()}`);
        pos += 1;
        object[key] = value(path ? `${path}.${key}` : key);
        skip();
        if (text[pos] === ",") {
          pos += 1;
          skip();
          if (text[pos] === "}") fail("Comma before “}”");
          continue;
        }
        if (text[pos] === "}") {
          pos += 1;
          return object;
        }
        fail(`Expected “,” or “}”, but ${describe()}`);
      }
    }
    if (char === "[") {
      pos += 1;
      const array: Json[] = [];
      skip();
      if (text[pos] === "]") {
        pos += 1;
        return array;
      }
      for (;;) {
        array.push(value(`${path}[${array.length}]`));
        skip();
        if (text[pos] === ",") {
          pos += 1;
          skip();
          if (text[pos] === "]") fail("Comma before “]”");
          continue;
        }
        if (text[pos] === "]") {
          pos += 1;
          return array;
        }
        fail(`Expected “,” or “]”, but ${describe()}`);
      }
    }
    if (char === '"') return string();
    const literal = /^(true|false|null|-?\d+(\.\d+)?([eE][+-]?\d+)?)/.exec(
      text.slice(pos),
    );
    if (!literal) {
      if (char === "'") fail("Use double quotes \" instead of '");
      fail(`Expected a value, but ${describe()}`);
    }
    pos += literal![0].length;
    const word = literal![0];
    return word === "true"
      ? true
      : word === "false"
        ? false
        : word === "null"
          ? null
          : Number(word);
  }

  const result = value("");
  skip();
  if (pos < text.length) fail(`Unexpected text after the end: ${describe()}`);
  return { value: result, lines };
}

// ---------------------------------------------------------------------------

/** Removes a Markdown code fence (```json … ```) around the JSON. */
export function stripCodeFence(text: string): string {
  const trimmed = text.replace(/^﻿/, "").trim();
  const fenced = /^```[\w-]*[ \t]*\r?\n([\s\S]*?)\r?\n?```$/.exec(trimmed);
  return (fenced ? fenced[1] : trimmed).replace(/\r\n?/g, "\n");
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Rough check before parsing: is this text meant as an event JSON? */
export function looksLikeEventJson(text: string): boolean {
  const body = stripCodeFence(text);
  return (
    body.startsWith("{") &&
    /"titel"\s*:/.test(body) &&
    !/"schemaVersion"\s*:/.test(body)
  );
}

/** A full backup has schemaVersion and goes through the backup import. */
export function isBackupJson(text: string): boolean {
  const body = stripCodeFence(text);
  return body.startsWith("{") && /"schemaVersion"\s*:/.test(body);
}

const eventFields = [
  "typ",
  "datum",
  "titel",
  "projekte",
  "teilnehmer",
  "notizen",
  "elemente",
];
const elementFields = [
  "art",
  "projekt",
  "text",
  "verantwortlich",
  "faellig",
  "entschieden_von",
];
const kinds: Record<string, ImportedElementKind> = {
  info: "info",
  aufgabe: "task",
  entscheidung: "decision",
};

const validDate = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
};

const sameName = (a: string, b: string) =>
  a.trim().localeCompare(b.trim(), "de", { sensitivity: "accent" }) === 0;

/**
 * Parses and checks one event. Errors name the field and the line; problems
 * the editor can fix (unknown fields, unknown type, missing project of an
 * element) only become warnings.
 */
export function parseEventJson(text: string): EventImportResult {
  const body = stripCodeFence(text);
  if (!body) return { ok: false, error: "The text is empty." };
  let parsed: ReturnType<typeof parseWithLines>;
  try {
    parsed = parseWithLines(body);
  } catch (error) {
    if (error instanceof JsonSyntaxError)
      return {
        ok: false,
        error: `Invalid JSON in line ${error.line}, column ${error.column}: ${error.message}.`,
      };
    throw error;
  }
  const { value: root, lines } = parsed;
  const at = (path: string) => {
    const line = lines.get(path);
    return line ? ` (line ${line})` : "";
  };
  const fail = (path: string, message: string): EventImportResult => ({
    ok: false,
    error: `Field “${path}”${at(path)}: ${message}`,
  });
  if (Array.isArray(root))
    return {
      ok: false,
      error:
        "The JSON contains a list. Import one event at a time: an object with “titel”.",
    };
  if (!isObject(root))
    return { ok: false, error: "The JSON must be one object with “titel”." };
  if ("schemaVersion" in root)
    return {
      ok: false,
      error:
        "This is a full backup. Import it under Settings → Import & export.",
    };

  const warnings: string[] = [];
  for (const key of Object.keys(root))
    if (!eventFields.includes(key))
      warnings.push(`Unknown field “${key}”${at(key)} was ignored.`);

  const text_ = (value: unknown) =>
    typeof value === "string" ? value.trim() : undefined;

  // typ
  let category: Category = "Notiz";
  if (root.typ === undefined) return fail("typ", "is missing.");
  const typ = text_(root.typ);
  if (typ === undefined) return fail("typ", "must be a text.");
  const known = categories.find((c) => c.toLowerCase() === typ.toLowerCase());
  if (known) category = known;
  const unknownType = known
    ? ""
    : `Unknown type “${typ}”${at("typ")}; the event is imported as a note.`;

  // datum
  if (root.datum === undefined) return fail("datum", "is missing.");
  const datum = text_(root.datum);
  const match = datum
    ? /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.exec(
        datum,
      )
    : null;
  if (!match || !validDate(match[1]))
    return fail("datum", "must be a date like 2026-12-04 or 2026-12-04T10:00.");
  const time = match[2] ?? "";
  if (time && (Number(time.slice(0, 2)) > 23 || Number(time.slice(3)) > 59))
    return fail("datum", `has an invalid time “${time}”.`);

  // titel
  const title = text_(root.titel);
  if (root.titel === undefined) return fail("titel", "is missing.");
  if (title === undefined) return fail("titel", "must be a text.");
  if (!title) return fail("titel", "must not be empty.");

  // projekte
  if (root.projekte === undefined) return fail("projekte", "is missing.");
  const rawProjects =
    typeof root.projekte === "string" ? [root.projekte] : root.projekte;
  if (!Array.isArray(rawProjects))
    return fail("projekte", "must be a list of project names.");
  const projectNames: string[] = [];
  for (const [index, name] of rawProjects.entries()) {
    if (typeof name !== "string" || !name.trim())
      return fail(`projekte[${index}]`, "must be a project name.");
    if (!projectNames.some((seen) => sameName(seen, name)))
      projectNames.push(name.trim());
  }
  if (!projectNames.length)
    return fail("projekte", "must name at least one project.");

  // teilnehmer
  const participants: string[] = [];
  if (root.teilnehmer !== undefined && root.teilnehmer !== null) {
    const list =
      typeof root.teilnehmer === "string" ? [root.teilnehmer] : root.teilnehmer;
    if (!Array.isArray(list))
      return fail("teilnehmer", "must be a list of names.");
    for (const [index, name] of list.entries()) {
      if (typeof name !== "string")
        return fail(`teilnehmer[${index}]`, "must be a name.");
      if (name.trim()) participants.push(name.trim());
    }
  }

  // notizen
  let notes = "";
  if (root.notizen !== undefined && root.notizen !== null) {
    if (typeof root.notizen !== "string")
      return fail("notizen", "must be a text (Markdown).");
    notes = root.notizen.replace(/\r\n?/g, "\n").trim();
  }

  // elemente
  const elements: ImportedElement[] = [];
  if (root.elemente !== undefined && root.elemente !== null) {
    if (!Array.isArray(root.elemente))
      return fail("elemente", "must be a list.");
    for (const [index, raw] of root.elemente.entries()) {
      const path = `elemente[${index}]`;
      if (!isObject(raw)) return fail(path, "must be an object.");
      for (const key of Object.keys(raw))
        if (!elementFields.includes(key))
          warnings.push(
            `Unknown field “${path}.${key}”${at(`${path}.${key}`)} was ignored.`,
          );
      const art =
        typeof raw.art === "string" ? raw.art.trim().toLowerCase() : "";
      const kind = kinds[art];
      if (raw.art === undefined) return fail(`${path}.art`, "is missing.");
      if (!kind)
        return fail(`${path}.art`, "must be info, aufgabe or entscheidung.");
      const elementText = text_(raw.text);
      if (raw.text === undefined) return fail(`${path}.text`, "is missing.");
      if (elementText === undefined)
        return fail(`${path}.text`, "must be a text.");
      if (!elementText) return fail(`${path}.text`, "must not be empty.");
      let projectName = projectNames[0];
      if (raw.projekt !== undefined && raw.projekt !== null) {
        if (typeof raw.projekt !== "string")
          return fail(`${path}.projekt`, "must be a project name.");
        const found = projectNames.find((name) =>
          sameName(name, raw.projekt as string),
        );
        if (found) projectName = found;
        else
          warnings.push(
            `Element ${index + 1}${at(path)}: project “${raw.projekt}” is not in “projekte”; it was assigned to ${projectName}.`,
          );
      } else if (projectNames.length > 1)
        warnings.push(
          `Element ${index + 1}${at(path)} names no project; it was assigned to ${projectName}.`,
        );
      const personField =
        kind === "task"
          ? "verantwortlich"
          : kind === "decision"
            ? "entschieden_von"
            : "";
      for (const field of ["verantwortlich", "faellig", "entschieden_von"])
        if (
          raw[field] !== undefined &&
          field !== personField &&
          !(field === "faellig" && kind === "task")
        )
          warnings.push(
            `Field “${path}.${field}”${at(`${path}.${field}`)} does not apply to ${art} and was ignored.`,
          );
      let person = "";
      if (
        personField &&
        raw[personField] !== undefined &&
        raw[personField] !== null
      ) {
        if (typeof raw[personField] !== "string")
          return fail(`${path}.${personField}`, "must be a name.");
        person = (raw[personField] as string).trim();
        if (kind === "task" && /^(ich|me|joe)$/i.test(person)) person = "";
      }
      let dueDate = "";
      if (
        kind === "task" &&
        raw.faellig !== undefined &&
        raw.faellig !== null
      ) {
        const due = typeof raw.faellig === "string" ? raw.faellig.trim() : "";
        if (due && !validDate(due))
          return fail(`${path}.faellig`, "must be a date like 2026-12-15.");
        dueDate = due;
      }
      elements.push({ kind, projectName, text: elementText, person, dueDate });
    }
  }

  // Notes hold no infos, tasks or decisions.
  if (category === "Notiz" && elements.length) {
    category = "Meeting";
    warnings.unshift(
      `${known ? "Type “Notiz”" : `Unknown type “${typ}”`}${at("typ")}: notes cannot hold infos, tasks or decisions, so the event is imported as a meeting. Change the category if needed.`,
    );
  } else if (unknownType) warnings.unshift(unknownType);

  return {
    ok: true,
    event: {
      category,
      date: match[1],
      time,
      title,
      projectNames,
      participants,
      notes,
      elements,
    },
    warnings,
  };
}

/**
 * Finds the existing project for each imported name, ignoring case and
 * surrounding spaces. Unknown names map to undefined.
 */
export function matchProjects(
  names: string[],
  projects: Project[],
): Map<string, Project | undefined> {
  return new Map(
    names.map((name) => [
      name,
      projects.find(
        (project) =>
          project.name.trim().toLocaleLowerCase("de") ===
          name.trim().toLocaleLowerCase("de"),
      ),
    ]),
  );
}

/** Note text of the imported event: participants line, then the notes. */
export function importedNote(event: ImportedEvent): string {
  return [
    event.participants.length
      ? `Teilnehmer: ${event.participants.join(", ")}`
      : "",
    event.notes,
  ]
    .filter(Boolean)
    .join("\n\n");
}
