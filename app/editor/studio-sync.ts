import type { SceneNode } from "./catalog";
import { serializeSceneDocument } from "./persistence";

export const DEFAULT_STUDIO_SYNC_URL = "https://sync.robloxguimaker.app";
export const STUDIO_SYNC_STORAGE_KEY = "rgm_studio_sync_session_v1";

const PAIRING_ALPHABET = new Set("23456789ABCDEFGHJKLMNPQRSTUVWXYZ".split(""));
const PAIRING_CODE_LENGTH = 6;
const REQUEST_TIMEOUT_MS = 12_000;

export type StudioSyncMode = "upsert" | "new";

export type StudioSyncSession = {
  code: string;
  webToken: string;
  sceneId: string;
  mode: StudioSyncMode;
  autoSync: boolean;
  rev: number;
  studioConnected: boolean;
  lastPushedAt: number | null;
};

export type PairStudioResult =
  | { ok: true; session: StudioSyncSession }
  | { ok: false; error: string };

export type PushStudioResult =
  | { ok: true; rev: number; pushedAt: number; studioConnected: boolean }
  | { ok: false; expired: boolean; error: string };

export function getStudioSyncRelayUrl(): string {
  const configured =
    typeof process !== "undefined" ? process.env.NEXT_PUBLIC_STUDIO_SYNC_URL : undefined;
  const trimmed = configured?.trim();
  return trimmed ? trimmed.replace(/\/+$/, "") : DEFAULT_STUDIO_SYNC_URL;
}

export function normalizePairingCode(raw: string): string | null {
  if (typeof raw !== "string") return null;
  let cleaned = raw.trim().toUpperCase().replace(/[\s-]+/g, "");
  if (cleaned.startsWith("RGM") && cleaned.length === 3 + PAIRING_CODE_LENGTH) {
    cleaned = cleaned.slice(3);
  }
  if (cleaned.length !== PAIRING_CODE_LENGTH) return null;
  for (let i = 0; i < cleaned.length; i++) {
    if (!PAIRING_ALPHABET.has(cleaned[i]!)) return null;
  }
  return cleaned;
}

export function createSceneSyncId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return "sc_" + crypto.randomUUID().replace(/-/g, "").slice(0, 12);
  }
  return "sc_" + Math.random().toString(36).slice(2, 14);
}

export function loadStoredSyncSession(): StudioSyncSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(STUDIO_SYNC_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StudioSyncSession>;
    const code = normalizePairingCode(parsed.code ?? "");
    if (!code || typeof parsed.webToken !== "string" || parsed.webToken.length < 16) {
      return null;
    }
    return {
      code,
      webToken: parsed.webToken,
      sceneId:
        typeof parsed.sceneId === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(parsed.sceneId)
          ? parsed.sceneId
          : createSceneSyncId(),
      mode: parsed.mode === "new" ? "new" : "upsert",
      autoSync: parsed.autoSync === true,
      rev: typeof parsed.rev === "number" && Number.isFinite(parsed.rev) ? parsed.rev : 0,
      studioConnected: parsed.studioConnected !== false,
      lastPushedAt:
        typeof parsed.lastPushedAt === "number" && Number.isFinite(parsed.lastPushedAt)
          ? parsed.lastPushedAt
          : null,
    };
  } catch {
    return null;
  }
}

