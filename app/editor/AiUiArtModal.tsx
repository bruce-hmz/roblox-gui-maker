"use client";

import { useEffect, useState } from "react";
import { Boxes, Download, Eye, EyeOff, ImagePlus, Sparkles, Wand2, X } from "lucide-react";
import { GfsAccountBar, useGfsAccount } from "../components/GfsAccountBar";
import {
  CLEAN_HD_CREDIT_COST,
  RGM_BRAND_WATERMARK,
  downloadRemotePng,
  formatAiProgressLabel,
  parseGfsAiError,
  renderExportPngBlob,
  runGfsAiImage,
  uploadImageSourceForAiEdit,
} from "../gfs-tools/gfs-art";
import { getGF } from "../gfs-tools/gfs-global";
import type { Locale } from "../i18n";
import { triggerBlobDownload } from "../lib/browser-io";
import { trackEvent } from "../lib/track";

type UiArtScreenType =
  | "shop-menu"
  | "inventory-grid"
  | "hud-bar"
  | "daily-rewards"
  | "main-title"
  | "battle-pass";

type UiArtStyle =
  | "cartoon-simulator"
  | "anime-slayer"
  | "dark-rpg"
  | "scifi-tech"
  | "cozy-pastel";

const UI_SCREEN_OPTIONS: Array<{ value: UiArtScreenType; en: string; zh: string }> = [
  { value: "shop-menu", en: "Game Shop / Store Panel", zh: "游戏商城 / 通行证面板" },
  { value: "inventory-grid", en: "Pet / Item Inventory", zh: "宠物 / 道具背包面板" },
  { value: "hud-bar", en: "Top & Bottom Game HUD", zh: "顶部金币与技能 HUD" },
  { value: "daily-rewards", en: "Daily Rewards Calendar", zh: "7 日签到奖励面板" },
  { value: "main-title", en: "Play / Main Title Card", zh: "主菜单开屏卡片" },
  { value: "battle-pass", en: "Season Battle Pass Track", zh: "赛季通行证奖励轨" },
];

const UI_STYLE_OPTIONS: Array<{ value: UiArtStyle; en: string; zh: string }> = [
  { value: "cartoon-simulator", en: "Cartoon Simulator 3D", zh: "卡通模拟器 3D 质感" },
  { value: "anime-slayer", en: "Anime Action Neon", zh: "二次元战斗炫彩" },
  { value: "dark-rpg", en: "Dark Medieval RPG", zh: "暗黑魔幻 RPG" },
  { value: "scifi-tech", en: "Cyber Sci-Fi Tech", zh: "科幻全息机械" },
  { value: "cozy-pastel", en: "Cozy Pastel Tycoon", zh: "温馨糖果大亨" },
];

const QUICK_ART_IDEAS = [
  "Glossy pet shop modal with sky-blue header banner, gold coin slots and chunky green buy buttons",
  "Glowing anime katana skill HUD with ornate crystal orb meters and dark metallic frames",
  "Wooden pirate RPG inventory chest frame with golden rivets and rarity item grid",
];

export interface AiUiArtModalProps {
  open: boolean;
  onClose: () => void;
  locale?: Locale;
  backdropUrl: string | null;
  backdropOpacity: number;
  onSetBackdrop: (url: string | null) => void;
  onSetBackdropOpacity: (opacity: number) => void;
  onInsertBackdropLayer: () => void;
  onExportRbxmx: () => void;
  onOpenCreditsUpgrade: () => void;
}

