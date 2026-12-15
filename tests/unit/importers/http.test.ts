import http from "node:http";
import type { AddressInfo } from "node:net";
import { brotliCompressSync, gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ImportError } from "@/lib/importers/errors";
import { decode, isBlockedIp, safeFetch } from "@/lib/importers/http";

describe("isBlockedIp", () => {
  it.each(["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "::", "fe80::1", "fc00::1", "fd12::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "64:ff9b::a00:1", "224.0.0.1", "nicht-ip"])(
    "sperrt %s",
    (ip) => expect(isBlockedIp(ip)).toBe(true),
  );
  it.each([
    "2002:7f00:1::1", // 6to4
    "2002:c0a8:101::", // 6to4 mit 192.168.1.1
    "2001:0:4136:e378:8000:63bf:3fff:fdd2", // Teredo
    "::127.0.0.1", // IPv4-kompatibel
    "::8.8.8.8", // IPv4-kompatibel (veraltet, immer gesperrt)
    "0:0:0:0:0:ffff:127.0.0.1", // IPv4-mapped, ausgeschrieben
    "0:0:0:0:0:ffff:7f00:0001",
    "::FFFF:10.0.0.1",
    "::ffff:a9fe:a9fe", // 169.254.169.254
    "64:ff9b::127.0.0.1",
    "64:ff9b:1::1",
    "fe80::1%eth0",
  ])("sperrt eingebettete/getunnelte Adresse %s", (ip) => expect(isBlockedIp(ip)).toBe(true));
  it.each(["8.8.8.8", "93.184.216.34", "172.32.0.1", "2606:4700:4700::1111", "::ffff:8.8.8.8", "0:0:0:0:0:ffff:808:808", "64:ff9b::8.8.8.8", "2a00:1450:4001::1"])(
    "erlaubt %s",
    (ip) => expect(isBlockedIp(ip)).toBe(false),
  );
});

describe("decode: Bomben-Schutz", () => {
  const bomb = Buffer.alloc(30 * 1024 * 1024);
  it.each([
    ["gzip", gzipSync(bomb)],
    ["br", brotliCompressSync(bomb)],
  ] as const)("bricht %s-Bombe beim Entpacken ab", (enc, data) => {
    expect(data.length).toBeLessThan(100_000);
    const e = (() => {
      try {
        decode(data, enc, 5 * 1024 * 1024);
      } catch (x) {
        return x;
      }
    })();
    expect(e).toBeInstanceOf(ImportError);
    expect((e as ImportError).code).toBe("too_large");
  });
  it("entpackt kleine Bodies normal", () => expect(decode(gzipSync("hallo"), "gzip", 100).toString()).toBe("hallo"));
});

describe("safeFetch: SSRF-Schutz", () => {
  const blocked = async (url: string) => {
    const e = await safeFetch(url).catch((x) => x);
    expect(e).toBeInstanceOf(ImportError);
    return e as ImportError;
  };
  it("lehnt Nicht-HTTP-Schemas ab", async () => {
    expect((await blocked("file:///etc/passwd")).code).toBe("invalid_url");
    expect((await blocked("ftp://example.com/x")).code).toBe("invalid_url");
    expect((await blocked("nonsense")).code).toBe("invalid_url");
  });
  it("lehnt Zugangsdaten in der URL ab", async () => expect((await blocked("http://user:pw@example.com/")).code).toBe("invalid_url"));
  it("sperrt Loopback, private und Metadaten-Adressen", async () => {
    for (const u of ["http://127.0.0.1/", "http://localhost:3000/", "http://[::1]/", "http://10.0.0.5/", "http://169.254.169.254/latest/meta-data", "http://192.168.0.1/", "http://foo.localhost/", "http://2130706433/"]) {
      expect((await blocked(u)).code, u).toBe("blocked");
    }
  });
});

