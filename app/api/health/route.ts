/**
 * Health-Check fuer Docker/Portainer/Uptime-Kuma: 200, wenn die App laeuft und die Datenbank antwortet.
 * Oeffentlich (kein Login), liefert keine Details.
 */
import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await db.execute(sql`select 1`);
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ ok: false }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
