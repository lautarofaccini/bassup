/**
 * Who already used the app: it opens where the days start, and not where it is prepared.
 * Finding hands takes most of a slow processor: only its own test uses the camera.
 */
export const returning = (
  baseURL = "http://localhost:4173",
  camera = false,
  instrument: "bass" | "guitar" = "bass",
) => ({
  cookies: [],
  origins: [
    {
      origin: new URL(baseURL).origin,
      localStorage: [{ name: "bassup.settings", value: JSON.stringify({ camera, instrument }) }],
    },
  ],
});
