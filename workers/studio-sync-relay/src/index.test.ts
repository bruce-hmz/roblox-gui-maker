import { describe, expect, it } from "vitest";
import worker, { SyncSessionDO, type Env } from "./index";

function createTestEnv(): Env {
  const instances = new Map<string, SyncSessionDO>();
  return {
    SYNC_SESSIONS: {
      idFromName(name: string) {
        return name;
      },
      get(id: unknown) {
        const key = String(id);
        let obj = instances.get(key);
        if (!obj) {
          obj = new SyncSessionDO({
            storage: {
              async setAlarm() {},
            },
          });
          instances.set(key, obj);
        }
        return obj;
      },
    },
  };
}

describe("studio-sync-relay HTTP worker + DO end-to-end", () => {
  it("runs full session -> pair -> long-poll -> push -> status -> delete lifecycle with CORS enforcement", async () => {
    const env = createTestEnv();

    // Health check
    const health = await worker.fetch(new Request("https://sync.robloxguimaker.app/health"), env);
    expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({ ok: true, version: 1 });

    // CORS rejects untrusted Origin on preflight and allows robloxguimaker.app
    const evilPreflight = await worker.fetch(
      new Request("https://sync.robloxguimaker.app/v1/sessions/K7M9P2/pair", {
        method: "OPTIONS",
        headers: { Origin: "https://evil.example" },
      }),
      env
    );
    expect(evilPreflight.status).toBe(403);

    const goodPreflight = await worker.fetch(
      new Request("https://sync.robloxguimaker.app/v1/sessions/K7M9P2/pair", {
        method: "OPTIONS",
        headers: { Origin: "https://robloxguimaker.app" },
      }),
      env
    );
    expect(goodPreflight.status).toBe(204);
    expect(goodPreflight.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://robloxguimaker.app"
    );

    // 1. Studio creates session
    const createRes = await worker.fetch(
      new Request("https://sync.robloxguimaker.app/v1/sessions", { method: "POST" }),
      env
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { code: string; pluginToken: string };
    expect(created.code).toHaveLength(6);
    expect(created.pluginToken.length).toBeGreaterThanOrEqual(32);

    // 2. Web pairs using formatted code (RGM-XXXXXX)
    const pairRes = await worker.fetch(
      new Request(`https://sync.robloxguimaker.app/v1/sessions/RGM-${created.code}/pair`, {
        method: "POST",
        headers: { Origin: "https://robloxguimaker.app" },
      }),
      env
    );
    expect(pairRes.status).toBe(200);
    const paired = (await pairRes.json()) as { webToken: string; studioConnected: boolean };
    expect(paired.studioConnected).toBe(true);

    // 3. Studio starts long-poll; web pushes a v1 scene document; poll resolves immediately
    const pollPromise = worker.fetch(
      new Request(
        `https://sync.robloxguimaker.app/v1/sessions/${created.code}/poll?since=0&paired=1&timeout=5000`,
        {
          method: "GET",
          headers: { Authorization: `Bearer ${created.pluginToken}` },
        }
      ),
      env
    );

    const pushRes = await worker.fetch(
      new Request(`https://sync.robloxguimaker.app/v1/sessions/${created.code}/push`, {
        method: "POST",
        headers: {
          Origin: "https://robloxguimaker.app",
          "Content-Type": "application/json",
          Authorization: `Bearer ${paired.webToken}`,
        },
        body: JSON.stringify({
          sceneId: "sc_live1",
          mode: "upsert",
          document: {
            format: "roblox-gui-maker",
            version: 1,
            scene: [{ id: "root", cls: "ScreenGui", name: "MainMenu", parentId: null }],
          },
        }),
      }),
      env
    );
    expect(pushRes.status).toBe(200);
    expect(await pushRes.json()).toMatchObject({ ok: true, rev: 1 });

    const pollRes = await pollPromise;
    expect(pollRes.status).toBe(200);
    expect(await pollRes.json()).toMatchObject({
      status: "ok",
      paired: true,
      rev: 1,
      sceneId: "sc_live1",
      mode: "upsert",
    });

    // 4. Unauthorized push rejected
    const badPush = await worker.fetch(
      new Request(`https://sync.robloxguimaker.app/v1/sessions/${created.code}/push`, {
        method: "POST",
        headers: { Authorization: "Bearer invalid_token_0123456789abcdef" },
        body: "{}",
      }),
      env
    );
    expect(badPush.status).toBe(401);

    // 5. Status and DELETE close
    const statusRes = await worker.fetch(
      new Request(`https://sync.robloxguimaker.app/v1/sessions/${created.code}/status`, {
        headers: { Authorization: `Bearer ${paired.webToken}` },
      }),
      env
    );
    expect(await statusRes.json()).toMatchObject({ active: true, paired: true, rev: 1 });

    const delRes = await worker.fetch(
      new Request(`https://sync.robloxguimaker.app/v1/sessions/${created.code}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${paired.webToken}` },
      }),
      env
    );
    expect(delRes.status).toBe(200);

    // After close, further pushes fail with 401
    const afterClose = await worker.fetch(
      new Request(`https://sync.robloxguimaker.app/v1/sessions/${created.code}/push`, {
        method: "POST",
        headers: { Authorization: `Bearer ${paired.webToken}` },
        body: "{}",
      }),
      env
    );
    expect(afterClose.status).toBe(401);
  });
});
