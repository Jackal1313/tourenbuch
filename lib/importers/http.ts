/**
 * Sicherer HTTP-Abruf fuer den URL-Import (nur serverseitig).
 *
 * - nur http/https
 * - SSRF-Schutz: Hostname wird vor JEDER Verbindung aufgeloest; private, Loopback-, Link-Local-
 *   und andere nicht oeffentliche Adressen werden abgelehnt. Die Pruefung sitzt im `lookup`
 *   des Sockets, d. h. es wird genau die geprueften Adresse verbunden (kein DNS-Rebinding).
 * - Weiterleitungen (max. 5) werden manuell verfolgt und jedes Mal neu geprueft
 * - Timeout 10 s (gesamt), Body max. 5 MB, Browser-User-Agent, `Accept-Language: de`
 *
 * Importer bekommen `safeFetch` als `fetchFn` (Typ `typeof fetch`), in Tests eine Fake-Funktion.
 */
import "server-only";
import { lookup as dnsLookup } from "node:dns";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP } from "node:net";
import { brotliDecompressSync, gunzipSync, inflateSync } from "node:zlib";
import { ImportError } from "./errors";

export const MAX_REDIRECTS = 5;
export const TIMEOUT_MS = 10_000;
export const MAX_BODY_BYTES = 5 * 1024 * 1024;
export const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

// --- IP-Pruefung -------------------------------------------------------------------------

const blocked = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blocked.addSubnet(net, prefix, "ipv4");
}
for (const [net, prefix] of [
  ["::", 96], // unspezifiziert, Loopback und IPv4-kompatibel (::a.b.c.d, veraltet)
  ["fc00::", 7],
  ["fe80::", 10],
  ["fec0::", 10], // site-local (veraltet)
  ["ff00::", 8],
  ["2001:db8::", 32],
  ["2001::", 32], // Teredo (kapselt beliebige IPv4)
  ["2002::", 16], // 6to4 (kapselt beliebige IPv4)
  ["64:ff9b:1::", 48], // NAT64 lokal
  ["100::", 64],
] as const) {
  blocked.addSubnet(net, prefix, "ipv6");
}

/** IPv6-Adresse -> 8 Gruppen (16 Bit), inkl. eingebetteter IPv4-Schreibweise; null wenn ungueltig. */
function ipv6Groups(ip: string): number[] | null {
  let s = ip.toLowerCase().replace(/%.*$/, "");
  const v4 = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(s);
  if (v4) {
    const b = v4.slice(1, 5).map(Number);
    if (b.some((x) => x > 255)) return null;
    s = `${s.slice(0, v4.index)}${((b[0]! << 8) | b[1]!).toString(16)}:${((b[2]! << 8) | b[3]!).toString(16)}`;
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const parse = (part: string) => (part === "" ? [] : part.split(":").map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN)));
  const head = parse(halves[0]!);
  const tail = halves.length === 2 ? parse(halves[1]!) : [];
  const fill = halves.length === 2 ? 8 - head.length - tail.length : 0;
  if (fill < 0 || (halves.length === 1 && head.length !== 8)) return null;
  const groups = [...head, ...new Array<number>(fill).fill(0), ...tail];
  return groups.length === 8 && groups.every((g) => Number.isInteger(g)) ? groups : null;
}

/**
 * Eingebettete IPv4 in IPv6, die direkt geroutet wird: IPv4-mapped (`::ffff:a.b.c.d`, jede
 * Schreibweise) und NAT64 (`64:ff9b::/96`); sonst null.
 */
function embeddedV4(ip: string): string | null {
  const g = ipv6Groups(ip);
  if (!g) return null;
  const v4 = () => `${g[6]! >> 8}.${g[6]! & 255}.${g[7]! >> 8}.${g[7]! & 255}`;
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return v4();
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return v4();
  return null;
}

/** true, wenn die IP nicht oeffentlich erreichbar sein darf (oder ungueltig ist). */
export function isBlockedIp(ip: string): boolean {
  const family = isIP(ip);
  if (family === 0) return true;
  if (family === 6) {
    const v4 = embeddedV4(ip);
    if (v4) return isBlockedIp(v4);
    if (!ipv6Groups(ip)) return true;
    return blocked.check(ip.replace(/%.*$/, ""), "ipv6");
  }
  return blocked.check(ip, "ipv4");
}

