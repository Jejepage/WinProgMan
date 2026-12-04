import { expect, test, type Page } from "@playwright/test";

const eventJson = {
  typ: "Meeting",
  datum: "2027-03-10T14:30",
  titel: "Abstimmung Relaunch",
  projekte: ["website überarbeiten", "Intranet"],
  teilnehmer: ["Thomas", "Anne"],
  notizen: "## Ergebnis\n- Zeitplan steht",
  quelle: "Teams",
  elemente: [
    {
      art: "entscheidung",
      projekt: "Website überarbeiten",
      text: "Go-live im Februar",
      entschieden_von: "Lenkungskreis",
    },
    {
      art: "aufgabe",
      projekt: "Intranet",
      text: "Zugänge beantragen",
      verantwortlich: "Anne",
      faellig: "2027-03-18",
    },
    { art: "info", projekt: "Website überarbeiten", text: "Hosting bleibt" },
  ],
};
const fenced = "```json\n" + JSON.stringify(eventJson, null, 2) + "\n```";

async function navigate(page: Page, name: string) {
  await page
    .getByRole("navigation")
    .getByRole("button", { name, exact: name !== "Projects" })
    .click();
}

async function openProject(page: Page) {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Load sample data", exact: true })
    .click();
  await navigate(page, "Projects");
  await page
    .getByRole("button", { name: "Website überarbeiten", exact: true })
    .click();
  await expect(page.locator(".outlook-drop-zone")).toBeVisible();
}

/** Drops a text file onto the drop zone of the project page. */
async function dropFile(page: Page, name: string, text: string) {
  await page.evaluate(
    ({ name, text }) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([text], name, { type: "application/json" }));
      const target = document.querySelector(".project-workspace")!;
      for (const type of ["dragenter", "dragover", "drop"])
        target.dispatchEvent(
          new DragEvent(type, {
            dataTransfer: transfer,
            bubbles: true,
            cancelable: true,
          }),
        );
    },
    { name, text },
  );
}

test("Event-JSON per Strg+V: Vorschau, neues Projekt, Speichern erst im Editor", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openProject(page);
  await page.evaluate((text) => navigator.clipboard.writeText(text), fenced);
  // Ctrl+V outside any field opens the import.
  await page.locator(".project-metadata").click();
  await page.keyboard.press("Control+V");

  const dialog = page.getByRole("dialog", { name: "Import event" });
  await expect(dialog).toContainText("Abstimmung Relaunch");
  await expect(dialog).toContainText("Meeting · 10.03.27 14:30");
  // Known name regardless of case; unknown name offers a new project.
  await expect(
    dialog.getByRole("combobox", {
      name: "Project for “website überarbeiten”",
    }),
  ).toHaveValue(/.+/);
  await expect(
    dialog
      .getByRole("combobox", { name: "Project for “Intranet”" })
      .locator("option:checked"),
  ).toHaveText("Create new project “Intranet”");
  await expect(dialog).toContainText("1 info · 1 task · 1 decision");
  await expect(
    dialog.getByRole("list", { name: "Notes on the import" }),
  ).toContainText("Unknown field “quelle”");
  await dialog
    .getByRole("button", { name: "Open in event editor", exact: true })
    .click();

  // Prefilled editor; nothing is saved yet.
  const editor = page.locator(".event-editor");
  await expect(editor).toBeVisible();
  await expect(page.locator(".detail-context")).toHaveText(
    "Website überarbeiten · Intranet",
  );
  await expect(editor).toContainText(
    "New project “Intranet” is created when you save this event.",
  );
  await expect(editor.getByLabel("Title", { exact: true })).toHaveValue(
    "Abstimmung Relaunch",
  );
  await expect(editor.getByLabel("Time (optional)")).toHaveValue("14:30");
  const elements = editor.getByRole("region", { name: "Elements" });
  await expect(
    elements.getByRole("combobox", { name: "Project of Zugänge beantragen" }),
  ).toHaveValue(/.+/);
  await expect(
    elements
      .getByRole("combobox", { name: "Project of Zugänge beantragen" })
      .locator("option:checked"),
  ).toHaveText("Intranet");
  await expect(
    elements.getByRole("combobox", {
      name: "Responsible for Zugänge beantragen",
    }),
  ).toHaveValue("Anne");
  await expect(editor.locator(".rich-note-editor")).toContainText(
    "Teilnehmer: Thomas, Anne",
  );
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect(editor).toHaveCount(0);

  // Saved with the new project; survives a reload.
  await page.reload();
  await navigate(page, "Projects");
  await page.getByRole("button", { name: "Intranet", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Intranet", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("group", { name: "Responsible" })
    .getByRole("button", { name: "Waiting for", exact: true })
    .click();
  await expect(page.locator(".todo-item")).toContainText("Zugänge beantragen");
  await expect(
    page
      .getByRole("region", { name: "Timeline" })
      .locator(".timeline-entry.is-event"),
  ).toContainText("Abstimmung Relaunch");
  await navigate(page, "Projects");
  await page
    .getByRole("button", { name: "Website überarbeiten", exact: true })
    .click();
  await expect(page.getByRole("region", { name: "Decisions" })).toContainText(
    "Go-live im Februar",
  );
});

test("Event-JSON per Drop: Fehler mit Zeile, Zuordnung zu bestehendem Projekt, Abbruch speichert nichts", async ({
  page,
}) => {
  await openProject(page);
  // A full backup is refused with a pointer to Settings.
  await dropFile(page, "backup.json", '{"schemaVersion": 7}');
  await expect(page.getByRole("alert")).toContainText("This is a full backup");

  const broken = JSON.stringify(eventJson, null, 2).replace(
    '"titel": "Abstimmung Relaunch",',
    '"titel": "Abstimmung Relaunch"',
  );
  await dropFile(page, "event.json", broken);
  const dialog = page.getByRole("dialog", { name: "Import event" });
  await expect(dialog.getByRole("alert")).toContainText(
    "Invalid JSON in line 5",
  );
  await expect(
    dialog.getByRole("button", { name: "Open in event editor", exact: true }),
  ).toBeDisabled();
  // Fix the text in the dialog.
  await dialog
    .getByLabel("Event JSON")
    .fill(JSON.stringify(eventJson, null, 2));
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await dialog
    .getByRole("combobox", { name: "Project for “Intranet”" })
    .selectOption({ label: "Arbeitsplatz erneuern" });
  await dialog
    .getByRole("button", { name: "Open in event editor", exact: true })
    .click();
  await expect(page.locator(".detail-context")).toHaveText(
    "Website überarbeiten · Arbeitsplatz erneuern",
  );
  await expect(page.locator(".event-editor")).not.toContainText("New project");

  // Cancel asks because of the imported elements, then discards everything.
  page.once("dialog", (confirm) => confirm.accept());
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.locator(".event-editor")).toHaveCount(0);
  await navigate(page, "Events");
  await expect(
    page.locator(".event-item", { hasText: "Abstimmung Relaunch" }),
  ).toHaveCount(0);
  await navigate(page, "Projects");
  await expect(
    page.getByRole("button", { name: "Intranet", exact: true }),
  ).toHaveCount(0);
});
