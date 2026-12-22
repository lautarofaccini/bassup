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
import * as v from "valibot";
import {
  type Backup,
  backupSchema,
  checkPayload,
  createEvent,
  type NewEvent,
  newId,
  type Payload,
  SCHEMA_VERSION,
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
    exercise_id: string;
    started_at: number;
    ended_at: number | null;
  };
  attempts: {
    event_id: string;
    profile_id: string;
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
    exercise_id: string;
    bpm: number;
    clean: number;
    occurred_at: number;
  };
  skills: { profile_id: string; item_key: string; box: number; due_at: number };
}

/** Raise it when the derived tables are filled in another way. */
const PROJECTION = "3";
const DERIVED = ["aliases", "profiles", "sessions", "attempts", "skills", "runs"] as const;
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

  /** Updates the derived tables with one event. */
  function project(event: NewEvent) {
    const { id, sessionId, occurredAt } = event;
    const profileId = canonical(event.profileId);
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
      case "run.recorded": {
        const { exerciseId, bpm, clean } = event.payload;
        run(
          query.insertInto("runs").values({
            event_id: id,
            profile_id: profileId,
            exercise_id: exerciseId,
            bpm,
            clean: clean ? 1 : 0,
            occurred_at: occurredAt,
          }),
        );
        attempt(`tempo:${exerciseId}`, exerciseId, clean, null);
        return;
      }
      case "attempt.recorded": {
        const { exerciseId, itemKey, outcome, responseMs } = event.payload;
        attempt(itemKey, exerciseId, outcome === "correct", responseMs);
        return;
      }
      case "profile.linked": // Taken into account before the rest.
      case "profile.deleted":
      case "calibration.recorded":
        return;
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
          profile_id: profileId,
          session_id: sessionId,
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

    overview(profileId: string): Overview {
      const id = canonical(profileId);
      const items = run(
        query
          .selectFrom("attempts")
          .innerJoin("skills", (join) =>
            join
              .onRef("skills.item_key", "=", "attempts.item_key")
              .onRef("skills.profile_id", "=", "attempts.profile_id"),
          )
          .select(({ fn }) => [
            "attempts.item_key as itemKey",
            "skills.box",
            "skills.due_at as dueAt",
            fn.countAll<number>().as("asked"),
            fn.sum<number>("correct").as("right"),
          ])
          .where("attempts.profile_id", "=", id)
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
        .where("attempts.profile_id", "=", id)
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
      return { items, days };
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
        .where("profile_id", "=", canonical(profileId))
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
          .where("profile_id", "=", canonical(profileId)),
      );
      return new Map(rows.map(({ item_key, box, dueAt }) => [item_key, { box, dueAt }]));
    },

    /** Latest runs of each exercise with metronome, oldest first. */
    tempos(profileId: string): { exerciseId: string; bpm: number; clean: boolean }[] {
      return run(
        query
          .selectFrom("runs")
          .select(["exercise_id as exerciseId", "bpm", "clean"])
          .where("profile_id", "=", canonical(profileId))
          .orderBy("occurred_at"),
      ).map((row) => ({ ...row, clean: row.clean === 1 }));
    },

    /** Where the player left an exercise. */
    lastStep(profileId: string, exerciseId: string): LastStep | null {
      const [row] = run(
        query
          .selectFrom("attempts")
          .innerJoin("events", "events.id", "attempts.event_id")
          .select("events.payload")
          .where("attempts.profile_id", "=", canonical(profileId))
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
