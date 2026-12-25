import type { HearingModel } from "@bassup/core";
import model from "./hearing.json" with { type: "json" };

/** Trained with GuitarSet, by Q. Xi and others (CC BY 4.0). See ADR 0038. */
export const HEARING: HearingModel = model;
