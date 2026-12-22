import events from "./migrations/0001-events.sql?raw";
import profiles from "./migrations/0002-profiles.sql?raw";
import tempo from "./migrations/0003-tempo.sql?raw";

/** In order. One that was published is never edited: a new one is added. */
export const migrations: readonly string[] = [events, profiles, tempo];
