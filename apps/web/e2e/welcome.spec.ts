import { expect, test } from "@playwright/test";

test.use({ storageState: { cookies: [], origins: [] } });

test.describe("in Spanish", () => {
  test.use({ locale: "es-AR" });

  test("the first time asks for the bass, and only once", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "5", exact: true }).click();
    await expect(page.getByLabel("Afinación")).toContainText("B estándar: B E A D G");
    await page.getByLabel("Afinación").selectOption({ label: "Drop A: A E A D G" });
    await page.getByRole("button", { name: "Zurda" }).click();
    await page.getByRole("button", { name: "Empezar de cero" }).click();
    await expect(page.getByRole("button", { name: "Empezar: 5 min" })).toBeVisible();
    await page.reload();
    await page.getByRole("button", { name: "Mi equipo", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Drop A" })).toBeVisible();
    await page.getByText("Más opciones").click();
    await expect(page.getByLabel("Mástil para zurdos")).toBeChecked();
  });
});

test.describe("in English", () => {
  test.use({ locale: "en-US" });

  test("the language changes the names of the notes", async ({ page }) => {
    await page.goto("/");
    const names = page.getByRole("group", { name: "Note names" });
    await expect(names.getByRole("button", { name: "C D E" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page.getByRole("button", { name: "Español" }).click();
    await expect(page.getByRole("button", { name: "C (Do)" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.locator("html")).toHaveAttribute("lang", "es");
  });
});
