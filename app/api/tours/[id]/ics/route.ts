/** .ics-Export einer geplanten Tour (nur wenn der Nutzer sie sehen darf). */
import { NextResponse } from "next/server";
import { getPlannedTourForIcs } from "@/lib/db/repos/tours";
import { buildIcs } from "@/lib/ics";
import { getCurrentUser } from "@/lib/session";
import { appBaseUrl, icsFileName } from "@/lib/ics-http";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  const tour = await getPlannedTourForIcs(user.id, id);
  if (!tour) return NextResponse.json({ error: "not found" }, { status: 404 });
  const body = buildIcs([tour], { baseUrl: appBaseUrl(req), calendarName: tour.title });
  return new NextResponse(body, {
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": `attachment; filename="${icsFileName(tour.title)}.ics"`,
      "cache-control": "private, no-store",
    },
  });
}
