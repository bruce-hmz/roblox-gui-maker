export const PAIRING_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
export const PAIRING_CODE_LENGTH = 6;
export const SESSION_TTL_MS = 30 * 60 * 1000;
export const STUDIO_ALIVE_WINDOW_MS = 35 * 1000;
export const MAX_PUSH_BYTES = 512 * 1024;
export const MAX_SCENE_NODES = 500;
export const DEFAULT_POLL_TIMEOUT_MS = 20_000;

export type SyncMode = "upsert" | "new";

export type SceneDocumentEnvelope = {
  format: "roblox-gui-maker";
  version: 1;
  scene: unknown[];
  exportedAt?: string;
};

export type StoredRevision = {
  rev: number;
  sceneId: string;
  mode: SyncMode;
  document: SceneDocumentEnvelope;
  pushedAt: number;
};

export type PollResult =
  | {
      status: "ok";
      paired: boolean;
      rev: number;
      sceneId: string;
      mode: SyncMode;
      document: SceneDocumentEnvelope;
      pushedAt: number;
    }
  | {
      status: "paired";
      paired: true;
      rev: number;
    }
  | {
      status: "idle";
      paired: boolean;
      rev: number;
    }
  | {
      status: "closed";
      paired: false;
      rev: number;
    };

export type SessionStatusSnapshot = {
  active: boolean;
  paired: boolean;
  studioConnected: boolean;
  rev: number;
  lastPushedAt: number | null;
};

export type PushValidationResult =
  | {
      ok: true;
      sceneId: string;
      mode: SyncMode;
      document: SceneDocumentEnvelope;
    }
  | {
      ok: false;
      status: number;
      error: string;
    };

const SCENE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const ALLOWED_CODE_CHARS = new Set(PAIRING_ALPHABET.split(""));

export function normalizePairingCode(raw: string): string | null {
  if (typeof raw !== "string") return null;
  let cleaned = raw.trim().toUpperCase().replace(/[\s-]+/g, "");
  if (cleaned.startsWith("RGM") && cleaned.length === 3 + PAIRING_CODE_LENGTH) {
    cleaned = cleaned.slice(3);
  }
  if (cleaned.length !== PAIRING_CODE_LENGTH) return null;
  for (let i = 0; i < cleaned.length; i++) {
    if (!ALLOWED_CODE_CHARS.has(cleaned[i]!)) return null;
  }
  return cleaned;
}

export function generatePairingCode(): string {
  const bytes = new Uint8Array(PAIRING_CODE_LENGTH);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < PAIRING_CODE_LENGTH; i++) {
    out += PAIRING_ALPHABET[bytes[i]! & 31]!;
  }
  return out;
}

export function generateToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i]!.toString(16).padStart(2, "0");
  }
  return out;
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function extractBearerToken(headerValue: string | null): string | null {
  if (!headerValue) return null;
  const match = /^Bearer\s+([A-Za-z0-9._-]{16,128})$/.exec(headerValue.trim());
  return match ? match[1]! : null;
}

