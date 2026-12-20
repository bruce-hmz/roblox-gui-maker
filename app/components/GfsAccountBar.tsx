"use client";

import { useCallback, useEffect, useState } from "react";
import { LogIn, Sparkles, Wallet } from "lucide-react";
import type { Locale } from "../i18n";
import { extractCreditsTotal, getGF } from "../gfs-tools/gfs-global";

export interface GfsAccountState {
  loggedIn: boolean;
  credits: number;
  email: string | null;
}

export function useGfsAccount(): GfsAccountState & { refresh: () => Promise<GfsAccountState> } {
  const [state, setState] = useState<GfsAccountState>({
    loggedIn: false,
    credits: 0,
    email: null,
  });

  const refresh = useCallback(async (): Promise<GfsAccountState> => {
    const gf = getGF();
    if (!gf?.me) {
      return { loggedIn: false, credits: 0, email: null };
    }
    try {
      const me = await gf.me();
      const next: GfsAccountState = {
        loggedIn: Boolean(me?.logged_in),
        credits: extractCreditsTotal(me),
        email: me?.member?.email ?? null,
      };
      setState(next);
      return next;
    } catch {
      return state;
    }
  }, []);

  useEffect(() => {
    void refresh();
    const onUpdate = () => {
      void refresh();
    };
    document.addEventListener("gf:me", onUpdate);
    document.addEventListener("gf:pay-complete", onUpdate);
    window.addEventListener("gf:me", onUpdate);
    return () => {
      document.removeEventListener("gf:me", onUpdate);
      document.removeEventListener("gf:pay-complete", onUpdate);
      window.removeEventListener("gf:me", onUpdate);
    };
  }, [refresh]);

  return { ...state, refresh };
}

export function GfsAccountBar({
  locale = "en",
  onBuyCredits,
  freeQuotaNote,
}: {
  locale?: Locale;
  onBuyCredits: () => void;
  freeQuotaNote?: string;
}) {
  const zh = locale === "zh";
  const account = useGfsAccount();

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-panel px-4 py-3 text-xs">
      <div className="flex flex-wrap items-center gap-2.5 min-w-0">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/15 px-3 py-1 font-semibold text-focus">
          <Sparkles className="h-3.5 w-3.5" />
          {account.credits} {zh ? "可用积分" : "credits"}
        </span>
        {account.email ? (
          <span className="text-ink-dim truncate">{account.email}</span>
        ) : freeQuotaNote ? (
          <span className="text-ink-dim">{freeQuotaNote}</span>
        ) : (
          <span className="text-ink-dim">
            {zh
              ? "每日免费 AI 预览带品牌水印；Google 登录立送 5 积分"
              : "Free watermarked AI previews daily · Google Sign-In gives +5 bonus credits"}
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 shrink-0">
        {!account.loggedIn && (
          <button
            type="button"
            onClick={() => Promise.resolve(getGF()?.login?.()).catch(() => {})}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 font-semibold text-ink hover:border-focus transition"
          >
            <LogIn className="h-3.5 w-3.5 text-focus" />
            {zh ? "Google 登录 (+5 积分)" : "Sign in (+5 cr)"}
          </button>
        )}
        <button
          type="button"
          onClick={onBuyCredits}
          className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 font-semibold text-on-primary hover:brightness-110 transition"
        >
          <Wallet className="h-3.5 w-3.5" />
          {zh ? "买积分去水印 ($4.90 起)" : "Get Clean HD Credits ($4.90)"}
        </button>
      </div>
    </div>
  );
}
