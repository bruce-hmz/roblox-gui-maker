import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CLEAN_HD_CREDIT_COST,
  CUTOUT_CREDIT_COST,
  RGM_BRAND_WATERMARK,
  formatAiProgressLabel,
  parseGfsAiError,
  runGfsAiImage,
  uploadImageSourceForAiEdit,
} from "./gfs-art";
import {
  claimPendingGfsPurchase,
  clearPendingGfsPurchase,
  fetchLivePlanPricing,
  savePendingGfsPurchase,
} from "./gfs-pro";

afterEach(() => {
  delete (globalThis as { window?: unknown }).window;
  vi.restoreAllMocks();
});

describe("gfs-art shared helper", () => {
  it("keeps clean HD cost above 5-credit free signup bonus", () => {
    expect(CLEAN_HD_CREDIT_COST).toBe(10);
    expect(CUTOUT_CREDIT_COST).toBe(5);
    expect(RGM_BRAND_WATERMARK).toBe("Made with robloxguimaker.app");
  });

  it("maps GeFeiSites AI errors into actionable credit/login flags", () => {
    expect(parseGfsAiError({ code: "login_required" }, "en")).toMatchObject({
      code: "login_required",
      needsLogin: true,
      needsCredits: false,
    });
    expect(parseGfsAiError({ code: "not_enough_credits" }, "en")).toMatchObject({
      code: "not_enough_credits",
      needsLogin: false,
      needsCredits: true,
    });
    expect(parseGfsAiError({ code: "free_quota_used" }, "zh")).toMatchObject({
      code: "free_quota_used",
      needsCredits: true,
    });
    expect(
      parseGfsAiError({ code: "bad_input", reason: "content_flagged" }, "en").message
    ).toContain("refunded");
    expect(parseGfsAiError({ code: "prompt_blocked" }, "en")).toMatchObject({
      needsLogin: false,
      needsCredits: false,
    });
  });

  it("formats slow-lane and running progress labels accurately", () => {
    expect(
      formatAiProgressLabel({ status: "running", lane: "slow", stage_seconds_left: 14.2 }, "en")
    ).toContain("15s");
    expect(formatAiProgressLabel({ status: "running" }, "zh")).toContain("Kie.ai");
  });

  it("invokes GF.ai.run and extracts first image output URL", async () => {
    const runMock = vi.fn(async () => ({
      status: "succeeded",
      outputs: [{ type: "image", url: "/_a/ai-test-123.png" }],
    }));
    (globalThis as unknown as { window: { GF: unknown } }).window = {
      GF: { ai: { run: runMock } },
    };

    const url = await runGfsAiImage({
      toolKey: "gamepass-icon-maker",
      inputs: { style: "simulator-3d", subject: "Golden crown" },
    });
    expect(url).toBe("/_a/ai-test-123.png");
    expect(runMock).toHaveBeenCalledWith(
      "gamepass-icon-maker",
      { style: "simulator-3d", subject: "Golden crown" },
      undefined,
      undefined
    );
  });

  it("uploads preview PNG blobs to GF.ai.upload before clean HD editing", async () => {
    const uploadMock = vi.fn(async () => ({ url: "/_a/up-preview.png" }));
    (globalThis as unknown as { window: { GF: unknown } }).window = {
      GF: { ai: { upload: uploadMock } },
    };
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), {
      status: 200,
      headers: { "content-type": "image/png" },
    })) as typeof fetch;

    try {
      const uploaded = await uploadImageSourceForAiEdit("/_a/ai-preview.png", "preview.png");
      expect(uploaded).toBe("/_a/up-preview.png");
      expect(uploadMock).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("preserves full credits on credits_only purchases and reads live product pricing", async () => {
    const store = new Map<string, string>();
    const spendMock = vi.fn(async () => ({ key: "k", amount: 100, credits: 50 }));
    (globalThis as unknown as {
      window: { localStorage: Storage; GF: unknown };
    }).window = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
        clear: () => store.clear(),
        key: () => null,
        length: 0,
      },
      GF: {
        me: async () => ({ logged_in: true, credits: { total: 150 } }),
        credits: {
          unlocked: async () => ({}),
          spend: spendMock,
        },
        pay: {
          products: async () => [
            { key: "starter-pass", name: "Starter Pack", price: 490, currency: "USD", credits: 150 },
            { key: "all-access-pass", name: "All-Access", price: 1490, currency: "USD", credits: 450 },
          ],
        },
      },
    };

    savePendingGfsPurchase({
      plan: "starter_rbxmx",
      purpose: "credits_only",
      createdAt: Date.now(),
    });
    const snap = await claimPendingGfsPurchase();
    expect(snap.credits).toBe(150);
    expect(spendMock).not.toHaveBeenCalled();

    const prices = await fetchLivePlanPricing();
    expect(prices.starter_rbxmx).toEqual({
      priceDisplay: "USD 4.90",
      priceCents: 490,
      credits: 150,
    });
    expect(prices.pro_all_access).toEqual({
      priceDisplay: "USD 14.90",
      priceCents: 1490,
      credits: 450,
    });
    clearPendingGfsPurchase();
  });
});
