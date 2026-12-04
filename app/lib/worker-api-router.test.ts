import { afterEach, describe, expect, it, vi } from "vitest";
import { signProPassToken } from "./pro-access";
import {
  buildWorkerFallbackResponse,
  dispatchWorkerApiRequest,
  populateWorkerProcessEnv,
} from "./worker-api-router";

const TEST_PRO_SECRET = "test-pro-pass-secret-0123456789abcdef";

describe("worker-api-router", () => {
  const originalProSecret = process.env.PRO_PASS_SECRET;
  const originalOrigin = process.env.__NEXT_PRIVATE_ORIGIN;

  afterEach(() => {
    if (originalProSecret === undefined) {
      delete process.env.PRO_PASS_SECRET;
    } else {
      process.env.PRO_PASS_SECRET = originalProSecret;
    }
    if (originalOrigin === undefined) {
      delete process.env.__NEXT_PRIVATE_ORIGIN;
    } else {
      process.env.__NEXT_PRIVATE_ORIGIN = originalOrigin;
    }
  });

  it("populates string env bindings and __NEXT_PRIVATE_ORIGIN into process.env", () => {
    populateWorkerProcessEnv(new URL("https://robloxguimaker.app/pricing"), {
      PRO_PASS_SECRET: TEST_PRO_SECRET,
      ASSETS: { fetch: vi.fn() },
    });

    expect(process.env.PRO_PASS_SECRET).toBe(TEST_PRO_SECRET);
    expect(process.env.__NEXT_PRIVATE_ORIGIN).toBe("https://robloxguimaker.app");
  });

  it("dispatches POST /api/checkout and rejects GET with 405 + Allow + security headers", async () => {
    const badPost = await dispatchWorkerApiRequest(
      new Request("https://robloxguimaker.app/api/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ plan: "invalid_plan" }),
      })
    );
    expect(badPost.status).toBe(400);
    expect(badPost.headers.get("content-security-policy")).toContain(
      "default-src 'self'"
    );
    expect(badPost.headers.get("x-frame-options")).toBe("DENY");

    const wrongMethod = await dispatchWorkerApiRequest(
      new Request("https://robloxguimaker.app/api/checkout", {
        method: "GET",
      })
    );
    expect(wrongMethod.status).toBe(405);
    expect(wrongMethod.headers.get("allow")).toBe("POST");
    const body = (await wrongMethod.json()) as { error: string };
    expect(body.error).toBe("method_not_allowed");
  });

  it("serves pre-built Pro kit ZIP from ASSETS after verifying Pro token", async () => {
    process.env.PRO_PASS_SECRET = TEST_PRO_SECRET;
    const token = await signProPassToken(
      {
        version: 1,
        plan: "pro_all_access",
        sessionId: "ord_test_123",
        issuedAt: Date.now(),
      },
      TEST_PRO_SECRET
    );

    const mockFetch = vi.fn(async () => {
      return new Response(new Uint8Array([0x50, 0x4b, 0x03, 0x04]), {
        status: 200,
      });
    });

    const unauth = await dispatchWorkerApiRequest(
      new Request(
        "https://robloxguimaker.app/api/pro/kit-bundle?target=simulator-kit"
      ),
      { ASSETS: { fetch: mockFetch } }
    );
    expect(unauth.status).toBe(401);
    expect(mockFetch).not.toHaveBeenCalled();

    const authed = await dispatchWorkerApiRequest(
      new Request(
        "https://robloxguimaker.app/api/pro/kit-bundle?target=simulator-kit",
        { headers: { "x-pro-token": token } }
      ),
      { ASSETS: { fetch: mockFetch } }
    );
    expect(authed.status).toBe(200);
    expect(authed.headers.get("content-type")).toBe("application/zip");
    expect(authed.headers.get("content-disposition")).toBe(
      'attachment; filename="simulator-kit-pro.zip"'
    );
    expect(mockFetch).toHaveBeenCalledWith(
      "http://assets.local/cdn-cgi/_rgm_pro_bundles/simulator-kit.zip"
    );
    const bytes = new Uint8Array(await authed.arrayBuffer());
    expect(Array.from(bytes)).toEqual([0x50, 0x4b, 0x03, 0x04]);
  });

  it("returns 404 JSON for unknown /api routes with security headers", async () => {
    const res = await dispatchWorkerApiRequest(
      new Request("https://robloxguimaker.app/api/does-not-exist")
    );
    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toBe("application/json");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("handles segment prefetch, missing _next assets, and branded 404 HTML fallback", async () => {
    const prefetchRes = await buildWorkerFallbackResponse(
      new Request("https://robloxguimaker.app/kits/missing", {
        headers: { "next-router-segment-prefetch": "/_tree" },
      })
    );
    expect(prefetchRes.status).toBe(404);
    expect(await prefetchRes.text()).toBe("");

    const nextAssetRes = await buildWorkerFallbackResponse(
      new Request("https://robloxguimaker.app/_next/static/missing.js")
    );
    expect(nextAssetRes.status).toBe(404);
    expect(nextAssetRes.headers.get("content-type")).toContain("text/plain");

    const htmlRes = await buildWorkerFallbackResponse(
      new Request("https://robloxguimaker.app/kits/simulator-hud"),
      {
        ASSETS: {
          fetch: async (url) => {
            expect(url).toBe("http://assets.local/cdn-cgi/_rgm_not_found.html");
            return new Response("<html><body>Custom 404</body></html>", {
              status: 200,
            });
          },
        },
      }
    );
    expect(htmlRes.status).toBe(404);
    expect(htmlRes.headers.get("content-type")).toContain("text/html");
    expect(await htmlRes.text()).toContain("Custom 404");
  });
});
