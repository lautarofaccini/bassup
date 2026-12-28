import {
  type ExerciseHistory,
  isPassed,
  type LastStep,
  PASS_WINDOW,
  RECENT,
  review,
  type Skill,
  tempoKey,
} from "@bassup/core";
import type { Database, SqlValue } from "@sqlite.org/sqlite-wasm";
import {
  type Compilable,
  DummyDriver,
  Kysely,
  SqliteAdapter,
  SqliteIntrospector,
  SqliteQueryCompiler,
  sql,
} from "kysely";
import * as v from "valibot";
import {
  type Backup,
  backupSchema,
  checkPayload,
  createEvent,
  FIRST_INSTRUMENT,
  type NewEvent,
  newId,
  type Payload,
  SCHEMA_VERSION,
  SONG,
} from "./events.ts";
import { migrations } from "./migrations.ts";

interface Tables {
  events: {
    id: string;
    device_id: string;
    device_seq: number;
    profile_id: string;
    session_id: string | null;
    type: string;
    schema_version: number;
    occurred_at: number;
    tz_offset_min: number;
    payload: string;
  };
  meta: { key: string; value: string };
  profiles: { id: string; name: string; settings: string | null; created_at: number };
  aliases: { id: string; profile_id: string };
  sessions: {
    id: string;
    profile_id: string;
    instrument: string;
    exercise_id: string;
    started_at: number;
    ended_at: number | null;
  };
  attempts: {
    event_id: string;
    profile_id: string;
    instrument: string;
    session_id: string | null;
    exercise_id: string;
    item_key: string;
    correct: number;
    response_ms: number | null;
    occurred_at: number;
    day: number;
  };
  runs: {
    event_id: string;
    profile_id: string;
    instrument: string;
    exercise_id: string;
    bpm: number;
    clean: number;
    occurred_at: number;
  };
  skills: {
    profile_id: string;
    instrument: string;
    item_key: string;
    box: number;
    due_at: number;
  };
  passed: { profile_id: string; instrument: string; exercise_id: string; passed_at: number };
  assessed: { profile_id: string; instrument: string; discipline: string; assessed_at: number };
  followed: {
    event_id: string;
    profile_id: string;
    instrument: string;
    exercise_id: string;
    questions: number;
    ms: number;
    occurred_at: number;
    day: number;
  };
}

/** Raise it when the derived tables are filled in another way. */
const PROJECTION = "6";
const DERIVED = [
  "aliases",
  "profiles",
  "sessions",
  "attempts",
  "skills",
  "runs",
  "passed",
  "followed",
  "assessed",
] as const;
const DAY = 86_400_000;

/** Only writes the SQL: the queries run on the open database. */
const query = new Kysely<Tables>({
  dialect: {
    createAdapter: () => new SqliteAdapter(),
    createDriver: () => new DummyDriver(),
    createIntrospector: (db) => new SqliteIntrospector(db),
    createQueryCompiler: () => new SqliteQueryCompiler(),
  },
});

export interface Profile {
  readonly id: string;
  readonly name: string;
  readonly settings: Readonly<Record<string, unknown>> | null;
}

export interface Imported {
  /** New attempts. */
  readonly added: number;
  /** The id that stays after joining both. */
  readonly profileId: string;
  /** The ones used on the other device. */
  readonly settings: Profile["settings"];
}

/** What the progress screen shows. */
export interface Overview {
  readonly items: readonly {
    readonly itemKey: string;
    readonly asked: number;
    readonly right: number;
    readonly box: number;
    readonly dueAt: number;
  }[];
  /** Local days with practice, counted from 1970, latest first. */
  readonly days: readonly {
    readonly day: number;
    readonly asked: number;
    readonly right: number;
    readonly ms: number;
  }[];
}

/** What the plan of the day needs, besides the history. */
export interface Journey {
  /** Exercises, and tempos reached as in "speed@80". */
  readonly passed: readonly { readonly exerciseId: string; readonly at: number }[];
  /** Disciplines that were evaluated. */
  readonly assessed: readonly string[];
  /** Answers of each exercise since the given moment, heard or not. */
  readonly practised: readonly { readonly exerciseId: string; readonly answers: number }[];
  /** Local days with any practice, of any instrument, counted from 1970, latest first. */
  readonly days: readonly number[];
}

