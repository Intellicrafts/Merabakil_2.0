import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

class MemoryStorage {
  private data = new Map<string, string>();
  getItem(k: string) { return this.data.has(k) ? this.data.get(k)! : null; }
  setItem(k: string, v: string) { this.data.set(k, String(v)); }
  removeItem(k: string) { this.data.delete(k); }
}

const g = globalThis as unknown as { window?: Record<string, unknown> };

describe("attaching the signed-in user", () => {
  let calls: unknown[][];
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_GA_ENABLED", "true");
    vi.stubEnv("NEXT_PUBLIC_GA_MEASUREMENT_ID", "G-TEST123");
    calls = [];
    g.window = {
      localStorage: new MemoryStorage(),
      sessionStorage: new MemoryStorage(),
      location: { pathname: "/saarthi" },
      gtag: (...args: unknown[]) => calls.push(args),
    };
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    delete g.window;
  });

  it("sends no user id at all when the browser can't hash it", async () => {
    const { setAnalyticsUser } = await import("@/lib/analytics/track");
    await setAnalyticsUser("00000000-0000-4000-8000-000000000011", "citizen");
    expect(calls.filter((c) => c[0] === "config")).toHaveLength(0);
  });

  it("never counts an extra page view on sign-in or sign-out", async () => {
    g.window!.crypto = globalThis.crypto;
    const { setAnalyticsUser, clearAnalyticsUser } = await import("@/lib/analytics/track");
    await setAnalyticsUser("00000000-0000-4000-8000-000000000011", "citizen");
    clearAnalyticsUser();

    const configs = calls.filter((c) => c[0] === "config");
    expect(configs).toHaveLength(2);
    for (const [, id, params] of configs) {
      expect(id).toBe("G-TEST123");
      expect(params).toMatchObject({ send_page_view: false });
    }
    // The raw user id never reaches GA — only its hash.
    expect(JSON.stringify(configs)).not.toContain("00000000-0000-4000-8000-000000000011");
  });
});
