import { index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { jobStateEnum } from "./enums";

/** Allgemeine Job-Queue, abgearbeitet von `POST /api/jobs/run` (siehe `lib/jobs/`). */
export const jobs = pgTable(
  "jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    type: text("type").notNull(),
    payload: jsonb("payload").$type<unknown>().notNull().default({}),
    state: jobStateEnum("state").notNull().default("pending"),
    runAfter: timestamp("run_after", { withTimezone: true }).notNull().defaultNow(),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(5),
    lastError: text("last_error"),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    /** Optional: verhindert doppelte offene Jobs (eindeutig solange pending/running). */
    dedupeKey: text("dedupe_key"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [
    index("jobs_claim_idx").on(t.state, t.runAfter),
    uniqueIndex("jobs_dedupe_open_idx")
      .on(t.dedupeKey)
      .where(sql`${t.state} in ('pending', 'running') and ${t.dedupeKey} is not null`),
  ],
);
