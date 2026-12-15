/**
 * Proxy (frueher "middleware"): schuetzt alle Seiten ausser Login/Einladung.
 *
 * Optimistische Pruefung: nur ob ein Auth.js-Session-Cookie existiert (keine DB-Abfrage
 * pro Request). Die verbindliche Pruefung passiert serverseitig in `requireUser()`
 * (`lib/session.ts`), das im Layout der geschuetzten Seiten aufgerufen wird.
 * API-Routen sind ausgenommen und pruefen selbst (Session bzw. Bearer-Token).
 */
import { NextResponse, type NextRequest } from "next/server";

const PUBLIC_PATHS = ["/login", "/invite", "/offline"];
const SESSION_COOKIES = ["authjs.session-token", "__Secure-authjs.session-token"];

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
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
    // Alles ausser API, Next-Interna und statischen Dateien
    "/((?!api|_next/static|_next/image|favicon.ico|logo.svg|icons/|manifest.webmanifest|robots.txt|sw.js|.*\\.(?:png|jpg|jpeg|svg|webp|ico|txt|xml|json)$).*)",
  ],
};
