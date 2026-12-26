import type { HearingModel, LineModel } from "@bassup/core";
import follow from "./bass-follow.json" with { type: "json" };
import models from "./bass-hearing.json" with { type: "json" };

/**
 * Trained with GuitarSet, by Q. Xi and others (CC BY 4.0), an octave lower, with the basses of
 * BabySlakh, by E. Manilow and others (CC BY 4.0), and with drawn ones. See ADR 0042.
 */
export const BASS_HEARING: readonly LineModel[] = models;

/** Checks each note by following its overtones, with GuitarSet and drawn basses. See ADR 0041. */
export const BASS_FOLLOW: HearingModel = follow;
