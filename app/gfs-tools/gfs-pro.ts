import type { SceneNode } from "../editor/catalog";
import {
  createAllIconsPackZip,
  createKitProPackage,
  createStudioRbxmxZip,
} from "../editor/kit-package";
import { KITS } from "../editor/kits";
import { rbxmxFilename, sceneToRbxmx } from "../editor/rbxmx";
import { generateLuau } from "../editor/scene";
import { generateServerLuau } from "../editor/server-luau";
import type { ProPlanId } from "../lib/pro-access";
import { extractCreditsTotal, getGF } from "./gfs-global";

export const PRO_TOKEN_STORAGE_KEY = "rgm:pro-pass:v1";
export const GFS_PENDING_PURCHASE_KEY = "rgm:gfs-pending-purchase:v1";

export const STARTER_UNLOCK_COST = 100;
export const ALL_ACCESS_UNLOCK_COST = 300;
export const ALL_ACCESS_KEY = "pro:all-access";
export const EDITOR_RBXMX_FALLBACK_KEY = "pro:starter:editor-rbxmx";

export type ClientProStatus = {
  plan: ProPlanId;
  kitSlug?: string;
  token: string;
};

export type PurchasePurpose = "kit_unlock" | "credits_only";
export type CheckoutProvider = "stripe" | "waffo";

export type PendingGfsPurchase = {
  plan: ProPlanId;
  kitSlug?: string;
  purpose?: PurchasePurpose;
  createdAt: number;
};

export interface LivePlanPricing {
  priceDisplay: string;
  priceCents: number;
  credits: number;
  providers?: CheckoutProvider[];
}

export function resolveCheckoutProviders(
  providers?: CheckoutProvider[]
): { primary: CheckoutProvider; secondary: CheckoutProvider | null } {
  if (!providers || providers.length === 0) {
    return { primary: "stripe", secondary: "waffo" };
  }
  const hasStripe = Boolean(providers.includes("stripe"));
  const hasWaffo = Boolean(providers.includes("waffo"));
  if (hasStripe && hasWaffo) return { primary: "stripe", secondary: "waffo" };
  if (hasStripe) return { primary: "stripe", secondary: null };
  return { primary: "waffo", secondary: null };
}

export type GfsUnlockSnapshot = {
  loggedIn: boolean;
  isGuest: boolean;
  email: string | null;
  credits: number;
  hasAllAccess: boolean;
  unlockedKits: string[];
  hasEditorAccess: boolean;
};

export const PRODUCT_KEY_BY_PLAN: Record<ProPlanId, string> = {
  starter_rbxmx: "starter-pass",
  pro_all_access: "all-access-pass",
};

export function starterUnlockKey(kitSlug: string): string {
  const clean = kitSlug
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `pro:starter:${clean || KITS[0]!.slug}`;
}

export function saveClientProStatus(status: ClientProStatus): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PRO_TOKEN_STORAGE_KEY, JSON.stringify(status));
  } catch {
    // Ignore storage block in restricted browsing modes.
  }
}

export function loadClientProStatus(): ClientProStatus | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(PRO_TOKEN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== "object") return null;
    if (
      (parsed.plan !== "starter_rbxmx" && parsed.plan !== "pro_all_access") ||
      typeof parsed.token !== "string" ||
      parsed.token.length === 0
    ) {
      return null;
    }
    return {
      plan: parsed.plan,
      ...(typeof parsed.kitSlug === "string" ? { kitSlug: parsed.kitSlug } : {}),
      token: parsed.token,
    };
  } catch {
    return null;
  }
}

export function clearClientProStatus(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(PRO_TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage block.
  }
}

export function savePendingGfsPurchase(pending: PendingGfsPurchase): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(GFS_PENDING_PURCHASE_KEY, JSON.stringify(pending));
  } catch {
    // Ignore storage block.
  }
}

