"use client";

import { memo, useEffect, useState } from "react";
import Link from "next/link";
import {
  Monitor,
  Tablet,
  Smartphone,
  LayoutTemplate,
  Copy,
  Check,
  Undo2,
  Redo2,
  FilePlus2,
  FileJson,
  Play,
  Square,
  Upload,
  Sparkles,
  Wand2,
  Boxes,
  Radio,
} from "lucide-react";
import type { DeviceKind } from "./catalog";
import { extractCreditsTotal, getGF } from "../gfs-tools/gfs-global";
import { getSiteLogoSrc } from "../lib/site-assets";
import { trackEvent } from "../lib/track";
function GfsToolbarAuthChip() {
  const [auth, setAuth] = useState<{
    loggedIn: boolean;
    credits: number;
    hasPro: boolean;
  }>({
    loggedIn: false,
    credits: 0,
    hasPro: false,
  });

  useEffect(() => {
    let active = true;
    async function syncAccount() {
      const gf = getGF();
      if (!gf?.me) return;
      const me = await gf.me().catch(() => null);
      const credits = extractCreditsTotal(me);
      const unlocked =
        me && (me.logged_in || me.member || credits > 0) && gf.credits?.unlocked
          ? await gf.credits.unlocked().catch(() => ({}))
          : {};
      if (!active) return;
      const keys = Object.keys(unlocked || {});
      const hasPro =
        Boolean((unlocked as Record<string, unknown>)?.["pro:all-access"]) ||
        keys.some((k) => k.startsWith("pro:starter:"));
      setAuth({
        loggedIn: Boolean(me?.logged_in),
        credits,
        hasPro,
      });
    }
    void syncAccount();
    const onUpdate = () => {
      void syncAccount();
    };
    window.addEventListener("gf:me", onUpdate);
    document.addEventListener("gf:me", onUpdate);
    document.addEventListener("gf:pay-complete", onUpdate);
    return () => {
      active = false;
      window.removeEventListener("gf:me", onUpdate);
      document.removeEventListener("gf:me", onUpdate);
      document.removeEventListener("gf:pay-complete", onUpdate);
    };
  }, []);

  if (auth.loggedIn) {
    return (
      <a
        href="/pricing"
        data-rgm-injected="toolbar-auth"
        data-rgm-react-auth="1"
        title="Your AI credits & Studio Pro access"
        style={{ width: "6.75rem" }}
        className="flex h-8 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-md border border-line bg-raised px-2 text-xs font-medium text-ink-dim transition hover:border-focus hover:text-ink"
      >
        {(auth.hasPro ? "Pro · " : "") + auth.credits + " AI cr"}
      </a>
    );
  }

  return (
    <button
      type="button"
      data-rgm-injected="toolbar-auth"
      data-rgm-react-auth="1"
      title="Sign in with Google for 5 free AI GUI runs & cross-device credit sync"
      onClick={() => {
        trackEvent("google_login_click", { source: "editor_toolbar", locale: "en" });
        const gf = getGF();
        if (gf?.login) Promise.resolve(gf.login()).catch(() => {});
        else window.location.assign("/pricing");
      }}
      style={{ width: "6.75rem" }}
      className="flex h-8 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-md border border-focus/50 bg-panel-raised px-2 text-xs font-semibold text-focus transition hover:bg-focus/15"
    >
      Sign in · +5 AI
    </button>
  );
}

const DEVICES: { id: DeviceKind; label: string; icon: typeof Monitor }[] = [
  { id: "desktop", label: "Desktop", icon: Monitor },
  { id: "tablet", label: "Tablet", icon: Tablet },
  { id: "mobile", label: "Mobile", icon: Smartphone },
];

type Props = {
  device: DeviceKind;
  onDevice: (d: DeviceKind) => void;
  onExport: () => void;
  copied: boolean;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onNew: () => void;
  previewing: boolean;
  onPreview: () => void;
  onImportProject: (file: File) => void;
  onExportProject: () => void;
  importError: string | null;
  onToggleAiPrompt?: () => void;
  aiPromptOpen?: boolean;
  onToggleAiArt?: () => void;
  aiArtActive?: boolean;
  onExportRbxmx?: () => void;
  exportingRbxmx?: boolean;
  onOpenStudioSync?: () => void;
  studioSyncConnected?: boolean;
  studioSyncPushing?: boolean;
};

