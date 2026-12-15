export interface BlobStore {
  put(key: string, body: Uint8Array, contentType: string): Promise<void>;
  /** `null`, wenn der Schluessel nicht existiert. */
  get(key: string): Promise<Uint8Array | null>;
  /** Kein Fehler, wenn der Schluessel fehlt. */
  delete(key: string): Promise<void>;
  /** Befristete URL fuer Downloads / Bilder. */
  signedUrl(key: string, expiresSec?: number): Promise<string>;
}

export const DEFAULT_SIGNED_URL_TTL_SEC = 3600;
