import events from "./migrations/0001-events.sql?raw";
import profiles from "./migrations/0002-profiles.sql?raw";
import tempo from "./migrations/0003-tempo.sql?raw";
import path from "./migrations/0004-path.sql?raw";
import levels from "./migrations/0005-levels.sql?raw";
import instruments from "./migrations/0006-instruments.sql?raw";

/** In order. One that was published is never edited: a new one is added. */
export const migrations: readonly string[] = [events, profiles, tempo, path, levels, instruments];
