import { afterEach, describe, expect, it, vi } from "vitest";
import { buildSceneFromGfsOutput, generateGuiScene } from "./gfs-ai";
import {
  claimPendingGfsPurchase,
  clearPendingGfsPurchase,
  fetchLivePlanPricing,
  loadClientProStatus,
  resolveCheckoutProviders,
  savePendingGfsPurchase,
  startProCheckout,
  starterUnlockKey,
} from "./gfs-pro";
import {
  assetIdNumber,
  normalizeRobloxAssetId,
  parseThumbnailResponse,
  thumbnailRequestUrl,
} from "./gfs-thumbnail";

describe("gfs-thumbnail", () => {
  it("normalizes asset IDs and targets thumbnails.roproxy.com", () => {
    expect(normalizeRobloxAssetId(" 1818 ")).toBe("rbxassetid://1818");
    expect(assetIdNumber("rbxassetid://123456")).toBe("123456");
    expect(thumbnailRequestUrl("1818")).toBe(
      "https://thumbnails.roproxy.com/v1/assets?assetIds=1818&returnPolicy=PlaceHolder&size=420x420&format=Png&isCircular=false"
    );
  });

  it("only accepts Completed tr.rbxcdn.com thumbnail URLs", () => {
    expect(
      parseThumbnailResponse({
        data: [{ state: "Completed", imageUrl: "https://tr.rbxcdn.com/abc.png" }],
      })
    ).toBe("https://tr.rbxcdn.com/abc.png");
    expect(
      parseThumbnailResponse({
        data: [{ state: "Pending", imageUrl: "https://tr.rbxcdn.com/abc.png" }],
      })
    ).toBeNull();
    expect(
      parseThumbnailResponse({
        data: [{ state: "Completed", imageUrl: "https://evil.example.com/x.png" }],
      })
    ).toBeNull();
  });
});

describe("gfs-ai", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("parses JSON inside GF.ai.run outputs into a valid SceneNode[]", () => {
    const built = buildSceneFromGfsOutput({
      status: "done",
      outputs: [
        {
          type: "text",
          text: '```json\n{"screenType":"shop","mood":"neon","blocks":[{"type":"game-pass-grid","passes":[{"name":"VIP PASS","price":"399 R$"}]}]}\n```',
        },
      ],
    });
    expect(built).not.toBeNull();
    expect(built!.meta.screenType).toBe("shop");
    expect(built!.meta.fallbackUsed).toBe(false);
    expect(Array.isArray(built!.scene)).toBe(true);
    expect((built!.scene as unknown[]).length).toBeGreaterThan(0);
  });

  it("surfaces rate limit / credit exhaustion (including free_quota_used) without masking with template fallback", async () => {
    for (const code of ["not_enough_credits", "free_quota_used", "free_network_used"]) {
      vi.stubGlobal("window", {
        GF: {
          ai: {
            run: vi.fn().mockRejectedValue({ code, message: `limit: ${code}` }),
          },
        },
      });
      const out = await generateGuiScene({ prompt: "fantasy rpg shop", locale: "en" });
      expect(out.ok).toBe(false);
      if (!out.ok) {
        expect(out.rateLimited).toBe(true);
        expect(out.error).toContain(code);
      }
    }
  });

  it("caps long prompts at 2000 chars and parses direct Kie.ai / Responses / Claude JSON shapes", async () => {
    const run = vi.fn().mockResolvedValue({
      status: "succeeded",
      outputs: [],
      data: {
        screenType: "inventory",
        genre: "rpg",
        mood: "neon",
        title: "CYBER VAULT",
        blocks: [{ type: "item-grid", count: 16 }, { type: "item-details" }],
      },
    });
    vi.stubGlobal("window", { GF: { ai: { run } } });
    const hugePrompt = "a".repeat(2600);
    const out = await generateGuiScene({ prompt: hugePrompt, locale: "en" });
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(out.meta.fallbackUsed).toBe(false);
      expect(out.meta.screenType).toBe("inventory");
    }
    const sentInput = run.mock.calls[0]?.[1] as { request?: string };
    expect(sentInput.request?.length).toBe(2000);

    const claudeBuilt = buildSceneFromGfsOutput({
      status: "succeeded",
      data: {
        content: [
          {
            type: "text",
            text: '{"screenType":"hud","blocks":[{"type":"stat-bar","stat":"health"}]}',
          },
        ],
      },
    });
    expect(claudeBuilt?.meta.fallbackUsed).toBe(false);
    expect(claudeBuilt?.meta.screenType).toBe("hud");

    const falAnyLlmBuilt = buildSceneFromGfsOutput({
      status: "succeeded",
      outputs: [],
      data: {
        output:
          '{\n"screenType": "inventory",\n"genre": "rpg",\n"mood": "fantasy",\n"title": "Adventurer\'s Pack",\n"primaryColor": "#4a3728",\n"accentColor": "#d4af37",\n"blocks": [{"type": "item-grid", "count": 20}, {"type": "item-details"}]\n}',
        reasoning: null,
        partial: false,
        error: null,
      },
    });
    expect(falAnyLlmBuilt?.meta.fallbackUsed).toBe(false);
    expect(falAnyLlmBuilt?.meta.screenType).toBe("inventory");
  });

  it("surfaces upstream errors and poll timeouts clearly so Editor preserves current GUI, reports ai_generate_failure, and enables 1-click Retry", async () => {
    vi.stubGlobal("window", {
      GF: {
        ai: {
          run: vi.fn().mockRejectedValue({
            code: "upstream_error",
            message: "The AI service is busy. This try was not counted; please try again.",
          }),
        },
      },
    });
    const out = await generateGuiScene({ prompt: "daily login reward calendar", locale: "en" });
    expect(out.ok).toBe(false);
    if (!out.ok) {
      expect(out.rateLimited).toBe(false);
      expect(out.reason).toBe("upstream_error");
      expect(out.error).toContain("not counted");
    }

    vi.stubGlobal("window", {
      GF: {
        ai: {
          run: vi.fn().mockImplementation(() => new Promise(() => {})),
        },
      },
    });
    const timedOut = await generateGuiScene({
      prompt: "anime combat hud",
      locale: "en",
      timeoutMs: 25,
    });
    expect(timedOut.ok).toBe(false);
    if (!timedOut.ok) {
      expect(timedOut.rateLimited).toBe(false);
      expect(timedOut.reason).toBe("upstream_timeout");
      expect(timedOut.error).toContain("Retry");
    }

    // Preview sandbox (not_in_preview) still falls back to matching starter template
    vi.stubGlobal("window", {
      GF: {
        ai: {
          run: vi.fn().mockRejectedValue({ code: "not_in_preview", message: "not_in_preview" }),
        },
      },
    });
    const previewOut = await generateGuiScene({ prompt: "daily login reward calendar", locale: "en" });
    expect(previewOut.ok).toBe(true);
    if (previewOut.ok) {
      expect(previewOut.meta.fallbackUsed).toBe("template");
      expect(previewOut.meta.screenType).toBe("daily-rewards");
    }
  });
});

