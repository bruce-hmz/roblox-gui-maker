"use client";

import { useEffect, useState } from "react";
import { Check, ShieldCheck, Sparkles, X } from "lucide-react";
import { KITS } from "../editor/kits";
import type { Locale } from "../i18n";
import { PRICING_PLANS, type ProPlanId } from "../lib/pro-access";
import { startProCheckout } from "../lib/pro-client";
import { trackEvent } from "../lib/track";

export type ProUpgradeModalProps = {
  open: boolean;
  onClose: () => void;
  contextTitle?: string;
  kitSlug?: string;
  kitName?: string;
  defaultPlan?: ProPlanId;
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
  const [submitting, setSubmitting] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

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

  const activeStarterKitSlug = kitSlug ?? chosenKitSlug;
  const activeStarterKitName =
    kitName ??
    KITS.find((kit) => kit.slug === activeStarterKitSlug)?.name ??
    activeStarterKitSlug;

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

  async function launchProCheckout() {
    if (submitting) return;
    setSubmitting(true);
    setCheckoutError(null);

    const targetKit =
      selectedPlan === "starter_rbxmx" ? activeStarterKitSlug : kitSlug;

    trackEvent("begin_checkout", {
      plan: selectedPlan,
      kitSlug: targetKit,
      returnPath,
    });

    try {
      const outcome = await startProCheckout({
        plan: selectedPlan,
        ...(targetKit ? { kitSlug: targetKit } : {}),
        returnPath,
        locale,
      });
      if (!outcome.ok) {
        trackEvent("pro_checkout_error", {
          plan: selectedPlan,
          returnPath,
          reason: "api_error",
        });
        setCheckoutError(outcome.message);
        setSubmitting(false);
        return;
      }
      if (outcome.checkoutUrl) {
        window.location.assign(outcome.checkoutUrl);
      }
    } catch (error) {
      trackEvent("pro_checkout_error", {
        plan: selectedPlan,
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
      setSubmitting(false);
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
                ? "解锁原生 Roblox Studio .rbxmx 与完整套装导出"
                : "Unlock Native Studio .rbxmx & Pro UI Kits")}
          </h2>
          <p className="mt-1.5 text-sm text-ink-dim">
            {zh
              ? "客户端与服务端 .lua 代码复制下载、单张 512×512 Gamepass 徽章 PNG 永久免费。升级 Pro 即可直接拖入 Roblox Studio 生成完整实例树与整套图标。"
              : "Client & Server .lua exports and single 512×512 Gamepass PNGs stay 100% free forever. Upgrade once to drag native .rbxmx hierarchies and complete icon packs straight into Roblox Studio."}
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
                {zh ? "Studio .rbxmx + 单套 Kit" : "Studio .rbxmx + 1 UI Kit"}
              </span>
              <span className="text-lg font-bold text-ink">
                {PRICING_PLANS.starter_rbxmx.priceDisplay}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-ink-mute">
              {zh ? "一次性付款 · 永久解锁当前浏览器令牌" : "Pay once · no recurring charges"}
            </p>
            <ul className="mt-3 space-y-1.5 text-xs text-ink-dim">
              <li className="flex items-start gap-2">
                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />
                <span>
                  {zh
                    ? "含 150 永久 AI 生成积分（叠加每天 5 次免费额度）"
                    : "150 permanent AI GUI credits included (+ 5 free/day)"}
                </span>
              </li>
              <li className="flex items-start gap-2">
                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />
                <span>
                  {zh
                    ? "编辑器无限导出原生 .rbxmx 模型文件"
                    : "Unlimited native .rbxmx exports in /editor"}
                </span>
              </li>
              <li className="flex items-start gap-2">
                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />
                <span>
                  {zh
                    ? `含 1 套 5 界面完整包 (${activeStarterKitName})`
                    : `1 full 5-screen UI Kit ZIP (${activeStarterKitName})`}
                </span>
              </li>
              <li className="flex items-start gap-2">
                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />
                <span>
                  {zh
                    ? "配套 6 枚 512×512 Gamepass 矢量图标"
                    : "6 matched 512×512 Gamepass badge icons"}
                </span>
              </li>
            </ul>
            {!kitSlug && selectedPlan === "starter_rbxmx" && (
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
                {zh ? "All-Access 全通包" : "All-Access Studio Pro"}
              </span>
              <span className="text-lg font-bold text-ink">
                {PRICING_PLANS.pro_all_access.priceDisplay}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-ink-mute">
              {zh ? "一次性买断全站成品资产" : "Pay once · unlock every kit & icon"}
            </p>
            <ul className="mt-3 space-y-1.5 text-xs text-ink-dim">
              <li className="flex items-start gap-2">
                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />
                <span>
                  {zh
                    ? "含 450 永久 AI 生成积分（叠加每天 5 次免费额度）"
                    : "450 permanent AI GUI credits included (+ 5 free/day)"}
                </span>
              </li>
              <li className="flex items-start gap-2">
                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />
                <span>
                  {zh
                    ? "编辑器无限导出原生 .rbxmx 模型 + Studio ZIP"
                    : "Unlimited native .rbxmx model & Studio ZIP exports"}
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
              {zh
                ? "Waffo 安全结账 · 付款后即时解锁 .rbxmx 与 ZIP · 14 天退款保障"
                : "Secured by Waffo · Instant .rbxmx & ZIP unlock · 14-day refund"}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void launchProCheckout()}
            disabled={submitting}
            className="inline-flex items-center justify-center rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-on-primary transition hover:brightness-110 disabled:opacity-50"
          >
            {submitting
              ? zh
                ? "正在跳转 Waffo…"
                : "Redirecting to Waffo…"
              : selectedPlan === "pro_all_access"
                ? zh
                  ? `以 ${PRICING_PLANS.pro_all_access.priceDisplay} 解锁全部`
                  : `Unlock All-Access (${PRICING_PLANS.pro_all_access.priceDisplay})`
                : zh
                  ? `以 ${PRICING_PLANS.starter_rbxmx.priceDisplay} 解锁`
                  : `Unlock Starter (${PRICING_PLANS.starter_rbxmx.priceDisplay})`}
          </button>
        </div>

        {(onContinueFree || onContinuePluginFree) && (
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
        )}
      </div>
    </div>
  );
}
