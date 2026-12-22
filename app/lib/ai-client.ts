import type { AiHandoff } from "./ai-handoff";
import { loadClientProStatus } from "./pro-client";

export type GenerateGuiResult =
  | {
      ok: true;
      scene: unknown;
      meta: AiHandoff["meta"];
    }
  | {
      ok: false;
      rateLimited: boolean;
      error: string;
      reason?: string;
    };

export async function generateGuiScene(options: {
  prompt: string;
  locale?: "en" | "zh";
}): Promise<GenerateGuiResult> {
  const prompt = options.prompt.trim();
  const locale = options.locale === "zh" ? "zh" : "en";
  if (!prompt) {
    return { ok: false, rateLimited: false, error: "empty_prompt" };
  }

  const proToken = loadClientProStatus()?.token;
  const response = await fetch("/api/generate-gui", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(proToken ? { "x-pro-token": proToken } : {}),
    },
    body: JSON.stringify({ prompt, locale }),
  });

  const data = (await response.json().catch(() => null)) as {
    scene?: unknown;
    meta?: AiHandoff["meta"];
    error?: string;
    upgradeSuggested?: boolean;
  } | null;

  if (response.status === 429 || data?.upgradeSuggested) {
    return {
      ok: false,
      rateLimited: true,
      error: data?.error ?? "rate_limited",
    };
  }

  if (!response.ok || !data?.scene || !data?.meta) {
    return {
      ok: false,
      rateLimited: false,
      error: data?.error ?? `HTTP ${response.status}`,
    };
  }

  return {
    ok: true,
    scene: data.scene,
    meta: data.meta,
  };
}
