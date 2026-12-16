/** Gemeinsame HTTP-Bausteine der oeffentlichen Link-Routen (`/api/s/*`). */
import "server-only";
import { NextResponse } from "next/server";
import { recordFailedToken } from "./public-link-guard";
import { clientIp } from "./rate-limit";
import { resolveLink, type ResolvedShareLink } from "./share-links";

/** Header fuer alle Antworten der oeffentlichen Pfade. */
export const PUBLIC_HEADERS: Record<string, string> = {
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "Referrer-Policy": "strict-origin",
  "X-Content-Type-Options": "nosniff",
};

/** Einheitliche 404-Antwort (gleicher Status, gleicher Body, egal warum). */
export function publicNotFound(): NextResponse {
  return NextResponse.json({ error: "not found" }, { status: 404, headers: PUBLIC_HEADERS });
}

/** Token aufloesen; bei Fehlschlag Fehlversuch der IP zaehlen. */
export async function resolveOrCount(token: unknown): Promise<ResolvedShareLink | null> {
  const link = await resolveLink(token);
  if (!link) await recordFailedToken(await clientIp()).catch(() => {});
  return link;
}
