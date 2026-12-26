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
    await expect(page.getByLabel("Afinación").locator("option:checked")).toContainText("Drop A");
    await page.getByRole("button", { name: "Más opciones" }).click();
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

test.describe("on Windows", () => {
  test.use({ locale: "es-AR", userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140" });

  test("recommends the desktop app until it is closed", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Empezar de cero" }).click();
    const link = page.getByRole("link", { name: "Descargar para Windows" });
    await expect(link).toHaveAttribute("href", "/desktop/Bassup-setup.exe");
    await page.getByRole("button", { name: "Cerrar", exact: true }).click();
    await expect(link).toBeHidden();
    await page.reload();
    await page.getByRole("button", { name: "Mi equipo", exact: true }).click();
    await expect(link).toBeVisible();
  });
});

test.describe("on a phone", () => {
  test.use({ locale: "es-AR", userAgent: "Mozilla/5.0 (Linux; Android 16) Chrome/140 Mobile" });

  test("does not offer what cannot be installed", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Empezar de cero" }).click();
    await expect(page.locator(".goals li").first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Descargar para Windows" })).toHaveCount(0);
  });
});
