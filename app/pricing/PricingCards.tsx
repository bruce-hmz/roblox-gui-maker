"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Sparkles } from "lucide-react";
import { KITS } from "../editor/kits";
import type { Locale } from "../i18n";
import { PRICING_PLANS, type ProPlanId } from "../lib/pro-access";
import { startProCheckout } from "../lib/pro-client";
import { trackEvent } from "../lib/track";

export function PricingCards({ locale = "en" }: { locale?: Locale }) {
  const zh = locale === "zh";
  const isGfs = process.env.NEXT_PUBLIC_GFS_RUNTIME === "1";
  const starterPrice = isGfs ? "USD 4.90" : PRICING_PLANS.starter_rbxmx.priceDisplay;
  const allAccessPrice = isGfs ? "USD 14.90" : PRICING_PLANS.pro_all_access.priceDisplay;
  const [starterKitSlug, setStarterKitSlug] = useState<string>(KITS[0]!.slug);
  const [loadingPlan, setLoadingPlan] = useState<ProPlanId | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  const returnPath = zh ? "/zh/pricing" : "/pricing";

  async function beginPlanCheckout(plan: ProPlanId) {
    if (loadingPlan) return;
    setLoadingPlan(plan);
    setCheckoutError(null);

    const kitSlug = plan === "starter_rbxmx" ? starterKitSlug : undefined;
    trackEvent("begin_checkout", { plan, kitSlug, returnPath });

    try {
      const outcome = await startProCheckout({
        plan,
        ...(kitSlug ? { kitSlug } : {}),
        returnPath,
        locale,
      });
      if (!outcome.ok) {
        setCheckoutError(outcome.message);
        setLoadingPlan(null);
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
      setLoadingPlan(null);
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
                {isGfs
                  ? zh
                    ? "每天 1 次免登 AI 生成（Google 登录立刻再送 5 次）+ 离线 Studio 插件 JSON"
                    : "1 free AI run/day (+5 instant bonus on Google Sign-In) + Offline Studio Plugin JSON"
                  : zh
                    ? "免费 AI GUI 生成额度（每小时 3 次 / 每天 5 次）与离线 Studio 插件同步"
                    : "Free AI GUI quota (3/hr & 5/day) + Offline Studio Plugin JSON sync"}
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
          {isGfs && (
            <button
              type="button"
              data-rgm-injected="pricing-login"
              onClick={() => {
                const gf = (window as { GF?: { login?: () => void } }).GF;
                if (gf && typeof gf.login === "function") gf.login();
                else window.location.assign("/pricing");
              }}
              className="mt-2.5 inline-flex items-center justify-center rounded-xl border border-focus/50 bg-panel-raised px-4 py-2 text-xs font-semibold text-focus transition hover:bg-focus/15"
            >
              {zh ? "Google 一键登录领 5 次免费 AI" : "Sign in with Google (+5 Free AI Runs)"}
            </button>
          )}
        </div>

        {/* Starter Tier */}
        <div className="flex flex-col rounded-2xl border border-line bg-panel p-6">
          <h2 className="text-lg font-bold text-ink">
            {zh ? "Studio .rbxmx + 单套 Kit" : "Studio .rbxmx + Single Kit"}
          </h2>
          <p className="mt-1 text-xs text-ink-mute">
            {zh ? "一次性买断 · 无月费订阅" : "One-time payment · No subscription"}
          </p>
          <div className="mt-4 flex items-baseline gap-1.5">
            <span className="text-3xl font-extrabold text-ink">
              {starterPrice}
            </span>
            <span className="text-xs text-ink-mute">
              {zh ? "买断" : "once"}
            </span>
          </div>
          <ul className="mt-6 flex-1 space-y-2.5 text-sm text-ink-dim">
            <li className="flex items-start gap-2.5">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" />
              <span>
                {isGfs
                  ? zh
                    ? "含 150 永久积分（100 解锁通行证 + 50 次 AI 生成，叠加每天 1 次免费）"
                    : "150 credits (100 unlocks pass + 50 AI runs, + 1 free/day)"
                  : zh
                    ? "含 150 永久 AI 生成积分（叠加每天 5 次免费额度）"
                    : "150 permanent AI GUI credits included (+ 5 free/day)"}
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" />
              <span>
                {isGfs
                  ? zh
                    ? "编辑器无限导出 .rbxmx + 一键 Live Studio Sync 同步"
                    : "Unlimited .rbxmx exports + 1-click Live Studio Sync"
                  : zh
                    ? "编辑器无限导出原生 Roblox Studio .rbxmx 模型"
                    : "Unlimited native .rbxmx Studio model exports in /editor"}
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" />
              <span>
                {zh
                  ? "任选 1 套完整 5 界面同色系 UI Kit（含屏幕切换脚本）"
                  : "1 cohesive 5-screen Pro UI Kit ZIP with KitScreenSwitcher"}
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" />
              <span>
                {zh
                  ? "配套 6 枚 512×512 Gamepass 徽章图标"
                  : "6 matched 512×512 Gamepass badge icons"}
              </span>
            </li>
          </ul>
          <div className="mt-5">
            <label className="block text-xs font-medium text-ink-mute mb-1.5">
              {zh ? "选择要包含的 UI Kit：" : "Choose your included UI Kit:"}
            </label>
            <select
              value={starterKitSlug}
              onChange={(event) => setStarterKitSlug(event.target.value)}
              className="w-full rounded-lg border border-line bg-input px-3 py-2 text-xs text-ink"
            >
              {KITS.map((kit) => (
                <option key={kit.slug} value={kit.slug}>
                  {kit.name}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={() => void beginPlanCheckout("starter_rbxmx")}
            disabled={loadingPlan !== null}
            className="mt-4 inline-flex items-center justify-center rounded-xl border border-focus bg-raised px-4 py-2.5 text-sm font-semibold text-ink transition hover:bg-raised-hi disabled:opacity-50"
          >
            {loadingPlan === "starter_rbxmx"
              ? zh
                ? "正在跳转 Waffo…"
                : "Redirecting…"
              : zh
                ? `购买单套版 (${starterPrice})`
                : `Buy Starter Pass (${starterPrice})`}
          </button>
        </div>

        {/* All-Access Tier */}
        <div className="relative flex flex-col rounded-2xl border-2 border-focus bg-panel p-6 shadow-xl shadow-black/40">
          <span className="absolute -top-3 right-5 inline-flex items-center gap-1 rounded-full bg-primary px-3 py-0.5 text-xs font-bold text-on-primary">
            <Sparkles className="h-3 w-3" />
            {zh ? "最划算" : "Most Popular"}
          </span>
          <h2 className="text-lg font-bold text-ink">
            {zh ? "All-Access Studio 全通包" : "All-Access Studio Pro"}
          </h2>
          <p className="mt-1 text-xs text-ink-mute">
            {zh ? "一次性买断全站成品包" : "One-time buyout · Everything included"}
          </p>
          <div className="mt-4 flex items-baseline gap-1.5">
            <span className="text-3xl font-extrabold text-ink">
              {allAccessPrice}
            </span>
            <span className="text-xs text-ink-mute">
              {zh ? "买断" : "once"}
            </span>
          </div>
          <ul className="mt-6 flex-1 space-y-2.5 text-sm text-ink-dim">
            <li className="flex items-start gap-2.5">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" />
              <span>
                {isGfs
                  ? zh
                    ? "含 450 永久积分（300 解锁全套 + 150 次 AI 生成，叠加每天 1 次免费）"
                    : "450 credits (300 unlocks all + 150 AI runs, + 1 free/day)"
                  : zh
                    ? "含 450 永久 AI 生成积分（叠加每天 5 次免费额度）"
                    : "450 permanent AI GUI credits included (+ 5 free/day)"}
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" />
              <span>
                {isGfs
                  ? zh
                    ? "编辑器无限导出 .rbxmx / ZIP + 一键 Live Studio Sync 同步"
                    : "Unlimited .rbxmx, Studio ZIP + 1-click Live Studio Sync"
                  : zh
                    ? "编辑器无限导出原生 .rbxmx 实例树与 Studio ZIP"
                    : "Unlimited native .rbxmx model & Studio ZIP exports"}
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" />
              <span>
                {zh
                  ? "解锁全部 6 套热门品类 UI Kit（Simulator、RPG、Tycoon、RNG、Obby、塔防，共 30 个界面）"
                  : "All 6 genre UI Kits (Simulator, RPG, Tycoon, RNG Aura, Obby, Tower Defense — 30 screens total)"}
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" />
              <span>
                {zh
                  ? "全部 48 枚 512×512 Gamepass 与商店矢量图标包 + 商店 .rbxmx"
                  : "Complete 48-icon 512×512 Gamepass & Shop badge pack + Game Pass Shop .rbxmx"}
              </span>
            </li>
          </ul>
          <button
            type="button"
            onClick={() => void beginPlanCheckout("pro_all_access")}
            disabled={loadingPlan !== null}
            className="mt-6 inline-flex items-center justify-center rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-on-primary transition hover:brightness-110 disabled:opacity-50"
          >
            {loadingPlan === "pro_all_access"
              ? zh
                ? "正在跳转 Waffo…"
                : "Redirecting…"
              : zh
                ? `解锁全通包 (${allAccessPrice})`
                : `Unlock All-Access (${allAccessPrice})`}
          </button>
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel px-4 py-3 text-xs text-ink-dim">
        <span>
          {zh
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
