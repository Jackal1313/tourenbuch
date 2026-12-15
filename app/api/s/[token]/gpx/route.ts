/** GPX-Download der Tour eines Tour-Links (nur mit Option "GPX-Download"). */
import { publicGpxResponse } from "@/lib/public-gpx";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  return publicGpxResponse(token, null);
}
