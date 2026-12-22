import type { AudioInput } from "@bassup/audio";
import { createSignal, onCleanup } from "solid-js";
import { t } from "./settings.ts";

const FLOOR_DB = -66;
/** Position from 0 to 100 on a decibel scale. */
const place = (level: number) =>
  Math.min(100, Math.max(0, 100 * (1 - (20 * Math.log10(level + 1e-6)) / FLOOR_DB)));

/** Input level, with a mark at the level that a note has to pass. */
export function Level(props: { input: AudioInput; gate: number }) {
  const [level, setLevel] = createSignal(0);
  onCleanup(props.input.onLevel(setLevel));
  return (
    <div class="level" role="img" aria-label={t().level}>
      <div
        class="bar"
        classList={{ clipping: level() > 0.98 }}
        style={{ transform: `scaleX(${place(level()) / 100})` }}
      />
      <div class="gate" style={{ left: `${place(props.gate)}%` }} />
    </div>
  );
}
