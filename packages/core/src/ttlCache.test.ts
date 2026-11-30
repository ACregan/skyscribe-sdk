import { describe, it, expect, vi, afterEach } from "vitest";
import { TtlCache } from "./ttlCache.js";

afterEach(() => vi.useRealTimers());

describe("TtlCache (ADR 0006)", () => {
  it("forgets an entry once it expires", () => {
    vi.useFakeTimers();
    const cache = new TtlCache<string>(1000, 10);
    cache.set("a", "1");
    vi.advanceTimersByTime(999);
    expect(cache.get("a")).toBe("1");
    vi.advanceTimersByTime(1);
    expect(cache.get("a")).toBeUndefined();
  });

  it("drops the oldest entry past its cap", () => {
    const cache = new TtlCache<number>(60_000, 3);
    for (let i = 0; i < 5; i++) cache.set(`k${i}`, i);
    expect(cache.size).toBe(3);
    expect(cache.get("k0")).toBeUndefined();
    expect(cache.get("k1")).toBeUndefined();
    expect(cache.get("k4")).toBe(4);
  });

  it("counts a re-set entry as new", () => {
    const cache = new TtlCache<number>(60_000, 2);
    cache.set("a", 1);
    cache.set("b", 2);
    cache.set("a", 3);
    cache.set("c", 4);
    expect(cache.get("a")).toBe(3);
    expect(cache.get("b")).toBeUndefined();
  });
});
