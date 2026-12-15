import { afterEach, describe, expect, it } from "vitest";
import { BACKOFF_MAX_MS, backoffDelayMs } from "@/lib/jobs/backoff";
import { __resetJobHandlers, getJobHandler, registerJobHandler, registeredJobTypes } from "@/lib/jobs/registry";
import { JobDeferError } from "@/lib/jobs/types";

afterEach(() => __resetJobHandlers());

describe("Backoff", () => {
  it("verdoppelt sich und ist gedeckelt", () => {
    expect(backoffDelayMs(1)).toBe(60_000);
    expect(backoffDelayMs(2)).toBe(120_000);
    expect(backoffDelayMs(3)).toBe(240_000);
    expect(backoffDelayMs(50)).toBe(BACKOFF_MAX_MS);
    expect(backoffDelayMs(0)).toBe(60_000);
  });
});

describe("Registry", () => {
  it("registriert und findet Handler, verbietet Doppelte", () => {
    const fn = async () => {};
    registerJobHandler("system.noop", fn);
    expect(getJobHandler("system.noop")).toBe(fn);
    expect(registeredJobTypes()).toEqual(["system.noop"]);
    expect(() => registerJobHandler("system.noop", fn)).toThrow();
    expect(getJobHandler("unbekannt")).toBeUndefined();
  });

  it("JobDeferError traegt den neuen Zeitpunkt", () => {
    const at = new Date("2030-01-01T00:00:00Z");
    const err = new JobDeferError(at);
    expect(err).toBeInstanceOf(Error);
    expect(err.runAfter).toBe(at);
  });
});
