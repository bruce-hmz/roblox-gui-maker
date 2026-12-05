import { describe, expect, it, vi } from "vitest";
import type { SceneNode } from "./catalog";
import {
  disconnectStudioSession,
  normalizePairingCode,
  pairStudioSession,
  pushStudioScene,
} from "./studio-sync";

const MINI_SCENE: SceneNode[] = [
  {
    id: "root",
    cls: "ScreenGui",
    name: "TestGui",
    parentId: null,
    pos: { x: 0, y: 0 },
    size: { x: 1, y: 1 },
    color: "#0c0e17",
    transparency: 1,
    cornerRadius: 0,
    zindex: 0,
  },
  {
    id: "btn",
    cls: "TextButton",
    name: "PlayBtn",
    parentId: "root",
    pos: { x: 0.4, y: 0.45 },
    size: { x: 0.2, y: 0.1 },
    color: "#00a2ff",
    transparency: 0,
    cornerRadius: 8,
    zindex: 2,
    text: "Play",
  },
];

describe("studio-sync web client", () => {
  it("normalizes pairing codes identically to the relay", () => {
    expect(normalizePairingCode("rgm-k7m9p2")).toBe("K7M9P2");
    expect(normalizePairingCode(" k7m 9p2 ")).toBe("K7M9P2");
    expect(normalizePairingCode("000000")).toBeNull();
    expect(normalizePairingCode("12345")).toBeNull();
  });

  it("pairs with relay and pushes v1 scene document with Bearer token", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: "K7M9P2",
          webToken: "tok_0123456789abcdef0123456789abcdef",
          paired: true,
          studioConnected: true,
          rev: 0,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const paired = await pairStudioSession("rgm-k7m-9p2", {
      sceneId: "sc_test",
      relayUrl: "https://sync.example.test",
      fetchImpl: fetchMock,
    });
    expect(paired.ok).toBe(true);
    if (!paired.ok) return;
    expect(paired.session.code).toBe("K7M9P2");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://sync.example.test/v1/sessions/K7M9P2/pair",
      expect.objectContaining({ method: "POST" })
    );

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ ok: true, rev: 1, pushedAt: 1700000000000, studioConnected: true }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const pushed = await pushStudioScene(paired.session, MINI_SCENE, {
      relayUrl: "https://sync.example.test",
      fetchImpl: fetchMock,
    });
    expect(pushed).toEqual({
      ok: true,
      rev: 1,
      pushedAt: 1700000000000,
      studioConnected: true,
    });

    const pushCall = fetchMock.mock.calls[1]!;
    expect(pushCall[0]).toBe("https://sync.example.test/v1/sessions/K7M9P2/push");
    const init = pushCall[1]!;
    expect((init.headers as Record<string, string>).Authorization).toBe(
      "Bearer tok_0123456789abcdef0123456789abcdef"
    );
    const body = JSON.parse(String(init.body));
    expect(body.sceneId).toBe("sc_test");
    expect(body.mode).toBe("upsert");
    expect(body.document.format).toBe("roblox-gui-maker");
    expect(body.document.version).toBe(1);
    expect(body.document.scene).toHaveLength(2);
  });

  it("flags expired sessions cleanly on 401/410 and sends DELETE on disconnect", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "Sync session expired." }), { status: 410 })
    );
    const session = {
      code: "K7M9P2",
      webToken: "tok_0123456789abcdef0123456789abcdef",
      sceneId: "sc_test",
      mode: "upsert" as const,
      autoSync: true,
      rev: 2,
      studioConnected: true,
      lastPushedAt: null,
    };

    const res = await pushStudioScene(session, MINI_SCENE, {
      relayUrl: "https://sync.example.test",
      fetchImpl: fetchMock,
    });
    expect(res).toMatchObject({ ok: false, expired: true });

    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    await disconnectStudioSession(session, {
      relayUrl: "https://sync.example.test",
      fetchImpl: fetchMock,
    });
    expect(fetchMock.mock.calls[1]![0]).toBe("https://sync.example.test/v1/sessions/K7M9P2");
    expect(fetchMock.mock.calls[1]![1]!.method).toBe("DELETE");
  });
});
