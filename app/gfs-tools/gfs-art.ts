import type { Locale } from "../i18n";
import { getGF, type GfAiProgressJob } from "./gfs-global";

export const RGM_BRAND_WATERMARK = "Made with robloxguimaker.app";
export const CLEAN_HD_CREDIT_COST = 10;
export const CUTOUT_CREDIT_COST = 5;

export interface ParsedGfsAiError {
  code: string;
  message: string;
  needsLogin: boolean;
  needsCredits: boolean;
}

export function isGfsAiRuntimeAvailable(): boolean {
  const gf = getGF();
  return Boolean(gf?.ai?.run);
}

export function parseGfsAiError(err: unknown, locale: Locale): ParsedGfsAiError {
  const zh = locale === "zh";
  const record =
    typeof err === "object" && err !== null ? (err as Record<string, unknown>) : {};
  const code = String(record.code ?? record.error ?? "unknown_error").trim();
  const reason = String(record.reason ?? "").trim();
  const serverMessage =
    typeof record.message === "string" ? record.message.trim() : "";

  if (code === "login_required") {
    return {
      code,
      needsLogin: true,
      needsCredits: false,
      message: zh
        ? "免费预览次数已用完。请用 Google 登录免费领取 5 积分，或购买 $4.90 起步积分包解锁无限预览与无水印高清导出。"
        : "Daily free preview limit reached. Sign in with Google for 5 free bonus credits, or unlock the USD 4.90 Starter Pack.",
    };
  }

  if (code === "not_enough_credits") {
    return {
      code,
      needsLogin: false,
      needsCredits: true,
      message: zh
        ? "积分不足。购买 USD 4.90 起步积分包（150 永久积分，无订阅）即可解锁去水印 2K 高清导出与 .rbxmx 打包。"
        : "Not enough credits. Unlock the USD 4.90 Starter Pack (150 permanent credits, no subscription) for watermark-free 2K HD exports.",
    };
  }

  if (code === "free_quota_used" || code === "free_network_used") {
    return {
      code,
      needsLogin: false,
      needsCredits: true,
      message: zh
        ? "今日免费 AI 生成额度已达上限。登录领 5 积分或解锁 USD 4.90 永久积分包继续生成。"
        : "Free daily AI preview limit reached. Sign in or unlock permanent credits from USD 4.90 to continue.",
    };
  }

  if (code === "free_region_restricted") {
    return {
      code,
      needsLogin: false,
      needsCredits: true,
      message: zh
        ? "当前地区暂不提供免费次数，购买 USD 4.90 起步积分包即可正常使用。"
        : "Free trials are unavailable in your region. Purchase credits from USD 4.90 to generate.",
    };
  }

  if (
    code === "prompt_blocked" ||
    code === "prompt_review" ||
    code === "content_blocked"
  ) {
    return {
      code,
      needsLogin: false,
      needsCredits: false,
      message:
        serverMessage ||
        (zh
          ? "输入内容未通过安全审核（未扣积分）。请更换更健康、明确的游戏美术描述后再试。"
          : "Prompt did not pass safety screening (no credits charged). Please adjust your description to safe game-art wording."),
    };
  }

  if (code === "bad_input" && reason === "content_flagged") {
    return {
      code,
      needsLogin: false,
      needsCredits: false,
      message: zh
        ? "生成结果未通过安全审核（已自动全额退还积分）。请更换描述后再试。"
        : "Generated output was filtered by safety moderation (credits refunded). Try a different prompt.",
    };
  }

  if (code === "content_blocked_limit" || code === "too_many_running") {
    return {
      code,
      needsLogin: false,
      needsCredits: false,
      message:
        serverMessage ||
        (zh
          ? "请求过于频繁或当日拦截次数已达上限，请稍后再试。"
          : "Too many active requests or daily moderation cap reached. Please wait a moment and try again."),
    };
  }

  if (code === "ai_paused" || code === "ai_not_ready") {
    return {
      code,
      needsLogin: false,
      needsCredits: false,
      message: zh
        ? "AI 生图服务正在维护，你仍可免费使用本地手动模板导出。"
        : "Cloud AI art generation is temporarily unavailable. Manual local design tools remain free to use.",
    };
  }

  return {
    code,
    needsLogin: false,
    needsCredits: false,
    message:
      serverMessage ||
      (err instanceof Error && err.message) ||
      (zh
        ? "AI 生图请求失败（未成功结果不扣费），请稍后重试。"
        : "AI generation failed (credits are refunded on failed runs). Please try again."),
  };
}

export function drawCornerWatermark(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  label: string = RGM_BRAND_WATERMARK
): void {
  const fontSize = Math.max(12, Math.round(Math.min(width, height) * 0.032));
  const padX = Math.round(fontSize * 0.85);
  const padY = Math.round(fontSize * 0.45);
  const dotRadius = Math.max(3, Math.round(fontSize * 0.24));
  const dotGap = Math.round(fontSize * 0.48);
  const margin = Math.max(12, Math.round(Math.min(width, height) * 0.035));

  ctx.save();
  ctx.font = `700 ${fontSize}px Inter, system-ui, -apple-system, sans-serif`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";

  const textWidth = ctx.measureText(label).width;
  const pillWidth = Math.round(padX * 2 + dotRadius * 2 + dotGap + textWidth);
  const pillHeight = Math.round(fontSize + padY * 2);
  const x = Math.max(margin, width - margin - pillWidth);
  const y = Math.max(margin, height - margin - pillHeight);
  const radius = Math.min(12, Math.round(pillHeight / 2));

  ctx.beginPath();
  ctx.roundRect(x, y, pillWidth, pillHeight, radius);
  ctx.fillStyle = "rgba(13, 16, 23, 0.82)";
  ctx.fill();
  ctx.lineWidth = Math.max(1, Math.round(fontSize * 0.08));
  ctx.strokeStyle = "rgba(255, 255, 255, 0.26)";
  ctx.stroke();

  const centerY = y + pillHeight / 2;
  const dotX = x + padX + dotRadius;
  ctx.beginPath();
  ctx.arc(dotX, centerY, dotRadius, 0, Math.PI * 2);
  ctx.fillStyle = "#38bdf8";
  ctx.fill();

  ctx.fillStyle = "#f8fafc";
  ctx.fillText(label, dotX + dotRadius + dotGap, centerY + 0.5);
  ctx.restore();
}