export function validatePushPayload(rawText: string): PushValidationResult {
  const byteLength = new TextEncoder().encode(rawText).byteLength;
  if (byteLength === 0) {
    return { ok: false, status: 400, error: "Empty push payload." };
  }
  if (byteLength > MAX_PUSH_BYTES) {
    return {
      ok: false,
      status: 413,
      error: `Payload exceeds ${MAX_PUSH_BYTES} byte limit.`,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, status: 400, error: "Invalid JSON body." };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, status: 400, error: "Body must be a JSON object." };
  }

  const body = parsed as Record<string, unknown>;
  const rawMode = body.mode;
  let mode: SyncMode = "upsert";
  if (rawMode !== undefined) {
    if (rawMode !== "upsert" && rawMode !== "new") {
      return { ok: false, status: 400, error: "Invalid mode: expected 'upsert' or 'new'." };
    }
    mode = rawMode;
  }

  const rawSceneId = typeof body.sceneId === "string" ? body.sceneId.trim() : "default";
  if (!SCENE_ID_RE.test(rawSceneId)) {
    return { ok: false, status: 400, error: "Invalid sceneId format." };
  }

  const doc = body.document;
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
    return { ok: false, status: 400, error: "Missing 'document' object." };
  }
  const docObj = doc as Record<string, unknown>;
  if (docObj.format !== "roblox-gui-maker" || docObj.version !== 1) {
    return {
      ok: false,
      status: 400,
      error: "Expected roblox-gui-maker v1 document envelope.",
    };
  }
  if (!Array.isArray(docObj.scene) || docObj.scene.length === 0) {
    return { ok: false, status: 400, error: "Document scene must be a non-empty array." };
  }
  if (docObj.scene.length > MAX_SCENE_NODES) {
    return {
      ok: false,
      status: 413,
      error: `Scene exceeds ${MAX_SCENE_NODES} node limit.`,
    };
  }

  return {
    ok: true,
    sceneId: rawSceneId,
    mode,
    document: {
      format: "roblox-gui-maker",
      version: 1,
      scene: docObj.scene,
      ...(typeof docObj.exportedAt === "string" ? { exportedAt: docObj.exportedAt } : {}),
    },
  };
}

type Waiter = {
  since: number;
  hadPaired: boolean;
  resolve: (result: PollResult) => void;
  timer: ReturnType<typeof setTimeout>;
};

export class SyncSessionState {
  private active = false;
  private code = "";
  private pluginToken = "";
  private webToken: string | null = null;
  private paired = false;
  private rev = 0;
  private latest: StoredRevision | null = null;
  private createdAt = 0;
  private lastActivityAt = 0;
  private lastStudioPollAt = 0;
  private waiters = new Set<Waiter>();

  init(code: string, now = Date.now()): { code: string; pluginToken: string; expiresAt: number } {
    this.wakeAll({ status: "closed", paired: false, rev: this.rev });
    this.active = true;
    this.code = code;
    this.pluginToken = generateToken();
    this.webToken = null;
    this.paired = false;
    this.rev = 0;
    this.latest = null;
    this.createdAt = now;
    this.lastActivityAt = now;
    this.lastStudioPollAt = now;
    return {
      code: this.code,
      pluginToken: this.pluginToken,
      expiresAt: now + SESSION_TTL_MS,
    };
  }

  isExpired(now = Date.now()): boolean {
    if (!this.active) return true;
    return now - this.lastActivityAt > SESSION_TTL_MS;
  }

  private ensureActive(now: number): boolean {
    if (this.isExpired(now)) {
      if (this.active) this.close();
      return false;
    }
    return true;
  }

  authorizePlugin(token: string | null, now = Date.now()): boolean {
    if (!this.ensureActive(now) || !token) return false;
    return constantTimeEqual(token, this.pluginToken);
  }

  authorizeWeb(token: string | null, now = Date.now()): boolean {
    if (!this.ensureActive(now) || !token || !this.webToken) return false;
    return constantTimeEqual(token, this.webToken);
  }

  authorizeEither(token: string | null, now = Date.now()): "plugin" | "web" | null {
    if (!this.ensureActive(now) || !token) return null;
    if (constantTimeEqual(token, this.pluginToken)) return "plugin";
    if (this.webToken && constantTimeEqual(token, this.webToken)) return "web";
    return null;
  }

  pair(now = Date.now()):
    | { ok: true; code: string; webToken: string; studioConnected: boolean; rev: number }
    | { ok: false; status: number; error: string } {
    if (!this.ensureActive(now)) {
      return { ok: false, status: 404, error: "Pairing code not found or expired." };
    }
    const wasPaired = this.paired;
    this.webToken = generateToken();
    this.paired = true;
    this.lastActivityAt = now;

    // Wake studio waiters waiting for initial pairing notification
    if (!wasPaired) {
      for (const waiter of [...this.waiters]) {
        if (!waiter.hadPaired) {
          this.resolveWaiter(waiter, { status: "paired", paired: true, rev: this.rev });
        }
      }
    }

    return {
      ok: true,
      code: this.code,
      webToken: this.webToken,
      studioConnected: this.isStudioConnected(now),
      rev: this.rev,
    };
  }

