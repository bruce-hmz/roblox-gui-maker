"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Download, Layers, LogIn, Sparkles } from "lucide-react";
import { KitProDownloadCard, type KitBadgePreview } from "../components/KitProDownloadCard";
import { kitGamepassIcons, renderGamepassIconSvg } from "../editor/gamepass-icons";
import { KITS } from "../editor/kits";
import type { Locale } from "../i18n";
import { PricingCards } from "../pricing/PricingCards";
import { getGF } from "./gfs-global";
import {
  claimPendingGfsPurchase,
  triggerKitBundleDownload,
  type GfsUnlockSnapshot,
} from "./gfs-pro";

type GfsProHubProps = {
  mode: "pricing" | "kit";
  kitSlug?: string;
  locale?: Locale;
};

const EMPTY_SNAPSHOT: GfsUnlockSnapshot = {
  loggedIn: false,
  isGuest: false,
  email: null,
  credits: 0,
  hasAllAccess: false,
  unlockedKits: [],
  hasEditorAccess: false,
};

export function GfsProHub({ mode, kitSlug, locale = "en" }: GfsProHubProps) {
  const zh = locale === "zh";
  const [snapshot, setSnapshot] = useState<GfsUnlockSnapshot>(EMPTY_SNAPSHOT);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [downloadMsg, setDownloadMsg] = useState<string | null>(null);
  const [restoreEmail, setRestoreEmail] = useState("");
  const [restoreNotice, setRestoreNotice] = useState<string | null>(null);

  const syncSnapshot = useCallback(async () => {
    const next = await claimPendingGfsPurchase();
    setSnapshot(next);
  }, []);

  useEffect(() => {
    void syncSnapshot();
    const onMe = () => {
      void syncSnapshot();
    };
    document.addEventListener("gf:me", onMe);
    document.addEventListener("gf:pay-complete", onMe);
    return () => {
      document.removeEventListener("gf:me", onMe);
      document.removeEventListener("gf:pay-complete", onMe);
    };
  }, [syncSnapshot]);

  async function handleDownload(target: string) {
    if (downloadingKey) return;
    setDownloadingKey(target);
    setDownloadMsg(null);
    try {
      const outcome = await triggerKitBundleDownload(target);
      if (!outcome.ok) {
        setDownloadMsg(outcome.message);
      }
    } finally {
      setDownloadingKey(null);
    }
  }

  async function handleRestore(e: React.FormEvent) {
    e.preventDefault();
    const email = restoreEmail.trim();
    const gf = getGF();
    if (!email || !gf?.restore) return;
    setRestoreNotice(null);
    try {
      await gf.restore(email);
      setRestoreNotice(
        zh
          ? "若该邮箱曾购买过 Studio Pro，恢复链接已发送到你的收件箱。"
          : "If this email purchased a Studio Pro pass, a restore link has been sent."
      );
    } catch {
      setRestoreNotice(
        zh ? "请填写有效的付款邮箱地址。" : "Please enter a valid checkout email address."
      );
    }
  }

  if (mode === "kit") {
    const kit = KITS.find((k) => k.slug === kitSlug) ?? KITS[0]!;
    const icons: KitBadgePreview[] = kitGamepassIcons(kit.slug).map((spec) => ({
      id: spec.id,
      titleTop: spec.titleTop,
      ...(spec.titleBottom ? { titleBottom: spec.titleBottom } : {}),
      svgMarkup: renderGamepassIconSvg(spec),
    }));
    return (
      <div className="space-y-4">
        <KitProDownloadCard
          kitSlug={kit.slug}
          kitName={kit.name}
          screenCount={kit.screens.length}
          icons={icons}
          locale={locale}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Account & Unlock Bar — stable responsive min-height prevents CLS when async auth resolves */}
      <div className="rgm-pro-account-bar flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-panel px-5 py-3.5 text-xs">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          {snapshot.loggedIn ? (
            <>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/15 px-3 py-1 font-semibold text-focus">
                <Sparkles className="h-3.5 w-3.5" />
                {snapshot.credits} {zh ? "可用积分" : "credits"}
              </span>
              {snapshot.email && <span className="text-ink-dim">{snapshot.email}</span>}
              {snapshot.isGuest && (
                <span className="text-ink-mute">
                  {zh ? "（免登录访客已购通行证）" : "(Guest checkout session)"}
                </span>
              )}
            </>
          ) : (
            <span className="text-ink-dim">
              {zh
                ? "支持免登录直接安全结账；也可登录谷歌账号跨设备同步已购包。"
                : "Checkout directly without creating an account, or sign in with Google to sync purchases across devices."}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!snapshot.loggedIn && (
            <button
              type="button"
              onClick={() => Promise.resolve(getGF()?.login?.()).catch(() => {})}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 font-semibold text-ink hover:border-focus transition"
            >
              <LogIn className="h-3.5 w-3.5" />
              {zh ? "谷歌登录" : "Sign in"}
            </button>
          )}
          <a
            href="/editor"
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 font-semibold text-focus hover:border-focus transition"
          >
            {zh ? "前往编辑器 →" : "Open Editor →"}
          </a>
        </div>
      </div>

      <PricingCards locale={locale} />

      {(snapshot.hasAllAccess || snapshot.unlockedKits.length > 0) && (
        <div className="rounded-2xl border border-success/40 bg-panel p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-success">
            <CheckCircle2 className="h-4 w-4" />
            {snapshot.hasAllAccess
              ? zh
                ? "All-Access Studio 全通包已解锁"
                : "All-Access Studio Pro Unlocked"
              : zh
                ? "Studio Pro 已解锁"
                : "Studio Pro Pass Unlocked"}
          </div>
          <div className="flex flex-wrap gap-2">
            {KITS.filter((k) => snapshot.hasAllAccess || snapshot.unlockedKits.includes(k.slug)).map((kit) => (
              <button
                key={kit.slug}
                type="button"
                disabled={downloadingKey !== null}
                onClick={() => void handleDownload(kit.slug)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 py-2 text-xs font-semibold text-ink hover:border-focus transition disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5 text-focus" />
                {kit.name} ZIP
              </button>
            ))}
            {snapshot.hasAllAccess && (
              <button
                type="button"
                disabled={downloadingKey !== null}
                onClick={() => void handleDownload("all-icons")}
                className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-on-primary hover:brightness-110 transition disabled:opacity-50"
              >
                <Layers className="h-3.5 w-3.5" />
                {zh ? "全部 48 枚图标 + 商店 .rbxmx ZIP" : "All 48 Icons + Shop .rbxmx ZIP"}
              </button>
            )}
          </div>
          {downloadMsg && <p className="text-xs text-danger">{downloadMsg}</p>}
        </div>
      )}

      <form
        onSubmit={(e) => void handleRestore(e)}
        className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-xl border border-line bg-panel px-4 py-3 text-xs"
      >
        <span className="text-ink-mute shrink-0">
          {zh ? "已免登录购买过？输入付款邮箱找回：" : "Purchased as guest? Restore via email:"}
        </span>
        <input
          type="email"
          value={restoreEmail}
          onChange={(e) => setRestoreEmail(e.target.value)}
          placeholder="you@example.com"
          className="flex-1 min-w-0 rounded-lg border border-line bg-input px-3 py-1.5 text-xs text-ink"
        />
        <button
          type="submit"
          className="rounded-lg border border-line bg-surface px-3 py-1.5 font-semibold text-ink hover:border-focus transition shrink-0"
        >
          {zh ? "发送恢复链接" : "Send restore link"}
        </button>
        {restoreNotice && <span className="text-focus">{restoreNotice}</span>}
      </form>
    </div>
  );
}
