import { classifyScreenType } from "../editor/ai/classify";
import { composeScene } from "../editor/ai/composer";
import { extractJsonObject } from "../editor/ai/provider";
import { parseGuiDesignSpec } from "../editor/ai/spec";
import { sanitizeScene } from "../editor/persistence";
import { getTemplate } from "../editor/templates";
import type { AiHandoff } from "../lib/ai-handoff";
import type { GenerateGuiResult } from "../lib/ai-client";
import { getGF, type GfAiRunResult } from "./gfs-global";

export const MAX_GFS_PROMPT_CHARS = 2000;
export const DEFAULT_AI_RUN_TIMEOUT_MS = 45_000;

const TEMPLATE_BY_SCREEN: Record<string, string> = {
  "main-menu": "main-menu",
  shop: "game-pass-shop",
  inventory: "inventory",
  hud: "health-bar",
  "daily-rewards": "daily-rewards",
  settings: "settings",
};

const RATE_LIMIT_CODES = new Set([
  "not_enough_credits",
  "rate_limited",
  "limit_reached",
  "free_limit",
  "free_quota_used",
  "free_network_used",
  "free_region_restricted",
  "upgrade_required",
  "login_required",
]);

function templateFallback(
  prompt: string,
  startedAt: number,
  warning: string
): GenerateGuiResult | null {
  const screenType = classifyScreenType(prompt);
  const template = getTemplate(TEMPLATE_BY_SCREEN[screenType] ?? "main-menu");
  if (!template) return null;
  return {
    ok: true,
    scene: template.scene,
    meta: {
      screenType,
      fallbackUsed: "template",
      warnings: [warning],
      latencyMs: Date.now() - startedAt,
    },
  };
}

function formatQuotaError(
  code: string,
  rawMessage: string | undefined,
  locale: "en" | "zh"
): string {
  const trimmed = typeof rawMessage === "string" ? rawMessage.trim() : "";
  if (trimmed && trimmed !== code && !/^http_\d+$/i.test(trimmed)) {
    return trimmed;
  }
  if (code === "login_required" || code === "free_quota_used" || code === "free_network_used") {
    return locale === "zh"
      ? "今日免登录免费额度（1 次/天）已用完，登录 Google 立得 5 次免费 AI 生成。"
      : "Free daily AI run used (1/day). Sign in with Google for +5 free AI runs or unlock Studio Pro.";
  }
  if (code === "not_enough_credits") {
    return locale === "zh"
      ? "AI 积分已用完，解锁 Studio Pro 获取永久积分与原生 .rbxmx 导出。"
      : "Out of AI credits. Unlock Studio Pro for 150+ credits & native .rbxmx export.";
  }
  return locale === "zh"
    ? "当前免费生成额度已达上限，请登录或解锁 Studio Pro 继续生成。"
    : "Free AI quota reached. Sign in or unlock Studio Pro for more generations.";
}

function formatFailureError(
  code: string,
  rawMessage: string | undefined,
  locale: "en" | "zh"
): string {
  const trimmed = typeof rawMessage === "string" ? rawMessage.trim() : "";
  if (
    code === "prompt_blocked" ||
    code === "prompt_review" ||
    code === "content_blocked" ||
    code === "content_blocked_limit" ||
    code === "bad_input"
  ) {
    if (trimmed && trimmed !== code) return trimmed;
    return locale === "zh"
      ? "提示词未通过校验（本次未扣费），请调整描述后重试。"
      : "That prompt couldn't be processed (not counted). Try rewording it and retry.";
  }
  if (code === "too_many_running" || code === "sift_busy") {
    if (trimmed && trimmed !== code) return trimmed;
    return locale === "zh"
      ? "当前已有生成任务在进行中，请稍候片刻再点击重试。"
      : "Another AI generation is still finishing — wait a moment and click Retry.";
  }
  if (code === "upstream_timeout") {
    return locale === "zh"
      ? "AI 服务响应超时（本次未计费，当前界面未改动），请点击重试。"
      : "AI generation timed out (not counted — your current GUI is unchanged). Click Retry to try again.";
  }
  if (code === "service_unavailable" || code === "ai_not_ready" || code === "paused") {
    return locale === "zh"
      ? "AI 生成服务暂时维护中（本次未扣费），请稍后重试。"
      : "AI generation is temporarily unavailable (not counted). Please try again shortly.";
  }
  if (trimmed && trimmed !== code && !/^http_\d+$/i.test(trimmed) && trimmed !== "failed") {
    return trimmed;
  }
  return locale === "zh"
    ? "AI 服务暂时繁忙（本次未计费，当前界面未改动），请点击重试。"
    : "The AI service is temporarily busy (not counted — your current GUI is unchanged). Click Retry to try again.";
}

