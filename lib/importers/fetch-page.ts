/**
 * Abruf ueber die dem Importer uebergebene `fetchFn` (echt: `safeFetchFn`, Tests: `fakeFetch`).
 * Liefert ein schlankes Ergebnis und wirft bei Fehlerstatus eine deutsche `ImportError`.
 */
import { ImportError } from "./errors";

export interface Page {
  /** End-URL nach Weiterleitungen. */
  url: string;
  status: number;
  contentType: string;
  text(): string;
  arrayBuffer(): ArrayBuffer;
  json<T = unknown>(): T;
}

export async function fetchPage(fetchFn: typeof fetch, url: string | URL, init?: RequestInit): Promise<Page> {
  let res: Response;
  try {
    res = await fetchFn(url.toString(), init);
  } catch (e) {
    if (e instanceof ImportError) throw e;
    throw new ImportError("unreachable", "Die Seite ist nicht erreichbar.", { cause: e });
  }
  return pageFromResponse(res, url);
}

/** Antwort -> `Page`; wirft bei Fehlerstatus eine deutsche `ImportError`. */
export async function pageFromResponse(res: Response, url: string | URL): Promise<Page> {
  if (!res.ok) await logHttpError(res, url);
  if (res.status === 404 || res.status === 410) throw new ImportError("http_error", "Die Seite wurde nicht gefunden (404).");
  if (res.status === 401 || res.status === 403) throw new ImportError("http_error", "Die Seite erlaubt keinen automatischen Abruf oder verlangt eine Anmeldung.");
  if (res.status === 429) throw new ImportError("http_error", "Die Seite blockiert gerade weitere Abrufe (zu viele Anfragen). Bitte später erneut versuchen.");
  if (!res.ok) throw new ImportError("http_error", `Die Seite antwortet mit Fehler ${res.status}.`);
  const buf = await res.arrayBuffer();
  const contentType = res.headers.get("content-type") ?? "";
  let cached: string | null = null;
  const text = () => (cached ??= decodeBody(buf, contentType));
  return {
    url: res.url || url.toString(),
    status: res.status,
    contentType,
    text,
    arrayBuffer: () => buf,
    json: <T = unknown>() => {
      try {
        return JSON.parse(text()) as T;
      } catch (e) {
        throw new ImportError("parse_failed", "Die Antwort der Seite hat ein unerwartetes Format.", { cause: e });
      }
    },
  };
}

/** Zeichensatz aus Content-Type bzw. `<meta charset>` (Standard UTF-8). */
function decodeBody(buf: ArrayBuffer, contentType: string): string {
  let charset = /charset=["']?([\w-]+)/i.exec(contentType)?.[1];
  if (!charset) {
    const head = new TextDecoder("latin1").decode(buf.slice(0, 2048));
    charset = /<meta[^>]+charset=["']?([\w-]+)/i.exec(head)?.[1];
  }
  try {
    return new TextDecoder(charset ?? "utf-8").decode(buf);
  } catch {
    return new TextDecoder("utf-8").decode(buf);
  }
}

/** Diagnose bei Fehlerstatus (z. B. Bot-Sperre): Status, Host, ausgewaehlte Header und Textanfang - ohne Query-String, ohne Cookies. */
async function logHttpError(res: Response, url: string | URL): Promise<void> {
  try {
    const u = new URL(url.toString());
    const h = (n: string) => res.headers.get(n) ?? "-";
    const body = (await res.clone().text()).replace(/\s+/g, " ").trim().slice(0, 200);
    console.warn(
      `[importer] HTTP ${res.status} von ${u.host}${u.pathname}: server=${h("server")} cf-ray=${h("cf-ray")} content-type=${h("content-type")} ` +
        `www-authenticate=${h("www-authenticate")} location=${h("location")} retry-after=${h("retry-after")} body="${body}"`,
    );
  } catch {
    /* Diagnose darf den Import nie zusaetzlich scheitern lassen */
  }
}
