/**
 * Parser-Ueberwachung: aus einem Importergebnis bzw. -fehler das Ereignis fuer `import_events`
 * ableiten. Nur Seitenkennung, Erfolg und Fehlercode; nie die URL.
 */
import { findImporter, importerSite, type ImportResult } from "./index";
import type { ImportError } from "./errors";
import type { Importer } from "../types";

export interface ImportEventData {
  site: string;
  ok: boolean;
  errorCode: string | null;
}

/** Erfolg; war ein Site-Parser zustaendig und ist gescheitert (OpenGraph-Rueckfall), zaehlt das als Fehler dieser Seite. */
export function eventFromResult(result: Pick<ImportResult, "importerId" | "fallbackFrom">): ImportEventData {
  if (result.fallbackFrom) return { site: importerSite(result.fallbackFrom.importerId), ok: false, errorCode: result.fallbackFrom.code };
  return { site: importerSite(result.importerId), ok: true, errorCode: null };
}

/**
 * Fehlschlag: Seite = zustaendiger Importer der URL (`other` fuer unbekannte Seiten).
 * Tippfehler (`invalid_url`) und der SSRF-Schutz (`blocked`) sind keine Parser-Ereignisse -> null.
 */
export function eventFromError(url: URL | null, error: Pick<ImportError, "code">, importers?: readonly Importer[]): ImportEventData | null {
  if (error.code === "invalid_url" || error.code === "blocked") return null;
  return { site: importerSite(url ? findImporter(url, importers)?.id : undefined), ok: false, errorCode: error.code };
}
