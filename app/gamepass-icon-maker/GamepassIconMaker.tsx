"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Download, Eraser, Layers, Sparkles, Wand2 } from "lucide-react";
import { GfsAccountBar, useGfsAccount } from "../components/GfsAccountBar";
import { ProUpgradeModal } from "../components/ProUpgradeModal";
import {
  GAMEPASS_ICON_PRESETS,
  renderGamepassIconSvg,
  type GamepassEmblem,
  type GamepassIconShape,
  type GamepassIconSpec,
  type GamepassRimStyle,
} from "../editor/gamepass-icons";
import {
  CLEAN_HD_CREDIT_COST,
  CUTOUT_CREDIT_COST,
  RGM_BRAND_WATERMARK,
  formatAiProgressLabel,
  parseGfsAiError,
  renderExportPngBlob,
  runGfsAiImage,
  uploadImageSourceForAiEdit,
  downloadRemotePng,
} from "../gfs-tools/gfs-art";
import { getGF } from "../gfs-tools/gfs-global";
import type { Locale } from "../i18n";
import { triggerKitBundleDownload } from "../lib/pro-client";
import { triggerBlobDownload } from "../lib/browser-io";
import { trackEvent } from "../lib/track";

const EMBLEM_OPTIONS: Array<{ value: GamepassEmblem; labelEn: string; labelZh: string }> = [
  { value: "crown", labelEn: "Crown", labelZh: "皇冠" },
  { value: "coins", labelEn: "Coins", labelZh: "金币" },
  { value: "lightning", labelEn: "Lightning", labelZh: "闪电" },
  { value: "clover", labelEn: "Clover", labelZh: "幸运草" },
  { value: "gem", labelEn: "Gem", labelZh: "宝石" },
  { value: "egg", labelEn: "Egg", labelZh: "宠物蛋" },
  { value: "shield", labelEn: "Shield", labelZh: "盾牌" },
  { value: "sword", labelEn: "Sword", labelZh: "长剑" },
  { value: "gift", labelEn: "Gift", labelZh: "礼包" },
  { value: "star", labelEn: "Star", labelZh: "星标" },
  { value: "rocket", labelEn: "Rocket", labelZh: "火箭" },
  { value: "skull", labelEn: "Skull", labelZh: "骷髅" },
];

const RIM_OPTIONS: Array<{ value: GamepassRimStyle; labelEn: string; labelZh: string; swatch: string }> = [
  { value: "gold", labelEn: "Gold", labelZh: "皇家金", swatch: "#f2b53c" },
  { value: "cyber", labelEn: "Cyber", labelZh: "霓虹蓝", swatch: "#39dbeb" },
  { value: "emerald", labelEn: "Emerald", labelZh: "翡翠绿", swatch: "#2fd398" },
  { value: "royal", labelEn: "Royal", labelZh: "星耀紫", swatch: "#c084fc" },
  { value: "crimson", labelEn: "Crimson", labelZh: "绯红", swatch: "#fb7185" },
  { value: "obsidian", labelEn: "Obsidian", labelZh: "黑曜石", swatch: "#9aa7b8" },
];

