"use client";
/**
 * Nur-Lesen-Modus bei Wartung/Offline (vom `MaintenanceBanner` ein- und ausgeschaltet).
 *
 * - `<html data-readonly>`: CSS (`globals.css`) graut Speichern-Buttons und Links zu Anlegen/Bearbeiten aus.
 * - Abfangen im Capture-Phase: Absenden von Formularen (ausser `method="get"`-Filtern) und
 *   jeder schreibende Request an die eigene Origin (Server Actions, Foto-/GPX-Uploads, POST/PUT/DELETE)
 *   -> Hinweis-Toast statt Fehler. Blockierte Requests bleiben bewusst offen ("pending"), weil ein
 *   abgelehnter Request in Next eine Fehlerseite ausloest; "Aktualisieren" im Banner raeumt auf.
 */
import { toast } from "sonner";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function requestInfo(input: RequestInfo | URL, init?: RequestInit) {
  const req = input instanceof Request ? input : null;
  const method = (init?.method ?? req?.method ?? "GET").toUpperCase();
  const url = new URL(req ? req.url : String(input instanceof URL ? input.href : input), window.location.href);
  const headers = new Headers(init?.headers ?? req?.headers);
  return { method, url, isAction: headers.has("next-action") };
}

export function enableReadonly(message: string): () => void {
  document.documentElement.dataset.readonly = "1";
  let last = 0;
  const notify = () => {
    const now = Date.now();
    if (now - last > 1500) toast.info(message);
    last = now;
  };

  const onSubmit = (e: Event) => {
    const form = e.target as HTMLFormElement | null;
    if (!form || form.tagName !== "FORM" || form.getAttribute("method")?.toLowerCase() === "get") return;
    e.preventDefault();
    e.stopImmediatePropagation();
    notify();
  };
  document.addEventListener("submit", onSubmit, true);

  const origFetch = window.fetch;
  window.fetch = function (input: RequestInfo | URL, init?: RequestInit) {
    try {
      const { method, url, isAction } = requestInfo(input, init);
      const write = isAction || !SAFE_METHODS.has(method);
      if (write && url.origin === window.location.origin) {
        notify();
        return new Promise<Response>(() => {});
      }
    } catch {
      // unlesbare Argumente: normal weiterreichen
    }
    return origFetch.call(window, input, init);
  };

  return () => {
    delete document.documentElement.dataset.readonly;
    document.removeEventListener("submit", onSubmit, true);
    window.fetch = origFetch;
  };
}
