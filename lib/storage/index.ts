// TEMP: wird durch Storage-Agent ersetzt
import "server-only";

export interface BlobStore {
  put(key: string, body: Uint8Array, contentType: string): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
  delete(key: string): Promise<void>;
  signedUrl(key: string, expiresSec?: number): Promise<string>;
}

const mem = new Map<string, { body: Uint8Array; contentType: string }>();

const store: BlobStore = {
  async put(key, body, contentType) {
    mem.set(key, { body: new Uint8Array(body), contentType });
  },
  async get(key) {
    return mem.get(key)?.body ?? null;
  },
  async delete(key) {
    mem.delete(key);
  },
  async signedUrl(key) {
    return `/api/blob-temp/${encodeURIComponent(key)}`;
  },
};

export function getBlobStore(): BlobStore {
  return store;
}

export const blobKey = {
  gpx: (tourId: string) => `tours/${tourId}/track.gpx.gz`,
  photo: (tourId: string, photoId: string) => `tours/${tourId}/photos/${photoId}.webp`,
};