const isLoopback = (ip: string) => isIP(ip) !== 0 && (ip === "::1" || ip.startsWith("127.") || ip.toLowerCase() === "::ffff:127.0.0.1");
const blockedFor = (ip: string, allowLoopback: boolean) => isBlockedIp(ip) && !(allowLoopback && isLoopback(ip));

function isBlockedHostname(host: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, "");
  return h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal");
}

// --- Abruf -------------------------------------------------------------------------------

export interface SafeFetchOptions {
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  /** NUR fuer Tests (lokaler Server): Loopback (127.0.0.0/8, ::1, localhost) erlauben; alles andere bleibt gesperrt. */
  allowLoopback?: boolean;
}

function parseUrl(input: string | URL): URL {
  let url: URL;
  try {
    url = typeof input === "string" ? new URL(input) : input;
  } catch {
    throw new ImportError("invalid_url", "Das ist keine gültige Internetadresse.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ImportError("invalid_url", "Nur Adressen mit http:// oder https:// werden unterstützt.");
  }
  if (url.username || url.password) throw new ImportError("invalid_url", "Adressen mit Zugangsdaten werden nicht unterstützt.");
  return url;
}

const BLOCKED_MSG = "Diese Adresse ist nicht erreichbar (interne Adressen sind gesperrt).";

function guardedLookup(allowLoopback: boolean): NonNullable<http.RequestOptions["lookup"]> {
  return ((hostname: string, options: { all?: boolean; family?: number }, cb: (...a: unknown[]) => void) => {
    dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
      if (err) return cb(err);
      const list = addresses as { address: string; family: number }[];
      if (list.some((a) => blockedFor(a.address, allowLoopback))) {
        return cb(new ImportError("blocked", BLOCKED_MSG));
      }
      if (options.all) return cb(null, list);
      return cb(null, list[0]!.address, list[0]!.family);
    });
  }) as NonNullable<http.RequestOptions["lookup"]>;
}

/**
 * Content-Encoding entpacken, mit harter Ausgabegrenze (Schutz vor gzip-/Brotli-Bomben):
 * zlib bricht selbst ab, sobald mehr als `maxBytes` entstehen wuerden.
 */
export function decode(body: Buffer, encoding: string | undefined, maxBytes: number = MAX_BODY_BYTES): Buffer {
  const opts = { maxOutputLength: maxBytes };
  try {
    switch ((encoding ?? "").toLowerCase()) {
      case "gzip":
      case "x-gzip":
        return gunzipSync(body, opts);
      case "deflate":
        return inflateSync(body, opts);
      case "br":
        return brotliDecompressSync(body, opts);
      default:
        return body;
    }
  } catch (e) {
    if (e instanceof RangeError || (e as { code?: string }).code === "ERR_BUFFER_TOO_LARGE") {
      throw new ImportError("too_large", "Die Seite ist zu groß (mehr als 5 MB).", { cause: e });
    }
    throw e;
  }
}

interface RawResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}

