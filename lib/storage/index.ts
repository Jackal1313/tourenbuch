import "server-only";
import path from "node:path";
import { createFsStore } from "./fs";
import { s3ConfigFromEnv, createS3Store } from "./s3";
import type { BlobStore } from "./types";

export type { BlobStore } from "./types";
export { blobKey } from "./keys";

/** Basisverzeichnis des fs-Treibers (auch fuer die Route `/api/blobs`). */
export function fsBaseDir(): string {
  return path.resolve(process.env.STORAGE_FS_DIR || "./.data/blobs");
}

let singleton: BlobStore | undefined;

/** Singleton; Treiber per `STORAGE_DRIVER` = "s3" (Standard) | "fs". */
export function getBlobStore(): BlobStore {
  if (!singleton) {
    const driver = process.env.STORAGE_DRIVER || "s3";
    if (driver === "fs") {
      const secret = process.env.AUTH_SECRET;
      if (!secret) throw new Error("STORAGE_DRIVER=fs braucht AUTH_SECRET (signierte URLs)");
      singleton = createFsStore({ baseDir: fsBaseDir(), secret });
    } else if (driver === "s3") {
      singleton = createS3Store(s3ConfigFromEnv());
    } else {
      throw new Error(`Unbekannter STORAGE_DRIVER: ${driver}`);
    }
  }
  return singleton;
}
