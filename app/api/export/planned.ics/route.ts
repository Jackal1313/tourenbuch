/** Gesamtfeed (Download) aller fuer den Nutzer sichtbaren geplanten Touren mit Datum als .ics. */
import { NextResponse } from "next/server";
import { listPlannedToursForIcs } from "@/lib/db/repos/tours";
import { buildIcs } from "@/lib/ics";
import { appBaseUrl } from "@/lib/ics-http";
import { getCurrentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const tours = await listPlannedToursForIcs(user.id);
  const body = buildIcs(tours, { baseUrl: appBaseUrl(req), calendarName: "Tourenbuch: geplante Touren" });
  return new NextResponse(body, {
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": 'attachment; filename="geplante-touren.ics"',
      "cache-control": "private, no-store",
    },
  });
}
