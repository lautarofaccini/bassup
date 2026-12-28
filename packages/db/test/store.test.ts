import sqlite3InitModule, { type Database } from "@sqlite.org/sqlite-wasm";
import { beforeEach, expect, test } from "vitest";
import { createEvent, type NewEvent, newId, type Payload, SONG } from "../src/events.ts";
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
  profile = store.profiles()[0]?.id ?? expect.fail("no profile");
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
  ["profiles", "sessions", "attempts", "skills", "passed", "followed", "assessed"].map((table) =>
    db.selectArrays(`SELECT * FROM ${table} ORDER BY 1, 2`),
  );

test("keeps the profile and the device when it is opened again", () => {
  const device = db.selectValue("SELECT value FROM meta WHERE key = 'device'");
  const again = openStore(db);
  expect(again.profiles().map(({ id }) => id)).toEqual([profile]);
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
  const history = store.history(profile, "bass").toSorted((a, b) => b.asked - a.asked);
  expect(history).toEqual([
    { exerciseId: "random", asked: 20, right: 18, days: 2, lastAt: NOON + DAY + 29 },
    { exerciseId: "triads", asked: 1, right: 0, days: 1, lastAt: NOON },
  ]);
  expect(store.history("someone else", "bass")).toEqual([]);
});

test("a day is the one of the player", () => {
  const evening = (tzOffsetMin: number, at: number) => ({ ...attempt({}, at), tzOffsetMin });
  // 21:30 and 22:30 in Buenos Aires: another day in UTC.
  store.append(evening(-180, 20_000 * DAY + 30 * 60_000));
  store.append(evening(-180, 20_000 * DAY - 60 * 60_000));
  expect(store.history(profile, "bass")[0]?.days).toBe(1);
});

test("keeps what is known of each item", () => {
  store.append(attempt());
  store.append(attempt({ itemKey: "string:28:2", outcome: "wrong_octave" }));
  expect(Object.fromEntries(store.skills(profile, "bass"))).toEqual({
    "string:28:0": { box: 1, dueAt: NOON + DAY },
    "string:28:2": { box: 0, dueAt: NOON },
  });
});

test("remembers where an exercise was left", () => {
  expect(store.lastStep(profile, "bass", "triads")).toBeNull();
  store.append(attempt({ exerciseId: "triads", step: 4 }));
  store.append(attempt({ exerciseId: "triads", step: 5 }));
  store.append(attempt());
  const left = { index: 5, partial: false, string: 0, pitchClass: 0, pattern: null, root: null };
  expect(store.lastStep(profile, "bass", "triads")).toEqual(left);
  expect(store.lastStep(profile, "bass", "random")).toBeNull();
  // The answers of an evaluation have no place.
  store.append(attempt({ exerciseId: "triads", step: null }, NOON + 1));
  expect(store.lastStep(profile, "bass", "triads")).toEqual(left);
  store.append(attempt({ exerciseId: "triads", step: 2, partial: true }, NOON + 2));
  expect(store.lastStep(profile, "bass", "triads")).toMatchObject({ index: 2, partial: true });
});

