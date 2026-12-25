import type { HearingModel } from "@bassup/core";
import models from "./bass-hearing.json" with { type: "json" };

/**
 * Trained with GuitarSet, by Q. Xi and others (CC BY 4.0), an octave lower, and with drawn
 * basses. See ADR 0040.
 */
export const BASS_HEARING: readonly HearingModel[] = models;