export function loadPendingGfsPurchase(): PendingGfsPurchase | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(GFS_PENDING_PURCHASE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingGfsPurchase> | null;
    if (!parsed || (parsed.plan !== "starter_rbxmx" && parsed.plan !== "pro_all_access")) {
      return null;
    }
    if (typeof parsed.createdAt === "number" && Date.now() - parsed.createdAt > 7 * 86400_000) {
      return null;
    }
    return {
      plan: parsed.plan,
      ...(typeof parsed.kitSlug === "string" ? { kitSlug: parsed.kitSlug } : {}),
      ...(parsed.purpose === "credits_only" || parsed.purpose === "kit_unlock"
        ? { purpose: parsed.purpose }
        : {}),
      createdAt: typeof parsed.createdAt === "number" ? parsed.createdAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function clearPendingGfsPurchase(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(GFS_PENDING_PURCHASE_KEY);
  } catch {
    // Ignore storage block.
  }
}

function triggerBytesDownload(filename: string, bytes: Uint8Array, mime: string): Blob {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return blob;
}

export async function claimPendingGfsPurchase(): Promise<GfsUnlockSnapshot> {
  const gf = getGF();
  const empty: GfsUnlockSnapshot = {
    loggedIn: false,
    isGuest: false,
    email: null,
    credits: 0,
    hasAllAccess: false,
    unlockedKits: [],
    hasEditorAccess: false,
  };
  if (!gf?.me || !gf.credits?.unlocked) return empty;

  const me = await gf.me().catch(() => null);
  let credits = extractCreditsTotal(me);
  let unlocked =
    me && (me.logged_in || me.member || credits > 0)
      ? await gf.credits.unlocked().catch(() => ({} as Record<string, { amount: number; at: number }>))
      : ({} as Record<string, { amount: number; at: number }>);

  const pending = loadPendingGfsPurchase();
  if (pending && pending.purpose === "credits_only") {
    if (credits > 0) {
      clearPendingGfsPurchase();
    }
  } else if (pending && gf.credits.spend) {
    if (pending.plan === "pro_all_access" && !unlocked[ALL_ACCESS_KEY] && credits >= ALL_ACCESS_UNLOCK_COST) {
      try {
        const spent = await gf.credits.spend(
          ALL_ACCESS_KEY,
          ALL_ACCESS_UNLOCK_COST,
          "Unlock All-Access Studio Pro (6 Kits + 48 Icons + Editor .rbxmx)"
        );
        if (typeof spent.credits === "number") credits = spent.credits;
        unlocked = { ...unlocked, [ALL_ACCESS_KEY]: { amount: ALL_ACCESS_UNLOCK_COST, at: Date.now() } };
        saveClientProStatus({ plan: "pro_all_access", token: "gfs-unlocked" });
        clearPendingGfsPurchase();
      } catch {
        // Leave pending intact if spend was denied or transient.
      }
    } else if (pending.plan === "starter_rbxmx") {
      const slug = pending.kitSlug || KITS[0]!.slug;
      const key = starterUnlockKey(slug);
      if (unlocked[ALL_ACCESS_KEY] || unlocked[key]) {
        saveClientProStatus({ plan: "starter_rbxmx", kitSlug: slug, token: "gfs-unlocked" });
        clearPendingGfsPurchase();
      } else if (credits >= STARTER_UNLOCK_COST) {
        try {
          const spent = await gf.credits.spend(
            key,
            STARTER_UNLOCK_COST,
            `Unlock Starter Pass (${slug} + Editor .rbxmx)`
          );
          if (typeof spent.credits === "number") credits = spent.credits;
          unlocked = { ...unlocked, [key]: { amount: STARTER_UNLOCK_COST, at: Date.now() } };
          saveClientProStatus({ plan: "starter_rbxmx", kitSlug: slug, token: "gfs-unlocked" });
          clearPendingGfsPurchase();
        } catch {
          // Leave pending intact if spend fails.
        }
      }
    }
  }

  const unlockedKeys = Object.keys(unlocked || {});
  const hasAllAccess = Boolean(unlocked[ALL_ACCESS_KEY]);
  const unlockedKits = hasAllAccess
    ? KITS.map((k) => k.slug)
    : unlockedKeys
        .filter((k) => k.startsWith("pro:starter:") && k !== EDITOR_RBXMX_FALLBACK_KEY)
        .map((k) => k.slice("pro:starter:".length));
  const hasEditorAccess =
    hasAllAccess || unlockedKeys.some((k) => k.startsWith("pro:starter:"));

  if (hasAllAccess) {
    saveClientProStatus({ plan: "pro_all_access", token: "gfs-unlocked" });
  } else if (hasEditorAccess) {
    saveClientProStatus({
      plan: "starter_rbxmx",
      ...(unlockedKits[0] ? { kitSlug: unlockedKits[0] } : {}),
      token: "gfs-unlocked",
    });
  }

  return {
    loggedIn: Boolean(me?.logged_in),
    isGuest: Boolean(me?.member?.guest),
    email: me?.member?.email ?? null,
    credits,
    hasAllAccess,
    unlockedKits,
    hasEditorAccess,
  };
}

export async function unlockKitOrAllAccessWithCredits(options: {
  plan: ProPlanId;
  kitSlug?: string;
}): Promise<{ ok: true; snapshot: GfsUnlockSnapshot } | { ok: false; code: string; message: string }> {
  const gf = getGF();
  if (!gf?.credits?.spend) {
    return {
      ok: false,
      code: "runtime_unavailable",
      message: "Checkout runtime is still loading. Please refresh and try again.",
    };
  }

  const slug = options.kitSlug || KITS[0]!.slug;
  const key = options.plan === "pro_all_access" ? ALL_ACCESS_KEY : starterUnlockKey(slug);
  const cost = options.plan === "pro_all_access" ? ALL_ACCESS_UNLOCK_COST : STARTER_UNLOCK_COST;
  const note =
    options.plan === "pro_all_access"
      ? "Unlock All-Access Studio Pro (6 Kits + 48 Icons + Editor .rbxmx)"
      : `Unlock Starter Pass (${slug} + Editor .rbxmx)`;

  try {
    await gf.credits.spend(key, cost, note);
    if (gf.refresh) await gf.refresh().catch(() => null);
    const snapshot = await claimPendingGfsPurchase();
    return { ok: true, snapshot };
  } catch (err) {
    const e = err as { code?: string; message?: string };
    return {
      ok: false,
      code: e?.code || "spend_failed",
      message: e?.message || "Not enough credits to unlock this Studio pass.",
    };
  }
}

export async function fetchLivePlanPricing(): Promise<Partial<Record<ProPlanId, LivePlanPricing>>> {
  const gf = getGF();
  if (!gf?.pay?.products) return {};
  try {
    const [liveProducts, catalogProducts] = await Promise.all([
      gf.pay.products().catch(() => []),
      gf.pay.products({ all: true }).catch(() => []),
    ]);
    const providersByKey = new Map<string, CheckoutProvider[]>();
    if (Array.isArray(liveProducts)) {
      for (const item of liveProducts) {
        if (!item || !Array.isArray(item.providers)) continue;
        const filtered = item.providers.filter(
          (p): p is CheckoutProvider => p === "stripe" || p === "waffo"
        );
        if (filtered.length > 0) {
          providersByKey.set(String(item.key || ""), filtered);
        }
      }
    }
    const products =
      Array.isArray(catalogProducts) && catalogProducts.length > 0
        ? catalogProducts
        : Array.isArray(liveProducts)
          ? liveProducts
          : [];
    const out: Partial<Record<ProPlanId, LivePlanPricing>> = {};
    for (const p of products) {
      if (!p || typeof p.price !== "number") continue;
      const key = String(p.key || "");
      const cents = Math.round(p.price);
      const display = `${String(p.currency || "USD").toUpperCase()} ${(cents / 100).toFixed(2)}`;
      const providers = providersByKey.get(key);
      if (key === PRODUCT_KEY_BY_PLAN.starter_rbxmx) {
        out.starter_rbxmx = {
          priceDisplay: display,
          priceCents: cents,
          credits: typeof p.credits === "number" ? p.credits : 150,
          ...(providers ? { providers } : {}),
        };
      } else if (key === PRODUCT_KEY_BY_PLAN.pro_all_access) {
        out.pro_all_access = {
          priceDisplay: display,
          priceCents: cents,
          credits: typeof p.credits === "number" ? p.credits : 450,
          ...(providers ? { providers } : {}),
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export async function startProCheckout(options: {
  plan: ProPlanId;
  kitSlug?: string;
  purpose?: PurchasePurpose;
  provider?: CheckoutProvider;
  returnPath: string;
  locale?: "en" | "zh";
}): Promise<{ ok: true; checkoutUrl: string } | { ok: false; message: string }> {
  const gf = getGF();
  if (!gf?.pay?.buy) {
    return {
      ok: false,
      message:
        options.locale === "zh"
          ? "收款组件尚未就绪，请刷新页面后重试。"
          : "Payment runtime is still loading. Please refresh and try again.",
    };
  }

  const productKey = PRODUCT_KEY_BY_PLAN[options.plan];
  const purpose: PurchasePurpose = options.purpose ?? "kit_unlock";
  savePendingGfsPurchase({
    plan: options.plan,
    ...(options.kitSlug ? { kitSlug: options.kitSlug } : {}),
    purpose,
    createdAt: Date.now(),
  });

  if (purpose === "kit_unlock") {
    // If the visitor already has enough credits (e.g., returned from payment or bought earlier),
    // spend immediately without sending them to Waffo a second time.
    const snap = await claimPendingGfsPurchase();
    const needed = options.plan === "pro_all_access" ? ALL_ACCESS_UNLOCK_COST : STARTER_UNLOCK_COST;
    const alreadyUnlocked =
      options.plan === "pro_all_access"
        ? snap.hasAllAccess
        : Boolean(
            snap.hasAllAccess ||
              (options.kitSlug
                ? snap.unlockedKits.includes(options.kitSlug)
                : snap.hasEditorAccess)
          );
    if (alreadyUnlocked) {
      return { ok: true, checkoutUrl: options.returnPath || "" };
    }
    if (snap.credits >= needed) {
      const unlocked = await unlockKitOrAllAccessWithCredits({
        plan: options.plan,
        kitSlug: options.kitSlug,
      });
      if (unlocked.ok) {
        return { ok: true, checkoutUrl: options.returnPath || "" };
      }
    }
  }

  try {
    if (options.provider) {
      await gf.pay.buy(productKey, options.provider);
    } else {
      await gf.pay.buy(productKey);
    }
    return { ok: true, checkoutUrl: "" };
  } catch (err) {
    const e = err as { code?: string; message?: string };
    const code = e?.code || "";
    if (code === "login_required") {
      try {
        await gf.login?.();
      } catch {
        // Ignore login redirect rejection.
      }
      return {
        ok: false,
        message:
          options.locale === "zh"
            ? "请先登录后再购买 Studio Pro 通行证。"
            : "Please sign in first to purchase Studio Pro.",
      };
    }
    const providerLabel =
      options.provider === "stripe"
        ? "Stripe"
        : options.provider === "waffo"
          ? "Waffo"
          : options.locale === "zh"
            ? "收银台"
            : "checkout";
    return {
      ok: false,
      message:
        e?.message ||
        (options.locale === "zh"
          ? `暂时无法打开 ${providerLabel} 结账页面，请稍后再试。`
          : `Could not start ${providerLabel} checkout. Please try again.`),
    };
  }
}

export async function requestEditorRbxmxExport(
  scene: SceneNode[],
  format: "rbxmx" | "zip" = "rbxmx"
): Promise<
  | { ok: true; filename: string; blob: Blob }
  | { ok: false; unauthorized: boolean; message: string }
> {
  if (!Array.isArray(scene) || scene.length === 0) {
    return {
      ok: false,
      unauthorized: false,
      message: "Add at least one GUI element before exporting .rbxmx.",
    };
  }

  let snap = await claimPendingGfsPurchase();
  if (!snap.hasEditorAccess) {
    if (snap.credits >= STARTER_UNLOCK_COST) {
      const unlocked = await unlockKitOrAllAccessWithCredits({
        plan: "starter_rbxmx",
        kitSlug: KITS[0]!.slug,
      });
      if (unlocked.ok) snap = unlocked.snapshot;
    }
  }

  if (!snap.hasEditorAccess) {
    return {
      ok: false,
      unauthorized: true,
      message: "Studio Pro Pass required to export native .rbxmx models.",
    };
  }

  if (format === "zip") {
    const bundle = createStudioRbxmxZip(
      scene,
      generateLuau(scene),
      generateServerLuau(scene)
    );
    const copy = new Uint8Array(bundle.bytes.byteLength);
    copy.set(bundle.bytes);
    return {
      ok: true,
      filename: bundle.filename,
      blob: new Blob([copy.buffer], { type: "application/zip" }),
    };
  }

  const xml = sceneToRbxmx(scene);
  return {
    ok: true,
    filename: rbxmxFilename(scene),
    blob: new Blob([xml], { type: "application/xml;charset=utf-8" }),
  };
}

export async function triggerKitBundleDownload(
  target: string
): Promise<{ ok: true } | { ok: false; unauthorized: boolean; message: string }> {
  let snap = await claimPendingGfsPurchase();

  if (target === "all-icons") {
    if (!snap.hasAllAccess && snap.credits >= ALL_ACCESS_UNLOCK_COST) {
      const unlocked = await unlockKitOrAllAccessWithCredits({ plan: "pro_all_access" });
      if (unlocked.ok) snap = unlocked.snapshot;
    }
    if (!snap.hasAllAccess) {
      return {
        ok: false,
        unauthorized: true,
        message: "All-Access Studio Pro is required for the 48-icon bundle.",
      };
    }
    const pack = createAllIconsPackZip();
    triggerBytesDownload(pack.filename, pack.bytes, "application/zip");
    return { ok: true };
  }

  const kit = KITS.find((item) => item.slug === target);
  if (!kit) {
    return {
      ok: false,
      unauthorized: false,
      message: `Unknown kit target: ${target}`,
    };
  }

  const hasKit = snap.hasAllAccess || snap.unlockedKits.includes(kit.slug);
  if (!hasKit && snap.credits >= STARTER_UNLOCK_COST) {
    const unlocked = await unlockKitOrAllAccessWithCredits({
      plan: "starter_rbxmx",
      kitSlug: kit.slug,
    });
    if (unlocked.ok) snap = unlocked.snapshot;
  }

  if (!(snap.hasAllAccess || snap.unlockedKits.includes(kit.slug))) {
    return {
      ok: false,
      unauthorized: true,
      message: `Studio Pro Pass required for ${kit.name}.`,
    };
  }

  const pkg = createKitProPackage(kit);
  triggerBytesDownload(pkg.filename, pkg.bytes, "application/zip");
  return { ok: true };
}
