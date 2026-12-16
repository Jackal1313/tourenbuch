/**
 * Proxy (frueher "middleware"): schuetzt alle Seiten ausser Login/Einladung.
 *
 * Optimistische Pruefung: nur ob ein Auth.js-Session-Cookie existiert (keine DB-Abfrage
 * pro Request). Die verbindliche Pruefung passiert serverseitig in `requireUser()`
 * (`lib/session.ts`), das im Layout der geschuetzten Seiten aufgerufen wird.
 * API-Routen sind ausgenommen und pruefen selbst (Session bzw. Bearer-Token).
 *
 * Geheime Freigabe-Links: `/s/*` (Seiten) und `/api/s/*` (Fotos, GPX) sind ohne Login erreichbar,
 * werden nie umgeleitet (auch nicht fuer Angemeldete) und hier je IP rate-limitiert (429 mit
 * Retry-After). Die Token-Pruefung selbst passiert in den Seiten/Routen (`lib/share-links.ts`).
 */
import { NextResponse, type NextRequest } from "next/server";
import { pickClientIp } from "@/lib/client-ip";
import { checkPublicRequest } from "@/lib/public-link-guard";

const PUBLIC_PATHS = ["/login", "/invite", "/offline"];
const SESSION_COOKIES = ["authjs.session-token", "__Secure-authjs.session-token"];

const PUBLIC_LINK_HEADERS = {
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "Referrer-Policy": "strict-origin",
  "X-Content-Type-Options": "nosniff",
};

const isPublicLinkPath = (pathname: string) =>
  pathname === "/s" || pathname.startsWith("/s/") || pathname.startsWith("/api/s/");

async function publicLinkGate(request: NextRequest): Promise<NextResponse> {
  const photo = /^\/api\/s\/[^/]+\/photos\//.test(request.nextUrl.pathname);
  try {
    const res = await checkPublicRequest(pickClientIp(request.headers), photo ? "photo" : "page");
    if (!res.ok) {
      return new NextResponse("Zu viele Anfragen. Bitte später erneut versuchen.", {
        status: 429,
        headers: { ...PUBLIC_LINK_HEADERS, "Retry-After": String(res.retryAfterSec), "Content-Type": "text/plain; charset=utf-8" },
      });
    }
  } catch {
    // Rate-Limit-Speicher nicht erreichbar: nicht blockieren (die Seite selbst braucht die DB ohnehin)
  }
  return NextResponse.next();
}

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (isPublicLinkPath(pathname)) return publicLinkGate(request);
  if (PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return NextResponse.next();
  }
  const hasSession = SESSION_COOKIES.some((name) => request.cookies.has(name));
  if (hasSession) return NextResponse.next();

  const loginUrl = new URL("/login", request.url);
  if (pathname !== "/") loginUrl.searchParams.set("callbackUrl", `${pathname}${search}`);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: [
    // Oeffentliche Link-API (Fotos, GPX): nur Rate-Limit, kein Login
    "/api/s/:path*",
    // Alles ausser API, Next-Interna und statischen Dateien
    "/((?!api|_next/static|_next/image|favicon.ico|logo.svg|icons/|manifest.webmanifest|robots.txt|sw.js|.*\\.(?:png|jpg|jpeg|svg|webp|ico|txt|xml|json)$).*)",
  ],
};
