/**
 * Client-IP aus Request-Headern, abhaengig vom Deployment (pure Funktion, unit-getestet).
 *
 * Nur Header verwenden, die die vorgeschaltete Infrastruktur selbst setzt/ueberschreibt:
 * - Vercel (`VERCEL` gesetzt): `x-vercel-forwarded-for`, dann `x-real-ip`. `cf-connecting-ip` wird
 *   dort NICHT ausgewertet (vom Client frei setzbar).
 * - Cloudflare (Tunnel/Proxy), nur mit `TRUST_CF_IP=1`: `cf-connecting-ip`.
 * - Reverse Proxy, nur mit `TRUST_PROXY_IP=1` (Proxy setzt/ueberschreibt `x-real-ip` selbst):
 *   `x-real-ip`, dann der LETZTE Eintrag von `x-forwarded-for`.
 * - sonst: `x-real-ip` ist vom Client frei setzbar und wird NICHT genutzt; nur der LETZTE
 *   `x-forwarded-for`-Eintrag (haengt der naechste Proxy an; fruehere kann der Client faelschen), sonst "unknown".
 */
export interface HeaderGetter {
  get(name: string): string | null;
}

type Env = Record<string, string | undefined>;

const first = (v: string | null | undefined) => v?.split(",")[0]?.trim() || null;
const last = (v: string | null | undefined) => v?.split(",").map((s) => s.trim()).filter(Boolean).at(-1) || null;
const truthy = (v: string | undefined) => v === "1" || v === "true";

export function pickClientIp(h: HeaderGetter, env: Env = process.env): string {
  if (env.VERCEL) {
    return first(h.get("x-vercel-forwarded-for")) ?? first(h.get("x-real-ip")) ?? first(h.get("x-forwarded-for")) ?? "unknown";
  }
  if (truthy(env.TRUST_CF_IP)) {
    const cf = first(h.get("cf-connecting-ip"));
    if (cf) return cf;
  }
  if (truthy(env.TRUST_PROXY_IP)) {
    return first(h.get("x-real-ip")) ?? last(h.get("x-forwarded-for")) ?? "unknown";
  }
  return last(h.get("x-forwarded-for")) ?? "unknown";
}
