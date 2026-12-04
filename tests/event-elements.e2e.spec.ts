import { expect, test, type Page } from "@playwright/test";

async function navigate(page: Page, name: string) {
  await page
    .getByRole("navigation")
    .getByRole("button", { name, exact: name !== "Projects" })
    .click();
}
async function openEvent(page: Page, title: string) {
  await navigate(page, "Events");
  await page
    .locator(".event-item", { hasText: title })
    .getByRole("button", { name: title, exact: true })
    .click();
  await expect(page.locator(".event-editor")).toBeVisible();
}

async function waitingFor(page: Page) {
  await page
    .getByRole("group", { name: "Responsible" })
    .getByRole("button", { name: "Waiting for", exact: true })
    .click();
}

test("Elemente per Schnelleingabe erfassen, abhaken und beim Entfernen eines Projekts umhängen", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Load sample data", exact: true })
    .click();
  await navigate(page, "Events");
  await page.getByRole("button", { name: "Add event", exact: true }).click();
  const editor = page.locator(".event-editor");
  await editor
    .getByRole("combobox", { name: "Project", exact: true })
    .selectOption({ label: "Website überarbeiten" });
  await editor
    .getByRole("combobox", { name: "Add project" })
    .selectOption({ label: "Arbeitsplatz erneuern" });
  await editor.getByLabel("Title", { exact: true }).fill("Steuerungsrunde");

  const elements = editor.getByRole("region", { name: "Elements" });
  const entry = elements.getByRole("textbox", { name: "Add element" });
  // Autocomplete for #project: Tab takes the first suggestion.
  await entry.fill("a Angebot anfordern @Thomas !15.12.2027 #Arb");
  await expect(elements.getByRole("list", { name: "Suggestions" })).toHaveText(
    "#Arbeitsplatz erneuern",
  );
  await entry.press("Tab");
  await expect(entry).toHaveValue(
    "a Angebot anfordern @Thomas !15.12.2027 #Arbeitsplatz erneuern ",
  );
  await entry.press("Enter");
  await expect(entry).toHaveValue("");
  await entry.fill("i Budget ist freigegeben");
  await entry.press("Enter");
  await elements.getByRole("button", { name: "Decision", exact: true }).click();
  await entry.fill("Pilot startet im Januar @COPIL");
  await entry.press("Enter");

  const tasks = elements.getByRole("list", { name: "Tasks" });
  await expect(tasks.getByRole("textbox", { name: "Task text" })).toHaveValue(
    "Angebot anfordern",
  );
  await expect(
    tasks.getByRole("combobox", { name: "Responsible for Angebot anfordern" }),
  ).toHaveValue("Thomas");
  await expect(tasks.getByLabel("Due date of Angebot anfordern")).toHaveValue(
    "2027-12-15",
  );
  await expect(
    tasks.getByRole("combobox", { name: "Project of Angebot anfordern" }),
  ).toHaveValue(
    await editor
      .getByRole("combobox", { name: "Project of Angebot anfordern" })
      .evaluate(
        (select: HTMLSelectElement) =>
          [...select.options].find((o) => o.text === "Arbeitsplatz erneuern")!
            .value,
      ),
  );
  await expect(
    elements
      .getByRole("list", { name: "Decisions" })
      .getByRole("combobox", { name: /Decided by/ }),
  ).toHaveValue("COPIL");
  await expect(
    elements.getByRole("list", { name: "Infos" }).getByRole("textbox"),
  ).toHaveValue("Budget ist freigegeben");

  // Text still in the quick entry is taken along on Save.
  await entry.fill("i Letzte Info");
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect(editor).toHaveCount(0);

  // The task belongs to Thomas: hidden under Mine, listed under
  // Waiting for with its project and its origin event.
  await navigate(page, "Tasks");
  const taskRow = page.locator(".todo-item", { hasText: "Angebot anfordern" });
  await expect(taskRow).toHaveCount(0);
  await waitingFor(page);
  await expect(page.getByText("Waiting for Thomas")).toBeVisible();
  await expect(taskRow).toContainText("Arbeitsplatz erneuern");
  await expect(taskRow.locator(".event-ref")).toContainText("Steuerungsrunde");

  // Reload, reopen, tick the task and move the elements of a removed project.
  await page.reload();
  await openEvent(page, "Steuerungsrunde");
  await expect(
    elements.getByRole("list", { name: "Infos" }).getByRole("textbox"),
  ).toHaveCount(2);
  await elements
    .getByRole("checkbox", { name: "Done: Angebot anfordern" })
    .check();
  await editor
    .getByRole("button", { name: "Remove project Arbeitsplatz erneuern" })
    .click();
  const move = editor.getByRole("alertdialog", { name: "Move elements" });
  await expect(move).toContainText(
    "4 elements belong to Arbeitsplatz erneuern",
  );
  await move.getByRole("button", { name: "Keep project" }).click();
  await expect(editor.locator(".project-chip")).toHaveText([
    "Arbeitsplatz erneuern",
  ]);
  await editor
    .getByRole("button", { name: "Remove project Arbeitsplatz erneuern" })
    .click();
  await move.getByRole("button", { name: "Move and remove project" }).click();
  await expect(editor.locator(".project-chip")).toHaveCount(0);
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect(editor).toHaveCount(0);

  await navigate(page, "Tasks");
  await waitingFor(page);
  await page.getByRole("switch", { name: "Show completed" }).check();
  await expect(taskRow).toContainText("Website überarbeiten");
  await expect(taskRow.getByRole("checkbox").first()).toBeChecked();

  // Deleting the event takes its elements along; restoring brings them back.
  await openEvent(page, "Steuerungsrunde");
  await editor
    .getByRole("button", { name: "Delete event Steuerungsrunde" })
    .click();
  await page
    .getByRole("button", { name: "Move to trash", exact: true })
    .click();
  await navigate(page, "Tasks");
  await page.getByRole("button", { name: "All", exact: true }).click();
  await expect(taskRow).toHaveCount(0);
  await navigate(page, "Settings");
  const trash = page.getByRole("region", { name: "Trash" });
  await expect(trash).toContainText("with 4 related items");
  await trash.getByRole("button", { name: "Restore", exact: true }).click();
  await navigate(page, "Tasks");
  await waitingFor(page);
  await page.getByRole("switch", { name: "Show completed" }).check();
  await expect(taskRow).toHaveCount(1);
  await expect(taskRow).toContainText("Website überarbeiten");
});