function requestOnce(url: URL, init: RequestInit | undefined, opts: Required<SafeFetchOptions>, deadline: number): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return reject(new ImportError("unreachable", "Die Seite hat zu lange gebraucht (Zeitüberschreitung)."));

    // Nackte IP-Adressen direkt pruefen (dafuer wird kein lookup aufgerufen).
    const bare = url.hostname.replace(/^\[|\]$/g, "");
    if (isIP(bare) ? blockedFor(bare, opts.allowLoopback) : !(opts.allowLoopback && bare === "localhost") && isBlockedHostname(bare)) {
      return reject(new ImportError("blocked", BLOCKED_MSG));
    }

    const headers: Record<string, string> = {
      "user-agent": USER_AGENT,
      "accept-language": "de-DE,de;q=0.9,en;q=0.5",
      accept: "text/html,application/xhtml+xml,application/xml;q=0.9,application/gpx+xml,*/*;q=0.8",
      "accept-encoding": "gzip, deflate, br",
    };
    if (init?.headers) new Headers(init.headers).forEach((v, k) => (headers[k.toLowerCase()] = v));

    const lib = url.protocol === "https:" ? https : http;
    const req = lib.request(
      url,
      { method: init?.method ?? "GET", headers, lookup: guardedLookup(opts.allowLoopback), agent: false },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (c: Buffer) => {
          size += c.length;
          if (size > opts.maxBytes) {
            req.destroy();
            reject(new ImportError("too_large", "Die Seite ist zu groß (mehr als 5 MB)."));
            return;
          }
          chunks.push(c);
        });
        res.on("end", () => {
          try {
            const raw = Buffer.concat(chunks);
            const body = res.statusCode && res.statusCode >= 300 && res.statusCode < 400 ? raw : decode(raw, res.headers["content-encoding"], opts.maxBytes);
            if (body.length > opts.maxBytes) throw new ImportError("too_large", "Die Seite ist zu groß (mehr als 5 MB).");
            resolve({ status: res.statusCode ?? 0, headers: res.headers, body });
          } catch (e) {
            reject(e instanceof ImportError ? e : new ImportError("unreachable", "Die Antwort der Seite konnte nicht gelesen werden.", { cause: e }));
          }
        });
        res.on("error", (e) => reject(new ImportError("unreachable", "Die Verbindung wurde unterbrochen.", { cause: e })));
      },
    );
    req.setTimeout(remaining, () => req.destroy(new ImportError("unreachable", "Die Seite hat zu lange gebraucht (Zeitüberschreitung).")));
    const timer = setTimeout(() => req.destroy(new ImportError("unreachable", "Die Seite hat zu lange gebraucht (Zeitüberschreitung).")), remaining);
    req.on("close", () => clearTimeout(timer));
    req.on("error", (e) => {
      if (e instanceof ImportError) return reject(e);
      const inner = (e as { cause?: unknown }).cause;
      if (inner instanceof ImportError) return reject(inner);
      reject(new ImportError("unreachable", "Die Seite ist nicht erreichbar.", { cause: e }));
    });
    req.end();
  });
}

/**
 * Abruf mit Schutzmassnahmen (siehe Dateikopf). Liefert eine normale `Response`
 * (`status`, `headers`, `text()`, `json()`, `arrayBuffer()`), `response.url` ist die End-URL.
 * Wirft `ImportError` (deutsche Meldung). HTTP-Fehlerstatus (404 ...) werfen NICHT.
 */
export async function safeFetch(input: string | URL | Request, init?: RequestInit, options: SafeFetchOptions = {}): Promise<Response> {
  const opts: Required<SafeFetchOptions> = {
    timeoutMs: options.timeoutMs ?? TIMEOUT_MS,
    maxBytes: options.maxBytes ?? MAX_BODY_BYTES,
    maxRedirects: options.maxRedirects ?? MAX_REDIRECTS,
    allowLoopback: options.allowLoopback ?? false,
  };
  const deadline = Date.now() + opts.timeoutMs;
  let url = parseUrl(input instanceof Request ? input.url : input);
  for (let hop = 0; ; hop++) {
    const raw = await requestOnce(url, init, opts, deadline);
    const location = raw.headers.location;
    if (raw.status >= 300 && raw.status < 400 && location) {
      if (hop >= opts.maxRedirects) throw new ImportError("unreachable", "Zu viele Weiterleitungen.");
      try {
        url = parseUrl(new URL(location, url));
      } catch (e) {
        throw e instanceof ImportError ? e : new ImportError("unreachable", "Ungültige Weiterleitung.");
      }
      continue;
    }
    const headers = new Headers();
    for (const [k, v] of Object.entries(raw.headers)) {
      if (k === "content-encoding" || k === "content-length" || k === "transfer-encoding") continue;
      if (Array.isArray(v)) v.forEach((x) => headers.append(k, x));
      else if (v !== undefined) headers.set(k, v);
    }
    const noBody = raw.status === 204 || raw.status === 205 || raw.status === 304 || (raw.status >= 100 && raw.status < 200);
    const res = new Response(noBody ? null : new Uint8Array(raw.body), { status: raw.status >= 200 && raw.status <= 599 ? raw.status : 502, headers });
    Object.defineProperty(res, "url", { value: url.href });
    return res;
  }
}

/** `safeFetch` als `fetch`-kompatible Funktion (Typ fuer `Importer.parse`). */
export const safeFetchFn: typeof fetch = (input, init) => safeFetch(input as string | URL | Request, init);
