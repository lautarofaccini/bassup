import { expect, test } from "@playwright/test";
import { go, openWith } from "./app.ts";
import { CALIBRATION, writeBass } from "./bass.ts";

const TAB = `Riff · 80 BPM

G|----------------|----------------|
D|----------------|0---------------|
A|--------3---5---|----------------|
E|3---5-----------|----------------|
`;
const file = (name: string, text: string) => ({
  name,
  mimeType: "text/plain",
  buffer: Buffer.from(text),
});

test("a tablature is opened, practised in parts and kept", async ({ baseURL }, info) => {
  test.setTimeout(120_000);
  const wav = info.outputPath("song.wav");
  writeBass(wav, CALIBRATION, 100);
  await openWith(wav, baseURL, async (page) => {
    await go(page, "Tocar");
    const picker = page.locator("input[type=file]");
    await picker.setInputFiles(file("notes.txt", "Hello"));
    await expect(page.getByRole("alert")).toHaveText(/No encontré una tablatura/);
    await picker.setInputFiles(file("Riff.txt", TAB));
    await expect(page.getByRole("heading", { name: "Riff" })).toBeVisible();
    const bars = page.locator(".measure svg");
    await expect(bars).toHaveCount(2);
    await expect(bars.first()).toHaveAttribute("aria-label", "Compás 1: 3 5 3 5");
    await page.getByRole("button", { name: "Escuchar la tablatura" }).click();
    await expect(page.locator(".measure .now")).toBeAttached();
    await page.getByRole("button", { name: "Parar" }).click();

    const note = page.locator(".measure").first().getByRole("button").nth(1);
    await note.click();
    const right = page.getByRole("group", { name: "Derecha" });
    await right.getByRole("button", { name: "1", exact: true }).click();
    await expect(right.getByRole("button", { name: "1", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await note.click();

    await page.getByLabel("Hasta el compás").selectOption({ label: "1" });
    await page.getByLabel("BPM").fill("60");
    await page.getByLabel("BPM").press("Enter");
    await page.getByRole("button", { name: "Practicar 1 compás" }).click();
    await expect(page.locator(".measure .now")).toBeAttached({ timeout: 40_000 });
    await expect(bars).toHaveCount(1);
    await page.getByRole("button", { name: "Siguiente parte" }).click();
    await expect(bars).toHaveAttribute("aria-label", "Compás 2: 0");
    // Nobody plays: it waits.
    await expect(page.getByRole("heading", { name: "Tu turno" })).toBeVisible({ timeout: 40_000 });
    await page.getByRole("button", { name: "Terminar" }).click();
    await page.getByRole("button", { name: "Volver" }).click();
    await page.getByRole("button", { name: /^Riff/ }).click();
    await expect(page.getByLabel("Desde el compás")).toHaveValue("1");
    await expect(page.getByText("75 %")).toBeVisible();
  });
});

test("tells how a pass of the tablature went", async ({ baseURL }, info) => {
  test.setTimeout(240_000);
  const wav = info.outputPath("pass.wav");
  // The same note on every beat of 80 BPM: whenever the count starts, some of them fit.
  const beat = 60 / 80;
  const pulse = Array.from({ length: 100 }, (_, i) => ({
    at: 9 + i * beat,
    midi: 31,
    length: 0.65,
  }));
  writeBass(wav, [...CALIBRATION, ...pulse], 90);
  const song =
    "Riff 80 BPM\nG|----------------|\nD|----------------|\nA|----------------|\nE|3---3---3---3---|\n";
  await openWith(wav, baseURL, async (page) => {
    await go(page, "Tocar");
    await page.locator("input[type=file]").setInputFiles(file("Pulse.txt", song));
    await expect(
      page.getByRole("heading", { name: "Riff" }).or(page.getByRole("heading", { name: "Pulse" })),
    ).toBeVisible();
    await page.getByLabel("BPM").fill("80");
    await page.getByLabel("BPM").press("Enter");
    await expect(page.getByText("100 %")).toBeVisible();
    await page.getByRole("button", { name: "Practicar 1 compás" }).click();
    await expect(page.locator(".measure .sign")).toHaveCount(4, { timeout: 60_000 });
    await expect(page.locator(".measure .bad, .measure .good")).toHaveCount(4);
    await expect(page.getByRole("heading", { name: /¡Perfecta!|¡Bien!|de 4 notas/ })).toBeVisible();
    await page.getByRole("button", { name: "Escuchar lo que tocaste" }).click();
    await expect(page.locator(".measure .now")).toBeAttached();
    await expect(page.locator(".measure .sign")).toHaveCount(4);
    // At the end it waits: there is time to look at the mistakes.
    await expect(page.getByRole("button", { name: "Seguir" })).toBeVisible({ timeout: 10_000 });
    await page.getByRole("button", { name: "Terminar" }).click();
    await page.getByRole("button", { name: "Volver" }).click();
    await go(page, "Hoy");
    await expect(page.getByRole("heading", { name: "Racha: 1 día" })).toBeVisible();

    // The test mode plays it too, and does not change where it was left.
    await go(page, "Mi equipo");
    await page.getByRole("button", { name: "Más opciones" }).click();
    await page.getByRole("button", { name: "Testeo" }).click();
    await page.getByLabel("Filmar con la cámara").uncheck();
    await page.getByRole("button", { name: /^Improvisar y tablaturas/ }).click();
    await page.getByRole("button", { name: /^Empezar: (Riff|Pulse)/ }).click();
    await expect(page.getByText("Rápido · 100 %")).toBeVisible({ timeout: 90_000 });
    await page.getByRole("button", { name: "Terminar" }).click();
    await expect(page.locator(".tested li").last()).toContainText(/Lento: \d\/4/);
    await page.reload();
    await go(page, "Tocar");
    await expect(page.locator(".kept li")).toHaveCount(1);
  });
});

test("a file with more than one instrument asks which one", async ({ baseURL }, info) => {
  const wav = info.outputPath("silence.wav");
  writeBass(wav, CALIBRATION, 10);
  const part = (id: string, step: string) =>
    `<part id="${id}"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes><note><pitch><step>${step}</step><octave>2</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type></note></measure></part>`;
  const score = `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Voz</part-name></score-part><score-part id="P2"><part-name>Tuba</part-name></score-part></part-list>${part("P1", "C")}${part("P2", "G")}</score-partwise>`;
  await openWith(wav, baseURL, async (page) => {
    await go(page, "Tocar");
    await page.locator("input[type=file]").setInputFiles(file("Duo.musicxml", score));
    await page.getByRole("button", { name: "Tuba" }).click();
    await expect(page.locator(".measure svg")).toHaveAttribute("aria-label", "Compás 1: 0");
  });
});
