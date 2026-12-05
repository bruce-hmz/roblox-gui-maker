import { afterEach, describe, expect, it, vi } from "vitest";
import { buildSceneFromGfsOutput, generateGuiScene } from "./gfs-ai";
import {
  claimPendingGfsPurchase,
  clearPendingGfsPurchase,
  loadClientProStatus,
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

  it("surfaces rate limit / credit exhaustion without masking with template fallback", async () => {
    vi.stubGlobal("window", {
      GF: {
        ai: {
          run: vi.fn().mockRejectedValue({ code: "not_enough_credits", message: "Out of credits" }),
        },
      },
    });
    const out = await generateGuiScene({ prompt: "fantasy rpg shop", locale: "en" });
    expect(out.ok).toBe(false);
    if (!out.ok) {
      expect(out.rateLimited).toBe(true);
    }
  });

  it("falls back to matching template when upstream AI fails transiently", async () => {
    vi.stubGlobal("window", {
      GF: {
        ai: {
          run: vi.fn().mockRejectedValue({ code: "upstream_error", message: "timeout" }),
        },
      },
    });
    const out = await generateGuiScene({ prompt: "daily login reward calendar", locale: "en" });
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(out.meta.fallbackUsed).toBe("template");
      expect(out.meta.screenType).toBe("daily-rewards");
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

  it("invokes GF.pay.buy with waffo when user lacks credits", async () => {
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

    const result = await startProCheckout({
      plan: "pro_all_access",
      returnPath: "/pricing",
      locale: "en",
    });
    expect(result.ok).toBe(true);
    expect(buy).toHaveBeenCalledWith("all-access-pass", "waffo");
  });
});