describe("gfs-pro", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("claims pending starter pass purchase once credits are deposited and persists local status", async () => {
    const store = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      },
      GF: {
        me: vi.fn().mockResolvedValue({ logged_in: true, member: { guest: true }, credits: 150 }),
        credits: {
          unlocked: vi.fn().mockResolvedValue({}),
          spend: vi.fn().mockResolvedValue({
            key: starterUnlockKey("rpg-kit"),
            amount: 100,
            credits: 50,
          }),
        },
      },
    });

    clearPendingGfsPurchase();
    savePendingGfsPurchase({
      plan: "starter_rbxmx",
      kitSlug: "rpg-kit",
      createdAt: Date.now(),
    });

    const snap = await claimPendingGfsPurchase();
    expect(snap.credits).toBe(50);
    expect(snap.unlockedKits).toContain("rpg-kit");
    expect(snap.hasEditorAccess).toBe(true);
    expect(loadClientProStatus()?.plan).toBe("starter_rbxmx");
  });

  it("skips GF.credits.unlocked for anonymous visitors to avoid HTTP 401 console errors", async () => {
    const unlocked = vi.fn().mockResolvedValue({});
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => null,
        setItem: () => {},
        removeItem: () => {},
      },
      GF: {
        me: vi.fn().mockResolvedValue({ logged_in: false, credits: 0 }),
        credits: { unlocked, spend: vi.fn() },
      },
    });
    const snap = await claimPendingGfsPurchase();
    expect(snap.loggedIn).toBe(false);
    expect(unlocked).not.toHaveBeenCalled();
  });

  it("merges live checkout providers from GF.pay.products() and prioritizes Stripe with Waffo fallback", async () => {
    const products = vi.fn().mockImplementation((opts?: { all?: boolean }) => {
      if (opts?.all) {
        return Promise.resolve([
          { key: "starter-pass", name: "Starter", price: 490, currency: "usd", credits: 150 },
          { key: "all-access-pass", name: "All-Access", price: 1490, currency: "usd", credits: 450 },
        ]);
      }
      return Promise.resolve([
        {
          key: "starter-pass",
          name: "Starter",
          price: 490,
          currency: "usd",
          credits: 150,
          providers: ["waffo", "stripe"],
        },
        {
          key: "all-access-pass",
          name: "All-Access",
          price: 1490,
          currency: "usd",
          credits: 450,
          providers: ["waffo"],
        },
      ]);
    });
    vi.stubGlobal("window", { GF: { pay: { products } } });

    const live = await fetchLivePlanPricing();
    expect(live.starter_rbxmx?.providers).toEqual(["waffo", "stripe"]);
    expect(resolveCheckoutProviders(live.starter_rbxmx?.providers)).toEqual({
      primary: "stripe",
      secondary: "waffo",
    });
    expect(resolveCheckoutProviders(live.pro_all_access?.providers)).toEqual({
      primary: "waffo",
      secondary: null,
    });
    expect(resolveCheckoutProviders(["stripe"])).toEqual({
      primary: "stripe",
      secondary: null,
    });
    expect(resolveCheckoutProviders(undefined)).toEqual({
      primary: "stripe",
      secondary: "waffo",
    });
  });

  it("forwards explicit provider (stripe / waffo) to GF.pay.buy when user lacks credits", async () => {
    const store = new Map<string, string>();
    const buy = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      },
      GF: {
        me: vi.fn().mockResolvedValue({ logged_in: false, credits: 0 }),
        credits: {
          unlocked: vi.fn().mockResolvedValue({}),
          spend: vi.fn(),
        },
        pay: { buy },
      },
    });

    const stripeRes = await startProCheckout({
      plan: "pro_all_access",
      provider: "stripe",
      returnPath: "/pricing",
      locale: "en",
    });
    expect(stripeRes.ok).toBe(true);
    expect(buy).toHaveBeenCalledWith("all-access-pass", "stripe");

    const waffoRes = await startProCheckout({
      plan: "starter_rbxmx",
      provider: "waffo",
      returnPath: "/pricing",
      locale: "en",
    });
    expect(waffoRes.ok).toBe(true);
    expect(buy).toHaveBeenCalledWith("starter-pass", "waffo");

    const defaultRes = await startProCheckout({
      plan: "pro_all_access",
      returnPath: "/pricing",
      locale: "en",
    });
    expect(defaultRes.ok).toBe(true);
    expect(buy).toHaveBeenCalledWith("all-access-pass");
  });
});
