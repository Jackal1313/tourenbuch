/**
 * Job-Runner-Endpunkt. Aufruf alle 15 min durch GitHub Actions (`.github/workflows/jobs.yml`):
 *   curl -X POST -H "Authorization: Bearer $JOBS_SECRET" $APP_URL/api/jobs/run
 * Fuehrt zusaetzlich eine billige Keep-alive-Abfrage aus (verhindert, dass Supabase Free
 * das Projekt nach 7 Tagen Inaktivitaet pausiert).
 */
import { timingSafeEqual } from "node:crypto";
import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { enqueueDueRecurringJobs, runJobs } from "@/lib/jobs";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(req: Request): boolean {
  const secret = process.env.JOBS_SECRET;
  if (!secret || secret.length < 16) return false;
  const header = req.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) return false;
  const a = Buffer.from(match[1].trim());
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(req: Request) {
  if (!authorized(req)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  // Keep-alive
  await db.execute(sql`select 1`);
  const recurring = await enqueueDueRecurringJobs();
  const summary = await runJobs({ timeBudgetMs: 45_000 });
  return NextResponse.json({ ok: true, recurring, ...summary });
}
