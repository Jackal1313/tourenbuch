import "server-only";
import { sql } from "drizzle-orm";
import { db } from "../../db";
import { purgeOldRateLimits } from "../../rate-limit";
import { registerJobHandler } from "../registry";

registerJobHandler("system.noop", async () => {});

registerJobHandler("system.cleanup", async () => {
  await db.execute(sql`delete from jobs where state = 'done' and finished_at < now() - interval '14 days'`);
  await db.execute(sql`delete from jobs where state = 'failed' and finished_at < now() - interval '90 days'`);
  await db.execute(sql`delete from sessions where expires < now()`);
  await db.execute(sql`delete from verification_tokens where expires < now()`);
  await db.execute(sql`delete from invites where (used_at is not null or revoked_at is not null or expires_at < now()) and created_at < now() - interval '90 days'`);
  await purgeOldRateLimits();
});
