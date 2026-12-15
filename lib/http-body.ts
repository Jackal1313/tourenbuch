/**
 * Request-Bodies mit harter Groessengrenze lesen (Route Handler).
 *
 * `content-length` wird vorab geprueft (schnelle Ablehnung), die eigentliche Grenze gilt aber
 * beim gestreamten Lesen – unabhaengig davon, ob/was der Client als Laenge angibt (chunked).
 */

export class BodyTooLargeError extends Error {
  constructor(readonly maxBytes: number) {
    super(`Anfrage ist größer als ${maxBytes} Bytes.`);
    this.name = "BodyTooLargeError";
  }
}

/** true, wenn `content-length` vorhanden und groesser als `maxBytes` (oder ungueltig) ist. */
export function declaredTooLarge(req: Request, maxBytes: number): boolean {
  const raw = req.headers.get("content-length");
  if (raw === null) return false;
  const n = Number(raw);
  return !Number.isSafeInteger(n) || n < 0 || n > maxBytes;
}

/** Body lesen; wirft `BodyTooLargeError`, sobald mehr als `maxBytes` ankommen. */
export async function readBodyLimited(req: Request, maxBytes: number): Promise<Uint8Array<ArrayBuffer>> {
  if (declaredTooLarge(req, maxBytes)) throw new BodyTooLargeError(maxBytes);
  if (!req.body) return new Uint8Array(0);
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new BodyTooLargeError(maxBytes);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}

/** Text-Body mit Grenze (UTF-8). */
export async function readTextLimited(req: Request, maxBytes: number): Promise<string> {
  return new TextDecoder().decode(await readBodyLimited(req, maxBytes));
}

/** multipart/form-data mit Grenze: erst begrenzt lesen, dann parsen. */
export async function readFormDataLimited(req: Request, maxBytes: number): Promise<FormData> {
  const bytes = await readBodyLimited(req, maxBytes);
  const contentType = req.headers.get("content-type") ?? "";
  return new Response(bytes, { headers: { "content-type": contentType } }).formData();
}
