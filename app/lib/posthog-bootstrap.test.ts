import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildPosthogBootstrapScript,
  POSTHOG_PENDING_KEY,
} from "./posthog-bootstrap";

type FakeElement = {
  tagName: string;
  type?: string;
  crossOrigin?: string;
  async?: boolean;
  src?: string;
  parentNode: { insertBefore: ReturnType<typeof vi.fn> };
};

function createHarness(options: {
  hostname?: string;
  readyState?: DocumentReadyState;
  storedPending?: string | null;
  withIdleCallback?: boolean;
}) {
  const insertedScripts: FakeElement[] = [];
  const storage = new Map<string, string>();
  if (options.storedPending !== undefined && options.storedPending !== null) {
    storage.set(POSTHOG_PENDING_KEY, options.storedPending);
  }

  const pagehideHandlers: Array<() => void> = [];
  const dclHandlers: Array<() => void> = [];
  const idleCallbacks: Array<() => void> = [];
  const timeoutCallbacks: Array<() => void> = [];

  const anchorParent = {
    insertBefore: vi.fn((node: FakeElement) => {
      insertedScripts.push(node);
      return node;
    }),
  };
  const anchorScript = { parentNode: anchorParent };

  const fakeDocument = {
    readyState: options.readyState ?? "loading",
    head: {
      appendChild: vi.fn((node: FakeElement) => {
        insertedScripts.push(node);
        return node;
      }),
    },
    documentElement: {
      appendChild: vi.fn((node: FakeElement) => {
        insertedScripts.push(node);
        return node;
      }),
    },
    createElement: vi.fn((tag: string) => ({
      tagName: tag.toUpperCase(),
      parentNode: anchorParent,
    })),
    getElementsByTagName: vi.fn((tag: string) =>
      tag === "script" ? [anchorScript] : []
    ),
    addEventListener: vi.fn((event: string, cb: () => void) => {
      if (event === "DOMContentLoaded") dclHandlers.push(cb);
    }),
  };

  const fakeSessionStorage = {
    getItem: vi.fn((k: string) => storage.get(k) ?? null),
    setItem: vi.fn((k: string, v: string) => {
      storage.set(k, v);
    }),
    removeItem: vi.fn((k: string) => {
      storage.delete(k);
    }),
  };

  const fakeWindow: Record<string, unknown> = {
    addEventListener: vi.fn((event: string, cb: () => void) => {
      if (event === "pagehide") pagehideHandlers.push(cb);
    }),
  };
  if (options.withIdleCallback !== false) {
    fakeWindow.requestIdleCallback = vi.fn((cb: () => void) => {
      idleCallbacks.push(cb);
      return 1;
    });
  }

  const fakeLocation = {
    hostname: options.hostname ?? "robloxguimaker.app",
  };

  const fakeSetTimeout = vi.fn((cb: () => void) => {
    timeoutCallbacks.push(cb);
    return 1;
  });

  const script = buildPosthogBootstrapScript("phc_test_key");
  const runner = new Function(
    "window",
    "document",
    "location",
    "sessionStorage",
    "setTimeout",
    script
  );
  runner(
    fakeWindow,
    fakeDocument,
    fakeLocation,
    fakeSessionStorage,
    fakeSetTimeout
  );

  return {
    window: fakeWindow,
    document: fakeDocument,
    storage,
    sessionStorage: fakeSessionStorage,
    insertedScripts,
    pagehideHandlers,
    dclHandlers,
    idleCallbacks,
    timeoutCallbacks,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("buildPosthogBootstrapScript", () => {
  it("skips localhost, 127.0.0.1, and *.workers.dev hostnames", () => {
    for (const hostname of [
      "localhost",
      "127.0.0.1",
      "roblox-gui-maker.foo.workers.dev",
    ]) {
      const h = createHarness({ hostname });
      expect(h.window.posthog).toBeUndefined();
      expect(h.insertedScripts).toHaveLength(0);
    }
  });

  it("synchronously installs the window.posthog stub with zero immediate script fetch and defers array.js to DOMContentLoaded + idle", () => {
    const h = createHarness({ readyState: "loading" });

    const ph = h.window.posthog as unknown[] & {
      _i: unknown[];
      capture: (...args: unknown[]) => void;
    };
    expect(ph).toBeDefined();
    expect(Array.isArray(ph._i)).toBe(true);
    expect(ph._i[0]).toEqual([
      "phc_test_key",
      {
        api_host: "https://us.i.posthog.com",
        ui_host: "https://us.posthog.com",
        person_profiles: "identified_only",
        capture_pageview: "history_change",
        capture_pageleave: true,
      },
      "posthog",
    ]);
    // Zero network cost before DOMContentLoaded + idle.
    expect(h.insertedScripts).toHaveLength(0);

    // Fire DOMContentLoaded -> schedules idle callback, still no script fetch.
    h.dclHandlers.forEach((cb) => cb());
    expect(h.idleCallbacks).toHaveLength(1);
    expect(h.insertedScripts).toHaveLength(0);

    // Fire idle callback -> injects array.js exactly once.
    h.idleCallbacks.forEach((cb) => cb());
    expect(h.insertedScripts).toHaveLength(1);
    expect(h.insertedScripts[0]?.src).toBe(
      "https://us-assets.i.posthog.com/static/array.js"
    );
    expect(h.insertedScripts[0]?.async).toBe(true);
    expect(h.insertedScripts[0]?.crossOrigin).toBe("anonymous");
  });

  it("loads array.js immediately on early __phCapture, queues with sendBeacon, and persists pending on pagehide", () => {
    const h = createHarness({ readyState: "loading" });
    expect(h.insertedScripts).toHaveLength(0);

    const capture = h.window.__phCapture as (
      name: string,
      props?: Record<string, unknown>
    ) => void;
    capture("ai_scene_loaded", { screenType: "shop", fallbackUsed: false });

    // Triggered array.js immediately without waiting for DOMContentLoaded/idle.
    expect(h.insertedScripts).toHaveLength(1);
    const ph = h.window.posthog as unknown[];
    expect(ph).toContainEqual([
      "capture",
      "ai_scene_loaded",
      { screenType: "shop", fallbackUsed: false },
      { send_instantly: true, transport: "sendBeacon" },
    ]);

    // Before array.js sets __loaded, pagehide persists pending queue to sessionStorage.
    h.pagehideHandlers.forEach((cb) => cb());
    const saved = JSON.parse(h.storage.get(POSTHOG_PENDING_KEY) ?? "[]");
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      name: "ai_scene_loaded",
      props: { screenType: "shop", fallbackUsed: false },
    });
  });

  it("drains fresh rgm:ph-pending:v1 entries on boot and ignores stale entries >= 60s old", () => {
    const now = Date.now();
    const stored = JSON.stringify([
      {
        name: "ai_prompt_submit",
        props: { promptLength: 24, locale: "en" },
        ts: now - 5_000,
      },
      {
        name: "stale_event",
        props: { old: true },
        ts: now - 120_000,
      },
    ]);
    const h = createHarness({ readyState: "loading", storedPending: stored });

    // Removed from sessionStorage immediately on boot.
    expect(h.storage.has(POSTHOG_PENDING_KEY)).toBe(false);
    // Fresh entry replayed and triggered array.js load.
    expect(h.insertedScripts).toHaveLength(1);
    const ph = h.window.posthog as unknown[];
    expect(ph).toContainEqual([
      "capture",
      "ai_prompt_submit",
      { promptLength: 24, locale: "en" },
      { send_instantly: true, transport: "sendBeacon" },
    ]);
    expect(
      ph.some((entry) => Array.isArray(entry) && entry[1] === "stale_event")
    ).toBe(false);
  });
});
