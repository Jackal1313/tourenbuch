/**
 * Health-Check fuer Docker/Portainer/Uptime-Kuma: 200, wenn die App laeuft und die Datenbank antwortet.
 * Oeffentlich (kein Login), liefert keine Details.
 */
import { NextResponse } from "next/server";
import { isDbReachable } from "@/lib/db-health";

export const dynamic = "force-dynamic";

export async function GET() {
  if (await isDbReachable()) {
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  }
  return NextResponse.json({ ok: false }, { status: 503, headers: { "Cache-Control": "no-store" } });
}