export type Store = ReturnType<typeof openStore>;

/** Brings the database up to date and gives what the app can do with it. */
export function openStore(db: Database) {
  function run<Row>(built: Compilable<Row>): Row[] {
    const { sql: text, parameters } = built.compile();
    return db.selectObjects(text, parameters as SqlValue[]) as Row[];
  }

  migrate(db);
  db.transaction(() => {
    const version = meta("projection");
    if (version !== PROJECTION) rebuild();
  });
  const deviceId = meta("device") ?? setMeta("device", newId());

  function meta(key: string): string | undefined {
    return run(query.selectFrom("meta").select("value").where("key", "=", key))[0]?.value;
  }

  function setMeta(key: string, value: string): string {
    run(query.replaceInto("meta").values({ key, value }));
    return value;
  }

  /** The id that stands for all the ids of a person. */
  function canonical(id: string): string {
    const [alias] = run(query.selectFrom("aliases").select("profile_id").where("id", "=", id));
    return alias?.profile_id ?? id;
  }

  /** The oldest id wins, so every device picks the same without talking. */
  function link(a: string, b: string) {
    const [keep = a, drop = b] = [canonical(a), canonical(b)].sort();
    if (keep === drop) return;
    run(query.updateTable("aliases").set("profile_id", keep).where("profile_id", "=", drop));
    run(query.insertInto("aliases").values({ id: drop, profile_id: keep }));
  }

  /** Every id that leads to the same person. */
  function group(id: string): string[] {
    const main = canonical(id);
    const others = run(query.selectFrom("aliases").select("id").where("profile_id", "=", main));
    return [main, ...others.map((other) => other.id)];
  }

  /** Everything that is known of a person with an instrument. */
  function owned(profileId: string, instrument: string) {
    return { profile_id: canonical(profileId), instrument };
  }

  /** What an event was played with: it says it, or its session does. */
  function instrumentOf({ type, sessionId, payload }: NewEvent): string {
    if (type === "session.started") return payload.instrument.kind;
    if (type === "song.recorded") return payload.instrument;
    if (type === "level.assessed" || type === "practice.followed") {
      return payload.instrument ?? FIRST_INSTRUMENT;
    }
    if (!sessionId) return FIRST_INSTRUMENT;
    const session = query.selectFrom("sessions").select("instrument").where("id", "=", sessionId);
    return run(session)[0]?.instrument ?? FIRST_INSTRUMENT;
  }

  /** Updates the derived tables with one event. */
  function project(event: NewEvent) {
    const { id, sessionId, occurredAt } = event;
    const profileId = canonical(event.profileId);
    const owner = owned(profileId, instrumentOf(event));
    const day = Math.floor((occurredAt + event.tzOffsetMin * 60_000) / DAY);
    switch (event.type) {
      case "profile.created": {
        const { name } = event.payload;
        run(
          query
            .insertInto("profiles")
            .values({ id: profileId, name, settings: null, created_at: occurredAt })
            .onConflict((conflict) =>
              name ? conflict.column("id").doUpdateSet({ name }) : conflict.doNothing(),
            ),
        );
        return;
      }
      case "profile.updated": {
        const { name, settings } = event.payload;
        if (name === undefined && settings === undefined) return;
        run(
          query
            .updateTable("profiles")
            .set({
              ...(name !== undefined && { name }),
              ...(settings && { settings: JSON.stringify(settings) }),
            })
            .where("id", "=", profileId),
        );
        return;
      }
      case "session.started":
        run(
          query.insertInto("sessions").values({
            id: sessionId ?? id,
            ...owner,
            exercise_id: event.payload.exerciseId,
            started_at: occurredAt,
            ended_at: null,
          }),
        );
        return;
      case "session.ended":
        run(query.updateTable("sessions").set("ended_at", occurredAt).where("id", "=", sessionId));
        return;
      case "run.recorded": {
        const { exerciseId, bpm, clean } = event.payload;
        run(
          query.insertInto("runs").values({
            event_id: id,
            ...owner,
            exercise_id: exerciseId,
            bpm,
            clean: clean ? 1 : 0,
            occurred_at: occurredAt,
          }),
        );
        attempt(`tempo:${exerciseId}`, exerciseId, clean, null);
        pass(exerciseId, true);
        if (clean) know(tempoKey(exerciseId, bpm), occurredAt);
        return;
      }
      case "attempt.recorded": {
        const { exerciseId, itemKey, outcome, responseMs } = event.payload;
        attempt(itemKey, exerciseId, outcome === "correct", responseMs);
        pass(exerciseId, false);
        return;
      }
      case "level.assessed": {
        const { discipline, passed } = event.payload;
        run(
          query.replaceInto("assessed").values({ ...owner, discipline, assessed_at: occurredAt }),
        );
        // It was known from before: the goals of today already count on it.
        for (const key of passed) know(key, 0);
        return;
      }
      case "song.recorded":
        return follow(SONG, 1, event.payload.ms);
      case "practice.followed": {
        const { exerciseId, questions, ms } = event.payload;
        return follow(exerciseId, questions, ms);
      }
      case "profile.linked": // Taken into account before the rest.
      case "profile.deleted":
      case "calibration.recorded":
        return;
    }

    /** Practice that counts for the day and not for the skill. */
    function follow(exerciseId: string, questions: number, ms: number) {
      run(
        query.insertInto("followed").values({
          event_id: id,
          ...owner,
          exercise_id: exerciseId,
          questions,
          ms,
          occurred_at: occurredAt,
          day,
        }),
      );
    }

    function know(key: string, at: number) {
      const values = { ...owner, exercise_id: key, passed_at: at };
      const isEarlier = sql<number>`min(passed_at, excluded.passed_at)`;
      run(
        query
          .insertInto("passed")
          .values(values)
          .onConflict((conflict) =>
            conflict
              .columns(["profile_id", "instrument", "exercise_id"])
              .doUpdateSet({ passed_at: isEarlier }),
          ),
      );
    }

    function pass(exerciseId: string, tempo: boolean) {
      const own = { ...owner, exercise_id: exerciseId };
      const before = query.selectFrom("passed").select("passed_at");
      if (run(before.where(({ and }) => and(own))).length > 0) return;
      const latest = run(
        query
          .selectFrom("attempts")
          .innerJoin("events", "events.id", "attempts.event_id")
          .select("correct")
          .where("attempts.profile_id", "=", own.profile_id)
          .where("attempts.instrument", "=", own.instrument)
          .where("attempts.exercise_id", "=", exerciseId)
          .where(sql`json_extract(events.payload, '$.partial')`, "is", null)
          .orderBy("attempts.occurred_at", "desc")
          .limit(PASS_WINDOW),
      );
      const right = latest.map(({ correct }) => correct === 1);
      if (isPassed(right, tempo)) know(exerciseId, occurredAt);
    }

    /** A series with metronome counts as one attempt. */
    function attempt(
      itemKey: string,
      exerciseId: string,
      correct: boolean,
      responseMs: number | null,
    ) {
      run(
        query.insertInto("attempts").values({
          event_id: id,
          ...owner,
          session_id: sessionId,
          exercise_id: exerciseId,
          item_key: itemKey,
          correct: correct ? 1 : 0,
          response_ms: responseMs,
          occurred_at: occurredAt,
          day,
        }),
      );
      const [before] = run(
        query
          .selectFrom("skills")
          .select(["box", "due_at as dueAt"])
          .where(({ and }) => and({ ...owner, item_key: itemKey })),
      );
      const { box, dueAt } = review(before, correct, occurredAt);
      run(query.replaceInto("skills").values({ ...owner, item_key: itemKey, box, due_at: dueAt }));
    }
  }

  function rebuild() {
    for (const table of DERIVED) run(query.deleteFrom(table));
    const rows = run(
      query.selectFrom("events").selectAll().orderBy("occurred_at").orderBy("device_seq"),
    );
    for (const row of rows) {
      if (row.type === "profile.linked") link(row.profile_id, JSON.parse(row.payload).profileId);
    }
    for (const row of rows) {
      project({
        id: row.id,
        type: row.type,
        profileId: row.profile_id,
        sessionId: row.session_id,
        occurredAt: row.occurred_at,
        tzOffsetMin: row.tz_offset_min,
        payload: JSON.parse(row.payload),
      } as NewEvent);
    }
    setMeta("projection", PROJECTION);
  }

  function log(event: NewEvent) {
    const payload = checkPayload(event.type, event.payload);
    const [last] = run(
      query
        .selectFrom("events")
        .select(({ fn }) => fn.max("device_seq").as("seq"))
        .where("device_id", "=", deviceId),
    );
    run(
      query.insertInto("events").values({
        id: event.id,
        device_id: deviceId,
        device_seq: (last?.seq ?? 0) + 1,
        profile_id: event.profileId,
        session_id: event.sessionId,
        type: event.type,
        schema_version: SCHEMA_VERSION,
        occurred_at: event.occurredAt,
        tz_offset_min: event.tzOffsetMin,
        payload: JSON.stringify(payload),
      }),
    );
  }

  /** The event and what it changes are saved together, or not at all. */
  function append(event: NewEvent) {
    db.savepoint(() => {
      log(event);
      if (event.type === "profile.linked") rebuild();
      else if (event.type === "profile.deleted") purge(event.profileId);
      else project(event);
    });
  }

  function purge(profileId: string) {
    const ids = group(profileId);
    for (const id of ids) {
      if (id !== profileId) log(createEvent("profile.deleted", id, null, {}));
    }
    run(
      query
        .deleteFrom("events")
        .where("profile_id", "in", ids)
        .where("type", "!=", "profile.deleted"),
    );
    rebuild();
  }

  return {
    append,
    rebuild: () => db.transaction(rebuild),

    /** Oldest first. There is always one. */
    profiles(): Profile[] {
      const all = () => run(query.selectFrom("profiles").selectAll().orderBy("created_at"));
      if (all().length === 0) append(createEvent("profile.created", newId(), null, { name: "" }));
      return all().map(({ id, name, settings }) => ({
        id,
        name,
        settings: settings === null ? null : JSON.parse(settings),
      }));
    },

    exportProfile(profileId: string): Backup {
      const rows = run(
        query
          .selectFrom("events")
          .selectAll()
          .where("profile_id", "in", group(profileId))
          .orderBy("occurred_at"),
      );
      return {
        format: "bassup-progress",
        version: 1,
        events: rows.map((row) => ({
          id: row.id,
          deviceId: row.device_id,
          deviceSeq: row.device_seq,
          profileId: row.profile_id,
          sessionId: row.session_id,
          type: row.type as NewEvent["type"],
          schemaVersion: SCHEMA_VERSION,
          occurredAt: row.occurred_at,
          tzOffsetMin: row.tz_offset_min,
          payload: JSON.parse(row.payload),
        })),
      };
    },

    /**
     * Adds the progress of another device to a profile. What was already here is
     * skipped.
     */
    importBackup(profileId: string, backup: unknown): Imported {
      const { events } = v.parse(backupSchema, backup);
      const count = () =>
        run(query.selectFrom("attempts").select(({ fn }) => fn.countAll<number>().as("n")))[0]?.n ??
        0;
      const before = count();
      db.transaction(() => {
        for (const event of events) {
          run(
            query
              .insertInto("events")
              .values({
                id: event.id,
                device_id: event.deviceId,
                device_seq: event.deviceSeq,
                profile_id: event.profileId,
                session_id: event.sessionId,
                type: event.type,
                schema_version: event.schemaVersion,
                occurred_at: event.occurredAt,
                tz_offset_min: event.tzOffsetMin,
                payload: JSON.stringify(event.payload),
              })
              .onConflict((conflict) => conflict.doNothing()),
          );
        }
        rebuild();
        const known = new Set(group(profileId));
        for (const other of new Set(events.map((event) => event.profileId))) {
          if (known.has(other)) continue;
          append(createEvent("profile.linked", profileId, null, { profileId: other }));
          for (const id of group(profileId)) known.add(id);
        }
      });
      const updates = events
        .filter(({ type }) => type === "profile.updated")
        .toSorted((a, b) => a.occurredAt - b.occurredAt)
        .map(({ payload }) => payload as Payload<"profile.updated">);
      return {
        added: count() - before,
        profileId: canonical(profileId),
        settings: updates.findLast((update) => update.settings)?.settings ?? null,
      };
    },

    overview(profileId: string, instrument: string): Overview {
      const owner = owned(profileId, instrument);
      const played = {
        "attempts.profile_id": owner.profile_id,
        "attempts.instrument": owner.instrument,
      };
      const items = run(
        query
          .selectFrom("attempts")
          .innerJoin("skills", (join) =>
            join
              .onRef("skills.item_key", "=", "attempts.item_key")
              .onRef("skills.profile_id", "=", "attempts.profile_id")
              .onRef("skills.instrument", "=", "attempts.instrument"),
          )
          .select(({ fn }) => [
            "attempts.item_key as itemKey",
            "skills.box",
            "skills.due_at as dueAt",
            fn.countAll<number>().as("asked"),
            fn.sum<number>("correct").as("right"),
          ])
          .where(({ and }) => and(played))
          .groupBy("attempts.item_key"),
      );
      const sessions = query
        .selectFrom("attempts")
        .leftJoin("sessions", "sessions.id", "attempts.session_id")
        .select(({ fn }) => [
          "day",
          fn.countAll<number>().as("asked"),
          fn.sum<number>("correct").as("right"),
          // Up to the last answer: the app may stay open after practising.
          sql<number>`max(occurred_at) - min(coalesce(started_at, occurred_at))`.as("ms"),
        ])
        .where(({ and }) => and(played))
        .groupBy(["day", "attempts.session_id"])
        .as("sessions");
      const days = run(
        query
          .selectFrom(sessions)
          .select(({ fn }) => [
            "day",
            fn.sum<number>("asked").as("asked"),
            fn.sum<number>("right").as("right"),
            fn.sum<number>("ms").as("ms"),
          ])
          .groupBy("day")
          .orderBy("day", "desc"),
      );
      const followed = run(
        query
          .selectFrom("followed")
          .select(({ fn }) => ["day", fn.sum<number>("ms").as("ms")])
          .where(({ and }) => and(owner))
          .groupBy("day"),
      );
      const byDay = new Map(days.map((each) => [each.day, each]));
      for (const { day, ms } of followed) {
        const heard = byDay.get(day) ?? { day, asked: 0, right: 0, ms: 0 };
        byDay.set(day, { ...heard, ms: heard.ms + ms });
      }
      return { items, days: [...byDay.values()].toSorted((a, b) => b.day - a.day) };
    },

    /** How the latest attempts of each exercise went, up to a moment. */
    history(
      profileId: string,
      instrument: string,
      before = Number.MAX_SAFE_INTEGER,
    ): ExerciseHistory[] {
      const owner = owned(profileId, instrument);
      const latest = query
        .selectFrom("attempts")
        .select(["exercise_id", "correct", "day", "occurred_at"])
        .select(
          sql<number>`row_number() OVER (PARTITION BY exercise_id ORDER BY occurred_at DESC)`.as(
            "age",
          ),
        )
        .where(({ and }) => and(owner))
        .where("occurred_at", "<", before)
        .as("latest");
      const heard = run(
        query
          .selectFrom(latest)
          .select(({ fn }) => [
            "exercise_id as exerciseId",
            fn.countAll<number>().as("asked"),
            fn.sum<number>("correct").as("right"),
            fn.count<number>("day").distinct().as("days"),
            fn.max("occurred_at").as("lastAt"),
          ])
          .where("age", "<=", RECENT)
          .groupBy("exercise_id"),
      );
      const followed = run(
        query
          .selectFrom("followed")
          .select(({ fn }) => ["exercise_id as exerciseId", fn.max("occurred_at").as("lastAt")])
          .where(({ and }) => and(owner))
          .where("occurred_at", "<", before)
          .groupBy("exercise_id"),
      );
      const all = new Map<string, ExerciseHistory>(heard.map((each) => [each.exerciseId, each]));
      for (const { exerciseId, lastAt } of followed) {
        const past = all.get(exerciseId) ?? { exerciseId, asked: 0, right: 0, days: 0, lastAt };
        all.set(exerciseId, { ...past, lastAt: Math.max(past.lastAt, lastAt) });
      }
      return [...all.values()];
    },

    journey(profileId: string, instrument: string, since: number): Journey {
      const owner = owned(profileId, instrument);
      const passed = run(
        query
          .selectFrom("passed")
          .select(["exercise_id as exerciseId", "passed_at as at"])
          .where(({ and }) => and(owner)),
      );
      const evaluations = run(
        query
          .selectFrom("assessed")
          .select(["discipline", "assessed_at as at"])
          .where(({ and }) => and(owner)),
      );
      const assessed = evaluations.map(({ discipline }) => discipline);
      // Being evaluated is not practising what was asked.
      const from = Math.max(since, ...evaluations.map(({ at }) => at + 1));
      const heard = query
        .selectFrom("attempts")
        .select(["instrument", "exercise_id", "day", "occurred_at", sql<number>`1`.as("answers")])
        .where("profile_id", "=", owner.profile_id);
      const followed = query
        .selectFrom("followed")
        .select(["instrument", "exercise_id", "day", "occurred_at", "questions as answers"])
        .where("profile_id", "=", owner.profile_id);
      const all = heard.unionAll(followed).as("everything");
      const practised = run(
        query
          .selectFrom(all)
          .select(({ fn }) => [
            "exercise_id as exerciseId",
            fn.sum<number>("answers").as("answers"),
          ])
          .where("instrument", "=", instrument)
          .where("occurred_at", ">=", from)
          .groupBy("exercise_id"),
      );
      const days = run(query.selectFrom(all).select("day").distinct().orderBy("day", "desc"));
      return { passed, assessed, practised, days: days.map(({ day }) => day) };
    },

    skills(profileId: string, instrument: string): Map<string, Skill> {
      const rows = run(
        query
          .selectFrom("skills")
          .select(["item_key", "box", "due_at as dueAt"])
          .where(({ and }) => and(owned(profileId, instrument))),
      );
      return new Map(rows.map(({ item_key, box, dueAt }) => [item_key, { box, dueAt }]));
    },

    /** Latest runs of each exercise with metronome, oldest first. */
    tempos(
      profileId: string,
      instrument: string,
    ): { exerciseId: string; bpm: number; clean: boolean }[] {
      return run(
        query
          .selectFrom("runs")
          .select(["exercise_id as exerciseId", "bpm", "clean"])
          .where(({ and }) => and(owned(profileId, instrument)))
          .orderBy("occurred_at"),
      ).map((row) => ({ ...row, clean: row.clean === 1 }));
    },

    /** Where the player left an exercise. */
    lastStep(profileId: string, instrument: string, exerciseId: string): LastStep | null {
      const [row] = run(
        query
          .selectFrom("attempts")
          .innerJoin("events", "events.id", "attempts.event_id")
          .select("events.payload")
          .where("attempts.profile_id", "=", canonical(profileId))
          .where("attempts.instrument", "=", instrument)
          .where("attempts.exercise_id", "=", exerciseId)
          // A series counts as an attempt too, but it has no place in the exercise.
          .where("events.type", "=", "attempt.recorded")
          // Neither does the answer of an evaluation.
          .where(sql`json_extract(events.payload, '$.step')`, "is not", null)
          .orderBy("attempts.occurred_at", "desc")
          .orderBy("events.device_seq", "desc")
          .limit(1),
      );
      if (!row) return null;
      const {
        step,
        partial = false,
        expected,
      } = checkPayload("attempt.recorded", JSON.parse(row.payload)) as Extract<
        NewEvent,
        { type: "attempt.recorded" }
      >["payload"];
      return step === null ? null : { ...expected, partial, index: step };
    },
  };
}

function migrate(db: Database) {
  const version = Number(db.selectValue("PRAGMA user_version"));
  if (version > migrations.length) throw new Error("The database is from a newer version");
  migrations.slice(version).forEach((migration, i) => {
    db.transaction(() => {
      db.exec(migration);
      db.exec(`PRAGMA user_version = ${version + i + 1}`);
    });
  });
}
