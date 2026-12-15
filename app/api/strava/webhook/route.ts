/**
 * Strava-Webhook. GET: Subscription-Validierung (hub.verify_token). POST: Ereignis schnell mit
 * 200 quittieren, Arbeit per Job (`strava.webhookEvent`). Unbekannte Athleten werden ignoriert.
 * Ereignisse sind nicht signiert -> der Job prueft jedes Ereignis bei Strava gegen.
 */
import { NextResponse } from "next/server";
import { runJobsSoon } from "@/lib/run-jobs-soon";
import { acceptWebhookEvent, verifySubscription } from "@/lib/strava/webhook";

export const dynamic = "force-dynamic";

const MAX_BODY = 16 * 1024;

export async function GET(req: Request) {
  const challenge = verifySubscription(new URL(req.url).searchParams);
  if (!challenge) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  return NextResponse.json({ "hub.challenge": challenge });
}

export async function POST(req: Request) {
  let body: unknown;
  try {
    const text = await req.text();
    if (text.length > MAX_BODY) return NextResponse.json({ ok: false }, { status: 413 });
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  try {
    const outcome = await acceptWebhookEvent(body);
    if (outcome === "invalid") return NextResponse.json({ ok: false }, { status: 400 });
    if (outcome === "queued") runJobsSoon();
  } catch (e) {
    // Strava wiederholt bei Nicht-200 bis zu 3x; DB-Fehler melden, damit nichts verloren geht
    console.error("[strava] Webhook-Ereignis nicht angenommen:", (e as Error).name);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
