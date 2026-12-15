import { createHmac, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { DEFAULT_SIGNED_URL_TTL_SEC, type BlobStore } from "./types";

const CT_SUFFIX = ".contenttype";

/**
 * Prueft einen Schluessel und liefert den absoluten Pfad unterhalb von `baseDir`.
 * Erlaubt: Segmente aus [A-Za-z0-9._-] getrennt durch "/", ohne "." / "..".
 */
export function resolveBlobPath(baseDir: string, key: string): string {
  const segments = key.split("/");
  if (
    !key ||
    key.endsWith(CT_SUFFIX) ||
    segments.some((s) => s === "" || s === "." || s === ".." || !/^[A-Za-z0-9._-]+$/.test(s))
  ) {
    throw new Error(`Ungueltiger Blob-Schluessel: ${key}`);
  }
  const base = path.resolve(baseDir);
  const full = path.resolve(base, ...segments);
  if (!full.startsWith(base + path.sep)) throw new Error(`Ungueltiger Blob-Schluessel: ${key}`);
  return full;
}

/** Gespeicherter Content-Type (Sidecar-Datei) oder `null`. */
export async function readBlobContentType(baseDir: string, key: string): Promise<string | null> {
  try {
    return await readFile(resolveBlobPath(baseDir, key) + CT_SUFFIX, "utf8");
  } catch {
    return null;
  }
}

function signature(secret: string, key: string, exp: number): string {
  return createHmac("sha256", secret).update(`${key}\n${exp}`).digest("base64url");
}

export function verifyBlobSignature(secret: string, key: string, exp: string | null, sig: string | null, nowMs = Date.now()): boolean {
  if (!exp || !sig || !/^\d+$/.test(exp)) return false;
  const expNum = Number(exp);
  if (expNum * 1000 < nowMs) return false;
  const expected = Buffer.from(signature(secret, key, expNum));
  const given = Buffer.from(sig);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export interface FsStoreOptions {
  baseDir: string;
  secret: string;
}

export function createFsStore({ baseDir, secret }: FsStoreOptions): BlobStore {
  return {
    async put(key, body, contentType) {
      const file = resolveBlobPath(baseDir, key);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, body);
      await writeFile(file + CT_SUFFIX, contentType);
    },
    async get(key) {
      const file = resolveBlobPath(baseDir, key);
      try {
        return new Uint8Array(await readFile(file));
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw e;
      }
    },
    async delete(key) {
      const file = resolveBlobPath(baseDir, key);
      await rm(file, { force: true });
      await rm(file + CT_SUFFIX, { force: true });
    },
    async signedUrl(key, expiresSec = DEFAULT_SIGNED_URL_TTL_SEC) {
      resolveBlobPath(baseDir, key);
      const exp = Math.floor(Date.now() / 1000) + expiresSec;
      const sig = signature(secret, key, exp);
      return `/api/blobs/${key.split("/").map(encodeURIComponent).join("/")}?exp=${exp}&sig=${sig}`;
    },
  };
}
