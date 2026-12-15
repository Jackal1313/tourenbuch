/**
 * OAuth-Callback von Strava. Prueft State (signiertes Cookie, an den angemeldeten Nutzer gebunden,
 * zeitkonstant verglichen, einmalig), tauscht den Code gegen Tokens, speichert sie verschluesselt
 * und plant Erstbefuellung sowie evtl. liegengebliebene Importe ein.
 */
import { NextResponse, type NextRequest } from "next/server";
import { acceptedActivityIds } from "@/lib/db/repos/strava";
import { enqueueJob } from "@/lib/jobs";
import { runJobsSoon } from "@/lib/run-jobs-soon";
import { getCurrentUser } from "@/lib/session";
import { StravaAuthError } from "@/lib/strava/api";
import { appRedirectUrl, stravaConfig } from "@/lib/strava/config";
import { exchangeCode, getStravaAccount, saveConnection, scopeAllowsActivities, STATE_COOKIE, verifyOAuthState } from "@/lib/strava/oauth";

export const dynamic = "force-dynamic";

function done(req: Request, status: string): NextResponse {
  const res = NextResponse.redirect(appRedirectUrl(`/settings/strava?strava=${status}`, req));
  res.cookies.set(STATE_COOKIE, "", { path: "/api/strava/callback", maxAge: 0 });
  res.headers.set("cache-control", "no-store");
  return res;
}

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(appRedirectUrl("/login", req));
  if (!stravaConfig()) return done(req, "not-configured");

  const params = req.nextUrl.searchParams;
  if (!verifyOAuthState(req.cookies.get(STATE_COOKIE)?.value, params.get("state"), user.id)) return done(req, "state");
  if (params.get("error")) return done(req, "denied");

  const code = params.get("code");
  const scope = params.get("scope");
  if (!code || code.length > 200) return done(req, "error");
  if (!scopeAllowsActivities(scope)) return done(req, "scope");

  try {
    const tokens = await exchangeCode(code);
    const result = await saveConnection(user.id, tokens, scope);
    if (!result.ok) return done(req, result.reason === "athlete-taken" ? "taken" : "error");
  } catch (e) {
    if (e instanceof StravaAuthError) return done(req, "denied");
    console.error("[strava] Verbinden fehlgeschlagen:", (e as Error).name);
    return done(req, "error");
  }

  const acct = await getStravaAccount(user.id);
  if (acct && !acct.backfillDone) {
    await enqueueJob("strava.backfill", { userId: user.id }, { dedupeKey: `strava.backfill:${user.id}` });
  }
  for (const activityId of await acceptedActivityIds(user.id)) {
    await enqueueJob("strava.fetchStreams", { userId: user.id, activityId }, { dedupeKey: `strava.fetchStreams:${user.id}:${activityId}` });
  }
  runJobsSoon();
  return done(req, "connected");
}