function extractRawModelPayload(result: GfAiRunResult | null | undefined): unknown {
  if (!result) return null;

  if (result.data && typeof result.data === "object") {
    const d = result.data as Record<string, unknown>;
    if ("screenType" in d && "blocks" in d) return d;
    if (typeof d.output_text === "string") return extractJsonObject(d.output_text);
    // fal-ai/any-llm (OpenRouter cross-provider backup) returns { output: "<json>", reasoning, partial, error }
    if (typeof d.output === "string" && d.output.trim()) {
      const parsed = extractJsonObject(d.output);
      if (parsed) return parsed;
    }
    if (d.output && typeof d.output === "object" && !Array.isArray(d.output)) {
      const od = d.output as Record<string, unknown>;
      if ("screenType" in od && "blocks" in od) return od;
    }
    if (Array.isArray(d.output)) {
      for (const item of d.output as Array<{ content?: Array<{ text?: string }> }>) {
        if (!Array.isArray(item?.content)) continue;
        for (const part of item.content) {
          if (typeof part?.text === "string" && part.text.trim()) {
            const parsed = extractJsonObject(part.text);
            if (parsed) return parsed;
          }
        }
      }
    }
    if (Array.isArray(d.choices)) {
      const first = d.choices[0] as { message?: { content?: string }; text?: string } | undefined;
      const content = first?.message?.content ?? first?.text;
      if (typeof content === "string") return extractJsonObject(content);
    }
    if (Array.isArray(d.content)) {
      for (const part of d.content as Array<{ text?: string }>) {
        if (typeof part?.text === "string" && part.text.trim()) {
          const parsed = extractJsonObject(part.text);
          if (parsed) return parsed;
        }
      }
    }
    if (typeof d.text === "string") return extractJsonObject(d.text);
    if (typeof d.content === "string") return extractJsonObject(d.content);
  } else if (typeof result.data === "string") {
    return extractJsonObject(result.data);
  }

  if (Array.isArray(result.outputs)) {
    for (const out of result.outputs) {
      if (out?.data && typeof out.data === "object") {
        const od = out.data as Record<string, unknown>;
        if ("screenType" in od && "blocks" in od) return od;
      }
      if (typeof out?.text === "string" && out.text.trim()) {
        return extractJsonObject(out.text);
      }
    }
  }

  if (typeof result.text === "string" && result.text.trim()) {
    return extractJsonObject(result.text);
  }

  return null;
}

export function buildSceneFromGfsOutput(
  result: GfAiRunResult | null | undefined,
  startedAt = Date.now()
): { scene: unknown; meta: AiHandoff["meta"] } | null {
  try {
    const raw = extractRawModelPayload(result);
    if (!raw) return null;
    const parsed = parseGuiDesignSpec(raw);
    if (!parsed.ok) return null;
    const composed = composeScene(parsed.spec);
    const sanitized = sanitizeScene(composed);
    if (!sanitized || sanitized.length === 0) return null;
    return {
      scene: sanitized,
      meta: {
        screenType: parsed.spec.screenType,
        fallbackUsed: false,
        latencyMs: Date.now() - startedAt,
      },
    };
  } catch {
    return null;
  }
}

function runWithTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  if (!(timeoutMs > 0)) return promise;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      const err = new Error("AI generation timed out") as Error & { code?: string };
      err.code = "upstream_timeout";
      reject(err);
    }, timeoutMs);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export async function generateGuiScene(options: {
  prompt: string;
  locale?: "en" | "zh";
  timeoutMs?: number;
}): Promise<GenerateGuiResult> {
  const prompt = options.prompt.trim();
  const locale = options.locale === "zh" ? "zh" : "en";
  if (!prompt) {
    return { ok: false, rateLimited: false, reason: "empty_prompt", error: "empty_prompt" };
  }

  const startedAt = Date.now();
  const gf = getGF();
  if (!gf?.ai?.run) {
    const fb = templateFallback(prompt, startedAt, "gf_ai_unavailable");
    return (
      fb ?? {
        ok: false,
        rateLimited: false,
        reason: "ai_unavailable",
        error: formatFailureError("ai_not_ready", undefined, locale),
      }
    );
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_AI_RUN_TIMEOUT_MS;

  try {
    const result = await runWithTimeout(
      gf.ai.run("gui-editor", {
        request: prompt.slice(0, MAX_GFS_PROMPT_CHARS),
        lang: locale,
      }),
      timeoutMs
    );
    const built = buildSceneFromGfsOutput(result, startedAt);
    if (built) {
      return { ok: true, scene: built.scene, meta: built.meta };
    }
    return {
      ok: false,
      rateLimited: false,
      reason: "invalid_model_output",
      error:
        locale === "zh"
          ? "AI 返回的界面结构不完整（本次未计费，当前界面未改动），请点击重试。"
          : "AI returned an incomplete layout (not counted — your current GUI is unchanged). Click Retry to try again.",
    };
  } catch (err) {
    const e = err as { code?: string; message?: string };
    const code = e?.code ? String(e.code) : "";

    // Sandbox preview environment explicitly disables /_ai/run with not_in_preview
    if (code === "not_in_preview") {
      const fb = templateFallback(prompt, startedAt, "not_in_preview");
      if (fb) return fb;
    }

    if (RATE_LIMIT_CODES.has(code)) {
      return {
        ok: false,
        rateLimited: true,
        reason: code,
        error: formatQuotaError(code, e?.message, locale),
      };
    }

    const reason = code || "upstream_error";
    return {
      ok: false,
      rateLimited: false,
      reason,
      error: formatFailureError(reason, e?.message, locale),
    };
  }
}
