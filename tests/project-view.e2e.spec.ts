import { expect, test, type Page } from "@playwright/test";

async function navigate(page: Page, name: string) {
  await page
    .getByRole("navigation")
    .getByRole("button", { name, exact: name !== "Projects" })
    .click();
}

/** Sample data plus one event with a decision, an info and two tasks. */
async function seed(page: Page) {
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
  await editor.getByLabel("Title", { exact: true }).fill("Steuerungsrunde");
  const entry = editor.getByRole("textbox", { name: "Add element" });
  for (const line of [
    "e Navigation wird vereinfacht @Lenkungskreis",
    "i Budget ist freigegeben",
    "a Rückmeldung einholen @Thomas",
    "a Texte schreiben",
  ]) {
    await entry.fill(line);
    await entry.press("Enter");
  }
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect(editor).toHaveCount(0);
}

test("Projektseite zeigt offene Aufgaben, Entscheidungen, Infos und Timeline", async ({
  page,
}) => {
  await seed(page);
  // The event list counts the elements per kind.
  await expect(
    page
      .locator(".event-item", { hasText: "Steuerungsrunde" })
      .locator(".element-counts"),
  ).toHaveAttribute("title", "1 infos, 2 tasks, 1 decisions");

  await navigate(page, "Projects");
  await page
    .getByRole("button", { name: "Website überarbeiten", exact: true })
    .click();
  const headings = await page
    .locator(".project-elements h2")
    .evaluateAll((nodes) =>
      nodes.map((node) => node.textContent?.trim().split(/\s/)[0]),
    );
  expect(headings.slice(0, 4)).toEqual([
    "Open",
    "Decisions",
    "Infos",
    "Timeline",
  ]);

  // Mine shows my task, Waiting for the one Thomas owes me.
  const tasks = page.locator(".todo-item");
  await expect(tasks.filter({ hasText: "Texte schreiben" })).toHaveCount(1);
  await expect(tasks.filter({ hasText: "Rückmeldung einholen" })).toHaveCount(
    0,
  );
  await page
    .getByRole("group", { name: "Responsible" })
    .getByRole("button", { name: "Waiting for", exact: true })
    .click();
  await expect(page.getByText("Waiting for Thomas")).toBeVisible();
  await expect(tasks.filter({ hasText: "Rückmeldung einholen" })).toHaveCount(
    1,
  );

  const decisions = page.getByRole("region", { name: "Decisions" });
  await expect(decisions.locator(".item-log-entry")).toContainText(
    "Navigation wird vereinfacht",
  );
  await expect(decisions).toContainText("decided by Lenkungskreis");
  await expect(
    page.getByRole("region", { name: "Infos" }).locator(".item-log-entry"),
  ).toContainText("Budget ist freigegeben");

  // Timeline: decisions always, infos and completed tasks on request.
  const timeline = page.getByRole("region", { name: "Timeline" });
  await expect(timeline.locator(".timeline-entry.is-decision")).toHaveCount(1);
  await expect(timeline.locator(".timeline-entry.is-info")).toHaveCount(0);
  await timeline.getByRole("switch", { name: "Show infos" }).check();
  await expect(timeline.locator(".timeline-entry.is-info")).toHaveCount(1);

  // A click on the decision opens its event.
  await timeline
    .getByRole("button", {
      name: "Decision: Navigation wird vereinfacht",
      exact: true,
    })
    .click();
  await expect(page.locator(".event-editor")).toBeVisible();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue(
    "Steuerungsrunde",
  );
});

test("Suche findet Entscheidungen und Projektliste lässt sich kopieren", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await seed(page);

  await page.keyboard.press("Control+K");
  await page
    .getByLabel("Search projects, tasks, events, notes and Brainstorm")
    .fill("vereinfacht");
  const option = page
    .getByRole("option")
    .filter({ hasText: "Navigation wird vereinfacht" });
  await expect(option.locator(".kind")).toHaveText("Decision");
  await option.click();
  await expect(page.locator(".event-editor")).toBeVisible();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue(
    "Steuerungsrunde",
  );
  await page.getByRole("button", { name: "Cancel", exact: true }).click();

  await navigate(page, "Projects");
  await page
    .getByRole("button", { name: "Copy project list", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Copied", exact: true }),
  ).toBeVisible();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  // Only projects that are not completed, sorted, one per line.
  const lines = text.split("\n");
  expect(lines).toContain("Website überarbeiten");
  expect(lines).not.toContain("Arbeitsplatz erneuern");
  expect(lines).toEqual(
    [...lines].sort((a, b) =>
      a.localeCompare(b, "de", { sensitivity: "base" }),
    ),
  );
});
