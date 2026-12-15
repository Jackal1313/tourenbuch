import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createFsStore, resolveBlobPath, verifyBlobSignature } from "@/lib/storage/fs";
import { blobKey } from "@/lib/storage/keys";

const SECRET = "test-secret-test-secret-1234";
let dir: string;
let store: ReturnType<typeof createFsStore>;

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "blobs-"));
  store = createFsStore({ baseDir: dir, secret: SECRET });
});
afterAll(() => rm(dir, { recursive: true, force: true }));

describe("blobKey", () => {
  it("baut Schluessel", () => {
    expect(blobKey.gpx("abc")).toBe("tours/abc/track.gpx.gz");
    expect(blobKey.photo("abc", "p1")).toBe("tours/abc/photos/p1");
  });
});

describe("fs store", () => {
  it("put/get/delete", async () => {
    const key = blobKey.gpx("t1");
    expect(await store.get(key)).toBeNull();
    await store.put(key, new Uint8Array([1, 2, 3]), "application/gzip");
    expect(Array.from((await store.get(key))!)).toEqual([1, 2, 3]);
    await store.delete(key);
    expect(await store.get(key)).toBeNull();
    await store.delete(key); // kein Fehler
  });

  it("lehnt Path-Traversal und ungueltige Schluessel ab", async () => {
    for (const bad of ["../x", "a/../../x", "/etc/passwd", "a//b", "", "a/./b", "a\\b", "x.contenttype", "a/%2e%2e/b"]) {
      expect(() => resolveBlobPath(dir, bad), bad).toThrow();
      await expect(store.put(bad, new Uint8Array([0]), "text/plain")).rejects.toThrow();
      await expect(store.get(bad)).rejects.toThrow();
    }
  });

  it("signierte URL: gueltig, manipuliert, abgelaufen", async () => {
    const key = "tours/t2/photos/a.jpg";
    const url = new URL(await store.signedUrl(key, 60), "http://x");
    expect(url.pathname).toBe(`/api/blobs/${key}`);
    const exp = url.searchParams.get("exp");
    const sig = url.searchParams.get("sig");
    expect(verifyBlobSignature(SECRET, key, exp, sig)).toBe(true);
    expect(verifyBlobSignature(SECRET, "tours/t2/photos/b.jpg", exp, sig)).toBe(false);
    expect(verifyBlobSignature("other-secret-other-secret", key, exp, sig)).toBe(false);
    expect(verifyBlobSignature(SECRET, key, String(Number(exp) + 1), sig)).toBe(false);
    expect(verifyBlobSignature(SECRET, key, exp, "xx")).toBe(false);
    expect(verifyBlobSignature(SECRET, key, null, null)).toBe(false);
    expect(verifyBlobSignature(SECRET, key, exp, sig, (Number(exp) + 1) * 1000)).toBe(false);
  });
});