export async function loadCanvasImage(sourceUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (/^https?:\/\//i.test(sourceUrl)) {
      img.crossOrigin = "anonymous";
    }
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(new Error(`Failed to load generated image: ${sourceUrl}`));
    img.src = sourceUrl;
  });
}

export function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): void {
  if (srcW <= 0 || srcH <= 0) return;
  const scale = Math.max(dstW / srcW, dstH / srcH);
  const drawW = srcW * scale;
  const drawH = srcH * scale;
  const dx = (dstW - drawW) / 2;
  const dy = (dstH - drawH) / 2;
  ctx.drawImage(img, dx, dy, drawW, drawH);
}

export async function renderExportPngBlob(options: {
  sourceUrl: string;
  width: number;
  height: number;
  circleCrop?: boolean;
  showWatermark: boolean;
  watermarkLabel?: string;
}): Promise<Blob> {
  const {
    sourceUrl,
    width,
    height,
    circleCrop = false,
    showWatermark,
    watermarkLabel = RGM_BRAND_WATERMARK,
  } = options;
  const img = await loadCanvasImage(sourceUrl);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not initialize 2D canvas context for export.");
  }

  ctx.clearRect(0, 0, width, height);
  ctx.save();
  if (circleCrop) {
    const r = Math.min(width, height) / 2;
    ctx.beginPath();
    ctx.arc(width / 2, height / 2, r, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
  }
  const srcW = img.naturalWidth || width;
  const srcH = img.naturalHeight || height;
  drawCoverImage(ctx, img, srcW, srcH, width, height);
  ctx.restore();

  if (showWatermark) {
    drawCornerWatermark(ctx, width, height, watermarkLabel);
  }

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error("Canvas PNG encoding failed."));
        return;
      }
      resolve(blob);
    }, "image/png");
  });
}

export async function uploadImageSourceForAiEdit(
  sourceUrl: string,
  filename: string = "preview-source.png"
): Promise<string> {
  const gf = getGF();
  if (!gf?.ai?.upload) {
    throw new Error("Image upload runtime is unavailable.");
  }

  const response = await fetch(sourceUrl);
  if (!response.ok) {
    throw new Error(`Failed to fetch preview image (${response.status}) for HD cleanup.`);
  }
  const rawBlob = await response.blob();
  const safeType =
    rawBlob.type === "image/png" || rawBlob.type === "image/jpeg"
      ? rawBlob.type
      : "image/png";
  const uploadBlob =
    rawBlob.type === safeType ? rawBlob : new Blob([rawBlob], { type: safeType });
  const file =
    typeof File !== "undefined"
      ? new File([uploadBlob], filename, { type: safeType })
      : uploadBlob;

  const uploaded = await gf.ai.upload(file);
  if (!uploaded?.url) {
    throw new Error("Upload succeeded without returning an asset URL.");
  }
  return uploaded.url;
}

export async function runGfsAiImage(options: {
  toolKey: string;
  inputs: Record<string, unknown>;
  variant?: string;
  onProgress?: (job: GfAiProgressJob) => void;
}): Promise<string> {
  const gf = getGF();
  if (!gf?.ai?.run) {
    const missingErr = new Error("Cloud AI image generation requires live runtime.");
    (missingErr as Error & { code?: string }).code = "ai_not_ready";
    throw missingErr;
  }

  const result = await gf.ai.run(
    options.toolKey,
    options.inputs,
    options.onProgress,
    options.variant ? { variant: options.variant } : undefined
  );
  const firstImage = result?.outputs?.find(
    (item) => item?.type === "image" && typeof item.url === "string" && item.url.trim() !== ""
  );
  if (!firstImage?.url) {
    throw new Error("AI generation completed without returning an image output.");
  }
  return firstImage.url;
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadRemotePng(url: string, filename: string): Promise<void> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch PNG (${res.status}).`);
  }
  const blob = await res.blob();
  triggerBlobDownload(blob, filename);
}

export function formatAiProgressLabel(job: GfAiProgressJob, locale: Locale): string {
  const zh = locale === "zh";
  const secs =
    typeof job.stage_seconds_left === "number" && job.stage_seconds_left > 0
      ? Math.ceil(job.stage_seconds_left)
      : null;

  if (job.lane === "slow" && secs !== null) {
    return zh
      ? `免费体验通道排队中（约 ${secs}s）· 付费积分免排队`
      : `Free queue (${secs}s left) · Paid credits skip waiting`;
  }
  if (job.status === "queued" || job.stage === "queue") {
    return zh ? "正在进入 Kie.ai 渲染队列…" : "Queued for Kie.ai studio render…";
  }
  if (job.status === "running") {
    return zh
      ? "正在用 Kie.ai Nano Banana 绘制高清游戏美术…"
      : "Rendering game-ready art via Kie.ai…";
  }
  return zh ? "正在处理并安全审核成图…" : "Finalizing & verifying artwork…";
}