describe("safeFetch: Verhalten (lokaler Testserver, allowLoopback)", () => {
  let server: http.Server;
  let base: string;
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const path = req.url ?? "/";
      if (path === "/ok") {
        res.setHeader("content-type", "text/html; charset=utf-8");
        res.end("<p>Grüße</p>");
      } else if (path === "/gz") {
        res.setHeader("content-type", "text/plain");
        res.setHeader("content-encoding", "gzip");
        res.end(gzipSync("zip ok"));
      } else if (path.startsWith("/redir/")) {
        const n = Number(path.slice(7));
        res.statusCode = 302;
        res.setHeader("location", n > 0 ? `/redir/${n - 1}` : "/ok");
        res.end();
      } else if (path === "/to-metadata") {
        res.statusCode = 302;
        res.setHeader("location", "http://169.254.169.254/");
        res.end();
      } else if (path === "/gzbomb") {
        res.setHeader("content-encoding", "gzip");
        res.end(gzipSync(Buffer.alloc(20 * 1024 * 1024)));
      } else if (path === "/big") {
        res.end(Buffer.alloc(200_000, 97));
      } else if (path === "/slow") {
        setTimeout(() => res.end("spaet"), 2000);
      } else if (path === "/echo-headers") {
        res.end(JSON.stringify({ ua: req.headers["user-agent"], lang: req.headers["accept-language"] }));
      } else {
        res.statusCode = 404;
        res.end("nix");
      }
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));
  const opts = { allowLoopback: true };

  it("liefert Text, Status, Content-Type und End-URL", async () => {
    const res = await safeFetch(`${base}/ok`, undefined, opts);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    expect(res.url).toBe(`${base}/ok`);
    expect(await res.text()).toBe("<p>Grüße</p>");
  });
  it("entpackt gzip", async () => expect(await (await safeFetch(`${base}/gz`, undefined, opts)).text()).toBe("zip ok"));
  it("gibt Fehlerstatus ohne Ausnahme zurueck", async () => expect((await safeFetch(`${base}/nope`, undefined, opts)).status).toBe(404));
  it("sendet Browser-User-Agent und Accept-Language de", async () => {
    const j = await (await safeFetch(`${base}/echo-headers`, undefined, opts)).json();
    expect(j.ua).toContain("Mozilla/5.0");
    expect(j.lang).toMatch(/^de/);
  });
  it("folgt Weiterleitungen bis 5, danach Fehler", async () => {
    const ok = await safeFetch(`${base}/redir/4`, undefined, opts);
    expect(ok.url).toBe(`${base}/ok`);
    const e = await safeFetch(`${base}/redir/5`, undefined, opts).catch((x) => x);
    expect(e).toBeInstanceOf(ImportError);
    expect(e.message).toMatch(/Weiterleitungen/);
  });
  it("prueft Weiterleitungsziele erneut", async () => {
    const e = await safeFetch(`${base}/to-metadata`, undefined, opts).catch((x) => x);
    expect(e).toBeInstanceOf(ImportError);
    expect(e.code).toBe("blocked");
  });
  it("bricht bei zu grossem Body ab", async () => {
    const e = await safeFetch(`${base}/big`, undefined, { ...opts, maxBytes: 1000 }).catch((x) => x);
    expect(e).toBeInstanceOf(ImportError);
    expect(e.code).toBe("too_large");
  });
  it("bricht bei gzip-Bombe ab (Grenze gilt fuer entpackte Bytes)", async () => {
    const e = await safeFetch(`${base}/gzbomb`, undefined, opts).catch((x) => x);
    expect(e).toBeInstanceOf(ImportError);
    expect(e.code).toBe("too_large");
  });
  it("bricht bei Zeitueberschreitung ab", async () => {
    const e = await safeFetch(`${base}/slow`, undefined, { ...opts, timeoutMs: 200 }).catch((x) => x);
    expect(e).toBeInstanceOf(ImportError);
    expect(e.message).toMatch(/zu lange/);
  });
  it("meldet nicht erreichbare Hosts auf Deutsch", async () => {
    const e = await safeFetch("http://127.0.0.1:1/", undefined, opts).catch((x) => x);
    expect(e).toBeInstanceOf(ImportError);
    expect(e.code).toBe("unreachable");
  });
});
