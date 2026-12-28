import * as v from "valibot";

const id = v.pipe(v.string(), v.nonEmpty());
const integer = v.pipe(v.number(), v.integer());

export const SCHEMA_VERSION = 1;

/** What was practised when an event does not say it: at first there was nothing else. */
export const FIRST_INSTRUMENT = "bass";

/** Version 1 of each payload. A change of shape adds a version. */
const payloads = {
  "profile.created": v.strictObject({ name: v.string() }),
  /** What changed. The settings are whole and belong to the interface. */
  "profile.updated": v.strictObject({
    name: v.optional(v.string()),
    settings: v.optional(v.record(v.string(), v.unknown())),
  }),
  /** Another id of the same person, from another device. */
  "profile.linked": v.strictObject({ profileId: id }),
  "profile.deleted": v.strictObject({}),
  "session.started": v.strictObject({
    exerciseId: id,
    /** Copied, so later changes of the settings do not alter the past. */
    instrument: v.strictObject({
      kind: v.string(),
      frets: integer,
      handedness: v.picklist(["left", "right"]),
    }),
    /** Open strings from the lowest, spelled: "Eb1". */
    tuning: v.strictObject({ strings: v.array(id), a4Hz: v.number() }),
    options: v.strictObject({
      maxFret: integer,
      accidentals: v.boolean(),
      skippedStrings: v.array(integer),
      skippedNotes: v.array(integer),
    }),
    feedback: v.picklist(["immediate", "deferred"]),
  }),
  "session.ended": v.strictObject({}),
  "calibration.recorded": v.strictObject({
    engine: v.string(),
    noise: v.number(),
    playing: v.number(),
    gate: v.number(),
  }),
  /** A series with metronome, judged at the end. */
  "run.recorded": v.strictObject({
    exerciseId: id,
    bpm: integer,
    notesPerBeat: integer,
    notes: integer,
    right: integer,
    extra: integer,
    spreadMs: integer,
    driftMs: integer,
    offsetMs: integer,
    clean: v.boolean(),
  }),
  /** The evaluation of a discipline, and what it showed as known. */
  "level.assessed": v.strictObject({
    discipline: id,
    passed: v.array(id),
    instrument: v.optional(id),
  }),
  /** Practice that the app did not listen to: it says nothing about the skill. */
  "practice.followed": v.strictObject({
    exerciseId: id,
    questions: integer,
    ms: integer,
    instrument: v.optional(id),
  }),
  /** A pass over a part of a tablature. Its name stays out: only that it was played. */
  "song.recorded": v.strictObject({
    instrument: id,
    speed: integer,
    notes: integer,
    right: integer,
    extra: integer,
    clean: v.boolean(),
    ms: integer,
  }),
  "attempt.recorded": v.strictObject({
    exerciseId: id,
    itemKey: id,
    /** Place in the exercise, to go on from there. Null without an order. */
    step: v.nullable(integer),
    /** Not enough to pass: the rest of the lesson is not known yet, or an evaluation decides. */
    partial: v.optional(v.boolean()),
    expected: v.strictObject({
      string: v.nullable(integer),
      pitchClass: integer,
      pattern: v.nullable(v.string()),
      root: v.nullable(integer),
    }),
    /** What sounded, or null after a timeout. */
    played: v.nullable(v.strictObject({ midi: integer, hz: v.number(), clarity: v.number() })),
    outcome: v.picklist(["correct", "wrong_octave", "wrong_note", "timeout", "skipped"]),
    responseMs: v.nullable(integer),
  }),
};

export type EventType = keyof typeof payloads;
export type Payload<T extends EventType> = v.InferOutput<(typeof payloads)[T]>;

export type NewEvent = {
  [T in EventType]: {
    readonly id: string;
    readonly type: T;
    readonly profileId: string;
    readonly sessionId: string | null;
    readonly occurredAt: number;
    readonly tzOffsetMin: number;
    readonly payload: Payload<T>;
  };
}[EventType];

/** Throws when the payload does not have the shape of its type. */
export const checkPayload = (type: EventType, payload: unknown) => v.parse(payloads[type], payload);

const row = v.strictObject({
  id,
  deviceId: id,
  deviceSeq: integer,
  profileId: id,
  sessionId: v.nullable(v.string()),
  type: v.picklist(Object.keys(payloads) as EventType[]),
  schemaVersion: v.literal(SCHEMA_VERSION),
  occurredAt: integer,
  tzOffsetMin: integer,
  payload: v.unknown(),
});

/** Stands for any tablature where exercises are counted. */
export const SONG = "song";

/** The progress of a profile, to take it to another device. */
export const backupSchema = v.object({
  format: v.literal("bassup-progress"),
  version: v.literal(1),
  events: v.pipe(
    v.array(row),
    v.check((events) => events.some(({ type }) => type === "profile.created")),
    v.check((events) => events.every(({ type }) => type !== "profile.deleted")),
    v.check((events) => events.every((e) => v.safeParse(payloads[e.type], e.payload).success)),
  ),
});
export type Backup = v.InferOutput<typeof backupSchema>;

/** UUIDv7: sorts by creation time. */
export function newId(now = Date.now()): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const view = new DataView(bytes.buffer);
  view.setUint16(0, Math.floor(now / 2 ** 32));
  view.setUint32(2, now % 2 ** 32);
  view.setUint8(6, 0x70 | (view.getUint8(6) & 0x0f));
  view.setUint8(8, 0x80 | (view.getUint8(8) & 0x3f));
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}

/** Fills in what every event has. */
export function createEvent<T extends EventType>(
  type: T,
  profileId: string,
  sessionId: string | null,
  payload: Payload<T>,
): NewEvent {
  const now = Date.now();
  const tzOffsetMin = -new Date(now).getTimezoneOffset();
  const event = { id: newId(now), type, profileId, sessionId, occurredAt: now, tzOffsetMin };
  return { ...event, payload } as NewEvent;
}