test("the parts of a lesson are practice, but they are not enough to pass", () => {
  const isPassed = () => store.journey(profile, "bass", NOON - 1).passed.length === 1;
  for (let i = 0; i < 20; i++) {
    store.append(attempt({ exerciseId: "scale", step: i, partial: true }, NOON + i));
  }
  expect(isPassed()).toBe(false);
  expect(store.history(profile, "bass")).toMatchObject([{ exerciseId: "scale", asked: 20 }]);
  for (let i = 0; i < 8; i++) {
    expect(isPassed()).toBe(false);
    store.append(attempt({ exerciseId: "scale", step: i }, NOON + 100 + i));
  }
  expect(isPassed()).toBe(true);
  const before = dump();
  store.rebuild();
  expect(dump()).toEqual(before);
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

test("a run with metronome counts as one attempt", () => {
  const payload = {
    exerciseId: "tempo-pulse",
    bpm: 60,
    notesPerBeat: 1,
    notes: 8,
    right: 8,
    extra: 0,
    spreadMs: 12,
    driftMs: 0,
    offsetMs: 150,
    clean: true,
  };
  store.append(createEvent("run.recorded", profile, "s1", payload));
  store.append(createEvent("run.recorded", profile, "s1", { ...payload, clean: false }));
  expect(store.history(profile, "bass")).toMatchObject([
    { exerciseId: "tempo-pulse", asked: 2, right: 1 },
  ]);
  expect(store.tempos(profile, "bass").map(({ bpm }) => bpm)).toEqual([60, 60]);
  expect(store.lastStep(profile, "bass", "tempo-pulse")).toBeNull();
  const before = dump();
  store.rebuild();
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

/** Another device, with its own profile. */
function device() {
  const other = openStore(new sqlite3.oo1.DB(":memory:"));
  const id = other.profiles()[0]?.id ?? expect.fail("no profile");
  return { store: other, id };
}
/** As it travels in a file. */
const file = (from: Store, id: string) => JSON.parse(JSON.stringify(from.exportProfile(id)));

test("joins the progress of two devices, in any direction", () => {
  const phone = device();
  store.append(attempt());
  phone.store.append({ ...attempt({ exerciseId: "triads" }), profileId: phone.id });
  phone.store.append(createEvent("profile.updated", phone.id, null, { name: "Ana" }));

  expect(store.importBackup(profile, file(phone.store, phone.id)).added).toBe(1);
  expect(store.importBackup(profile, file(phone.store, phone.id)).added).toBe(0);
  expect(phone.store.importBackup(phone.id, file(store, profile)).added).toBe(1);
  expect(store.importBackup(profile, file(phone.store, phone.id)).added).toBe(0);

  for (const [each, id] of [
    [store, profile],
    [phone.store, phone.id],
  ] as const) {
    expect(each.profiles()).toEqual([
      { id: [profile, phone.id].sort()[0], name: "Ana", settings: null },
    ]);
    expect(
      each
        .history(id, "bass")
        .map(({ exerciseId }) => exerciseId)
        .sort(),
    ).toEqual(["random", "triads"]);
  }
  // New attempts count for the same person, whatever the id.
  store.append(attempt());
  expect(store.history(phone.id, "bass")).toEqual(store.history(profile, "bass"));
  const before = dump();
  store.rebuild();
  expect(dump()).toEqual(before);
});

test("three devices end up with one profile", () => {
  const [b, c] = [device(), device()];
  b.store.importBackup(b.id, file(c.store, c.id));
  store.importBackup(profile, file(b.store, b.id));
  expect(store.profiles()).toHaveLength(1);
  c.store.importBackup(c.id, file(store, profile));
  expect(c.store.profiles()).toEqual(store.profiles());
});

test("rejects files that are not a backup, without changing anything", () => {
  const other = device();
  other.store.append({ ...attempt(), profileId: other.id });
  const good = file(other.store, other.id);
  const before = dump();
  for (const bad of [
    null,
    {},
    { ...good, format: "x" },
    { ...good, events: [] },
    { ...good, events: [...good.events, { ...good.events[0], id: "z", payload: {} }] },
  ]) {
    expect(() => store.importBackup(profile, bad)).toThrow();
  }
  expect(dump()).toEqual(before);
});

test("deletes a profile with all of its ids, and nothing else", () => {
  const phone = device();
  phone.store.append({ ...attempt(), profileId: phone.id });
  store.importBackup(profile, file(phone.store, phone.id));
  store.append(createEvent("profile.created", "other", null, { name: "Otra" }));
  store.append({ ...attempt(), profileId: "other" });
  store.append(createEvent("profile.deleted", profile, null, {}));
  expect(store.profiles().map(({ name }) => name)).toEqual(["Otra"]);
  expect(store.history("other", "bass")).toHaveLength(1);
  expect(db.selectValues("SELECT DISTINCT type FROM events WHERE profile_id <> 'other'")).toEqual([
    "profile.deleted",
  ]);
  expect(() => db.exec("DELETE FROM events WHERE profile_id = 'other'")).toThrow("append-only");
  expect(() => db.exec("DELETE FROM events")).toThrow("append-only");
  store.append(createEvent("profile.deleted", "other", null, {}));
  expect(store.profiles()).toHaveLength(1);
});

test("a deleted profile can be restored from its file", () => {
  store.append(attempt());
  const old = file(store, profile);
  store.append(createEvent("profile.deleted", profile, null, {}));
  const next = store.profiles()[0]?.id ?? expect.fail("no profile");
  expect(store.importBackup(next, old).added).toBe(1);
  expect(store.profiles()).toHaveLength(1);
});

test("keeps the settings of each profile", () => {
  store.append(createEvent("profile.updated", profile, null, { settings: { tuningId: "a" } }));
  store.append(createEvent("profile.updated", profile, null, { name: "Ana" }));
  expect(store.profiles()).toEqual([{ id: profile, name: "Ana", settings: { tuningId: "a" } }]);
});

test("the overview adds up items and days", () => {
  store.append(attempt({}, NOON));
  store.append(attempt({ outcome: "timeout" }, NOON + 60_000));
  store.append(attempt({ itemKey: "string:28:2" }, NOON + DAY));
  const { items, days } = store.overview(profile, "bass");
  expect(items).toEqual([
    { itemKey: "string:28:0", asked: 2, right: 1, box: 0, dueAt: NOON + 60_000 },
    { itemKey: "string:28:2", asked: 1, right: 1, box: 1, dueAt: NOON + 2 * DAY },
  ]);
  expect(days).toEqual([
    { day: 20_001, asked: 1, right: 1, ms: 0 },
    { day: 20_000, asked: 2, right: 1, ms: 60_000 },
  ]);
});

test("an exercise is passed with eight of ten, and stays passed", () => {
  const answer = (right: boolean, i: number) =>
    store.append(attempt({ outcome: right ? "correct" : "timeout" }, NOON + i));
  [false, false, false, ...Array(7).fill(true)].forEach(answer);
  expect(store.journey(profile, "bass", 0).passed).toEqual([]);
  answer(true, 10);
  expect(store.journey(profile, "bass", 0).passed).toEqual([
    { exerciseId: "random", at: NOON + 10 },
  ]);
  for (let i = 11; i < 30; i++) answer(false, i);
  const before = dump();
  store.rebuild();
  expect(dump()).toEqual(before);
  expect(store.journey(profile, "bass", 0).passed).toHaveLength(1);
});

test("an evaluation tells what was known, and is not practice", () => {
  store.append(attempt({ exerciseId: "thirds" }, NOON));
  const evaluated = createEvent("level.assessed", profile, null, {
    discipline: "speed",
    passed: ["speed-fingers@60", "random"],
  });
  store.append({ ...evaluated, occurredAt: NOON + 5, tzOffsetMin: 0 });
  store.append(attempt({ exerciseId: "octaves" }, NOON + 6));
  expect(store.journey(profile, "bass", NOON)).toEqual({
    passed: [
      { exerciseId: "random", at: 0 },
      { exerciseId: "speed-fingers@60", at: 0 },
    ],
    assessed: ["speed"],
    practised: [{ exerciseId: "octaves", answers: 1 }],
    days: [20_000],
  });
  const before = dump();
  store.rebuild();
  expect(dump()).toEqual(before);
});

test("practice without a microphone counts for the day and not for the skill", () => {
  store.append(attempt({}, NOON));
  const followed = createEvent("practice.followed", profile, null, {
    exerciseId: "triads",
    questions: 12,
    ms: 60_000,
  });
  store.append({ ...followed, occurredAt: NOON + DAY, tzOffsetMin: 0 });
  expect(store.journey(profile, "bass", NOON + 1)).toEqual({
    passed: [],
    assessed: [],
    practised: [{ exerciseId: "triads", answers: 12 }],
    days: [20_001, 20_000],
  });
  expect(store.history(profile, "bass")).toContainEqual({
    exerciseId: "triads",
    asked: 0,
    right: 0,
    days: 0,
    lastAt: NOON + DAY,
  });
  expect(store.history(profile, "bass", NOON + DAY)).toHaveLength(1);
  const { items, days } = store.overview(profile, "bass");
  expect(items).toHaveLength(1);
  expect(days[0]).toEqual({ day: 20_001, asked: 0, right: 0, ms: 60_000 });
});

test("updates the database of the first version", async () => {
  const { migrations } = await import("../src/migrations.ts");
  const old = new sqlite3.oo1.DB(":memory:");
  old.exec(migrations[0] ?? "");
  old.exec(`PRAGMA user_version = 1; INSERT INTO meta VALUES ('projection', '1'), ('device', 'd');
    INSERT INTO events VALUES ('e1', 'd', 1, 'p', NULL, 'profile.created', 1, 5, 0, '{"name":""}')`);
  const updated = openStore(old);
  expect(updated.profiles()).toEqual([{ id: "p", name: "", settings: null }]);
});

test("each instrument has its own progress, and the days are of the person", () => {
  const start = (kind: string, session: string) =>
    store.append({
      ...createEvent("session.started", profile, session, {
        exerciseId: "random",
        instrument: { kind, frets: 20, handedness: "right" },
        tuning: { strings: ["E2", "A2", "D3", "G3", "B3", "E4"], a4Hz: 440 },
        options: { maxFret: 12, accidentals: false, skippedStrings: [], skippedNotes: [] },
        feedback: "immediate",
      }),
      occurredAt: NOON - 1,
    });
  start("bass", "s1");
  start("guitar", "s2");
  for (let i = 0; i < 10; i++) store.append(attempt({}, NOON + i));
  store.append({ ...attempt({ outcome: "wrong_note" }, NOON + DAY), sessionId: "s2" });
  store.append({
    ...createEvent("level.assessed", profile, null, {
      discipline: "chords",
      passed: ["first-chords"],
      instrument: "guitar",
    }),
    occurredAt: NOON,
  });
  const bass = store.journey(profile, "bass", 0);
  const guitar = store.journey(profile, "guitar", 0);
  expect(bass.passed.map(({ exerciseId }) => exerciseId)).toEqual(["random"]);
  expect(guitar.passed.map(({ exerciseId }) => exerciseId)).toEqual(["first-chords"]);
  expect([bass.assessed, guitar.assessed]).toEqual([[], ["chords"]]);
  expect([bass.days, guitar.days]).toEqual([
    [20_001, 20_000],
    [20_001, 20_000],
  ]);
  expect(store.skills(profile, "bass").get("string:28:0")?.box).toBe(1);
  expect(store.skills(profile, "guitar").get("string:28:0")?.box).toBe(0);
  expect(store.history(profile, "guitar")).toMatchObject([{ exerciseId: "random", asked: 1 }]);
  expect(store.overview(profile, "guitar").items).toHaveLength(1);
  expect(store.lastStep(profile, "guitar", "triads")).toBeNull();
});

test("a tablature counts for the day of its instrument, and says nothing about the exercises", () => {
  const pass = createEvent("song.recorded", profile, null, {
    instrument: "bass",
    speed: 70,
    notes: 16,
    right: 14,
    extra: 1,
    clean: false,
    ms: 20_000,
  });
  store.append({ ...pass, occurredAt: NOON, tzOffsetMin: 0 });
  expect(store.journey(profile, "bass", NOON - 1)).toEqual({
    passed: [],
    assessed: [],
    practised: [{ exerciseId: SONG, answers: 1 }],
    days: [20_000],
  });
  expect(store.journey(profile, "guitar", NOON - 1).practised).toEqual([]);
  expect(store.overview(profile, "bass").days[0]).toMatchObject({ right: 0, ms: 20_000 });
});
