"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Sparkles } from "lucide-react";
import { KITS } from "../editor/kits";
import type { Locale } from "../i18n";
import { PRICING_PLANS, type ProPlanId } from "../lib/pro-access";
import {
  fetchLivePlanPricing,
  resolveCheckoutProviders,
  startProCheckout,
  type CheckoutProvider,
  type LivePlanPricing,
} from "../lib/pro-client";
import { trackEvent } from "../lib/track";
import { getGF, extractCreditsTotal } from "../gfs-tools/gfs-global";

const CREDITS_ONLY_OPTION = "__credits__";

export function PricingCards({ locale = "en" }: { locale?: Locale }) {
  const zh = locale === "zh";
  const [starterChoice, setStarterChoice] = useState<string>(CREDITS_ONLY_OPTION);
  const [loadingAction, setLoadingAction] = useState<{
    plan: ProPlanId;
    provider: CheckoutProvider;
  } | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [livePricing, setLivePricing] = useState<
    Partial<Record<ProPlanId, LivePlanPricing>>
  >({});
  const [authState, setAuthState] = useState<{ loggedIn: boolean; credits: number }>({
    loggedIn: false,
    credits: 0,
  });

  const returnPath = zh ? "/zh/pricing" : "/pricing";

  useEffect(() => {
    let active = true;
    void fetchLivePlanPricing().then((prices) => {
      if (active) setLivePricing(prices);
    });
    const syncAuth = () => {
      const gf = getGF();
      if (!gf?.me) return;
      void gf.me().then((me) => {
        if (!active) return;
        setAuthState({
          loggedIn: Boolean(me?.logged_in),
          credits: extractCreditsTotal(me),
        });
      }).catch(() => {});
    };
    syncAuth();
    document.addEventListener("gf:me", syncAuth);
    return () => {
      active = false;
      document.removeEventListener("gf:me", syncAuth);
    };
  }, []);

  const starterDisplay =
    livePricing.starter_rbxmx?.priceDisplay ?? PRICING_PLANS.starter_rbxmx.priceDisplay;
  const starterCredits = livePricing.starter_rbxmx?.credits ?? 150;
  const starterProviders = resolveCheckoutProviders(livePricing.starter_rbxmx?.providers);
  const allAccessDisplay =
    livePricing.pro_all_access?.priceDisplay ?? PRICING_PLANS.pro_all_access.priceDisplay;
  const allAccessCredits = livePricing.pro_all_access?.credits ?? 450;
  const allAccessProviders = resolveCheckoutProviders(livePricing.pro_all_access?.providers);
  const hasStripe =
    starterProviders.primary === "stripe" || allAccessProviders.primary === "stripe";
  const hasWaffo =
    starterProviders.primary === "waffo" ||
    starterProviders.secondary === "waffo" ||
    allAccessProviders.primary === "waffo" ||
    allAccessProviders.secondary === "waffo";

  async function beginPlanCheckout(plan: ProPlanId, provider: CheckoutProvider) {
    if (loadingAction) return;
    setLoadingAction({ plan, provider });
    setCheckoutError(null);

    const isCreditsOnly = plan === "starter_rbxmx" && starterChoice === CREDITS_ONLY_OPTION;
    const kitSlug = plan === "starter_rbxmx" && !isCreditsOnly ? starterChoice : undefined;
    trackEvent("begin_checkout", { plan, provider, kitSlug, returnPath });

    try {
      const outcome = await startProCheckout({
        plan,
        ...(kitSlug ? { kitSlug } : {}),
        purpose: isCreditsOnly ? "credits_only" : "kit_unlock",
        provider,
        returnPath,
        locale,
      });
      if (!outcome.ok) {
        setCheckoutError(outcome.message);
        setLoadingAction(null);
        return;
      }
      if (outcome.checkoutUrl) {
        window.location.assign(outcome.checkoutUrl);
      }
    } catch (error) {
      setCheckoutError(
        error instanceof Error && error.message
          ? error.message
          : zh
            ? "无法连接结账服务，请稍后重试。"
            : "Could not reach checkout service. Please try again."
      );
      setLoadingAction(null);
    }
  }

  return (
    <div>
      {checkoutError && (
        <div
          role="alert"
          className="mb-6 rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger"
        >
          {checkoutError}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Free Tier */}
        <div className="flex flex-col rounded-2xl border border-line bg-panel p-6">
          <h2 className="text-lg font-bold text-ink">
            {zh ? "免费构建器" : "Free Builder"}
          </h2>
          <p className="mt-1 text-xs text-ink-mute">
            {zh ? "永久免费 · 无需注册登录" : "Free forever · No account required"}
          </p>
          <div className="mt-4 flex items-baseline gap-1.5">
            <span className="text-3xl font-extrabold text-ink">USD 0</span>
          </div>
          <ul className="mt-6 flex-1 space-y-2.5 text-sm text-ink-dim">
            <li className="flex items-start gap-2.5">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" />
              <span>
                {zh
                  ? "完整可视化拖拽编辑器与全部模板预览"
                  : "Full visual GUI builder & all template scenes"}
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" />
              <span>
                {zh
                  ? "无限复制/下载客户端 .lua 与服务端 .server.lua"
                  : "Unlimited Client .lua & Server .server.lua copy/download"}
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" />
              <span>
                {zh
                  ? "单张 512×512 Gamepass 徽章 PNG / SVG 免费导出"
                  : "Free single 512×512 Gamepass icon PNG & SVG exports"}
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" />
              <span>
                {zh
                  ? "每日免费 AI 生图（带 Made with 水印预览）+ AI 生成 GUI（Google 登录送 5 积分）"
                  : "Free daily AI art previews (watermarked) + AI GUI quota (+5 Google Sign-In bonus credits)"}
              </span>
            </li>
          </ul>
          <Link
            href="/editor"
            data-rgm-free-editor-cta="1"
            className="mt-6 inline-flex items-center justify-center rounded-xl border border-line bg-surface px-4 py-2.5 text-sm font-semibold text-ink transition hover:border-focus"
          >
            {zh ? "打开免费编辑器 →" : "Open Free Editor →"}
          </Link>
          <button
            type="button"
            data-rgm-injected="pricing-login"
            disabled={authState.loggedIn}
            onClick={() => {
              const gf = getGF();
              if (gf?.login) Promise.resolve(gf.login()).catch(() => {});
            }}
            className={
              authState.loggedIn
                ? "mt-2.5 inline-flex items-center justify-center rounded-xl border border-success/40 bg-success/10 px-4 py-2 text-xs font-semibold text-success"
                : "mt-2.5 inline-flex items-center justify-center rounded-xl border border-focus/50 bg-surface px-4 py-2 text-xs font-semibold text-focus transition hover:bg-primary/10"
            }
          >
            {authState.loggedIn
              ? zh
                ? `✓ 已登录 · 当前 ${authState.credits} 积分`
                : `✓ Signed in · ${authState.credits} credits synced`
              : zh
                ? "Google 一键登录领 5 免费积分"
                : "Sign in with Google (+5 Free Credits)"}
          </button>
        </div>

        {/* Starter Tier */}
        <div className="flex flex-col rounded-2xl border border-line bg-panel p-6">
          <h2 className="text-lg font-bold text-ink">
            {zh ? `破冰积分包 (${starterCredits} 积分)` : `Starter Pack (${starterCredits} Credits)`}
          </h2>
          <p className="mt-1 text-xs text-ink-mute">
            {zh ? "永久积分包 · 无月费订阅 · 支持免登录结账" : "Permanent credits · No subscription · Guest checkout"}
          </p>
          <div className="mt-4 flex items-baseline gap-1.5">
            <span className="text-3xl font-extrabold text-ink">
              {starterDisplay}
            </span>
            <span className="text-xs text-ink-mute">
              {zh ? "买断" : "once"}
            </span>
          </div>
          <ul className="mt-6 flex-1 space-y-2.5 text-sm text-ink-dim">
            <li className="flex items-start gap-2.5">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" />
              <span>
                {zh
                  ? `含 ${starterCredits} 永久积分（可导出 ${Math.floor(starterCredits / 10)} 张无水印 2K 高清图标/封面/UI 图，10 积分/张）`
                  : `${starterCredits} permanent credits (up to ${Math.floor(starterCredits / 10)} Clean 2K HD AI assets @ 10 cr each)`}
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" />
              <span>
                {zh
                  ? "解锁编辑器无限原生 .rbxmx 导出 + 一键 Live Sync（100 积分按需解锁或选含套件）"
                  : "Unlocks unlimited .rbxmx exports + 1-click Live Studio Sync (100 cr)"}
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" />
              <span>
                {zh
                  ? "可选：100 积分直兑 1 套 5 界面 UI Kit（另留 50 积分用 AI 出高清图）"
                  : "Optional: redeem 100 cr for 1 full 5-screen Pro UI Kit + keep 50 AI cr"}
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" />
              <span>
                {zh
                  ? "支持 AI 透明背景抠图（5 积分/次）与高清图标导出"
                  : "Includes AI transparent PNG cutout support (5 cr/run)"}
              </span>
            </li>
          </ul>
          <div className="mt-5">
            <label className="block text-xs font-medium text-ink-mute mb-1.5">
              {zh ? "选择积分用途：" : "How to allocate Starter credits:"}
            </label>
            <select
              value={starterChoice}
              onChange={(event) => setStarterChoice(event.target.value)}
              className="w-full rounded-lg border border-line bg-input px-3 py-2 text-xs text-ink"
            >
              <option value={CREDITS_ONLY_OPTION}>
                {zh
                  ? `保留全部 ${starterCredits} 积分（AI 无水印 2K / 按需 .rbxmx）`
                  : `Keep all ${starterCredits} credits (AI 2K HD Art & On-Demand .rbxmx)`}
              </option>
              {KITS.map((kit) => (
                <option key={kit.slug} value={kit.slug}>
                  {zh ? `直兑套件：${kit.name} + .rbxmx (余 50 积分)` : `Unlock Kit: ${kit.name} + .rbxmx (50 cr left)`}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={() => void beginPlanCheckout("starter_rbxmx", starterProviders.primary)}
            disabled={loadingAction !== null}
            className="mt-4 inline-flex items-center justify-center rounded-xl border border-focus bg-raised px-4 py-2.5 text-sm font-semibold text-ink transition hover:bg-raised-hi disabled:opacity-50"
          >
            {loadingAction?.plan === "starter_rbxmx" &&
            loadingAction.provider === starterProviders.primary
              ? zh
                ? `正在跳转 ${starterProviders.primary === "stripe" ? "Stripe" : "Waffo"}…`
                : `Redirecting to ${starterProviders.primary === "stripe" ? "Stripe" : "Waffo"}…`
              : zh
                ? `购买起步包 (${starterDisplay})`
                : `Buy Starter Pack (${starterDisplay})`}
          </button>
          {starterProviders.secondary && (
            <button
              type="button"
              onClick={() => void beginPlanCheckout("starter_rbxmx", starterProviders.secondary!)}
              disabled={loadingAction !== null}
              className="mt-2 inline-flex items-center justify-center rounded-xl border border-line bg-surface px-3 py-2 text-xs font-medium text-ink-dim transition hover:border-focus hover:text-ink disabled:opacity-50"
            >
              {loadingAction?.plan === "starter_rbxmx" &&
              loadingAction.provider === starterProviders.secondary
                ? zh
                  ? "正在跳转 Waffo…"
                  : "Redirecting to Waffo…"
                : zh
                  ? "或通过 Waffo 结账（支付宝 / 微信 / 本地支付）"
                  : "Or pay via Waffo (Alipay / WeChat / Local)"}
            </button>
          )}
        </div>

        {/* All-Access Tier */}
        <div className="relative flex flex-col rounded-2xl border-2 border-focus bg-panel p-6 shadow-xl shadow-black/40">
          <span className="absolute -top-3 right-5 inline-flex items-center gap-1 rounded-full bg-primary px-3 py-0.5 text-xs font-bold text-on-primary">
            <Sparkles className="h-3 w-3" />
            {zh ? "最划算" : "Most Popular"}
          </span>
          <h2 className="text-lg font-bold text-ink">
            {zh ? `All-Access Studio 全通包 (${allAccessCredits} 积分)` : `All-Access Studio Pro (${allAccessCredits} Credits)`}
          </h2>
          <p className="mt-1 text-xs text-ink-mute">
            {zh ? "一次性买断全站成品包 + 450 永久积分" : "One-time buyout · Everything included"}
          </p>
          <div className="mt-4 flex items-baseline gap-1.5">
            <span className="text-3xl font-extrabold text-ink">
              {allAccessDisplay}
            </span>
            <span className="text-xs text-ink-mute">
              {zh ? "买断" : "once"}
            </span>
          </div>
          <ul className="mt-6 flex-1 space-y-2.5 text-sm text-ink-dim">
            <li className="flex items-start gap-2.5">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" />
              <span>
                {zh
                  ? `含 ${allAccessCredits} 永久积分（全通包解锁消耗 300 后仍余 150 积分可出 15 张无水印 2K 图）`
                  : `${allAccessCredits} permanent credits (up to ${Math.floor(allAccessCredits / 10)} Clean 2K HD AI assets total)`}
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" />
              <span>
                {zh
                  ? "编辑器无限导出原生 .rbxmx + Studio ZIP + 一键 Live Studio Sync"
                  : "Unlimited native .rbxmx, Studio ZIP + 1-click Live Studio Sync"}
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" />
              <span>
                {zh
                  ? "解锁全部 6 套热门品类 UI Kit（共 30 个同色系界面）"
                  : "All 6 genre UI Kits (Simulator, RPG, Tycoon, RNG, Obby, TD — 30 screens)"}
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" />
              <span>
                {zh
                  ? "全部 48 枚 512×512 Gamepass 与商店徽章包 + 商店 .rbxmx"
                  : "All 48 512×512 Gamepass badges + Shop .rbxmx"}
              </span>
            </li>
          </ul>
          <button
            type="button"
            onClick={() => void beginPlanCheckout("pro_all_access", allAccessProviders.primary)}
            disabled={loadingAction !== null}
            className="mt-6 inline-flex items-center justify-center rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-on-primary transition hover:brightness-110 disabled:opacity-50"
          >
            {loadingAction?.plan === "pro_all_access" &&
            loadingAction.provider === allAccessProviders.primary
              ? zh
                ? `正在跳转 ${allAccessProviders.primary === "stripe" ? "Stripe" : "Waffo"}…`
                : `Redirecting to ${allAccessProviders.primary === "stripe" ? "Stripe" : "Waffo"}…`
              : zh
                ? `解锁全通包 (${allAccessDisplay})`
                : `Unlock All-Access (${allAccessDisplay})`}
          </button>
          {allAccessProviders.secondary && (
            <button
              type="button"
              onClick={() => void beginPlanCheckout("pro_all_access", allAccessProviders.secondary!)}
              disabled={loadingAction !== null}
              className="mt-2 inline-flex items-center justify-center rounded-xl border border-line bg-surface px-3 py-2 text-xs font-medium text-ink-dim transition hover:border-focus hover:text-ink disabled:opacity-50"
            >
              {loadingAction?.plan === "pro_all_access" &&
              loadingAction.provider === allAccessProviders.secondary
                ? zh
                  ? "正在跳转 Waffo…"
                  : "Redirecting to Waffo…"
                : zh
                  ? "或通过 Waffo 结账（支付宝 / 微信 / 本地支付）"
                  : "Or pay via Waffo (Alipay / WeChat / Local)"}
            </button>
          )}
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel px-4 py-3 text-xs text-ink-dim">
        <span>
          {hasStripe && hasWaffo
            ? zh
              ? "支持 Stripe（卡 / Link / Apple Pay）与 Waffo（支付宝 / 微信）一次性安全结账 · 无自动续费 · 付款后即时解锁 · 14 天退款保障"
              : "Secured one-time checkout via Stripe (Card / Link / Apple Pay) or Waffo (Alipay / WeChat) · No auto-renewal · Instant unlock · 14-day refund policy"
            : hasStripe
              ? zh
                ? "Stripe 一次性安全结账（卡 / Link / Apple Pay）· 无自动续费 · 付款后即时解锁下载 · 支持 14 天退款保障"
                : "Secured one-time checkout via Stripe (Card / Link / Apple Pay) · No auto-renewal · Instant unlock · 14-day refund policy"
              : zh
                ? "Waffo 一次性安全结账 · 无自动续费 · 付款后即时解锁下载 · 支持 14 天退款保障"
                : "Secured one-time checkout via Waffo · No auto-renewal · Instant unlock · 14-day refund policy"}
        </span>
        <span className="text-ink-mute">
          {zh
            ? "提示：结账前可选登录 Google，跨设备自动同步积分与 Pro 权限"
            : "Tip: Sign in with Google before checkout to sync credits across devices"}
        </span>
      </div>
    </div>
  );
}