  push(
    payload: { sceneId: string; mode: SyncMode; document: SceneDocumentEnvelope },
    now = Date.now()
  ):
    | { ok: true; rev: number; pushedAt: number; studioConnected: boolean }
    | { ok: false; status: number; error: string } {
    if (!this.ensureActive(now)) {
      return { ok: false, status: 410, error: "Sync session expired." };
    }
    this.rev += 1;
    this.lastActivityAt = now;
    const stored: StoredRevision = {
      rev: this.rev,
      sceneId: payload.sceneId,
      mode: payload.mode,
      document: payload.document,
      pushedAt: now,
    };
    this.latest = stored;

    for (const waiter of [...this.waiters]) {
      if (stored.rev > waiter.since) {
        this.resolveWaiter(waiter, {
          status: "ok",
          paired: this.paired,
          rev: stored.rev,
          sceneId: stored.sceneId,
          mode: stored.mode,
          document: stored.document,
          pushedAt: stored.pushedAt,
        });
      }
    }

    return {
      ok: true,
      rev: stored.rev,
      pushedAt: stored.pushedAt,
      studioConnected: this.isStudioConnected(now),
    };
  }

  poll(
    since: number,
    now = Date.now(),
    timeoutMs = DEFAULT_POLL_TIMEOUT_MS,
    clientSawPaired = false
  ): Promise<PollResult> {
    if (!this.ensureActive(now)) {
      return Promise.resolve({ status: "closed", paired: false, rev: this.rev });
    }
    this.lastActivityAt = now;
    this.lastStudioPollAt = now;

    if (this.latest && this.latest.rev > since) {
      return Promise.resolve({
        status: "ok",
        paired: this.paired,
        rev: this.latest.rev,
        sceneId: this.latest.sceneId,
        mode: this.latest.mode,
        document: this.latest.document,
        pushedAt: this.latest.pushedAt,
      });
    }

    if (this.paired && !clientSawPaired) {
      return Promise.resolve({
        status: "paired",
        paired: true,
        rev: this.rev,
      });
    }

    const boundedTimeout = Math.max(0, Math.min(timeoutMs, DEFAULT_POLL_TIMEOUT_MS));
    if (boundedTimeout === 0) {
      return Promise.resolve({
        status: "idle",
        paired: this.paired,
        rev: this.rev,
      });
    }

    return new Promise<PollResult>((resolve) => {
      const waiter: Waiter = {
        since,
        hadPaired: this.paired,
        resolve,
        timer: setTimeout(() => {
          this.waiters.delete(waiter);
          resolve(
            this.active
              ? { status: "idle", paired: this.paired, rev: this.rev }
              : { status: "closed", paired: false, rev: this.rev }
          );
        }, boundedTimeout),
      };
      this.waiters.add(waiter);
    });
  }

  status(now = Date.now()): SessionStatusSnapshot {
    if (!this.ensureActive(now)) {
      return {
        active: false,
        paired: false,
        studioConnected: false,
        rev: 0,
        lastPushedAt: null,
      };
    }
    return {
      active: true,
      paired: this.paired,
      studioConnected: this.isStudioConnected(now),
      rev: this.rev,
      lastPushedAt: this.latest ? this.latest.pushedAt : null,
    };
  }

  close(): void {
    this.active = false;
    this.paired = false;
    this.pluginToken = "";
    this.webToken = null;
    this.latest = null;
    this.wakeAll({ status: "closed", paired: false, rev: this.rev });
  }

  private isStudioConnected(now: number): boolean {
    return this.active && now - this.lastStudioPollAt <= STUDIO_ALIVE_WINDOW_MS;
  }

  private resolveWaiter(waiter: Waiter, result: PollResult): void {
    if (!this.waiters.delete(waiter)) return;
    clearTimeout(waiter.timer);
    waiter.resolve(result);
  }

  private wakeAll(result: PollResult): void {
    for (const waiter of [...this.waiters]) {
      this.resolveWaiter(waiter, result);
    }
  }
}