export function AiUiArtModal({
  open,
  onClose,
  locale = "en",
  backdropUrl,
  backdropOpacity,
  onSetBackdrop,
  onSetBackdropOpacity,
  onInsertBackdropLayer,
  onExportRbxmx,
  onOpenCreditsUpgrade,
}: AiUiArtModalProps) {
  const zh = locale === "zh";
  const account = useGfsAccount();

  const [uiType, setUiType] = useState<UiArtScreenType>("shop-menu");
  const [style, setStyle] = useState<UiArtStyle>("cartoon-simulator");
  const [concept, setConcept] = useState<string>(QUICK_ART_IDEAS[0]!);
  const [busy, setBusy] = useState<"preview" | "hd" | null>(null);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [errorBox, setErrorBox] = useState<{
    message: string;
    needsLogin?: boolean;
    needsCredits?: boolean;
  } | null>(null);

  const [previewRawUrl, setPreviewRawUrl] = useState<string | null>(null);
  const [previewWatermarkedUrl, setPreviewWatermarkedUrl] = useState<string | null>(null);
  const [cleanHdUrl, setCleanHdUrl] = useState<string | null>(null);
  const [exportingPng, setExportingPng] = useState(false);

  useEffect(() => {
    if (!previewRawUrl) {
      setPreviewWatermarkedUrl(null);
      return;
    }
    let cancelled = false;
    let objectUrl: string | null = null;
    void renderExportPngBlob({
      sourceUrl: previewRawUrl,
      width: 1280,
      height: 720,
      showWatermark: true,
      watermarkLabel: RGM_BRAND_WATERMARK,
    })
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setPreviewWatermarkedUrl(objectUrl);
        if (!cleanHdUrl) {
          onSetBackdrop(objectUrl);
        }
      })
      .catch(() => {
        if (!cancelled) setPreviewWatermarkedUrl(previewRawUrl);
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [previewRawUrl, cleanHdUrl]);

  if (!open) return null;

  async function handleGeneratePreview() {
    if (busy) return;
    const cleanConcept = concept.trim();
    if (!cleanConcept) {
      setErrorBox({
        message: zh
          ? "请输入 UI 面板主题或风格描述（例如：Candy pet shop with coin counter）。"
          : "Describe the illustrated Roblox UI art you want first.",
      });
      return;
    }
    setBusy("preview");
    setErrorBox(null);
    setStatusText(
      zh ? "正在通过 Kie.ai 生成高质感 UI 皮肤预览…" : "Generating illustrated UI skin preview via Kie.ai…"
    );
    trackEvent("ai_ui_art_preview_start", { uiType, style });
    try {
      const url = await runGfsAiImage({
        toolKey: "gui-art-preview",
        inputs: {
          ui_type: uiType,
          style,
          concept: cleanConcept.slice(0, 200),
        },
        onProgress: (job) => setStatusText(formatAiProgressLabel(job, locale)),
      });
      setCleanHdUrl(null);
      setPreviewRawUrl(url);
      setStatusText(
        zh
          ? "预览已就绪并已叠加到编辑器画布底图！免费下载含水印，10 积分解锁纯净 2K PNG。"
          : "Preview ready and applied as Canvas Backdrop! Unlock Clean 2K PNG for 10 credits."
      );
      await account.refresh();
    } catch (err) {
      const parsed = parseGfsAiError(err, locale);
      setErrorBox({
        message: parsed.message,
        needsLogin: parsed.needsLogin,
        needsCredits: parsed.needsCredits,
      });
      setStatusText(null);
    } finally {
      setBusy(null);
    }
  }

  async function handleUnlockCleanHd() {
    if (busy) return;
    const snap = await account.refresh();
    if (snap.credits < CLEAN_HD_CREDIT_COST) {
      onClose();
      onOpenCreditsUpgrade();
      return;
    }
    const cleanConcept = concept.trim();
    if (!cleanConcept && !previewRawUrl) return;
    setBusy("hd");
    setErrorBox(null);
    setStatusText(
      zh ? "正在去水印并导出纯净 2K UI 美术资产（10 积分）…" : "Rendering clean watermark-free 2K UI art (10 cr)…"
    );
    trackEvent("ai_ui_art_hd_unlock", { uiType, style, hasPreview: Boolean(previewRawUrl) });
    try {
      const source = previewRawUrl
        ? [await uploadImageSourceForAiEdit(previewRawUrl, "ui-art-preview.png")]
        : undefined;
      const hdUrl = await runGfsAiImage({
        toolKey: "gui-art-hd",
        inputs: {
          ui_type: uiType,
          style,
          concept: (cleanConcept || "Roblox stylized game UI artwork").slice(0, 200),
          ...(source ? { source } : {}),
        },
        onProgress: (job) => setStatusText(formatAiProgressLabel(job, locale)),
      });
      setCleanHdUrl(hdUrl);
      onSetBackdrop(hdUrl);
      setStatusText(
        zh
          ? "无水印 2K UI 美术资产已解锁！请下载 PNG 上传 Roblox Creator Hub，并添加到 .rbxmx 场景。"
          : "Clean 2K UI art unlocked! Download PNG for Creator Hub & pair it with your .rbxmx scene."
      );
      await account.refresh();
    } catch (err) {
      const parsed = parseGfsAiError(err, locale);
      if (parsed.needsCredits) {
        onClose();
        onOpenCreditsUpgrade();
      } else {
        setErrorBox({ message: parsed.message, needsLogin: parsed.needsLogin });
      }
      setStatusText(null);
    } finally {
      setBusy(null);
    }
  }

  async function handleDownloadPreviewPng() {
    if (!previewRawUrl || exportingPng) return;
    setExportingPng(true);
    try {
      const blob = await renderExportPngBlob({
        sourceUrl: previewRawUrl,
        width: 1280,
        height: 720,
        showWatermark: true,
        watermarkLabel: RGM_BRAND_WATERMARK,
      });
      triggerBlobDownload(blob, `roblox-${uiType}-${style}-preview.png`);
    } finally {
      setExportingPng(false);
    }
  }

  const displayUrl = cleanHdUrl ?? previewWatermarkedUrl ?? previewRawUrl;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-ui-art-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="relative w-full max-w-2xl rounded-2xl border border-line bg-panel p-6 shadow-2xl shadow-black/60 max-h-[92vh] overflow-y-auto space-y-4">
        <button
          type="button"
          onClick={onClose}
          disabled={busy !== null}
          aria-label={zh ? "关闭窗口" : "Close modal"}
          className="absolute right-4 top-4 grid h-8 w-8 place-items-center rounded-lg text-ink-mute transition hover:bg-raised hover:text-ink"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="pr-8">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/15 px-3 py-1 text-xs font-semibold text-focus">
            <Wand2 className="h-3.5 w-3.5" />
            {zh ? "AI 高质感游戏 UI 皮肤工坊 · Kie.ai" : "AI Illustrated UI Art Studio · Kie.ai"}
          </span>
          <h2 id="ai-ui-art-modal-title" className="mt-2 text-xl font-bold text-ink">
            {zh
              ? "生成精绘游戏 UI 美术（可作画布参考底图对齐按钮热区 + 导出 .rbxmx）"
              : "Generate Illustrated Roblox UI Art & Align Real ScreenGui Nodes"}
          </h2>
          <p className="mt-1 text-xs text-ink-dim leading-relaxed">
            {zh
              ? "告别单调纯色矩形框：先免费生成带品牌水印的 16:9 UI 原画叠进画布对着排按钮，满意后花 10 积分下载纯净 2K 去水印 PNG 与 .rbxmx 一起导入 Studio。"
              : "Upgrade beyond flat boxes: generate illustrated game UI artwork as a Canvas backdrop to align interactive TextButtons over, then export watermark-free 2K PNG + Studio .rbxmx."}
          </p>
        </div>

        <GfsAccountBar
          locale={locale}
          onBuyCredits={() => {
            onClose();
            onOpenCreditsUpgrade();
          }}
          freeQuotaNote={
            zh
              ? "每日 2 次免费水印预览 · 去水印 2K 高清 10 积分（约 $0.33/张）"
              : "2 free watermarked previews/day · Clean 2K HD costs 10 credits"
          }
        />

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="ui-art-type" className="block text-xs font-medium text-ink-dim mb-1">
              {zh ? "界面类型" : "UI Screen Layout"}
            </label>
            <select
              id="ui-art-type"
              value={uiType}
              onChange={(e) => setUiType(e.target.value as UiArtScreenType)}
              className="w-full rounded-lg border border-line bg-input px-3 py-2 text-xs text-ink"
            >
              {UI_SCREEN_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {zh ? opt.zh : opt.en}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="ui-art-style" className="block text-xs font-medium text-ink-dim mb-1">
              {zh ? "美术风格" : "Art Direction"}
            </label>
            <select
              id="ui-art-style"
              value={style}
              onChange={(e) => setStyle(e.target.value as UiArtStyle)}
              className="w-full rounded-lg border border-line bg-input px-3 py-2 text-xs text-ink"
            >
              {UI_STYLE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {zh ? opt.zh : opt.en}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <div className="flex flex-wrap gap-1.5 mb-1.5">
            {QUICK_ART_IDEAS.map((idea, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setConcept(idea)}
                className="rounded-lg border border-line bg-surface px-2.5 py-0.5 text-[11px] text-ink-dim hover:border-focus hover:text-ink transition"
              >
                {zh ? `示例 ${idx + 1}` : `Idea ${idx + 1}`}
              </button>
            ))}
          </div>
          <textarea
            rows={2}
            maxLength={200}
            value={concept}
            onChange={(e) => setConcept(e.target.value)}
            placeholder="Describe panels, borders, coin counters, tabs..."
            className="w-full rounded-lg border border-line bg-input px-3 py-2 text-xs text-ink focus:border-focus focus:outline-none"
          />
        </div>

        {statusText && (
          <div className="rounded-xl border border-focus/40 bg-surface px-3.5 py-2 text-xs text-focus">
            {statusText}
          </div>
        )}

        {errorBox && (
          <div
            role="alert"
            className="rounded-xl border border-danger/40 bg-danger/10 px-3.5 py-2 text-xs text-danger flex flex-wrap items-center justify-between gap-2"
          >
            <span>{errorBox.message}</span>
            <div className="flex gap-2">
              {errorBox.needsLogin && (
                <button
                  type="button"
                  onClick={() => Promise.resolve(getGF()?.login?.()).catch(() => {})}
                  className="rounded-lg bg-primary px-3 py-1 font-semibold text-on-primary"
                >
                  {zh ? "Google 登录 (+5 积分)" : "Sign in (+5 cr)"}
                </button>
              )}
              {errorBox.needsCredits && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenCreditsUpgrade();
                  }}
                  className="rounded-lg bg-primary px-3 py-1 font-semibold text-on-primary"
                >
                  {zh ? "买 $4.90 起步包" : "Buy Starter Pack ($4.90)"}
                </button>
              )}
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void handleGeneratePreview()}
            disabled={busy !== null}
            className="flex-1 min-w-[200px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-focus bg-raised px-4 py-2.5 text-xs font-semibold text-ink hover:brightness-110 transition disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5 text-focus" />
            {busy === "preview"
              ? zh
                ? "正在渲染 UI 美术预览…"
                : "Generating UI Preview…"
              : zh
                ? "免费生成水印预览 (2次/天)"
                : "Generate Free Preview (2/day)"}
          </button>
          <button
            type="button"
            onClick={() => void handleUnlockCleanHd()}
            disabled={busy !== null}
            className="flex-1 min-w-[200px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary px-4 py-2.5 text-xs font-semibold text-on-primary hover:brightness-110 transition disabled:opacity-50"
          >
            <Wand2 className="h-3.5 w-3.5" />
            {busy === "hd"
              ? zh
                ? "正在生成 2K 去水印…"
                : "Unlocking Clean 2K…"
              : zh
                ? `解锁去水印 2K PNG (${CLEAN_HD_CREDIT_COST} 积分)`
                : `Clean 2K UI Art PNG (${CLEAN_HD_CREDIT_COST} cr)`}
          </button>
        </div>

        {displayUrl && (
          <div className="rounded-xl border border-line bg-surface p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-ink">
                {cleanHdUrl
                  ? zh
                    ? "纯净 2K 去水印成图（可直接上传 Roblox Decal）"
                    : "Clean 2K UI Art Unlocked (No Watermark)"
                  : zh
                    ? "免费预览版（右下角带 Made with 水印）"
                    : "Free Watermarked Preview"}
              </span>
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-1.5 text-[11px] text-ink-dim">
                  <span>{zh ? "画布参考透明度:" : "Canvas Backdrop:"}</span>
                  <input
                    type="range"
                    min={0.15}
                    max={0.9}
                    step={0.05}
                    value={backdropOpacity}
                    onChange={(e) => onSetBackdropOpacity(Number(e.target.value))}
                    className="w-20 accent-[#00a2ff]"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => onSetBackdrop(backdropUrl ? null : displayUrl)}
                  className="inline-flex items-center gap-1 rounded-lg border border-line bg-panel px-2.5 py-1 text-[11px] font-medium text-ink hover:border-focus"
                >
                  {backdropUrl ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                  {backdropUrl
                    ? zh
                      ? "隐藏底图"
                      : "Hide on Canvas"
                    : zh
                      ? "显示到画布"
                      : "Show on Canvas"}
                </button>
              </div>
            </div>

            <div className="overflow-hidden rounded-lg border border-line aspect-video bg-panel">
              <img
                src={displayUrl}
                alt="AI Generated Roblox UI Artwork"
                width={1280}
                height={720}
                className="block h-full w-full object-cover"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              {cleanHdUrl ? (
                <button
                  type="button"
                  onClick={() =>
                    void downloadRemotePng(cleanHdUrl, `roblox-${uiType}-${style}-clean-2k.png`)
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-on-primary hover:brightness-110 transition"
                >
                  <Download className="h-3.5 w-3.5" />
                  {zh ? "下载去水印 2K PNG" : "Download Clean 2K PNG"}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleDownloadPreviewPng()}
                  disabled={exportingPng}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 py-2 text-xs font-semibold text-ink hover:border-focus transition"
                >
                  <Download className="h-3.5 w-3.5" />
                  {zh ? "免费下载水印预览 PNG" : "Free Watermarked Preview PNG"}
                </button>
              )}
              <button
                type="button"
                onClick={onInsertBackdropLayer}
                className="inline-flex items-center gap-1.5 rounded-xl border border-focus/50 bg-panel px-3.5 py-2 text-xs font-semibold text-focus hover:border-focus transition"
              >
                <ImagePlus className="h-3.5 w-3.5" />
                {zh ? "插入 ImageLabel 背景节点到场景" : "Insert ImageLabel Layer to Scene"}
              </button>
              <button
                type="button"
                onClick={onExportRbxmx}
                className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 py-2 text-xs font-semibold text-ink hover:border-focus transition"
              >
                <Boxes className="h-3.5 w-3.5 text-focus" />
                {zh ? "导出 Studio .rbxmx" : "Export Studio .rbxmx"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
