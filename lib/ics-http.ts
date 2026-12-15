/** Kleine Helfer fuer die .ics-Routen (rein, testbar). */

/** Basis-URL fuer Links im Kalender: `APP_URL`, sonst Origin der Anfrage. */
export function appBaseUrl(req: Request, appUrl: string | undefined = process.env.APP_URL): string {
  const fromEnv = appUrl?.trim().replace(/\/+$/, "");
  return fromEnv || new URL(req.url).origin;
}

/** ASCII-Dateiname aus dem Titel. */
export function icsFileName(title: string): string {
  return (
    title
      .replace(/ß/g, "ss")
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "tour"
  );
}