export const Toolbar = memo(function Toolbar({
  device,
  onDevice,
  onExport,
  copied,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  onNew,
  previewing,
  onPreview,
  onImportProject,
  onExportProject,
  importError,
  onToggleAiPrompt,
  aiPromptOpen,
  onToggleAiArt,
  aiArtActive = false,
  onExportRbxmx,
  exportingRbxmx,
  onOpenStudioSync,
  studioSyncConnected = false,
  studioSyncPushing = false,
}: Props) {
  return (
    <header style={{ flexWrap: "wrap", height: "auto", minHeight: 48, paddingBlock: 4, gap: 4 }} className="relative h-12 shrink-0 flex items-center justify-between px-4 bg-panel border-b border-line select-none">
      <div className="flex shrink-0 items-center gap-2 xl:gap-3">
        <Link href="/" className="flex items-center gap-2 hover:opacity-90 transition-opacity">
          <span className="grid place-items-center w-9 h-9 shrink-0">
            <img
              src={getSiteLogoSrc()}
              alt="Roblox GUI Maker"
              width={36}
              height={36}
              decoding="async"
              className="w-full h-full object-contain"
            />
          </span>
          <span className="hidden rgm-wordmark xl:inline">
            Roblox<span className="text-ink-dim"> GUI Maker</span>
          </span>
        </Link>
        <div className="flex items-center gap-0.5 ml-1">
          <button
            onClick={onUndo}
            disabled={!canUndo}
            aria-label="Undo"
            title="Undo (⌘Z / Ctrl+Z)"
            className="grid place-items-center w-8 h-8 rounded-md text-ink-dim hover:text-ink hover:bg-raised disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-ink-dim transition-colors"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            onClick={onRedo}
            disabled={!canRedo}
            aria-label="Redo"
            title="Redo (⌘⇧Z / Ctrl+Y)"
            className="grid place-items-center w-8 h-8 rounded-md text-ink-dim hover:text-ink hover:bg-raised disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-ink-dim transition-colors"
          >
            <Redo2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1 p-1 rounded-md bg-input">
        {DEVICES.map((d) => {
          const Icon = d.icon;
          const active = device === d.id;
          return (
            <button
              key={d.id}
              onClick={() => onDevice(d.id)}
              aria-label={d.label}
              aria-pressed={active}
              title={d.label}
              className={`flex h-7 w-7 shrink-0 items-center justify-center gap-1.5 rounded text-xs font-medium transition-colors min-[1600px]:w-auto min-[1600px]:px-3 ${
                active ? "bg-raised text-ink" : "text-ink-dim hover:text-ink"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span className="hidden min-[1600px]:inline">{d.label}</span>
            </button>
          );
        })}
      </div>

      <div style={{ flexWrap: "wrap", maxWidth: "100%" }} className="flex shrink-0 items-center gap-1 xl:gap-2">
        <button
          onClick={onPreview}
          aria-label={previewing ? "Stop preview" : "Preview"}
          aria-pressed={previewing}
          title={previewing ? "Stop preview" : "Preview"}
          className={`flex h-8 w-8 shrink-0 items-center justify-center gap-1.5 rounded-md text-sm font-medium transition-colors xl:w-auto xl:px-3 ${
            previewing ? "bg-success text-base" : "text-ink-dim hover:text-ink hover:bg-raised"
          }`}
        >
          {previewing ? <Square className="w-4 h-4" /> : <Play className="w-4 h-4" />}
          <span className="hidden xl:inline">
            {previewing ? "Stop preview" : "Preview"}
          </span>
        </button>
        <button
          onClick={onNew}
          aria-label="New"
          title="Start a new GUI (clears the current one)"
          className="flex h-8 w-8 shrink-0 items-center justify-center gap-1.5 rounded-md text-sm text-ink-dim transition-colors hover:bg-raised hover:text-ink 2xl:w-auto 2xl:px-3"
        >
          <FilePlus2 className="w-4 h-4" />
          <span className="hidden 2xl:inline">New</span>
        </button>
        <Link
          href="/templates"
          aria-label="Templates"
          title="Templates"
          className="flex h-8 w-8 shrink-0 items-center justify-center gap-1.5 rounded-md text-sm text-ink-dim transition-colors hover:bg-raised hover:text-ink 2xl:w-auto 2xl:px-3"
        >
          <LayoutTemplate className="w-4 h-4" />
          <span className="hidden 2xl:inline">Templates</span>
        </Link>
        {onToggleAiPrompt && (
          <button
            type="button"
            onClick={onToggleAiPrompt}
            aria-label="AI Generate"
            aria-pressed={aiPromptOpen}
            title="Generate or modify GUI with AI"
            className={`flex h-8 w-8 shrink-0 items-center justify-center gap-1.5 rounded-md text-sm font-medium transition-colors xl:w-auto xl:px-3 ${
              aiPromptOpen
                ? "bg-primary/20 text-focus border border-focus/50"
                : "text-ink-dim hover:text-ink hover:bg-raised"
            }`}
          >
            <Sparkles className="w-4 h-4 text-focus" />
            <span className="hidden xl:inline">AI Generate</span>
          </button>
        )}
        {onToggleAiArt && (
          <button
            type="button"
            onClick={onToggleAiArt}
            aria-label="AI UI Art Skin"
            aria-pressed={aiArtActive}
            title="Generate illustrated Roblox UI skin artwork via Kie.ai"
            className={`flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border px-2 text-xs font-semibold transition-colors xl:px-3 ${
              aiArtActive
                ? "border-focus/60 bg-primary/20 text-focus"
                : "border-line bg-surface text-ink hover:border-focus"
            }`}
          >
            <Wand2 className="w-3.5 h-3.5 text-focus" />
            <span className="hidden lg:inline">AI UI Art</span>
          </button>
        )}
        <label
          title="Import JSON"
          className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-md text-sm text-ink-dim transition-colors hover:bg-raised hover:text-ink focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary 2xl:w-auto 2xl:px-3"
        >
          <Upload className="w-4 h-4" />
          <span className="hidden 2xl:inline">Import JSON</span>
          <input
            type="file"
            accept="application/json,.json"
            aria-label="Import JSON"
            className="sr-only"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) onImportProject(file);
            }}
          />
        </label>
        <button
          onClick={onExportProject}
          aria-label="Export JSON"
          title="Export JSON"
          className="flex h-8 w-8 shrink-0 items-center justify-center gap-1.5 rounded-md text-sm text-ink-dim transition-colors hover:bg-raised hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary 2xl:w-auto 2xl:px-3"
        >
          <FileJson className="w-4 h-4" />
          <span className="hidden 2xl:inline">Export JSON</span>
        </button>
        <button
          type="button"
          onClick={onExport}
          aria-label={copied ? "Copied Luau" : "Copy Luau"}
          title={
            copied
              ? "Copied Luau! Paste into StarterGui → LocalScript"
              : "Copy free Client Luau script for Roblox Studio"
          }
          className={`flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 text-xs font-semibold transition xl:px-3 xl:text-sm ${
            copied
              ? "border-success/60 bg-success/15 text-success"
              : "border-focus/60 bg-raised text-ink hover:border-focus hover:bg-raised-hi"
          }`}
        >
          {copied ? <Check className="w-4 h-4 text-success" /> : <Copy className="w-4 h-4 text-focus" />}
          <span>{copied ? "✓ Copied Luau!" : "Copy Luau"}</span>
        </button>
        {onOpenStudioSync && (
          <button
            type="button"
            onClick={onOpenStudioSync}
            aria-label={studioSyncConnected ? "Studio Sync Connected" : "Studio Sync"}
            title={
              studioSyncConnected
                ? "Connected to Roblox Studio — click to manage sync or press ⌘⇧S to push"
                : "Pair with Roblox Studio for 1-click live GUI sync"
            }
            className={`relative flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 text-xs font-semibold transition xl:px-3 ${
              studioSyncConnected
                ? "border-success/60 bg-success/15 text-success hover:bg-success/20"
                : "border-line bg-raised text-ink-dim hover:border-focus hover:text-ink"
            }`}
          >
            <Radio className={`w-3.5 h-3.5 ${studioSyncPushing ? "animate-pulse" : ""}`} />
            <span className="hidden xl:inline">
              {studioSyncConnected ? "Studio Synced" : "Studio Sync"}
            </span>
            {studioSyncConnected && (
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full bg-success"
              />
            )}
          </button>
        )}
        {onExportRbxmx && (
          <button
            type="button"
            onClick={onExportRbxmx}
            disabled={exportingRbxmx}
            aria-label="Export .rbxmx Pro"
            title="Export native Roblox Studio .rbxmx model (Pro)"
            className="flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-primary px-2.5 text-xs font-semibold text-on-primary transition hover:brightness-110 disabled:opacity-50 xl:px-3.5 xl:text-sm"
          >
            <Boxes className="w-4 h-4" />
            <span>{exportingRbxmx ? "Exporting…" : "Export .rbxmx"}</span>
          </button>
        )}
        {process.env.NEXT_PUBLIC_GFS_RUNTIME === "1" && <GfsToolbarAuthChip />}
      </div>
      {importError && (
        <div
          role="alert"
          className="absolute right-4 top-full z-20 mt-2 max-w-md rounded-md border border-line bg-panel px-3 py-2 text-sm text-danger shadow-lg"
        >
          {importError}
        </div>
      )}
    </header>
  );
});
