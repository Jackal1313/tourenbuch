/**
 * Tourfotos: Grenzen und Pruefungen (rein, client- und serverseitig nutzbar).
 * Der Client verkleinert vor dem Upload (max. 1600 px, WebP ~0.8); der Server prueft trotzdem
 * Typ (Magic Bytes), Groesse und Anzahl.
 */
export const MAX_PHOTOS_PER_TOUR = 40;
/** Groesse des verkleinerten Bildes (WebP 1600 px liegt typisch bei 200-700 KB). */
export const MAX_PHOTO_BYTES = 3 * 1024 * 1024;
export const MAX_THUMB_BYTES = 300 * 1024;
export const MAX_CAPTION_LENGTH = 300;
export const PHOTO_MAX_EDGE = 1600;
export const THUMB_MAX_EDGE = 480;
export const PHOTO_QUALITY = 0.8;
/** Obergrenze fuer den Request-Body (Bild + Vorschaubild + Multipart-Overhead). */
export const MAX_UPLOAD_BODY_BYTES = MAX_PHOTO_BYTES + MAX_THUMB_BYTES + 64 * 1024;

export type PhotoMime = "image/webp" | "image/jpeg";

/** Erkennt WebP und JPEG an den ersten Bytes (der vom Client gemeldete Typ zaehlt nicht). */
export function detectImageType(bytes: Uint8Array): PhotoMime | null {
  if (bytes.length >= 12) {
    const ascii = (from: number, s: string) => [...s].every((c, i) => bytes[from + i] === c.charCodeAt(0));
    if (ascii(0, "RIFF") && ascii(8, "WEBP")) return "image/webp";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  return null;
}

/**
 * Entfernt Metadaten-Segmente aus einem JPEG (EXIF/GPS in APP1, XMP, IPTC in APP13, weitere APPn ausser
 * APP0/JFIF, APP2/ICC, APP14/Adobe, sowie Kommentare). Bilddaten (ab SOS) bleiben unveraendert.
 * Gibt null zurueck, wenn die Segmentstruktur ungueltig ist.
 */
export function stripJpegMetadata(bytes: Uint8Array): Uint8Array | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const parts: Uint8Array[] = [bytes.subarray(0, 2)];
  let i = 2;
  while (i < bytes.length) {
    if (bytes[i] !== 0xff) return null;
    while (bytes[i + 1] === 0xff) i++; // Fuellbytes
    const marker = bytes[i + 1];
    if (marker === undefined) return null;
    if (marker === 0xda) {
      // Start of Scan: ab hier Bilddaten bis Dateiende unveraendert uebernehmen
      parts.push(bytes.subarray(i));
      break;
    }
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      parts.push(bytes.subarray(i, i + 2)); // Marker ohne Laenge
      i += 2;
      continue;
    }
    if (marker === 0xd9) {
      parts.push(bytes.subarray(i, i + 2)); // EOI
      break;
    }
    if (i + 4 > bytes.length) return null;
    const len = (bytes[i + 2]! << 8) | bytes[i + 3]!;
    if (len < 2 || i + 2 + len > bytes.length) return null;
    const isMeta = marker === 0xfe || marker === 0xe1 || (marker >= 0xe3 && marker <= 0xed) || marker === 0xef;
    if (!isMeta) parts.push(bytes.subarray(i, i + 2 + len));
    i += 2 + len;
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

/** Bytes fuer den Speicher: JPEG ohne Metadaten (null = ungueltiges JPEG), WebP unveraendert. */
export function sanitizePhotoBytes(bytes: Uint8Array, mime: PhotoMime): Uint8Array | null {
  return mime === "image/jpeg" ? stripJpegMetadata(bytes) : bytes;
}

export const photoExt = (mime: PhotoMime): "webp" | "jpg" => (mime === "image/webp" ? "webp" : "jpg");

export type PhotoValidation =
  | { ok: true; mime: PhotoMime; thumbMime: PhotoMime | null }
  | { ok: false; status: 400 | 413 | 415 | 409; message: string };

/** Prueft ein Upload-Paar (Bild + optionales Vorschaubild) gegen Typ-, Groessen- und Anzahlgrenzen. */
export function validatePhotoUpload(input: { image: Uint8Array; thumb?: Uint8Array | null; existingCount: number }): PhotoValidation {
  if (input.existingCount >= MAX_PHOTOS_PER_TOUR) {
    return { ok: false, status: 409, message: `Höchstens ${MAX_PHOTOS_PER_TOUR} Fotos pro Tour.` };
  }
  if (input.image.length === 0) return { ok: false, status: 400, message: "Leere Datei." };
  if (input.image.length > MAX_PHOTO_BYTES) {
    return { ok: false, status: 413, message: `Foto zu groß (höchstens ${MAX_PHOTO_BYTES / 1024 / 1024} MB).` };
  }
  const mime = detectImageType(input.image);
  if (!mime) return { ok: false, status: 415, message: "Nur WebP- oder JPEG-Bilder sind erlaubt." };
  let thumbMime: PhotoMime | null = null;
  if (input.thumb && input.thumb.length > 0) {
    if (input.thumb.length > MAX_THUMB_BYTES) return { ok: false, status: 413, message: "Vorschaubild zu groß." };
    thumbMime = detectImageType(input.thumb);
    if (!thumbMime) return { ok: false, status: 415, message: "Vorschaubild hat ein ungültiges Format." };
  }
  return { ok: true, mime, thumbMime };
}

export function normalizeCaption(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const t = raw.replace(/\s+/g, " ").trim().slice(0, MAX_CAPTION_LENGTH);
  return t || null;
}

/** Zielgroesse: laengste Kante hoechstens `max`, nie vergroessern, Seitenverhaeltnis bleibt. */
export function fitWithin(width: number, height: number, max: number): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= max) return { width, height };
  const f = max / longest;
  return { width: Math.max(1, Math.round(width * f)), height: Math.max(1, Math.round(height * f)) };
}