export function saveStoredSyncSession(session: StudioSyncSession | null): void {
  if (typeof window === "undefined") return;
  try {
    if (!session) {
      window.sessionStorage.removeItem(STUDIO_SYNC_STORAGE_KEY);
      return;
    }
    window.sessionStorage.setItem(STUDIO_SYNC_STORAGE_KEY, JSON.stringify(session));
  } catch {
    /* ignore storage quota/privacy restrictions */
  }
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  fetchImpl: typeof fetch = fetch
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function pairStudioSession(
  rawCode: string,
  options?: {
    sceneId?: string;
    relayUrl?: string;
    fetchImpl?: typeof fetch;
  }
): Promise<PairStudioResult> {
  const code = normalizePairingCode(rawCode);
  if (!code) {
    return {
      ok: false,
      error: "Enter the 6-character code shown in Roblox Studio (e.g. K7M9P2).",
    };
  }

  const base = (options?.relayUrl ?? getStudioSyncRelayUrl()).replace(/\/+$/, "");
  try {
    const res = await fetchWithTimeout(
      `${base}/v1/sessions/${encodeURIComponent(code)}/pair`,
      { method: "POST" },
      options?.fetchImpl
    );
    const body = (await res.json().catch(() => null)) as
      | { code?: string; webToken?: string; studioConnected?: boolean; rev?: number; error?: string }
      | null;
    if (!res.ok || !body?.webToken) {
      return {
        ok: false,
        error: body?.error || `Could not pair with code ${code} (HTTP ${res.status}).`,
      };
    }
    return {
      ok: true,
      session: {
        code: body.code || code,
        webToken: body.webToken,
        sceneId: options?.sceneId || createSceneSyncId(),
        mode: "upsert",
        autoSync: false,
        rev: typeof body.rev === "number" ? body.rev : 0,
        studioConnected: body.studioConnected !== false,
        lastPushedAt: null,
      },
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === "AbortError";
    return {
      ok: false,
      error: isAbort
        ? "Sync relay timed out — check your internet connection."
        : "Could not reach sync.robloxguimaker.app.",
    };
  }
}

export async function pushStudioScene(
  session: StudioSyncSession,
  scene: SceneNode[],
  options?: {
    serializedDocument?: string;
    relayUrl?: string;
    fetchImpl?: typeof fetch;
  }
): Promise<PushStudioResult> {
  const base = (options?.relayUrl ?? getStudioSyncRelayUrl()).replace(/\/+$/, "");
  const docJson = options?.serializedDocument ?? serializeSceneDocument(scene);
  const body = `{"sceneId":${JSON.stringify(session.sceneId)},"mode":${JSON.stringify(
    session.mode
  )},"document":${docJson}}`;

  try {
    const res = await fetchWithTimeout(
      `${base}/v1/sessions/${encodeURIComponent(session.code)}/push`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.webToken}`,
        },
        body,
      },
      options?.fetchImpl
    );
    const parsed = (await res.json().catch(() => null)) as
      | { ok?: boolean; rev?: number; pushedAt?: number; studioConnected?: boolean; error?: string }
      | null;

    if (res.status === 401 || res.status === 404 || res.status === 410) {
      return {
        ok: false,
        expired: true,
        error: parsed?.error || "Studio sync session expired. Reconnect in Studio for a new code.",
      };
    }
    if (!res.ok || !parsed?.ok) {
      return {
        ok: false,
        expired: false,
        error: parsed?.error || `Push failed (HTTP ${res.status}).`,
      };
    }
    return {
      ok: true,
      rev: typeof parsed.rev === "number" ? parsed.rev : session.rev + 1,
      pushedAt: typeof parsed.pushedAt === "number" ? parsed.pushedAt : Date.now(),
      studioConnected: parsed.studioConnected !== false,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === "AbortError";
    return {
      ok: false,
      expired: false,
      error: isAbort
        ? "Push timed out — try again."
        : "Network error pushing to sync.robloxguimaker.app.",
    };
  }
}

export async function disconnectStudioSession(
  session: StudioSyncSession,
  options?: {
    relayUrl?: string;
    fetchImpl?: typeof fetch;
  }
): Promise<void> {
  const base = (options?.relayUrl ?? getStudioSyncRelayUrl()).replace(/\/+$/, "");
  try {
    await fetchWithTimeout(
      `${base}/v1/sessions/${encodeURIComponent(session.code)}`,
      {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${session.webToken}`,
        },
      },
      options?.fetchImpl
    );
  } catch {
    /* best-effort disconnect */
  }
}
