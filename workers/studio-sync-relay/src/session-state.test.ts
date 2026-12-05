import { describe, expect, it } from "vitest";
import {
  MAX_PUSH_BYTES,
  MAX_SCENE_NODES,
  SESSION_TTL_MS,
  STUDIO_ALIVE_WINDOW_MS,
  SyncSessionState,
  constantTimeEqual,
  extractBearerToken,
  generatePairingCode,
  normalizePairingCode,
  validatePushPayload,
} from "./session-state";

const SAMPLE_DOC = {
  format: "roblox-gui-maker" as const,
  version: 1 as const,
  scene: [
    {
      id: "root",
      cls: "ScreenGui",
      name: "ShopGui",
      parentId: null,
      pos: { x: 0, y: 0 },
      size: { x: 1, y: 1 },
      color: "#0c0e17",
      transparency: 1,
      cornerRadius: 0,
      zindex: 0,
    },
  ],
};

describe("studio-sync-relay session state", () => {
  it("normalizes valid pairing codes and rejects ambiguous/malformed codes", () => {
    expect(normalizePairingCode("k7m9p2")).toBe("K7M9P2");
    expect(normalizePairingCode("  RGM-k7m-9p2  ")).toBe("K7M9P2");
    expect(normalizePairingCode("K7M 9P2")).toBe("K7M9P2");
    // Ambiguous characters 0, O, 1, I must be rejected (32-char power-of-two alphabet)
    expect(normalizePairingCode("K7M9O2")).toBeNull();
    expect(normalizePairingCode("K7M902")).toBeNull();
    expect(normalizePairingCode("K7M9I2")).toBeNull();
    expect(normalizePairingCode("K7M912")).toBeNull();
    expect(normalizePairingCode("K7M9$2")).toBeNull();
    expect(normalizePairingCode("SHORT")).toBeNull();
    expect(normalizePairingCode("TOOLONG99")).toBeNull();

    for (let i = 0; i < 40; i++) {
      const code = generatePairingCode();
      expect(normalizePairingCode(code)).toBe(code);
    }
  });

  it("enforces constant-time token comparison and Bearer parsing", () => {
    expect(constantTimeEqual("abcdef1234567890", "abcdef1234567890")).toBe(true);
    expect(constantTimeEqual("abcdef1234567890", "abcdef1234567891")).toBe(false);
    expect(constantTimeEqual("short", "longer")).toBe(false);
    expect(extractBearerToken("Bearer abcdef1234567890")).toBe("abcdef1234567890");
    expect(extractBearerToken("Basic abcdef1234567890")).toBeNull();
    expect(extractBearerToken("Bearer short")).toBeNull();
    expect(extractBearerToken(null)).toBeNull();
  });

  it("validates push payloads against schema, mode, sceneId, node cap, and byte cap", () => {
    const ok = validatePushPayload(
      JSON.stringify({ sceneId: "shop_main", mode: "upsert", document: SAMPLE_DOC })
    );
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.sceneId).toBe("shop_main");
      expect(ok.mode).toBe("upsert");
      expect(ok.document.scene).toHaveLength(1);
    }

    expect(validatePushPayload("").ok).toBe(false);
    expect(validatePushPayload("not-json").ok).toBe(false);
    expect(
      validatePushPayload(JSON.stringify({ mode: "drop", document: SAMPLE_DOC })).ok
    ).toBe(false);
    expect(
      validatePushPayload(JSON.stringify({ sceneId: "../evil", document: SAMPLE_DOC })).ok
    ).toBe(false);
    expect(
      validatePushPayload(
        JSON.stringify({ document: { format: "other", version: 1, scene: [{}] } })
      ).ok
    ).toBe(false);
    expect(
      validatePushPayload(
        JSON.stringify({
          document: {
            format: "roblox-gui-maker",
            version: 1,
            scene: Array.from({ length: MAX_SCENE_NODES + 1 }, (_, i) => ({ id: `n${i}` })),
          },
        })
      )
    ).toMatchObject({ ok: false, status: 413 });

    const oversized = "x".repeat(MAX_PUSH_BYTES + 10);
    expect(validatePushPayload(oversized)).toMatchObject({ ok: false, status: 413 });
  });

  it("wakes long-polling studio immediately on pair, push, and close", async () => {
    const state = new SyncSessionState();
    const t0 = 1_000_000;
    const init = state.init("K7M9P2", t0);
    expect(state.authorizePlugin(init.pluginToken, t0)).toBe(true);
    expect(state.authorizePlugin("wrong-token-1234567890", t0)).toBe(false);

    // 1. Studio starts long-poll waiting for pairing
    const pairWait = state.poll(0, t0 + 100, 5_000, false);
    const pairRes = state.pair(t0 + 200);
    expect(pairRes.ok).toBe(true);
    if (!pairRes.ok) return;
    expect(state.authorizeWeb(pairRes.webToken, t0 + 200)).toBe(true);

    const pairPoll = await pairWait;
    expect(pairPoll).toEqual({ status: "paired", paired: true, rev: 0 });

    // 2. Studio starts long-poll waiting for rev > 0
    const pushWait = state.poll(0, t0 + 300, 5_000, true);
    const pushRes = state.push(
      { sceneId: "main_hud", mode: "upsert", document: SAMPLE_DOC },
      t0 + 400
    );
    expect(pushRes).toMatchObject({ ok: true, rev: 1, studioConnected: true });

    const pushPoll = await pushWait;
    expect(pushPoll).toMatchObject({
      status: "ok",
      paired: true,
      rev: 1,
      sceneId: "main_hud",
      mode: "upsert",
    });

    // 3. Polling with stale since=0 returns immediately without waiting
    const immediate = await state.poll(0, t0 + 500, 5_000, true);
    expect(immediate.status).toBe("ok");

    // 4. Closing wakes pending pollers cleanly
    const closeWait = state.poll(1, t0 + 600, 5_000, true);
    state.close();
    expect(await closeWait).toEqual({ status: "closed", paired: false, rev: 1 });
    expect(state.status(t0 + 700).active).toBe(false);
  });

  it("tracks studio liveness and expires idle sessions after TTL", () => {
    const state = new SyncSessionState();
    const t0 = 5_000_000;
    const init = state.init("M4N8Q3", t0);
    expect(state.status(t0 + 1_000).studioConnected).toBe(true);
    expect(state.status(t0 + STUDIO_ALIVE_WINDOW_MS + 1).studioConnected).toBe(false);

    // Expired after SESSION_TTL_MS
    expect(state.isExpired(t0 + SESSION_TTL_MS + 1)).toBe(true);
    expect(state.authorizePlugin(init.pluginToken, t0 + SESSION_TTL_MS + 1)).toBe(false);
    expect(state.pair(t0 + SESSION_TTL_MS + 1)).toMatchObject({ ok: false, status: 404 });
  });
});
