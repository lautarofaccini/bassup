import { expect, type Page, test } from "@playwright/test";
import { choose, go } from "./app.ts";
import { saveInDownloads } from "./bass.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Backup of a device where C on the E string and a fifth were practised. */
function backup() {
  // Yesterday at noon in UTC-3, so that no attempt falls on another day.
  const noon = Math.floor((Date.now() - 3 * HOUR) / DAY) * DAY - 9 * HOUR;
  const event = (n: number, type: string, payload: object) => ({
    id: `e${n}`,
    deviceId: "phone",
    deviceSeq: n,
    // Older than any profile created by the test.
    profileId: "0-phone",
    sessionId: type === "attempt.recorded" ? "s1" : null,
    type,
    schemaVersion: 1,
    occurredAt: noon + n * 60_000,
    tzOffsetMin: -180,
    payload,
  });
  const attempt = (n: number, itemKey: string, outcome: string) =>
    event(n, "attempt.recorded", {
      exerciseId: "random",
      itemKey,
      step: null,
      expected: { string: 0, pitchClass: 0, pattern: null, root: null },
      played: null,
      outcome,
      responseMs: null,
    });
  const events = [
    event(1, "profile.created", { name: "" }),
    event(2, "profile.updated", { name: "Ana", settings: { tuningId: "bass-4-c" } }),
    attempt(3, "string:28:0", "correct"),
    attempt(4, "string:28:2", "timeout"),
    attempt(9, "pattern:perfect-fifth:7", "correct"),
  ];
  return JSON.stringify({ format: "bassup-progress", version: 1, events });
}

const openProfile = async (page: Page) => {
  await go(page, "Mi equipo");
  await page.getByRole("button", { name: "Perfil" }).click();
};
/** What is known is seen in another screen. */
async function expectKnown(page: Page, text: string) {
  await go(page, "Camino");
  await page.getByRole("button", { name: "Lo que sé" }).click();
  await expect(page.getByText(text)).toBeVisible();
  await page.getByRole("button", { name: "Volver" }).click();
}

async function add(page: Page, text: string) {
  await page.locator("input[type=file]").setInputFiles({
    name: "bassup.json",
    mimeType: "application/json",
    buffer: Buffer.from(text),
  });
}

test("takes the progress to another device and back", async ({ browser, baseURL }) => {
  const open = async () => {
    const page = await browser.newPage({
      locale: "es-AR",
      ...(baseURL && { baseURL }),
    });
    await saveInDownloads(page);
    await page.goto("/");
    return page;
  };
  const page = await open();
  await expectKnown(page, "Todavía no practicaste");
  await openProfile(page);
  await add(page, "{}");
  await expect(page.getByText("no es de Bassup")).toBeVisible();
  await add(page, backup());
  await expect(page.getByText("Intentos sumados: 3")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Nombre" })).toHaveValue("Ana");
  await expect(page.getByLabel("Perfil")).toHaveText("Ana");
  await add(page, backup());
  await expect(page.getByText("Intentos sumados: 0")).toBeVisible();

  await page.getByRole("button", { name: "Volver" }).click();
  await expectKnown(page, "Últimos 7 días: 1 día, 6 min");
  await openProfile(page);
  const saving = page.waitForEvent("download");
  await page.getByRole("button", { name: "Guardar en un archivo" }).click();
  const file = await (await saving).path();
  const other = await open();
  await openProfile(other);
  await other.locator("input[type=file]").setInputFiles(file);
  await expect(other.getByText("Intentos sumados: 3")).toBeVisible();
  await other.getByRole("button", { name: "Volver" }).click();
  await expect(other.getByLabel("Afinación")).toHaveValue("bass-4-c");
  await choose(other, "Mástil", "Notas al azar");
  await expect(other.locator(".chosen-step")).toContainText("67 %");
  await other.close();
  await page.close();
});

test("each profile has its settings and progress", async ({ browser, baseURL }) => {
  const page = await browser.newPage({
    locale: "es-AR",
    ...(baseURL && { baseURL }),
  });
  await page.goto("/");
  await openProfile(page);
  await add(page, backup());
  await expect(page.getByRole("textbox", { name: "Nombre" })).toHaveValue("Ana");
  await page.getByRole("button", { name: "Perfil nuevo" }).click();
  await expect(page.getByRole("textbox", { name: "Nombre" })).toHaveValue("");
  await page.getByRole("textbox", { name: "Nombre" }).fill("Beto");
  await page.getByRole("textbox", { name: "Nombre" }).blur();
  await page.getByRole("button", { name: "Volver" }).click();
  await expectKnown(page, "Todavía no practicaste");
  await go(page, "Mi equipo");
  await page.getByLabel("Afinación").selectOption("bass-4-eb");
  await openProfile(page);
  await page.getByLabel("Perfil").selectOption("Ana");
  await page.getByRole("button", { name: "Volver" }).click();
  await expectKnown(page, "Últimos 7 días");
  await openProfile(page);
  await page.getByRole("button", { name: "Borrar perfil" }).click();
  await page.getByRole("button", { name: "Borrar para siempre" }).click();
  await expect(page.getByRole("textbox", { name: "Nombre" })).toHaveValue("Beto");
  await expect(page.getByLabel("Perfil").getByRole("option")).toHaveCount(1);
  await page.reload();
  await go(page, "Mi equipo");
  await expect(page.getByLabel("Afinación")).toHaveValue("bass-4-eb");
  await choose(page, "Mástil", "Notas al azar");
  await expect(page.locator(".chosen-step")).not.toContainText("%");
  await page.close();
});
