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

const TEMPLATE_BY_SCREEN: Record<string, string> = {
  "main-menu": "main-menu",
  shop: "game-pass-shop",
  inventory: "inventory",
  hud: "health-bar",
  "daily-rewards": "daily-rewards",
  settings: "settings",
};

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

function extractRawModelPayload(result: GfAiRunResult | null | undefined): unknown {
  if (!result) return null;

  if (result.data && typeof result.data === "object") {
    const d = result.data as Record<string, unknown>;
    if ("screenType" in d && "blocks" in d) return d;
    if (typeof d.output_text === "string") return extractJsonObject(d.output_text);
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

export async function generateGuiScene(options: {
  prompt: string;
  locale?: "en" | "zh";
}): Promise<GenerateGuiResult> {
  const prompt = options.prompt.trim();
  const locale = options.locale === "zh" ? "zh" : "en";
  if (!prompt) {
    return { ok: false, rateLimited: false, error: "empty_prompt" };
  }

  const startedAt = Date.now();
  const gf = getGF();
  if (!gf?.ai?.run) {
    const fb = templateFallback(prompt, startedAt, "gf_ai_unavailable");
    return fb ?? { ok: false, rateLimited: false, error: "ai_unavailable" };
  }

  try {
    const result = await gf.ai.run("gui-editor", {
      request: prompt.slice(0, MAX_GFS_PROMPT_CHARS),
      lang: locale,
    });
    const built = buildSceneFromGfsOutput(result, startedAt);
    if (built) {
      return { ok: true, scene: built.scene, meta: built.meta };
    }
    const fb = templateFallback(prompt, startedAt, "invalid_model_output");
    return fb ?? { ok: false, rateLimited: false, error: "invalid_model_output" };
  } catch (err) {
    const e = err as { code?: string; message?: string };
    const code = e?.code || "";
    if (
      code === "not_enough_credits" ||
      code === "rate_limited" ||
      code === "limit_reached" ||
      code === "free_limit" ||
      code === "free_quota_used" ||
      code === "free_network_used" ||
      code === "login_required"
    ) {
      return {
        ok: false,
        rateLimited: true,
        error: e?.message || code,
      };
    }
    if (
      code === "prompt_blocked" ||
      code === "prompt_review" ||
      code === "bad_input" ||
      code === "too_many_running" ||
      code === "sift_busy"
    ) {
      return {
        ok: false,
        rateLimited: false,
        error: e?.message || code,
      };
    }
    const fb = templateFallback(prompt, startedAt, code || "upstream_error");
    return fb ?? { ok: false, rateLimited: false, error: code || "upstream_error" };
  }
}
