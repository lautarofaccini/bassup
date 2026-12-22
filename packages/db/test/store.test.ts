import sqlite3InitModule, { type Database } from "@sqlite.org/sqlite-wasm";
import { beforeEach, expect, test } from "vitest";
import { createEvent, type NewEvent, newId, type Payload } from "../src/events.ts";
import { openStore, type Store } from "../src/store.ts";

const sqlite3 = await sqlite3InitModule();
const DAY = 86_400_000;
const NOON = 20_000 * DAY + DAY / 2;

let db: Database;
let store: Store;
let profile: string;
beforeEach(() => {
  db = new sqlite3.oo1.DB(":memory:");
  store = openStore(db);
  profile = store.profile();
});

function attempt(more: Partial<Payload<"attempt.recorded">> = {}, at = NOON): NewEvent {
  const event = createEvent("attempt.recorded", profile, "s1", {
    exerciseId: "random",
    itemKey: "string:28:0",
    step: null,
    expected: { string: 0, pitchClass: 0, pattern: null, root: null },
    played: { midi: 36, hz: 65.4, clarity: 0.98 },
    outcome: "correct",
    responseMs: 900,
    ...more,
  });
  return { ...event, occurredAt: at, tzOffsetMin: 0 };
}
const dump = () =>
  ["profiles", "sessions", "attempts", "skills"].map((table) =>
    db.selectArrays(`SELECT * FROM ${table} ORDER BY 1, 2`),
  );

test("keeps the profile and the device when it is opened again", () => {
  const device = db.selectValue("SELECT value FROM meta WHERE key = 'device'");
  const again = openStore(db);
  expect(again.profile()).toBe(profile);
  expect(db.selectValue("SELECT value FROM meta WHERE key = 'device'")).toBe(device);
  expect(db.selectValue("SELECT count(*) FROM events")).toBe(1);
});

test("numbers the events and never changes them", () => {
  store.append(attempt());
  store.append(attempt());
  expect(db.selectValues("SELECT device_seq FROM events ORDER BY 1")).toEqual([1, 2, 3]);
  expect(() => db.exec("UPDATE events SET type = 'x'")).toThrow("append-only");
  expect(() => db.exec("DELETE FROM events")).toThrow("append-only");
});

test("saves nothing when an event is wrong", () => {
  const good = attempt();
  store.append(good);
  const before = dump();
  expect(() => store.append(attempt({ outcome: "other" as "correct" }))).toThrow();
  expect(() => store.append(good)).toThrow("UNIQUE");
  expect(dump()).toEqual(before);
  expect(db.selectValue("SELECT count(*) FROM events")).toBe(2);
});

test("sums up the latest attempts of each exercise", () => {
  for (let i = 0; i < 30; i++) {
    const outcome = i < 12 ? "wrong_note" : "correct";
    store.append(attempt({ outcome }, NOON + (i < 15 ? 0 : DAY) + i));
  }
  store.append(attempt({ exerciseId: "triads", outcome: "timeout", played: null }));
  const history = store.history(profile).toSorted((a, b) => b.asked - a.asked);
  expect(history).toEqual([
    { exerciseId: "random", asked: 20, right: 18, days: 2, lastAt: NOON + DAY + 29 },
    { exerciseId: "triads", asked: 1, right: 0, days: 1, lastAt: NOON },
  ]);
  expect(store.history("someone else")).toEqual([]);
});

test("a day is the one of the player", () => {
  const evening = (tzOffsetMin: number, at: number) => ({ ...attempt({}, at), tzOffsetMin });
  // 21:30 and 22:30 in Buenos Aires: another day in UTC.
  store.append(evening(-180, 20_000 * DAY + 30 * 60_000));
  store.append(evening(-180, 20_000 * DAY - 60 * 60_000));
  expect(store.history(profile)[0]?.days).toBe(1);
});

test("keeps what is known of each item", () => {
  store.append(attempt());
  store.append(attempt({ itemKey: "string:28:2", outcome: "wrong_octave" }));
  expect(Object.fromEntries(store.skills(profile))).toEqual({
    "string:28:0": { box: 1, dueAt: NOON + DAY },
    "string:28:2": { box: 0, dueAt: NOON },
  });
});

test("remembers where an exercise was left", () => {
  expect(store.lastStep(profile, "triads")).toBeNull();
  store.append(attempt({ exerciseId: "triads", step: 4 }));
  store.append(attempt({ exerciseId: "triads", step: 5 }));
  store.append(attempt());
  expect(store.lastStep(profile, "triads")).toMatchObject({ index: 5, string: 0, pitchClass: 0 });
  expect(store.lastStep(profile, "random")).toBeNull();
});

test("the derived tables come from the events alone", () => {
  store.append({
    ...createEvent("session.started", profile, "s1", {
      exerciseId: "random",
      instrument: { kind: "bass", frets: 20, handedness: "right" },
      tuning: { strings: ["Bb0", "F1", "Bb1", "Eb2"], a4Hz: 440 },
      options: { maxFret: 12, accidentals: false, skippedStrings: [], skippedNotes: [] },
      feedback: "immediate",
    }),
    occurredAt: NOON,
  });
  for (let i = 0; i < 40; i++) {
    const outcome = i % 3 ? "correct" : "wrong_note";
    store.append(attempt({ itemKey: `string:28:${i % 5}`, outcome }, NOON + i * DAY));
  }
  store.append({
    ...createEvent("session.ended", profile, "s1", {}),
    occurredAt: NOON + 41 * DAY,
  });
  const before = dump();
  store.rebuild();
  expect(dump()).toEqual(before);
  // A new version of the app that fills them in another way starts over.
  db.exec("DELETE FROM skills; UPDATE meta SET value = '0' WHERE key = 'projection'");
  openStore(db);
  expect(dump()).toEqual(before);
});

test("does not touch a database from a newer version", () => {
  db.exec("PRAGMA user_version = 999");
  expect(() => openStore(db)).toThrow("newer");
});

test("ids sort by time", () => {
  const ids = [1, 1_000, 1.8e12, 1.8e12 + 1].map((now) => newId(now));
  expect(ids.toSorted()).toEqual(ids);
  for (const id of ids) expect(id).toMatch(/^[\da-f]{8}-[\da-f]{4}-7[\da-f]{3}-[89ab][\da-f]{3}-/);
});
