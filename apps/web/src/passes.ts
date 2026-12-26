import type { InstrumentKind } from "@bassup/core";
import { createStore } from "./store.ts";

/** `wrong` is played badly on purpose. `once` has no tempo to change. */
export type Pace = "slow" | "fast" | "wrong" | "once";

/** What came out of playing something once. Times are in seconds from the start of its sound. */
export interface PassResult {
  /** Moments of the input clock. */
  readonly from: number;
  readonly to: number;
  readonly right: number;
  readonly all: number;
  readonly extra: number;
  readonly clean: boolean;
  /** For who improves the app. */
  readonly detail: Readonly<Record<string, unknown>>;
}

export interface Pass extends Omit<PassResult, "from" | "to"> {
  readonly id: string;
  readonly profileId: string;
  readonly at: number;
  readonly instrument: InstrumentKind;
  readonly tuning: string;
  readonly item: string;
  readonly kind: "exercise" | "part" | "jam" | "song";
  readonly pace: Pace;
  readonly bpm: number | null;
  /** The first time or the second one. */
  readonly take: number;
  readonly sound: Blob | null;
  readonly film: Blob | null;
  /** Second of the film where the sound starts. */
  readonly filmLead: number;
  /** The player says that it was well played, and the app was wrong. */
  readonly disputed: boolean;
}

export const passes = createStore<Pass>("bassup-tests", "passes");