function buildSafeBadgeSlug(titleTop: string, titleBottom: string): string {
  const combined = `${titleTop} ${titleBottom}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return combined || "roblox-gamepass-icon";
}

type StudioMode = "ai" | "vector";
type AiIconStyle =
  | "simulator-3d"
  | "fantasy-rpg"
  | "anime-rng"
  | "cyber-scifi"
  | "cartoon-toy";

const AI_ICON_STYLES: Array<{ value: AiIconStyle; en: string; zh: string }> = [
  { value: "simulator-3d", en: "3D Simulator Glossy", zh: "3D 模拟器亮面" },
  { value: "fantasy-rpg", en: "RPG Fantasy Emblem", zh: "奇幻 RPG 徽章" },
  { value: "anime-rng", en: "Anime RNG Aura", zh: "二次元光环抽卡" },
  { value: "cyber-scifi", en: "Sci-Fi Neon Mech", zh: "科幻霓虹机甲" },
  { value: "cartoon-toy", en: "Cartoon Tycoon Pop", zh: "卡通大亨质感" },
];

const AI_ICON_QUICK_IDEAS = [
  { caption: "2X COINS", subject: "Golden treasure chest overflowing with glowing coins and sparkles" },
  { caption: "VIP", subject: "Shiny royal gold crown embedded with cyan diamonds on sunburst" },
  { caption: "AUTO HATCH", subject: "Rainbow dragon pet egg cracking with neon electric lightning" },
  { caption: "ULTRA SWORD", subject: "Flaming mythical obsidian katana blade with ember aura" },
];

export function GamepassIconMaker({ locale = "en" }: { locale?: Locale }) {
  const zh = locale === "zh";
  const initialPreset = GAMEPASS_ICON_PRESETS[0]!;
  const account = useGfsAccount();

  const [studioMode, setStudioMode] = useState<StudioMode>("ai");
  const [aiStyle, setAiStyle] = useState<AiIconStyle>("simulator-3d");
  const [aiShape, setAiShape] = useState<"circle" | "rounded-square">("circle");
  const [aiCaption, setAiCaption] = useState<string>("2X COINS");
  const [aiSubject, setAiSubject] = useState<string>(
    "Golden treasure chest overflowing with glowing coins and sparkles"
  );
  const [aiBusy, setAiBusy] = useState<"preview" | "hd" | "cutout" | null>(null);
  const [aiStatusText, setAiStatusText] = useState<string | null>(null);
  const [aiError, setAiError] = useState<{
    message: string;
    needsLogin?: boolean;
    needsCredits?: boolean;
  } | null>(null);
  const [aiPreviewUrl, setAiPreviewUrl] = useState<string | null>(null);
  const [aiWatermarkedDataUrl, setAiWatermarkedDataUrl] = useState<string | null>(null);
  const [aiHdCleanUrl, setAiHdCleanUrl] = useState<string | null>(null);
  const [aiCutoutUrl, setAiCutoutUrl] = useState<string | null>(null);
  const [showCircleSafeZone, setShowCircleSafeZone] = useState<boolean>(true);
  const [upgradePurpose, setUpgradePurpose] = useState<"credits_only" | "kit_unlock">(
    "credits_only"
  );

  const [activePresetId, setActivePresetId] = useState<string>(initialPreset.id);
  const [titleTopInput, setTitleTopInput] = useState<string>(initialPreset.titleTop);
  const [titleBottomInput, setTitleBottomInput] = useState<string>(
    initialPreset.titleBottom ?? ""
  );
  const [emblem, setEmblem] = useState<GamepassEmblem>(initialPreset.emblem);
  const [rim, setRim] = useState<GamepassRimStyle>(initialPreset.rim);
  const [primaryColor, setPrimaryColor] = useState<string>(initialPreset.primaryColor);
  const [secondaryColor, setSecondaryColor] = useState<string>(
    initialPreset.secondaryColor
  );
  const [shape, setShape] = useState<GamepassIconShape>(initialPreset.shape);
  const [sunburst, setSunburst] = useState<boolean>(initialPreset.sunburst);
  const [glow, setGlow] = useState<boolean>(initialPreset.glow);

  const [exportingPng, setExportingPng] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [downloadingPack, setDownloadingPack] = useState(false);
  const [upgradeOpen, setUpgradeOpen] = useState(false);

  const normalizedTop = titleTopInput.trim() || "VIP";
  const normalizedBottom = titleBottomInput.trim();
  const safePrimary = /^#[0-9a-f]{6}$/i.test(primaryColor) ? primaryColor : "#f5a524";
  const safeSecondary = /^#[0-9a-f]{6}$/i.test(secondaryColor)
    ? secondaryColor
    : "#5c3a08";

  const activeSpec: GamepassIconSpec = useMemo(
    () => ({
      id: buildSafeBadgeSlug(normalizedTop, normalizedBottom),
      titleTop: normalizedTop,
      ...(normalizedBottom ? { titleBottom: normalizedBottom } : {}),
      emblem,
      rim,
      primaryColor: safePrimary,
      secondaryColor: safeSecondary,
      shape,
      sunburst,
      glow,
    }),
    [
      normalizedTop,
      normalizedBottom,
      emblem,
      rim,
      safePrimary,
      safeSecondary,
      shape,
      sunburst,
      glow,
    ]
  );

  const svgMarkup = useMemo(() => renderGamepassIconSvg(activeSpec), [activeSpec]);
  const svgPreviewUri = useMemo(
    () => `data:image/svg+xml;utf8,${encodeURIComponent(svgMarkup)}`,
    [svgMarkup]
  );

  useEffect(() => {
    if (!aiPreviewUrl) {
      setAiWatermarkedDataUrl(null);
      return;
    }
    let cancelled = false;
    let objectUrl: string | null = null;
    void renderExportPngBlob({
      sourceUrl: aiPreviewUrl,
      width: 512,
      height: 512,
      circleCrop: aiShape === "circle",
      showWatermark: true,
    })
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setAiWatermarkedDataUrl(objectUrl);
      })
      .catch(() => {
        if (!cancelled) setAiWatermarkedDataUrl(aiPreviewUrl);
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [aiPreviewUrl, aiShape]);

  async function handleGenerateAiPreview() {
    if (aiBusy) return;
    const cleanSubject = aiSubject.trim();
    if (!cleanSubject) {
      setAiError({
        message: zh
          ? "请先输入你想生成的 Gamepass 图标画面（例如：黄金龙剑 / 钻石皇冠）。"
          : "Enter a Gamepass icon subject (e.g. Golden crown or fire dragon blade).",
      });
      return;
    }
    setAiBusy("preview");
    setAiError(null);
    setAiStatusText(
      zh ? "正在用 Kie.ai 生成免费带水印预览图…" : "Generating free watermarked preview via Kie.ai…"
    );
    trackEvent("ai_gamepass_preview_start", { style: aiStyle, shape: aiShape });
    try {
      const url = await runGfsAiImage({
        toolKey: "gamepass-icon-maker",
        inputs: {
          style: aiStyle,
          shape: aiShape,
          caption: aiCaption.trim().slice(0, 20),
          subject: cleanSubject.slice(0, 200),
        },
        onProgress: (job) => setAiStatusText(formatAiProgressLabel(job, locale)),
      });
      setAiPreviewUrl(url);
      setAiHdCleanUrl(null);
      setAiCutoutUrl(null);
      setAiStatusText(
        zh
          ? "免费预览已出图！可下载带水印 512×512 PNG，或花 10 积分解锁去水印 2K 高清。"
          : "Preview ready! Download watermarked 512×512 free, or unlock Clean 2K HD for 10 credits."
      );
      await account.refresh();
    } catch (err) {
      const parsed = parseGfsAiError(err, locale);
      setAiError({
        message: parsed.message,
        needsLogin: parsed.needsLogin,
        needsCredits: parsed.needsCredits,
      });
      setAiStatusText(null);
    } finally {
      setAiBusy(null);
    }
  }

  async function handleUnlockCleanHd() {
    if (aiBusy) return;
    const snap = await account.refresh();
    if (snap.credits < CLEAN_HD_CREDIT_COST) {
      setUpgradePurpose("credits_only");
      setUpgradeOpen(true);
      return;
    }
    const cleanSubject = aiSubject.trim();
    if (!cleanSubject && !aiPreviewUrl) return;
    setAiBusy("hd");
    setAiError(null);
    setAiStatusText(
      zh ? "正在清理水印并生成 2K 高清 PNG（10 积分）…" : "Rendering clean watermark-free 2K HD PNG (10 cr)…"
    );
    trackEvent("ai_gamepass_hd_unlock", { style: aiStyle, hasPreview: Boolean(aiPreviewUrl) });
    try {
      const source = aiPreviewUrl
        ? [await uploadImageSourceForAiEdit(aiPreviewUrl, "gamepass-preview.png")]
        : undefined;
      const hdUrl = await runGfsAiImage({
        toolKey: "gamepass-icon-hd",
        inputs: {
          style: aiStyle,
          shape: aiShape,
          caption: aiCaption.trim().slice(0, 20),
          subject: (cleanSubject || "Roblox Gamepass emblem badge").slice(0, 200),
          ...(source ? { source } : {}),
        },
        onProgress: (job) => setAiStatusText(formatAiProgressLabel(job, locale)),
      });
      setAiHdCleanUrl(hdUrl);
      setAiCutoutUrl(null);
      setAiStatusText(
        zh
          ? "去水印 2K 高清图已解锁！现在可直接下载纯净 512×512 或 2K PNG。"
          : "Watermark-free 2K HD unlocked! Ready for Roblox Creator Hub upload."
      );
      await account.refresh();
    } catch (err) {
      const parsed = parseGfsAiError(err, locale);
      if (parsed.needsCredits) {
        setUpgradePurpose("credits_only");
        setUpgradeOpen(true);
      } else {
        setAiError({ message: parsed.message, needsLogin: parsed.needsLogin });
      }
      setAiStatusText(null);
    } finally {
      setAiBusy(null);
    }
  }

  async function handleAiCutout() {
    if (aiBusy) return;
    const cleanSource = aiHdCleanUrl;
    if (!cleanSource) {
      setAiError({
        message: zh
          ? "请先解锁“去水印高清 PNG”，再做透明背景抠图。"
          : "Unlock the Clean 2K HD icon first before running transparent background cutout.",
      });
      return;
    }
    const snap = await account.refresh();
    if (snap.credits < CUTOUT_CREDIT_COST) {
      setUpgradePurpose("credits_only");
      setUpgradeOpen(true);
      return;
    }
    setAiBusy("cutout");
    setAiError(null);
    setAiStatusText(
      zh ? "正在用 Kie Recraft 抠出透明背景（5 积分）…" : "Removing background via Kie.ai Recraft (5 cr)…"
    );
    try {
      const uploaded = await uploadImageSourceForAiEdit(cleanSource, "gamepass-hd.png");
      const cutoutUrl = await runGfsAiImage({
        toolKey: "rgm-cutout",
        inputs: { image: uploaded },
        onProgress: (job) => setAiStatusText(formatAiProgressLabel(job, locale)),
      });
      setAiCutoutUrl(cutoutUrl);
      setAiStatusText(
        zh ? "透明背景抠图完成！可下载 512×512 透明 PNG。" : "Transparent cutout ready for download!"
      );
      await account.refresh();
    } catch (err) {
      const parsed = parseGfsAiError(err, locale);
      if (parsed.needsCredits) {
        setUpgradePurpose("credits_only");
        setUpgradeOpen(true);
      } else {
        setAiError({ message: parsed.message, needsLogin: parsed.needsLogin });
      }
    } finally {
      setAiBusy(null);
    }
  }

  async function downloadAiIconPng(clean: boolean) {
    const activeUrl = aiCutoutUrl ?? (clean ? aiHdCleanUrl : aiPreviewUrl);
    if (!activeUrl || exportingPng) return;
    setExportingPng(true);
    setExportError(null);
    try {
      const blob = await renderExportPngBlob({
        sourceUrl: activeUrl,
        width: 512,
        height: 512,
        circleCrop: !aiCutoutUrl && aiShape === "circle",
        showWatermark: !clean,
        watermarkLabel: RGM_BRAND_WATERMARK,
      });
      const suffix = clean ? "clean-512x512" : "preview-512x512";
      triggerBlobDownload(blob, `${buildSafeBadgeSlug(aiCaption, aiStyle)}-${suffix}.png`);
      trackEvent("export_gamepass_icon", {
        format: clean ? "ai_clean_png" : "ai_preview_png",
        style: aiStyle,
      });
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : zh ? "导出 PNG 失败" : "Failed to export PNG."
      );
    } finally {
      setExportingPng(false);
    }
  }

  function applyPreset(preset: GamepassIconSpec) {
    setStudioMode("vector");
    setActivePresetId(preset.id);
    setTitleTopInput(preset.titleTop);
    setTitleBottomInput(preset.titleBottom ?? "");
    setEmblem(preset.emblem);
    setRim(preset.rim);
    setPrimaryColor(preset.primaryColor);
    setSecondaryColor(preset.secondaryColor);
    setShape(preset.shape);
    setSunburst(preset.sunburst);
    setGlow(preset.glow);
    setExportError(null);
  }

  function downloadBadgeSvg() {
    const svgBlob = new Blob([svgMarkup], {
      type: "image/svg+xml;charset=utf-8",
    });
    trackEvent("export_gamepass_icon", { format: "svg", emblem, rim });
    triggerBlobDownload(svgBlob, `${activeSpec.id}-512x512.svg`);
  }

  async function downloadBadgePng() {
    if (exportingPng) return;
    setExportingPng(true);
    setExportError(null);

    try {
      const svgBlob = new Blob([svgMarkup], {
        type: "image/svg+xml;charset=utf-8",
      });
      const svgObjectUrl = URL.createObjectURL(svgBlob);

      const pngBlob = await new Promise<Blob>((resolve, reject) => {
        const badgeImage = new Image();
        badgeImage.onload = () => {
          URL.revokeObjectURL(svgObjectUrl);
          const canvas = document.createElement("canvas");
          canvas.width = 512;
          canvas.height = 512;
          const context = canvas.getContext("2d");
          if (!context) {
            reject(new Error("Canvas 2D context is unavailable in this browser."));
            return;
          }
          context.clearRect(0, 0, 512, 512);
          context.drawImage(badgeImage, 0, 0, 512, 512);
          canvas.toBlob((renderedBlob) => {
            if (!renderedBlob) {
              reject(new Error("Could not encode 512x512 PNG blob."));
              return;
            }
            resolve(renderedBlob);
          }, "image/png");
        };
        badgeImage.onerror = () => {
          URL.revokeObjectURL(svgObjectUrl);
          reject(new Error("Failed to rasterize SVG badge into 512x512 PNG."));
        };
        badgeImage.src = svgObjectUrl;
      });

      trackEvent("export_gamepass_icon", { format: "png", emblem, rim });
      triggerBlobDownload(pngBlob, `${activeSpec.id}-512x512.png`);
    } catch (error) {
      setExportError(
        error instanceof Error && error.message
          ? error.message
          : zh
            ? "生成 512×512 PNG 失败，请重试。"
            : "Could not render 512×512 PNG. Please try again."
      );
    } finally {
      setExportingPng(false);
    }
  }

  async function downloadAllIconsPack() {
    if (downloadingPack) return;
    setDownloadingPack(true);
    setExportError(null);
    trackEvent("icon_pack_pro_click", { locale });

    try {
      const outcome = await triggerKitBundleDownload("all-icons");
      if (!outcome.ok) {
        if (outcome.unauthorized) {
          setUpgradePurpose("kit_unlock");
          setUpgradeOpen(true);
        } else {
          setExportError(outcome.message);
        }
      }
    } catch (error) {
      setExportError(
        error instanceof Error && error.message
          ? error.message
          : zh
            ? "下载图标包失败，请重试。"
            : "Pack download failed. Please try again."
      );
    } finally {
      setDownloadingPack(false);
    }
  }

  const returnPath = zh ? "/zh/gamepass-icon-maker" : "/gamepass-icon-maker";
  const activeAiDisplayUrl =
    aiCutoutUrl ?? aiHdCleanUrl ?? aiWatermarkedDataUrl ?? aiPreviewUrl;
  const activeDisplaySrc =
    studioMode === "ai" && activeAiDisplayUrl ? activeAiDisplayUrl : svgPreviewUri;

  return (
    <>
      <div className="space-y-6">
        <GfsAccountBar
          locale={locale}
          onBuyCredits={() => {
            setUpgradePurpose("credits_only");
            setUpgradeOpen(true);
          }}
          freeQuotaNote={
            zh
              ? "AI 生图每日 2 次免费带水印预览 · 10 积分解锁去水印 2K 高清（Google 登录送 5 积分）"
              : "2 free watermarked AI icon previews/day · 10 cr unlocks Clean 2K HD"
          }
        />

        {/* Mode Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-panel p-3">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setStudioMode("ai")}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                studioMode === "ai"
                  ? "bg-primary text-on-primary"
                  : "border border-line bg-surface text-ink-dim hover:border-focus hover:text-ink"
              }`}
            >
              <Wand2 className="h-3.5 w-3.5" />
              {zh ? "AI 3D 游戏徽章绘制（Kie.ai 精绘）" : "AI 3D Gamepass Art (Kie.ai)"}
            </button>
            <button
              type="button"
              onClick={() => setStudioMode("vector")}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                studioMode === "vector"
                  ? "bg-primary text-on-primary"
                  : "border border-line bg-surface text-ink-dim hover:border-focus hover:text-ink"
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              {zh ? "本地矢量徽章工坊（全免费）" : "Vector Badge Builder (100% Free)"}
            </button>
          </div>
          <span className="text-[11px] text-ink-mute px-2">
            {studioMode === "ai"
              ? zh
                ? "免费预览带 Made with 水印 · 去水印高清仅 10 积分（约 $0.33/张）"
                : "Free watermarked preview · Watermark-free 2K HD is 10 credits (~$0.33)"
              : zh
                ? "12 套矢量徽章 presets 永久免费下载 512×512 PNG / SVG"
                : "All 12 vector badge presets free as 512×512 PNG & SVG"}
          </span>
        </div>

        {/* Preset Picker */}
        <section className="rounded-2xl border border-line bg-panel p-5">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="text-sm font-bold uppercase tracking-wider text-ink-dim">
              {zh
                ? "1. 选择高转化 Gamepass 预设（一键改字改色）"
                : "1. Pick a High-Converting Gamepass Preset"}
            </h2>
            <span className="text-xs text-ink-mute">512 × 512 px · Transparent PNG</span>
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-6 lg:grid-cols-12 gap-2">
            {GAMEPASS_ICON_PRESETS.map((preset) => {
              const presetSvg = renderGamepassIconSvg(preset);
              const selected = activePresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset)}
                  className={`flex flex-col items-center gap-1 rounded-xl border p-2 transition ${
                    selected
                      ? "border-focus bg-raised ring-1 ring-focus"
                      : "border-line bg-surface hover:border-ink-mute"
                  }`}
                >
                  <img
                    src={`data:image/svg+xml;utf8,${encodeURIComponent(presetSvg)}`}
                    alt={preset.titleTop}
                    width={48}
                    height={48}
                    className="h-11 w-11 select-none"
                  />
                  <span className="w-full truncate text-center text-[10px] font-semibold text-ink-dim">
                    {preset.titleTop}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Controls + Live Preview */}
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Controls */}
          {studioMode === "ai" ? (
            <div className="lg:col-span-7 rounded-2xl border border-line bg-panel p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold uppercase tracking-wider text-ink-dim">
                  {zh ? "1. 描述 Gamepass 图标与风格（Kie.ai）" : "1. Describe Your AI Gamepass Icon (Kie.ai)"}
                </h2>
                <span className="rounded-full bg-primary/15 px-2.5 py-0.5 text-[11px] font-semibold text-focus">
                  {zh ? "2 次免费/天" : "2 free/day"}
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {AI_ICON_QUICK_IDEAS.map((idea) => (
                  <button
                    key={idea.caption}
                    type="button"
                    onClick={() => {
                      setAiCaption(idea.caption);
                      setAiSubject(idea.subject);
                    }}
                    className="rounded-lg border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-ink-dim hover:border-focus hover:text-ink transition"
                  >
                    + {idea.caption}
                  </button>
                ))}
              </div>

              <div>
                <label
                  htmlFor="ai-icon-subject"
                  className="block text-xs font-medium text-ink-dim mb-1.5"
                >
                  {zh ? "图标主体描述（英文效果最佳，最多 200 字）" : "Icon Artwork Subject (max 200 chars)"}
                </label>
                <textarea
                  id="ai-icon-subject"
                  rows={3}
                  maxLength={200}
                  value={aiSubject}
                  onChange={(e) => setAiSubject(e.target.value)}
                  placeholder="Golden dragon sword with glowing flame aura and floating coins"
                  className="w-full rounded-lg border border-line bg-input px-3 py-2 text-sm text-ink focus:border-focus focus:outline-none"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="ai-icon-caption"
                    className="block text-xs font-medium text-ink-dim mb-1.5"
                  >
                    {zh ? "角标短字（可选，如 2X / VIP）" : "Badge Text (optional, e.g. 2X COINS)"}
                  </label>
                  <input
                    id="ai-icon-caption"
                    type="text"
                    maxLength={20}
                    value={aiCaption}
                    onChange={(e) => setAiCaption(e.target.value.toUpperCase())}
                    placeholder="2X COINS"
                    className="w-full rounded-lg border border-line bg-input px-3 py-2 text-sm font-semibold text-ink focus:border-focus focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="ai-icon-style"
                    className="block text-xs font-medium text-ink-dim mb-1.5"
                  >
                    {zh ? "游戏画风" : "Game Art Style"}
                  </label>
                  <select
                    id="ai-icon-style"
                    value={aiStyle}
                    onChange={(e) => setAiStyle(e.target.value as AiIconStyle)}
                    className="w-full rounded-lg border border-line bg-input px-3 py-2 text-sm text-ink focus:border-focus focus:outline-none"
                  >
                    {AI_ICON_STYLES.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {zh ? opt.zh : opt.en}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <span className="block text-xs font-medium text-ink-dim mb-2">
                  {zh ? "成图外框形态（Roblox Store 会裁成圆形）" : "Badge Frame Shape (Circle Safe)"}
                </span>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setAiShape("circle")}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                      aiShape === "circle"
                        ? "border-focus bg-raised text-ink"
                        : "border-line bg-surface text-ink-dim hover:border-ink-mute"
                    }`}
                  >
                    {zh ? "圆形徽章（Circular）" : "Circle Emblem"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAiShape("rounded-square")}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                      aiShape === "rounded-square"
                        ? "border-focus bg-raised text-ink"
                        : "border-line bg-surface text-ink-dim hover:border-ink-mute"
                    }`}
                  >
                    {zh ? "圆角方块卡片（Rounded）" : "Rounded Icon Card"}
                  </button>
                </div>
              </div>

              {aiStatusText && (
                <div className="rounded-xl border border-focus/40 bg-surface px-3.5 py-2.5 text-xs text-focus">
                  {aiStatusText}
                </div>
              )}

              {aiError && (
                <div
                  role="alert"
                  className="rounded-xl border border-danger/40 bg-danger/10 px-3.5 py-2.5 text-xs text-danger space-y-2"
                >
                  <p>{aiError.message}</p>
                  <div className="flex flex-wrap gap-2">
                    {aiError.needsLogin && (
                      <button
                        type="button"
                        onClick={() => Promise.resolve(getGF()?.login?.()).catch(() => {})}
                        className="rounded-lg bg-primary px-3 py-1 font-semibold text-on-primary"
                      >
                        {zh ? "Google 登录 (+5 积分)" : "Sign in (+5 Free Credits)"}
                      </button>
                    )}
                    {aiError.needsCredits && (
                      <button
                        type="button"
                        onClick={() => {
                          setUpgradePurpose("credits_only");
                          setUpgradeOpen(true);
                        }}
                        className="rounded-lg bg-primary px-3 py-1 font-semibold text-on-primary"
                      >
                        {zh ? "购买 $4.90 起步包 (150 积分)" : "Buy Starter Pack ($4.90 · 150 cr)"}
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => void handleGenerateAiPreview()}
                  disabled={aiBusy !== null}
                  className="flex-1 min-w-[200px] inline-flex items-center justify-center gap-2 rounded-xl border border-focus bg-raised px-4 py-3 text-sm font-semibold text-ink hover:brightness-110 transition disabled:opacity-50"
                >
                  <Sparkles className="h-4 w-4 text-focus" />
                  {aiBusy === "preview"
                    ? zh
                      ? "正在生成预览…"
                      : "Generating Preview…"
                    : zh
                      ? "免费生成带水印预览图 (2次/天)"
                      : "Generate Free Preview (2/day)"}
                </button>
                <button
                  type="button"
                  onClick={() => void handleUnlockCleanHd()}
                  disabled={aiBusy !== null}
                  className="flex-1 min-w-[210px] inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-on-primary hover:brightness-110 transition disabled:opacity-50"
                >
                  <Wand2 className="h-4 w-4" />
                  {aiBusy === "hd"
                    ? zh
                      ? "正在解锁 2K 无水印…"
                      : "Unlocking Clean 2K…"
                    : zh
                      ? `生成/解锁无水印 2K 高清 (${CLEAN_HD_CREDIT_COST} 积分)`
                      : `Clean 2K HD No Watermark (${CLEAN_HD_CREDIT_COST} cr)`}
                </button>
              </div>
            </div>
          ) : (
            <div className="lg:col-span-7 rounded-2xl border border-line bg-panel p-6 space-y-5">
              <h2 className="text-sm font-bold uppercase tracking-wider text-ink-dim">
                {zh ? "2. 自定义徽章文案、徽记与金属边框" : "2. Customize Text, Emblem & Metallic Rim"}
              </h2>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="badge-title-top"
                  className="block text-xs font-medium text-ink-dim mb-1.5"
                >
                  {zh ? "主标题（建议 3–10 字符）" : "Main Title (3–10 chars recommended)"}
                </label>
                <input
                  id="badge-title-top"
                  type="text"
                  maxLength={14}
                  value={titleTopInput}
                  onChange={(event) => setTitleTopInput(event.target.value.toUpperCase())}
                  placeholder="VIP"
                  className="w-full rounded-lg border border-line bg-input px-3 py-2 text-sm font-semibold text-ink focus:border-focus focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="badge-title-bottom"
                  className="block text-xs font-medium text-ink-dim mb-1.5"
                >
                  {zh ? "副标题（可选，如 PACK / BOOST）" : "Subtitle (optional, e.g. PACK / HATCH)"}
                </label>
                <input
                  id="badge-title-bottom"
                  type="text"
                  maxLength={14}
                  value={titleBottomInput}
                  onChange={(event) =>
                    setTitleBottomInput(event.target.value.toUpperCase())
                  }
                  placeholder={zh ? "留空仅显示单行" : "Optional second line"}
                  className="w-full rounded-lg border border-line bg-input px-3 py-2 text-sm font-semibold text-ink focus:border-focus focus:outline-none"
                />
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-ink-dim mb-2">
                {zh ? "徽记图形（Emblem）" : "Center Emblem"}
              </span>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {EMBLEM_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setEmblem(option.value)}
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                      emblem === option.value
                        ? "border-focus bg-raised text-ink"
                        : "border-line bg-surface text-ink-dim hover:text-ink"
                    }`}
                  >
                    {zh ? option.labelZh : option.labelEn}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-ink-dim mb-2">
                {zh ? "金属外圈（Rim Style）" : "Metallic Rim"}
              </span>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {RIM_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setRim(option.value)}
                    className={`flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                      rim === option.value
                        ? "border-focus bg-raised text-ink"
                        : "border-line bg-surface text-ink-dim hover:text-ink"
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: option.swatch }}
                    />
                    {zh ? option.labelZh : option.labelEn}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <span className="block text-xs font-medium text-ink-dim mb-1.5">
                  {zh ? "徽章形状" : "Badge Shape"}
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShape("circle")}
                    className={`rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
                      shape === "circle"
                        ? "border-focus bg-raised text-ink"
                        : "border-line bg-surface text-ink-dim"
                    }`}
                  >
                    {zh ? "圆形 Pass" : "Circle Pass"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShape("rounded-square")}
                    className={`rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
                      shape === "rounded-square"
                        ? "border-focus bg-raised text-ink"
                        : "border-line bg-surface text-ink-dim"
                    }`}
                  >
                    {zh ? "圆角商店卡" : "Shop Tile"}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="badge-primary-color"
                  className="block text-xs font-medium text-ink-dim mb-1.5"
                >
                  {zh ? "高光主色" : "Primary Glow Color"}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="badge-primary-color"
                    type="color"
                    value={safePrimary}
                    onChange={(event) => setPrimaryColor(event.target.value)}
                    className="h-9 w-12 cursor-pointer rounded border border-line bg-input p-0.5"
                  />
                  <span className="font-mono text-xs text-ink-dim uppercase">
                    {safePrimary}
                  </span>
                </div>
              </div>

              <div>
                <label
                  htmlFor="badge-secondary-color"
                  className="block text-xs font-medium text-ink-dim mb-1.5"
                >
                  {zh ? "深色底调" : "Deep Base Color"}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="badge-secondary-color"
                    type="color"
                    value={safeSecondary}
                    onChange={(event) => setSecondaryColor(event.target.value)}
                    className="h-9 w-12 cursor-pointer rounded border border-line bg-input p-0.5"
                  />
                  <span className="font-mono text-xs text-ink-dim uppercase">
                    {safeSecondary}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-5 pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={sunburst}
                  onChange={(event) => setSunburst(event.target.checked)}
                  className="h-4 w-4 rounded border-line accent-primary"
                />
                {zh ? "放射光芒（Sunburst Rays）" : "Sunburst Rays"}
              </label>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={glow}
                  onChange={(event) => setGlow(event.target.checked)}
                  className="h-4 w-4 rounded border-line accent-primary"
                />
                {zh ? "外圈光晕（Outer Rim Halo）" : "Outer Rim Halo"}
              </label>
            </div>
          </div>
          )}

          {/* Live Preview & Export */}
          <div className="lg:col-span-5 rounded-2xl border border-line bg-panel p-6 flex flex-col justify-between gap-5">
            <div>
              <div className="flex items-center justify-between gap-2 mb-3">
                <span className="text-xs font-bold uppercase tracking-wider text-ink-dim">
                  {studioMode === "ai" && aiPreviewUrl
                    ? aiHdCleanUrl
                      ? zh
                        ? "纯净 2K 去水印成图已就绪"
                        : "Clean 2K HD Unlocked"
                      : zh
                        ? "免费预览图（含品牌水印）"
                        : "Free Preview (Watermarked)"
                    : zh
                      ? "实时 512×512 透明底预览"
                      : "Live 512×512 Transparent Preview"}
                </span>
                <label className="flex items-center gap-1.5 text-[11px] text-ink-mute cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showCircleSafeZone}
                    onChange={(e) => setShowCircleSafeZone(e.target.checked)}
                    className="accent-[#00a2ff]"
                  />
                  {zh ? "480px 圆形安全区" : "480px Circle Crop"}
                </label>
              </div>

              <div className="grid place-items-center rounded-2xl border border-line bg-[radial-gradient(#262b38_1px,transparent_1px)] [background-size:14px_14px] bg-surface p-6">
                <div className="relative" style={{ width: "220px", height: "220px" }}>
                  <img
                    src={activeDisplaySrc}
                    alt={`${studioMode === "ai" ? aiCaption || "AI" : normalizedTop} Roblox Gamepass icon preview`}
                    width={220}
                    height={220}
                    className="h-52 w-52 select-none rounded-xl object-cover drop-shadow-2xl"
                  />
                  {showCircleSafeZone && (
                    <div
                      aria-hidden="true"
                      style={{
                        position: "absolute",
                        inset: "6px",
                        borderRadius: "9999px",
                        border: "2px dashed rgba(56, 189, 248, 0.85)",
                        pointerEvents: "none",
                      }}
                    />
                  )}
                </div>
              </div>

              {/* Simulated Roblox Store Pass Card */}
              <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-line bg-surface p-3">
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src={activeDisplaySrc}
                    alt=""
                    aria-hidden
                    width={44}
                    height={44}
                    className="h-11 w-11 shrink-0 rounded-full object-cover"
                  />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-ink">
                      {studioMode === "ai"
                        ? `${aiCaption || "AI Gamepass"} Pass`
                        : `${normalizedTop}${normalizedBottom ? ` ${normalizedBottom}` : ""} Pass`}
                    </p>
                    <p className="text-[11px] text-ink-mute">
                      {zh ? "Roblox 商店列表缩放效果预览" : "Roblox Store 44px Pass Tile Check"}
                    </p>
                  </div>
                </div>
                <span className="shrink-0 rounded-lg bg-success/20 px-3 py-1 text-xs font-bold text-success">
                  R$ 199
                </span>
              </div>
            </div>

            {exportError && (
              <p role="alert" className="text-xs text-danger">
                {exportError}
              </p>
            )}

            {studioMode === "ai" ? (
              <div className="space-y-2.5">
                {aiHdCleanUrl ? (
                  <>
                    <button
                      type="button"
                      onClick={() => void downloadAiIconPng(true)}
                      disabled={exportingPng}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-on-primary transition hover:brightness-110 disabled:opacity-50"
                    >
                      <Download className="h-4 w-4" />
                      {aiCutoutUrl
                        ? zh
                          ? "下载去水印透明 PNG (512×512)"
                          : "Download Clean Cutout PNG (512×512)"
                        : zh
                          ? "下载去水印 512×512 PNG（Creator Hub 就绪）"
                          : "Download Clean 512×512 PNG (No Watermark)"}
                    </button>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          void downloadRemotePng(
                            aiCutoutUrl ?? aiHdCleanUrl,
                            `${buildSafeBadgeSlug(aiCaption, aiStyle)}-2k-clean.png`
                          )
                        }
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink transition hover:border-focus"
                      >
                        <Download className="h-3.5 w-3.5 text-focus" />
                        {zh ? "下载 2K 原图 PNG" : "Download Clean 2K PNG"}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleAiCutout()}
                        disabled={aiBusy !== null}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-focus/60 bg-surface px-3 py-2 text-xs font-semibold text-focus transition hover:border-focus disabled:opacity-50"
                      >
                        <Eraser className="h-3.5 w-3.5" />
                        {aiBusy === "cutout"
                          ? zh
                            ? "抠图中…"
                            : "Cutting…"
                          : zh
                            ? `AI 透明抠图 (${CUTOUT_CREDIT_COST} 积分)`
                            : `AI Cutout (${CUTOUT_CREDIT_COST} cr)`}
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleUnlockCleanHd()}
                      disabled={aiBusy !== null}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-on-primary transition hover:brightness-110 disabled:opacity-50"
                    >
                      <Wand2 className="h-4 w-4" />
                      {zh
                        ? `解锁去水印 2K 高清导出 (${CLEAN_HD_CREDIT_COST} 积分 · $4.90 起)`
                        : `Unlock Clean 2K HD PNG (${CLEAN_HD_CREDIT_COST} cr · No Watermark)`}
                    </button>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => void downloadAiIconPng(false)}
                        disabled={!aiPreviewUrl || exportingPng}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink transition hover:border-focus disabled:opacity-45"
                      >
                        <Download className="h-3.5 w-3.5" />
                        {zh ? "免费下载水印预览图" : "Free Preview PNG"}
                      </button>
                      <Link
                        href="/editor?template=game-pass-shop"
                        className="inline-flex items-center justify-center rounded-xl border border-line bg-surface px-3 py-2 text-xs font-semibold text-focus transition hover:border-focus"
                      >
                        {zh ? "编辑商店 GUI →" : "Open Shop GUI →"}
                      </Link>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => void downloadBadgePng()}
                  disabled={exportingPng}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-on-primary transition hover:brightness-110 disabled:opacity-50"
                >
                  <Download className="h-4 w-4" />
                  {exportingPng
                    ? zh
                      ? "正在渲染 512×512 PNG…"
                      : "Rendering 512×512 PNG…"
                    : zh
                      ? "免费下载 512×512 PNG（直接上传 Roblox）"
                      : "Download Free 512×512 PNG"}
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={downloadBadgeSvg}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink transition hover:border-focus"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {zh ? "下载矢量 SVG" : "Download Vector SVG"}
                  </button>
                  <Link
                    href="/editor?template=game-pass-shop"
                    className="inline-flex items-center justify-center rounded-xl border border-line bg-surface px-3 py-2 text-xs font-semibold text-focus transition hover:border-focus"
                  >
                    {zh ? "编辑商店 GUI →" : "Open Shop GUI →"}
                  </Link>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Pro 48-Icon + Shop .rbxmx Upsell */}
        <section className="rounded-2xl border border-line bg-panel p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
          <div className="space-y-1.5 max-w-2xl">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/15 px-3 py-0.5 text-xs font-semibold text-focus">
              <Sparkles className="h-3.5 w-3.5" />
              {zh ? "Studio 全通包交付物" : "All-Access Studio Deliverable"}
            </span>
            <h2 className="text-xl font-bold text-ink">
              {zh
                ? "一次性打包下载全部 48 枚 Gamepass 图标 + 原生 Game Pass 商店 .rbxmx"
                : "Need Every Pass & Shop Badge Ready at Once? Grab All 48 Icons + Shop .rbxmx"}
            </h2>
            <p className="text-sm text-ink-dim">
              {zh
                ? "包含 12 枚通用高转化预设 + 36 枚按 Simulator / RPG / Tycoon / RNG / Obby / 塔防配好色的套装徽章，外加可直接拖进 StarterGui 的 Game Pass 商店 .rbxmx 模型与全部 6 套多界面 UI Kit。"
                : "Includes all 12 universal pass presets + 36 genre-matched badges (Simulator, RPG, Tycoon, RNG Aura, Obby, Tower Defense), a ready-to-import Game Pass Shop .rbxmx model, and all 6 multi-screen UI Kits."}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void downloadAllIconsPack()}
            disabled={downloadingPack}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-focus bg-raised px-5 py-3 text-sm font-semibold text-ink transition hover:bg-raised-hi disabled:opacity-50"
          >
            <Layers className="h-4 w-4 text-focus" />
            {downloadingPack
              ? zh
                ? "正在准备 48 枚图标包…"
                : "Preparing 48-Icon ZIP…"
              : zh
                ? "下载全部 48 枚图标 + 商店 .rbxmx"
                : "Download All 48 Icons + Shop .rbxmx"}
          </button>
        </section>
      </div>

      <ProUpgradeModal
        open={upgradeOpen}
        onClose={() => setUpgradeOpen(false)}
        contextTitle={
          upgradePurpose === "credits_only"
            ? zh
              ? "购买永久积分包 · 解锁无水印 2K 游戏图标导出（$4.90 起）"
              : "Get Permanent Credits — Clean 2K Gamepass Icons (From USD 4.90)"
            : zh
              ? "解锁全部 48 枚 Gamepass 图标包 + 全站 6 套 Studio .rbxmx Kit"
              : "Unlock All 48 Gamepass Icons + Game Pass Shop .rbxmx"
        }
        defaultPlan={upgradePurpose === "credits_only" ? "starter_rbxmx" : "pro_all_access"}
        purpose={upgradePurpose}
        returnPath={returnPath}
        locale={locale}
      />
    </>
  );
}
