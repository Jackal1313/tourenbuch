/**
 * Schutz gegen Host-Header-Poisoning bei Magic Links (pure Funktionen, unit-getestet).
 *
 * Auth.js baut die Link-URL ohne `AUTH_URL` aus `x-forwarded-host`/`host`. `lib/auth.ts` setzt
 * deshalb `AUTH_URL` aus `APP_URL` und schreibt zusaetzlich jeden Link hart auf `APP_URL` um.
 */

/** Origin, auf den Auth.js festgenagelt wird (nur Origin: ein Pfad in AUTH_URL wuerde den basePath aendern). */
export function authUrlFromAppUrl(appUrl: string | undefined): string {
  return new URL(appUrl || "http://localhost:3000").origin;
}

/**
 * Magic-Link-URL auf den Origin von `appUrl` umschreiben; ein absolutes `callbackUrl` wird ebenfalls
 * auf diesen Origin gesetzt (nur Pfad/Query/Anker bleiben erhalten).
 */
export function pinMagicLinkOrigin(url: string, appUrl: string): string {
  const base = new URL(appUrl);
  const u = new URL(url);
  u.protocol = base.protocol;
  u.host = base.host;
  const cb = u.searchParams.get("callbackUrl");
  if (cb !== null) {
    let target = "/";
    try {
      const c = new URL(cb, base);
      // fuehrende Mehrfach-Slashes/Backslashes entfernen, sonst wird "//host" protokollrelativ
      target = `/${c.pathname.replace(/^[/\\]+/, "")}${c.search}${c.hash}`;
    } catch {
      // ungueltig -> Startseite
    }
    u.searchParams.set("callbackUrl", new URL(target, base.origin).toString());
  }
  return u.toString();
}
