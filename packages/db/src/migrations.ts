import events from "./migrations/0001-events.sql?raw";

/** In order. One that was published is never edited: a new one is added. */
export const migrations: readonly string[] = [events];
