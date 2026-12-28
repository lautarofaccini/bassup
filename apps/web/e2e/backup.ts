import { expect, type Page } from "@playwright/test";

/** A backup where some exercises were answered right, days ago, or passed an evaluation. */
export function backup(
  /** How many were right, and how many were wrong before them. */
  answers: Record<string, number | readonly [number, number]>,
  daysAgo: number,
  evaluated: readonly string[] = [],
) {
  let n = 0;
  const event = (type: string, payload: object) => {
    n++;
    return {
      id: `e${n}`,
      deviceId: "phone",
      deviceSeq: n,
      profileId: "0-phone",
      sessionId: null,
      type,
      schemaVersion: 1,
      occurredAt: Date.now() - daysAgo * 86_400_000 + n,
      tzOffsetMin: -new Date().getTimezoneOffset(),
      payload,
    };
  };
  const events = [event("profile.created", { name: "" })];
  if (evaluated.length > 0) {
    events.push(event("level.assessed", { discipline: "neck", passed: evaluated }));
  }
  for (const [exerciseId, given] of Object.entries(answers)) {
    const [right, wrong] = typeof given === "number" ? [given, 0] : given;
    for (let i = 0; i < right + wrong; i++) {
      events.push(
        event("attempt.recorded", {
          exerciseId,
          itemKey: "string:28:0",
          step: null,
          expected: { string: 0, pitchClass: 0, pattern: null, root: null },
          played: null,
          outcome: i < wrong ? "wrong_note" : "correct",
          responseMs: null,
        }),
      );
    }
  }
  return Buffer.from(JSON.stringify({ format: "bassup-progress", version: 1, events }));
}

export async function load(page: Page, buffer: Buffer) {
  await page.getByRole("button", { name: "Mi equipo", exact: true }).click();
  await page.getByRole("button", { name: "Perfil" }).click();
  const file = { name: "b.json", mimeType: "application/json", buffer };
  await page.locator("input[type=file]").setInputFiles(file);
  await expect(page.getByText(/^Intentos sumados/)).toBeVisible();
  await page.getByRole("button", { name: "Volver" }).click();
}
