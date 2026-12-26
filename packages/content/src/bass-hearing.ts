import type { HearingModel } from "@bassup/core";
import follow from "./bass-follow.json" with { type: "json" };
import models from "./bass-hearing.json" with { type: "json" };

/**
 * Trained with GuitarSet, by Q. Xi and others (CC BY 4.0), an octave lower, and with drawn
 * basses. See ADR 0040.
 */
export const BASS_HEARING: readonly HearingModel[] = models;

/** Checks each note by following its overtones. The same sounds. See ADR 0041. */
export const BASS_FOLLOW: HearingModel = follow;
