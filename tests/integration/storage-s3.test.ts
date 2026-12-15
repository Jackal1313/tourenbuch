/** Laeuft nur mit TEST_S3=1 gegen lokales MinIO (Zugangsdaten aus .env.local). */
import { config } from "dotenv";
import { describe, expect, it } from "vitest";
import { createS3Store, s3ConfigFromEnv } from "@/lib/storage/s3";

describe.skipIf(process.env.TEST_S3 !== "1")("s3 store (MinIO)", () => {
  it("put/get/delete/signedUrl", async () => {
    config({ path: ".env.local", quiet: true });
    const store = createS3Store(s3ConfigFromEnv());
    const key = `test/${Date.now()}-${Math.random().toString(36).slice(2)}.bin`;
    const body = new Uint8Array([9, 8, 7, 6]);

    expect(await store.get(key)).toBeNull();
    await store.put(key, body, "application/octet-stream");
    expect(Array.from((await store.get(key))!)).toEqual([9, 8, 7, 6]);

    const url = await store.signedUrl(key, 60);
    const res = await fetch(url);
    expect(res.status).toBe(200);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(body);

    await store.delete(key);
    expect(await store.get(key)).toBeNull();
    await store.delete(key); // kein Fehler
    expect((await fetch(url)).status).toBe(404);
  });
});
