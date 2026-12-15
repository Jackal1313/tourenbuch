/**
 * Startet die Strava-Verbindung (nur angemeldet): erzeugt einen zufaelligen State, legt ihn
 * signiert und an den Nutzer gebunden in ein kurzlebiges httpOnly-Cookie und leitet zu Strava.
 */
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { appRedirectUrl, stravaConfig } from "@/lib/strava/config";
import { authorizeUrl, createOAuthState, STATE_COOKIE, STATE_TTL_S } from "@/lib/strava/oauth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(appRedirectUrl("/login", req));
  const cfg = stravaConfig();
  if (!cfg) return NextResponse.redirect(appRedirectUrl("/settings/strava?strava=not-configured", req));

  const { state, cookie } = createOAuthState(user.id);
  const res = NextResponse.redirect(authorizeUrl(cfg, state));
  res.cookies.set(STATE_COOKIE, cookie, {
    httpOnly: true,
    secure: new URL(cfg.appUrl).protocol === "https:",
    sameSite: "lax",
    path: "/api/strava/callback",
    maxAge: STATE_TTL_S,
  });
  res.headers.set("cache-control", "no-store");
  return res;
}
