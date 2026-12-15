import { describe, expect, it } from "vitest";
import { canManageTourPhotos, canViewTourPhoto, type TourAccessInfo } from "@/lib/authz";
import {
  detectImageType,
  fitWithin,
  MAX_PHOTO_BYTES,
  MAX_PHOTOS_PER_TOUR,
  MAX_THUMB_BYTES,
  normalizeCaption,
  validatePhotoUpload,
} from "@/lib/photos";
import { blobKey } from "@/lib/storage/keys";
import { resolveBlobPath } from "@/lib/storage/fs";

const webp = (size = 100) => {
  const b = new Uint8Array(size);
  b.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
  return b;
};
const jpeg = (size = 100) => {
  const b = new Uint8Array(size);
  b.set([0xff, 0xd8, 0xff, 0xe0]);
  return b;
};

describe("Foto-Authz", () => {
  const tour: TourAccessInfo = { ownerId: "o", visibility: "groups", participantIds: ["p"], sharedGroupIds: ["g1"] };
  it("lesen wie die Tour", () => {
    expect(canViewTourPhoto("o", tour)).toBe(true);
    expect(canViewTourPhoto("p", tour)).toBe(true);
    expect(canViewTourPhoto("m", tour, ["g1"])).toBe(true);
    expect(canViewTourPhoto("x", tour, ["g2"])).toBe(false);
    expect(canViewTourPhoto(null, tour)).toBe(false);
    expect(canViewTourPhoto("x", { ...tour, visibility: "private" })).toBe(false);
  });
  it("verwalten nur Besitzer (nicht Teilnehmer, nicht Gruppenmitglieder)", () => {
    expect(canManageTourPhotos("o", tour)).toBe(true);
    expect(canManageTourPhotos("p", tour)).toBe(false);
    expect(canManageTourPhotos("m", tour)).toBe(false);
    expect(canManageTourPhotos(undefined, tour)).toBe(false);
  });
});

describe("Foto-Upload-Pruefung", () => {
  it("erkennt WebP und JPEG an den Magic Bytes, nicht am Namen", () => {
    expect(detectImageType(webp())).toBe("image/webp");
    expect(detectImageType(jpeg())).toBe("image/jpeg");
    expect(detectImageType(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeNull();
    expect(detectImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0]))).toBeNull();
    expect(detectImageType(new Uint8Array())).toBeNull();
  });

  it("akzeptiert gueltige Bilder mit Vorschaubild", () => {
    expect(validatePhotoUpload({ image: webp(), thumb: jpeg(), existingCount: 0 })).toEqual({ ok: true, mime: "image/webp", thumbMime: "image/jpeg" });
    expect(validatePhotoUpload({ image: jpeg(), existingCount: 5 })).toMatchObject({ ok: true, mime: "image/jpeg", thumbMime: null });
  });

  it("lehnt zu grosse, falsche und leere Dateien ab", () => {
    expect(validatePhotoUpload({ image: webp(MAX_PHOTO_BYTES + 1), existingCount: 0 })).toMatchObject({ ok: false, status: 413 });
    expect(validatePhotoUpload({ image: webp(), thumb: webp(MAX_THUMB_BYTES + 1), existingCount: 0 })).toMatchObject({ ok: false, status: 413 });
    expect(validatePhotoUpload({ image: new TextEncoder().encode("GIF89a....."), existingCount: 0 })).toMatchObject({ ok: false, status: 415 });
    expect(validatePhotoUpload({ image: webp(), thumb: new TextEncoder().encode("nope nope nope"), existingCount: 0 })).toMatchObject({ ok: false, status: 415 });
    expect(validatePhotoUpload({ image: new Uint8Array(), existingCount: 0 })).toMatchObject({ ok: false, status: 400 });
  });

  it("begrenzt die Anzahl je Tour", () => {
    expect(validatePhotoUpload({ image: webp(), existingCount: MAX_PHOTOS_PER_TOUR - 1 }).ok).toBe(true);
    expect(validatePhotoUpload({ image: webp(), existingCount: MAX_PHOTOS_PER_TOUR })).toMatchObject({ ok: false, status: 409 });
  });

  it("Unterschrift normalisieren", () => {
    expect(normalizeCaption("  Gipfel \n  Selfie ")).toBe("Gipfel Selfie");
    expect(normalizeCaption("   ")).toBeNull();
    expect(normalizeCaption(42)).toBeNull();
    expect(normalizeCaption("x".repeat(1000))!.length).toBe(300);
  });

  it("fitWithin: laengste Kante hoechstens 1600, nie vergroessern", () => {
    expect(fitWithin(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(3000, 4000, 1600)).toEqual({ width: 1200, height: 1600 });
    expect(fitWithin(800, 600, 1600)).toEqual({ width: 800, height: 600 });
  });

  it("Blob-Schluessel sind fuer den fs-Treiber gueltig", () => {
    const id = "123e4567-e89b-12d3-a456-426614174000";
    for (const key of [blobKey.photo(id, `${id}.webp`), blobKey.photo(id, `${id}.thumb.jpg`)]) {
      expect(() => resolveBlobPath("/tmp/blobs", key)).not.toThrow();
    }
  });
});
