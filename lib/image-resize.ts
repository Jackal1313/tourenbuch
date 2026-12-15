"use client";
/**
 * Browser-seitiges Verkleinern fuer den Foto-Upload: laengste Kante hoechstens 1600 px,
 * WebP mit Qualitaet ~0.8 (JPEG als Rueckfall, z. B. aeltere Safari-Versionen). Die
 * EXIF-Orientierung wird beim Dekodieren angewendet (`imageOrientation: "from-image"`);
 * das Ergebnis enthaelt keine EXIF-Daten (auch keine GPS-Koordinaten).
 */
import { fitWithin, PHOTO_MAX_EDGE, PHOTO_QUALITY, THUMB_MAX_EDGE } from "./photos";

export interface ResizedPhoto {
  image: Blob;
  thumb: Blob;
  width: number;
  height: number;
}

interface Decoded {
  source: CanvasImageSource;
  width: number;
  height: number;
  close: () => void;
}

async function decode(file: Blob): Promise<Decoded> {
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch {
      // Rueckfall unten
    }
  }
  // <img> wendet die EXIF-Orientierung in aktuellen Browsern automatisch an
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => {} };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

async function render(d: Decoded, maxEdge: number): Promise<{ blob: Blob; width: number; height: number }> {
  const size = fitWithin(d.width, d.height, maxEdge);
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas nicht verfügbar");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(d.source, 0, 0, size.width, size.height);
  let blob = await toBlob(canvas, "image/webp", PHOTO_QUALITY);
  if (!blob || blob.type !== "image/webp") blob = await toBlob(canvas, "image/jpeg", PHOTO_QUALITY);
  if (!blob) throw new Error("Bild konnte nicht umgewandelt werden");
  return { blob, ...size };
}

export async function resizePhoto(file: File): Promise<ResizedPhoto> {
  const d = await decode(file);
  try {
    const main = await render(d, PHOTO_MAX_EDGE);
    const thumb = await render(d, THUMB_MAX_EDGE);
    return { image: main.blob, thumb: thumb.blob, width: main.width, height: main.height };
  } finally {
    d.close();
  }
}
