"use client";

import { useEffect, useState } from "react";
import { Check, ShieldCheck, Sparkles, X } from "lucide-react";
import { KITS } from "../editor/kits";
import type { Locale } from "../i18n";
import { PRICING_PLANS, type ProPlanId } from "../lib/pro-access";
import {
  fetchLivePlanPricing,
  resolveCheckoutProviders,
  startProCheckout,
  type CheckoutProvider,
  type LivePlanPricing,
  type PurchasePurpose,
} from "../lib/pro-client";
import { trackEvent } from "../lib/track";

export type ProUpgradeModalProps = {
  open: boolean;
  onClose: () => void;
  contextTitle?: string;
  kitSlug?: string;
  kitName?: string;
  defaultPlan?: ProPlanId;
  purpose?: PurchasePurpose;
  returnPath: string;
  locale?: Locale;
  onContinueFree?: () => void;
  onContinuePluginFree?: () => void;
};

export function ProUpgradeModal({
  open,
  onClose,
  contextTitle,
  kitSlug,
  kitName,
  defaultPlan = "pro_all_access",
  purpose = "kit_unlock",
  returnPath,
  locale = "en",
  onContinueFree,
  onContinuePluginFree,
}: ProUpgradeModalProps) {
  const zh = locale === "zh";
  const [selectedPlan, setSelectedPlan] = useState<ProPlanId>(defaultPlan);
  const [chosenKitSlug, setChosenKitSlug] = useState<string>(
    kitSlug ?? KITS[0]!.slug
  );
  const [submittingProvider, setSubmittingProvider] = useState<CheckoutProvider | null>(null);
  const submitting = submittingProvider !== null;
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [livePricing, setLivePricing] = useState<
    Partial<Record<ProPlanId, LivePlanPricing>>
  >({});

  useEffect(() => {
    setSelectedPlan(defaultPlan);
  }, [defaultPlan, open]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    void fetchLivePlanPricing().then((prices) => {
      if (active) setLivePricing(prices);
    });
    return () => {
      active = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    trackEvent("pro_modal_open", {
      defaultPlan,
      kitSlug,
      returnPath,
      locale,
    });
  }, [open, defaultPlan, kitSlug, returnPath, locale]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !submitting) {
        trackEvent("pro_modal_close", {
          selectedPlan,
          kitSlug:
            selectedPlan === "starter_rbxmx"
              ? (kitSlug ?? chosenKitSlug)
              : kitSlug,
          returnPath,
        });
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, submitting, selectedPlan, kitSlug, chosenKitSlug, returnPath, onClose]);

  if (!open) return null;

  const activeStarterKitSlug = purpose === "credits_only" ? undefined : (kitSlug ?? chosenKitSlug);
  const activeStarterKitName =
    kitName ??
    KITS.find((kit) => kit.slug === activeStarterKitSlug)?.name ??
    activeStarterKitSlug ??
    "Roblox UI Kit";
  const starterDisplay =
    livePricing.starter_rbxmx?.priceDisplay ?? PRICING_PLANS.starter_rbxmx.priceDisplay;
  const starterCredits = livePricing.starter_rbxmx?.credits ?? 150;
  const allAccessDisplay =
    livePricing.pro_all_access?.priceDisplay ?? PRICING_PLANS.pro_all_access.priceDisplay;
  const allAccessCredits = livePricing.pro_all_access?.credits ?? 450;
  const activeProviders = resolveCheckoutProviders(livePricing[selectedPlan]?.providers);
  const hasBothProviders =
    activeProviders.primary === "stripe" && activeProviders.secondary === "waffo";
  const isFocusedModalExp =
    typeof document !== "undefined" &&
    Boolean(document.querySelector('[data-gf-tool="gui-editor"][data-arg="exp_focused_modal"]'));

  function dismissModal() {
    const targetKit =
      selectedPlan === "starter_rbxmx" ? activeStarterKitSlug : kitSlug;
    trackEvent("pro_modal_close", {
      selectedPlan,
      kitSlug: targetKit,
      returnPath,
    });
    onClose();
  }

  function selectPlan(plan: ProPlanId) {
    if (plan !== selectedPlan) {
      trackEvent("pro_plan_select", { plan, returnPath });
    }
    setSelectedPlan(plan);
  }

  async function launchProCheckout(provider: CheckoutProvider) {
    if (submitting) return;
    setSubmittingProvider(provider);
    setCheckoutError(null);

    const targetKit =
      selectedPlan === "starter_rbxmx" ? activeStarterKitSlug : kitSlug;

    trackEvent("begin_checkout", {
      plan: selectedPlan,
      provider,
      kitSlug: targetKit,
      returnPath,
    });

    try {
      const outcome = await startProCheckout({
        plan: selectedPlan,
        ...(targetKit ? { kitSlug: targetKit } : {}),
        purpose,
        provider,
        returnPath,
        locale,
      });
      if (!outcome.ok) {
        trackEvent("pro_checkout_error", {
          plan: selectedPlan,
          provider,
          returnPath,
          reason: "api_error",
        });
        setCheckoutError(outcome.message);
        setSubmittingProvider(null);
        return;
      }
      if (outcome.checkoutUrl) {
        window.location.assign(outcome.checkoutUrl);
      }
    } catch (error) {
      trackEvent("pro_checkout_error", {
        plan: selectedPlan,
        provider,
        returnPath,
        reason: "network",
      });
      setCheckoutError(
        error instanceof Error && error.message
          ? error.message
          : zh
            ? "无法连接结账服务，请稍后重试。"
            : "Could not reach checkout service. Please try again."
      );
      setSubmittingProvider(null);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pro-upgrade-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      onClick={(event) => {
        if (event.target === event.currentTarget && !submitting) dismissModal();
      }}
    >
      <div className="relative w-full max-w-2xl rounded-2xl border border-line bg-panel p-6 shadow-2xl shadow-black/60 max-h-[92vh] overflow-y-auto">
        <button
          type="button"
          onClick={dismissModal}
          disabled={submitting}
          aria-label={zh ? "关闭弹窗" : "Close modal"}
          className="absolute right-4 top-4 grid h-8 w-8 place-items-center rounded-lg text-ink-mute transition hover:bg-raised hover:text-ink disabled:opacity-50"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="mb-5 pr-8">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/15 px-3 py-1 text-xs font-semibold text-focus">
            <Sparkles className="h-3.5 w-3.5" />
            {zh ? "一次性买断 · 无订阅 · 免装插件" : "One-Time Buyout · No Subscription · No Plugin"}
          </span>
          <h2
            id="pro-upgrade-modal-title"
            className="mt-2.5 text-2xl font-bold tracking-tight text-ink"
          >
            {contextTitle ??
              (zh
                ? "解锁去水印 2K 高清资产、原生 .rbxmx 与 Live Sync"
                : "Unlock Clean 2K HD Assets, Native .rbxmx & Live Sync")}
          </h2>
          <p className="mt-1.5 text-sm text-ink-dim">
            {zh
              ? "客户端/服务端 .lua 脚本与带水印预览图永久免费。升级永久积分包即可导出无水印 2K 游戏美术、原生 .rbxmx 实例树与全套 UI 套件。"
              : "Luau script exports and watermarked previews stay free. Buy permanent credits once (no subscription) to export watermark-free 2K HD artwork, native .rbxmx files, and complete Studio UI Kits."}
          </p>
        </div>

        <div className="mb-4 flex flex-col sm:flex-row items-center gap-3.5 rounded-xl border border-focus/30 bg-surface p-3">
          <video
            className="w-full sm:w-48 shrink-0 rounded-lg ring-1 ring-line aspect-video object-cover bg-page"
            poster="/_a/hero-demo-poster.b89f9e9a32.webp"
            width={1920}
            height={1080}
            autoPlay
            muted
            loop
            playsInline
            preload="metadata"
            aria-label={
              zh
                ? "15 秒预览：提示词生成 Neon HUD 并拖入 Roblox Studio 运行"
                : "15s preview: prompt to Neon HUD dragged straight into Roblox Studio"
            }
          >
            <source src="/_a/hero-demo.a16da539d9.webm" type="video/webm" />
            <source src="/_a/hero-demo.13b6fb0767.mp4" type="video/mp4" />
          </video>
          <div className="min-w-0 text-xs text-ink-dim space-y-1">
            <p className="font-semibold text-ink">
              {zh
                ? "拖进 StarterGui 直接跑，告别手工拼节点与 $12–$39/月订阅"
                : "Drop .rbxmx into StarterGui & press Play — no $12–$39/mo subscriptions."}
            </p>
            <p>
              {zh
                ? "付款后即时解锁下载，支持 14 天退款保障；登录 Google 可跨设备同步积分与权益。"
                : hasBothProviders
                  ? "Instant unlock right after Stripe or Waffo checkout, backed by our 14-day refund policy. Optional Google Sign-In syncs credits across devices."
                  : activeProviders.primary === "stripe"
                    ? "Instant unlock right after Stripe checkout, backed by our 14-day refund policy. Optional Google Sign-In syncs credits across devices."
                    : "Instant unlock right after Waffo checkout, backed by our 14-day refund policy. Optional Google Sign-In syncs credits across devices."}
            </p>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {/* Starter Pass */}
          <div
            onClick={() => selectPlan("starter_rbxmx")}
            role="radio"
            aria-checked={selectedPlan === "starter_rbxmx"}
            tabIndex={0}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                selectPlan("starter_rbxmx");
              }
            }}
            className={`cursor-pointer rounded-xl border p-4 transition ${
              selectedPlan === "starter_rbxmx"
                ? "border-focus bg-raised/60 ring-1 ring-focus"
                : "border-line bg-surface hover:border-ink-mute"
            }`}
          >
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-sm font-semibold text-ink">
                {zh ? `破冰积分包 · ${starterCredits} 积分` : `Starter Pack · ${starterCredits} Credits`}
              </span>
              <span className="text-lg font-bold text-ink">
                {starterDisplay}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-ink-mute">
              {zh ? "永久不过期 · 支持免登录结账" : "Permanent credits · Guest checkout ready"}
            </p>
            <ul className="mt-3 space-y-1.5 text-xs text-ink-dim">
              <li className="flex items-start gap-2">
                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />
                <span>
                  {zh
                    ? `含 ${starterCredits} 永久积分（约 ${Math.floor(starterCredits / 10)} 张无水印 2K 图标/封面/UI 图）`
                    : `${starterCredits} permanent credits (up to ${Math.floor(starterCredits / 10)} Clean 2K HD AI assets, 10 cr each)`}
                </span>
              </li>
              <li className="flex items-start gap-2">
                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />
                <span>
                  {zh
                    ? "支持用积分按需解锁编辑器 .rbxmx + 一键 Live Sync（100 积分）"
                    : "Unlocks unlimited .rbxmx exports & 1-click Live Studio Sync (100 cr)"}
                </span>
              </li>
              <li className="flex items-start gap-2">
                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />
                <span>
                  {purpose === "credits_only"
                    ? zh
                      ? "积分全部保留在余额，自由用于任意图标 / 封面 / UI 去水印高清导出"
                      : "Full balance stays in credits for clean Gamepass icons, Thumbnails & UI Art"
                    : zh
                      ? `含 1 套 5 界面完整包 (${activeStarterKitName})`
                      : `1 full 5-screen UI Kit ZIP (${activeStarterKitName})`}
                </span>
              </li>
              <li className="flex items-start gap-2">
                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />
                <span>
                  {zh
                    ? "无自动续费 · 免费通道叠加每日体验"
                    : "Zero subscription · Combines with free daily previews"}
                </span>
              </li>
            </ul>
            {purpose !== "credits_only" && !kitSlug && selectedPlan === "starter_rbxmx" && (
              <div
                className="mt-3 pt-3 border-t border-line"
                onClick={(event) => event.stopPropagation()}
              >
                <label className="block text-[11px] font-medium text-ink-mute mb-1">
                  {zh ? "选择包含的 UI Kit：" : "Included UI Kit:"}
                </label>
                <select
                  value={chosenKitSlug}
                  onChange={(event) => setChosenKitSlug(event.target.value)}
                  className="w-full rounded-md border border-line bg-input px-2.5 py-1.5 text-xs text-ink"
                >
                  {KITS.map((kit) => (
                    <option key={kit.slug} value={kit.slug}>
                      {kit.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* All-Access Pass */}
          <div
            onClick={() => selectPlan("pro_all_access")}
            role="radio"
            aria-checked={selectedPlan === "pro_all_access"}
            tabIndex={0}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                selectPlan("pro_all_access");
              }
            }}
            className={`relative cursor-pointer rounded-xl border p-4 transition ${
              selectedPlan === "pro_all_access"
                ? "border-focus bg-raised/60 ring-1 ring-focus"
                : "border-line bg-surface hover:border-ink-mute"
            }`}
          >
            <span className="absolute -top-2.5 right-3 rounded-full bg-primary px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-on-primary">
              {zh ? "最受欢迎" : "Best Value"}
            </span>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-sm font-semibold text-ink">
                {zh ? `All-Access 全通包 · ${allAccessCredits} 积分` : `All-Access Studio Pro · ${allAccessCredits} Credits`}
              </span>
              <span className="text-lg font-bold text-ink">
                {allAccessDisplay}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-ink-mute">
              {zh ? "一次性买断 · 大容量积分 + 全部成品套件" : "Pay once · big credit bank + all kits & icons"}
            </p>
            <ul className="mt-3 space-y-1.5 text-xs text-ink-dim">
              <li className="flex items-start gap-2">
                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />
                <span>
                  {zh
                    ? `含 ${allAccessCredits} 永久积分（全通包解锁后仍余 150+ 积分出高清图）`
                    : `${allAccessCredits} permanent credits (up to ${Math.floor(allAccessCredits / 10)} Clean 2K HD AI assets)`}
                </span>
              </li>
              <li className="flex items-start gap-2">
                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />
                <span>
                  {zh
                    ? "编辑器无限导出原生 .rbxmx + 一键 Live Studio Sync"
                    : "Unlimited .rbxmx, Studio ZIP + 1-click Live Studio Sync"}
                </span>
              </li>
              <li className="flex items-start gap-2">
                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />
                <span>
                  {zh
                    ? "全部 6 大热门品类 Kit（共 30 个同色系界面 + 屏幕切换器）"
                    : "All 6 genre UI Kits (30 themed screens + KitScreenSwitcher)"}
                </span>
              </li>
              <li className="flex items-start gap-2">
                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />
                <span>
                  {zh
                    ? "全部 48 枚 512×512 Gamepass 与商店图标包"
                    : "All 48 512×512 Gamepass & Shop badge icons + Shop .rbxmx"}
                </span>
              </li>
            </ul>
          </div>
        </div>

        {checkoutError && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-danger/40 bg-danger/10 px-3.5 py-2.5 text-xs text-danger"
          >
            {checkoutError}
          </div>
        )}

        <div className="mt-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-4 border-t border-line">
          <div className="flex items-center gap-2 text-xs text-ink-mute">
            <ShieldCheck className="h-4 w-4 shrink-0 text-success" />
            <span>
              {hasBothProviders
                ? zh
                  ? "Stripe / Waffo 安全结账 · 付款后即时到账积分与解锁 · 14 天退款保障"
                  : isFocusedModalExp
                    ? "No account needed · Stripe or Waffo Guest Checkout · 14-day refund"
                    : "Secured by Stripe & Waffo · Instant credits & .rbxmx unlock · 14-day refund"
                : activeProviders.primary === "stripe"
                  ? zh
                    ? "Stripe 安全结账 · 付款后即时到账积分与解锁 · 14 天退款保障"
                    : isFocusedModalExp
                      ? "No account needed · Instant Stripe Guest Checkout · 14-day refund"
                      : "Secured by Stripe · Instant credits & .rbxmx unlock · 14-day refund"
                  : zh
                    ? "Waffo 安全结账 · 付款后即时到账积分与解锁 · 14 天退款保障"
                    : isFocusedModalExp
                      ? "No account needed · Instant Waffo Guest Checkout · 14-day refund"
                      : "Secured by Waffo · Instant credits & .rbxmx unlock · 14-day refund"}
            </span>
          </div>
          <div className="flex flex-col items-stretch sm:items-end gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void launchProCheckout(activeProviders.primary)}
              disabled={submitting}
              className="inline-flex items-center justify-center rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-on-primary transition hover:brightness-110 disabled:opacity-50"
            >
              {submittingProvider === activeProviders.primary
                ? zh
                  ? `正在跳转 ${activeProviders.primary === "stripe" ? "Stripe" : "Waffo"}…`
                  : `Redirecting to ${activeProviders.primary === "stripe" ? "Stripe" : "Waffo"}…`
                : selectedPlan === "pro_all_access"
                  ? zh
                    ? `以 ${allAccessDisplay} 购买 All-Access`
                    : `Unlock All-Access (${allAccessDisplay})`
                  : zh
                    ? `以 ${starterDisplay} 购买起步包`
                    : `Buy Starter Pack (${starterDisplay})`}
            </button>
            {activeProviders.secondary && (
              <button
                type="button"
                onClick={() => void launchProCheckout(activeProviders.secondary!)}
                disabled={submitting}
                className="inline-flex items-center justify-center rounded-md border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink-dim transition hover:border-focus hover:text-ink disabled:opacity-50"
              >
                {submittingProvider === activeProviders.secondary
                  ? zh
                    ? "正在跳转 Waffo…"
                    : "Redirecting to Waffo…"
                  : zh
                    ? "或用 Waffo 结账（支付宝 / 微信）"
                    : "Or pay via Waffo (Alipay / WeChat)"}
              </button>
            )}
          </div>
        </div>

        {(onContinueFree || onContinuePluginFree) &&
          (isFocusedModalExp ? (
            <div className="mt-3 text-center text-[11px] text-ink-mute">
              {zh ? "暂不升级？可继续免费：" : "Or stay on free export: "}
              {onContinueFree && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    dismissModal();
                    onContinueFree();
                  }}
                  className="underline hover:text-ink disabled:opacity-50"
                >
                  {zh ? "复制免费 Luau 脚本" : "Copy Luau script"}
                </button>
              )}
              {onContinueFree && onContinuePluginFree && " · "}
              {onContinuePluginFree && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    dismissModal();
                    onContinuePluginFree();
                  }}
                  className="underline hover:text-ink disabled:opacity-50"
                >
                  {zh ? "复制免费插件 JSON" : "Copy Plugin JSON"}
                </button>
              )}
            </div>
          ) : (
            <div className="mt-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-xl border border-line bg-surface px-4 py-3 text-xs">
              <span className="text-ink-dim">
                {zh
                  ? "暂不升级？可继续免费导出 Client Luau 或使用离线 Studio 插件："
                  : "Prefer to export free? Copy the Client Luau script or use the Offline Studio Plugin:"}
              </span>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {onContinueFree && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      dismissModal();
                      onContinueFree();
                    }}
                    className="rounded-md border border-focus/50 bg-panel px-3 py-1.5 font-semibold text-ink transition hover:border-focus hover:bg-raised disabled:opacity-50"
                  >
                    {zh
                      ? "继续使用免费 Luau 脚本（复制）"
                      : "Continue with free Luau script (Copy)"}
                  </button>
                )}
                {onContinuePluginFree && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      dismissModal();
                      onContinuePluginFree();
                    }}
                    className="rounded-md border border-line bg-panel px-2.5 py-1.5 font-medium text-ink-dim transition hover:border-focus hover:text-ink disabled:opacity-50"
                  >
                    {zh ? "复制免费插件 JSON" : "Copy Plugin JSON (Free)"}
                  </button>
                )}
              </div>
            </div>
          ))}
      </div>
    </div>
  );
}
