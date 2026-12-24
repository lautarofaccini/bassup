import { expect, type Page, test } from "@playwright/test";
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

async function add(page: Page, text: string) {
  await page.locator("input[type=file]").setInputFiles({
    name: "bassup.json",
    mimeType: "application/json",
    buffer: Buffer.from(text),
  });
}

test("takes the progress to another device and back", async ({ browser, baseURL }) => {
  const open = async () => {
    const page = await browser.newPage({ locale: "es-AR", ...(baseURL && { baseURL }) });
    await saveInDownloads(page);
    await page.goto("/");
    await page.getByRole("button", { name: "Tu progreso" }).click();
    return page;
  };
  const page = await open();
  await expect(page.getByText("Todavía no practicaste")).toBeVisible();
  await add(page, "{}");
  await expect(page.getByText("no es de Bassup")).toBeVisible();
  await add(page, backup());
  await expect(page.getByText("Intentos sumados: 3")).toBeVisible();
  await expect(page.getByText("Últimos 7 días: 1 día, 6 min")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Nombre" })).toHaveValue("Ana");
  await expect(page.getByLabel("Perfil")).toHaveText("Ana");
  await add(page, backup());
  await expect(page.getByText("Intentos sumados: 0")).toBeVisible();

  const saving = page.waitForEvent("download");
  await page.getByRole("button", { name: "Guardar en un archivo" }).click();
  const file = await (await saving).path();
  const other = await open();
  await other.locator("input[type=file]").setInputFiles(file);
  await expect(other.getByText("Intentos sumados: 3")).toBeVisible();
  await other.getByRole("button", { name: "Volver" }).click();
  await expect(other.getByLabel("Afinación")).toHaveValue("bass-4-c");
  await other.getByRole("button", { name: "Modo libre" }).click();
  await expect(other.getByRole("button", { name: "Notas al azar 67 %" })).toBeVisible();
  await other.close();
  await page.close();
});

test("each profile has its settings and progress", async ({ browser, baseURL }) => {
  const page = await browser.newPage({ locale: "es-AR", ...(baseURL && { baseURL }) });
  await page.goto("/");
  await page.getByRole("button", { name: "Tu progreso" }).click();
  await add(page, backup());
  await expect(page.getByRole("textbox", { name: "Nombre" })).toHaveValue("Ana");
  await page.getByRole("button", { name: "Perfil nuevo" }).click();
  await expect(page.getByRole("textbox", { name: "Nombre" })).toHaveValue("");
  await page.getByRole("textbox", { name: "Nombre" }).fill("Beto");
  await page.getByRole("textbox", { name: "Nombre" }).blur();
  await expect(page.getByText("Todavía no practicaste")).toBeVisible();
  await page.getByRole("button", { name: "Volver" }).click();
  await page.getByLabel("Afinación").selectOption("bass-4-eb");
  await page.getByRole("button", { name: "Tu progreso" }).click();
  await page.getByLabel("Perfil").selectOption("Ana");
  await expect(page.getByText("Últimos 7 días")).toBeVisible();
  await page.getByRole("button", { name: "Borrar perfil" }).click();
  await page.getByRole("button", { name: "Borrar para siempre" }).click();
  await expect(page.getByRole("textbox", { name: "Nombre" })).toHaveValue("Beto");
  await expect(page.getByLabel("Perfil").getByRole("option")).toHaveCount(1);
  await page.reload();
  await expect(page.getByLabel("Afinación")).toHaveValue("bass-4-eb");
  await page.getByRole("button", { name: "Modo libre" }).click();
  await expect(page.getByRole("button", { name: /%/ })).toHaveCount(0);
  await page.close();
});
