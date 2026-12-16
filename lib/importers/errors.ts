/** Meldung, wenn eine Seite automatische Abrufe aktiv abweist (nicht umgehen). */
export const BLOCKED_BY_SITE_MESSAGE = "Seite blockiert automatische Abrufe: GPX herunterladen und hochladen";

/** Fehler beim URL-Import; `message` ist deutsch und darf dem Nutzer gezeigt werden. */
export type ImportErrorCode = "invalid_url" | "blocked" | "unreachable" | "http_error" | "too_large" | "unsupported" | "parse_failed" | "blocked_by_site";

export class ImportError extends Error {
  constructor(
    public readonly code: ImportErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "ImportError";
  }
}
