import { describe, expect, it } from "vitest";
import { BodyTooLargeError, declaredTooLarge, readBodyLimited, readFormDataLimited } from "@/lib/http-body";

/** Request mit gestreamtem Body (ohne content-length, wie chunked). */
function streamed(chunks: number, size: number): Request {
  let i = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(c) {
      if (i++ >= chunks) return c.close();
      c.enqueue(new Uint8Array(size));
    },
  });
  return new Request("https://x/", { method: "POST", body, duplex: "half" } as RequestInit);
}

describe("readBodyLimited", () => {
  it("liest kleine Bodies", async () => {
    expect(await readBodyLimited(new Request("https://x/", { method: "POST", body: "hallo" }), 10)).toHaveLength(5);
  });
  it("lehnt zu grosses content-length vorab ab", async () => {
    const req = new Request("https://x/", { method: "POST", body: "x", headers: { "content-length": "999999" } });
    expect(declaredTooLarge(req, 1000)).toBe(true);
    await expect(readBodyLimited(req, 1000)).rejects.toThrow(BodyTooLargeError);
  });
  it("bricht gestreamte Bodies ohne content-length an der Grenze ab", async () => {
    await expect(readBodyLimited(streamed(100, 1024), 10_000)).rejects.toThrow(BodyTooLargeError);
    expect(await readBodyLimited(streamed(5, 1024), 10_000)).toHaveLength(5 * 1024);
  });
  it("parst multipart innerhalb der Grenze", async () => {
    const fd = new FormData();
    fd.set("file", new File(["abc"], "a.gpx"));
    const req = new Request("https://x/", { method: "POST", body: fd });
    const form = await readFormDataLimited(req, 10_000);
    expect(await (form.get("file") as File).text()).toBe("abc");
  });
});
