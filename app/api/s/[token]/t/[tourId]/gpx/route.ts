/** GPX-Download einer Tour im Geltungsbereich des Links (Listen-Link: nur Touren der Liste). */
import { publicGpxResponse } from "@/lib/public-gpx";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ token: string; tourId: string }> }) {
  const { token, tourId } = await ctx.params;
  return publicGpxResponse(token, tourId);
}
