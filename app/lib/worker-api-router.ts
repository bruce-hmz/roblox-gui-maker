// Direct API & static-404 fallback router for worker-wrapper.js.
// Bypasses OpenNext's 6.5 MB monolithic server-function handler so cold API
// and 404 requests stay well inside Cloudflare Workers Free 10 ms CPU limits.

import { POST as checkoutPost } from "../api/checkout/route";
import { GET as checkoutVerifyGet } from "../api/checkout/verify/route";
import { POST as generateGuiPost } from "../api/generate-gui/route";
import { POST as exportRbxmxPost } from "../api/pro/export-rbxmx/route";
import {
  GET as kitBundleGet,
  type KitBundleRouteContext,
} from "../api/pro/kit-bundle/route";
import { GET as robloxThumbnailGet } from "../api/roblox-thumbnail/route";
import { applySecurityHeaders } from "./security-headers";

export const WORKER_API_PATHS = [
  "/api/checkout",
  "/api/checkout/verify",
  "/api/generate-gui",
  "/api/pro/export-rbxmx",
  "/api/pro/kit-bundle",
  "/api/roblox-thumbnail",
] as const;

export type WorkerAssetsBinding = {
  fetch(input: RequestInfo | URL): Promise<Response>;
};

export type WorkerRouterEnv = {
  ASSETS?: WorkerAssetsBinding;
  [key: string]: unknown;
};

function jsonErrorResponse(
  status: number,
  error: string,
  message: string,
  extraHeaders?: Record<string, string>
): Response {
  return new Response(JSON.stringify({ error, message }), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

function normalizePathname(rawUrl: string): string {
  const { pathname } = new URL(rawUrl);
  if (pathname.length > 1 && pathname.endsWith("/")) {
    return pathname.slice(0, -1);
  }
  return pathname;
}

export function populateWorkerProcessEnv(
  requestUrl: URL,
  env: Record<string, unknown> | undefined
): void {
  if (env) {
    for (const [key, value] of Object.entries(env)) {
      if (typeof value === "string") {
        process.env[key] = value;
      }
    }
  }
  process.env.__NEXT_PRIVATE_ORIGIN = requestUrl.origin;
}

export async function dispatchWorkerApiRequest(
  request: Request,
  env?: WorkerRouterEnv,
  isProd = true
): Promise<Response> {
  const pathname = normalizePathname(request.url);
  const method = request.method.toUpperCase();

  let response: Response;
  switch (pathname) {
    case "/api/checkout":
      response =
        method === "POST"
          ? await checkoutPost(request)
          : jsonErrorResponse(
              405,
              "method_not_allowed",
              `Method ${method} not allowed.`,
              { Allow: "POST" }
            );
      break;
    case "/api/checkout/verify":
      response =
        method === "GET"
          ? await checkoutVerifyGet(request)
          : jsonErrorResponse(
              405,
              "method_not_allowed",
              `Method ${method} not allowed.`,
              { Allow: "GET" }
            );
      break;
    case "/api/generate-gui":
      response =
        method === "POST"
          ? await generateGuiPost(request)
          : jsonErrorResponse(
              405,
              "method_not_allowed",
              `Method ${method} not allowed.`,
              { Allow: "POST" }
            );
      break;
    case "/api/pro/export-rbxmx":
      response =
        method === "POST"
          ? await exportRbxmxPost(request)
          : jsonErrorResponse(
              405,
              "method_not_allowed",
              `Method ${method} not allowed.`,
              { Allow: "POST" }
            );
      break;
    case "/api/pro/kit-bundle": {
      if (method !== "GET") {
        response = jsonErrorResponse(
          405,
          "method_not_allowed",
          `Method ${method} not allowed.`,
          { Allow: "GET" }
        );
        break;
      }
      const context: KitBundleRouteContext | undefined = env?.ASSETS
        ? { assets: env.ASSETS }
        : undefined;
      response = await kitBundleGet(request, context);
      break;
    }
    case "/api/roblox-thumbnail":
      response =
        method === "GET"
          ? await robloxThumbnailGet(request)
          : jsonErrorResponse(
              405,
              "method_not_allowed",
              `Method ${method} not allowed.`,
              { Allow: "GET" }
            );
      break;
    default:
      response = jsonErrorResponse(
        404,
        "not_found",
        "API endpoint not found."
      );
      break;
  }

  return applySecurityHeaders(response, isProd);
}

const FALLBACK_404_HTML = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>404 — Page Not Found | Roblox GUI Maker</title></head>
<body style="background:#0c0e17;color:#e1e1ef;font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;padding:24px;text-align:center">
  <main>
    <h1 style="font-size:2rem;margin:0 0 12px">404 — Page Not Found</h1>
    <p style="color:#bec7d4;margin:0 0 20px">This page does not exist on Roblox GUI Maker.</p>
    <a href="/" style="color:#99cbff">Return home</a>
  </main>
</body>
</html>`;

export async function buildWorkerFallbackResponse(
  request: Request,
  env?: WorkerRouterEnv,
  isProd = true
): Promise<Response> {
  const method = request.method.toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    return applySecurityHeaders(
      new Response("Method Not Allowed", {
        status: 405,
        headers: {
          Allow: "GET, HEAD",
          "Cache-Control": "private, no-store",
        },
      }),
      isProd
    );
  }

  if (request.headers.get("next-router-segment-prefetch")) {
    return applySecurityHeaders(
      new Response(null, {
        status: 404,
        headers: { "Cache-Control": "private, no-store" },
      }),
      isProd
    );
  }

  const { pathname } = new URL(request.url);
  if (pathname.startsWith("/_next/")) {
    return applySecurityHeaders(
      new Response("Not Found", {
        status: 404,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "public, max-age=60",
        },
      }),
      isProd
    );
  }

  if (env?.ASSETS) {
    try {
      const notFoundRes = await env.ASSETS.fetch(
        "http://assets.local/cdn-cgi/_rgm_not_found.html"
      );
      if (notFoundRes.ok) {
        if (method === "HEAD") {
          await notFoundRes.body?.cancel();
        }
        return applySecurityHeaders(
          new Response(method === "HEAD" ? null : notFoundRes.body, {
            status: 404,
            headers: {
              "Content-Type": "text/html; charset=utf-8",
              "Cache-Control":
                "private, no-cache, no-store, max-age=0, must-revalidate",
            },
          }),
          isProd
        );
      }
      await notFoundRes.body?.cancel();
    } catch {
      // Fall through to minimal HTML 404 when static 404 asset is missing.
    }
  }

  return applySecurityHeaders(
    new Response(method === "HEAD" ? null : FALLBACK_404_HTML, {
      status: 404,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control":
          "private, no-cache, no-store, max-age=0, must-revalidate",
      },
    }),
    isProd
  );
}
