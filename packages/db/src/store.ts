import { type ExerciseHistory, type LastStep, RECENT, review, type Skill } from "@bassup/core";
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
import { checkPayload, createEvent, type NewEvent, newId, SCHEMA_VERSION } from "./events.ts";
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
  profiles: { id: string; name: string; created_at: number };
  sessions: {
    id: string;
    profile_id: string;
    exercise_id: string;
    started_at: number;
    ended_at: number | null;
  };
  attempts: {
    event_id: string;
    profile_id: string;
    exercise_id: string;
    item_key: string;
    correct: number;
    response_ms: number | null;
    occurred_at: number;
    day: number;
  };
  skills: { profile_id: string; item_key: string; box: number; due_at: number };
}

/** Raise it when the derived tables are filled in another way. */
const PROJECTION = "1";
const DERIVED = ["profiles", "sessions", "attempts", "skills"] as const;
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

  /** Updates the derived tables with one event. */
  function project(event: NewEvent) {
    const { id, profileId, sessionId, occurredAt } = event;
    switch (event.type) {
      case "profile.created": {
        const { name } = event.payload;
        run(query.insertInto("profiles").values({ id: profileId, name, created_at: occurredAt }));
        return;
      }
      case "session.started":
        run(
          query.insertInto("sessions").values({
            id: sessionId ?? id,
            profile_id: profileId,
            exercise_id: event.payload.exerciseId,
            started_at: occurredAt,
            ended_at: null,
          }),
        );
        return;
      case "session.ended":
        run(query.updateTable("sessions").set("ended_at", occurredAt).where("id", "=", sessionId));
        return;
      case "attempt.recorded": {
        const { exerciseId, itemKey, outcome, responseMs } = event.payload;
        const correct = outcome === "correct";
        run(
          query.insertInto("attempts").values({
            event_id: id,
            profile_id: profileId,
            exercise_id: exerciseId,
            item_key: itemKey,
            correct: correct ? 1 : 0,
            response_ms: responseMs,
            occurred_at: occurredAt,
            day: Math.floor((occurredAt + event.tzOffsetMin * 60_000) / DAY),
          }),
        );
        const [before] = run(
          query
            .selectFrom("skills")
            .select(["box", "due_at as dueAt"])
            .where("profile_id", "=", profileId)
            .where("item_key", "=", itemKey),
        );
        const { box, dueAt } = review(before, correct, occurredAt);
        run(
          query
            .replaceInto("skills")
            .values({ profile_id: profileId, item_key: itemKey, box, due_at: dueAt }),
        );
        return;
      }
      case "calibration.recorded":
        return;
    }
  }

  function rebuild() {
    for (const table of DERIVED) run(query.deleteFrom(table));
    const rows = run(
      query.selectFrom("events").selectAll().orderBy("occurred_at").orderBy("device_seq"),
    );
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

  /** The event and what it changes are saved together, or not at all. */
  function append(event: NewEvent) {
    const payload = checkPayload(event.type, event.payload);
    db.transaction(() => {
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
      project(event);
    });
  }

  return {
    append,
    rebuild: () => db.transaction(rebuild),

    /** The first profile. It is created the first time. */
    profile(): string {
      const [first] = run(query.selectFrom("profiles").select("id").orderBy("created_at").limit(1));
      if (first) return first.id;
      const id = newId();
      append(createEvent("profile.created", id, null, { name: "" }));
      return id;
    },

    /** How the latest attempts of each exercise went. */
    history(profileId: string): ExerciseHistory[] {
      const latest = query
        .selectFrom("attempts")
        .select(["exercise_id", "correct", "day", "occurred_at"])
        .select(
          sql<number>`row_number() OVER (PARTITION BY exercise_id ORDER BY occurred_at DESC)`.as(
            "age",
          ),
        )
        .where("profile_id", "=", profileId)
        .as("latest");
      return run(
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
    },

    skills(profileId: string): Map<string, Skill> {
      const rows = run(
        query
          .selectFrom("skills")
          .select(["item_key", "box", "due_at as dueAt"])
          .where("profile_id", "=", profileId),
      );
      return new Map(rows.map(({ item_key, box, dueAt }) => [item_key, { box, dueAt }]));
    },

    /** Where the player left an exercise. */
    lastStep(profileId: string, exerciseId: string): LastStep | null {
      const [row] = run(
        query
          .selectFrom("attempts")
          .innerJoin("events", "events.id", "attempts.event_id")
          .select("events.payload")
          .where("attempts.profile_id", "=", profileId)
          .where("attempts.exercise_id", "=", exerciseId)
          .orderBy("attempts.occurred_at", "desc")
          .orderBy("events.device_seq", "desc")
          .limit(1),
      );
      if (!row) return null;
      const { step, expected } = checkPayload(
        "attempt.recorded",
        JSON.parse(row.payload),
      ) as Extract<NewEvent, { type: "attempt.recorded" }>["payload"];
      return step === null ? null : { ...expected, index: step };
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
