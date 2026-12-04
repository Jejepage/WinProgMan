import { expect, test, type Page } from "@playwright/test";

async function navigate(page: Page, name: string) {
  await page
    .getByRole("navigation")
    .getByRole("button", { name, exact: name !== "Projects" })
    .click();
}

test("ein Event betrifft zwei Projekte und erscheint auf beiden Projektseiten", async ({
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
  const also = editor.getByRole("group", { name: "Also concerns" });
  // The main project is not offered again.
  await expect(
    also.getByRole("combobox", { name: "Add project" }).locator("option"),
  ).toHaveText(["Add project …", "Arbeitsplatz erneuern"]);
  await also
    .getByRole("combobox", { name: "Add project" })
    .selectOption({ label: "Arbeitsplatz erneuern" });
  await expect(also.locator(".project-chip")).toHaveText([
    "Arbeitsplatz erneuern",
  ]);
  await editor.getByLabel("Title", { exact: true }).fill("Gemeinsame Runde");
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect(editor).toHaveCount(0);

  const row = page.locator(".event-item", { hasText: "Gemeinsame Runde" });
  await expect(row.locator(".project-link")).toHaveText([
    "Website überarbeiten",
    "Arbeitsplatz erneuern",
  ]);

  // Survives a reload and shows on the second project's page,
  // with the other project as a badge.
  await page.reload();
  await navigate(page, "Events");
  await row
    .getByRole("button", { name: "Arbeitsplatz erneuern", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Arbeitsplatz erneuern", exact: true }),
  ).toBeVisible();
  const onProject = page
    .getByRole("region", { name: "Timeline" })
    .locator(".timeline-entry", { hasText: "Gemeinsame Runde" });
  await expect(onProject.locator(".timeline-project")).toHaveText([
    "Website überarbeiten",
  ]);

  // Removing the second project takes the event off that project's page.
  await onProject
    .getByRole("button", { name: "Event: Gemeinsame Runde", exact: true })
    .click();
  await expect(page.locator(".detail-context")).toHaveText(
    "Website überarbeiten · Arbeitsplatz erneuern",
  );
  await page
    .getByRole("button", { name: "Remove project Arbeitsplatz erneuern" })
    .click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Arbeitsplatz erneuern", exact: true }),
  ).toBeVisible();
  await expect(
    page.locator(".timeline-entry", { hasText: "Gemeinsame Runde" }),
  ).toHaveCount(0);
  await navigate(page, "Events");
  await expect(
    page
      .locator(".event-item", { hasText: "Gemeinsame Runde" })
      .locator(".project-link"),
  ).toHaveText(["Website überarbeiten"]);
});
