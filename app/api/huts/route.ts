/** Huettensuche fuer die Autocomplete-Felder: `GET /api/huts?q=stuedl` (Katalog + eigene Eintraege, nur angemeldet). */
import { NextResponse } from "next/server";
import { searchHutViews } from "@/lib/db/repos/huts";
import { getCurrentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().slice(0, 80);
  if (q.length < 2) return NextResponse.json([]);
  const huts = await searchHutViews(user.id, q, 10);
  return NextResponse.json(huts.map((h) => ({ ref: h.ref, name: h.name, ele: h.ele, range: h.range ?? null, src: h.src })));
}
