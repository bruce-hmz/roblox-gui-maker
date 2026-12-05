import {
  DEFAULT_POLL_TIMEOUT_MS,
  SESSION_TTL_MS,
  SyncSessionState,
  extractBearerToken,
  generatePairingCode,
  normalizePairingCode,
  validatePushPayload,
} from "./session-state";

type DurableObjectIdLike = unknown;
type DurableObjectStubLike = { fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> };
type DurableObjectNamespaceLike = {
  idFromName(name: string): DurableObjectIdLike;
  get(id: DurableObjectIdLike): DurableObjectStubLike;
};
type DurableObjectStateLike = {
  storage: {
    setAlarm(scheduledTime: number): Promise<void>;
  };
};

export type Env = {
  SYNC_SESSIONS: DurableObjectNamespaceLike;
};

const EXACT_ALLOWED_ORIGINS = new Set([
  "https://robloxguimaker.app",
  "https://www.robloxguimaker.app",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
]);

function resolveAllowedOrigin(origin: string | null): string | null {
  if (!origin) return null;
  if (EXACT_ALLOWED_ORIGINS.has(origin)) return origin;
  if (/^https:\/\/[a-z0-9-]+\.workers\.dev$/i.test(origin)) return origin;
  return null;
}

function corsHeaders(origin: string | null): Record<string, string> {
  const allowed = resolveAllowedOrigin(origin);
  if (!allowed) return {};
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
}

function jsonResponse(
  body: unknown,
  status: number,
  origin: string | null
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...corsHeaders(origin),
    },
  });
}

export class SyncSessionDO {
  private readonly state: DurableObjectStateLike;
  private readonly session = new SyncSessionState();

  constructor(state: DurableObjectStateLike) {
    this.state = state;
  }

  private async touchAlarm(): Promise<void> {
    try {
      await this.state.storage.setAlarm(Date.now() + SESSION_TTL_MS + 5_000);
    } catch {
      /* non-fatal if alarm scheduling is unsupported in test harness */
    }
  }

  async alarm(): Promise<void> {
    if (this.session.isExpired(Date.now())) {
      this.session.close();
    } else {
      await this.touchAlarm();
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin");
    const token = extractBearerToken(request.headers.get("Authorization"));

    if (request.method === "POST" && url.pathname === "/init") {
      const code = url.searchParams.get("code") || "";
      const created = this.session.init(code, Date.now());
      await this.touchAlarm();
      return jsonResponse(
        {
          code: created.code,
          pluginToken: created.pluginToken,
          expiresInSec: Math.floor(SESSION_TTL_MS / 1000),
        },
        201,
        origin
      );
    }

    if (request.method === "POST" && url.pathname === "/pair") {
      const result = this.session.pair(Date.now());
      if (!result.ok) {
        return jsonResponse({ error: result.error }, result.status, origin);
      }
      await this.touchAlarm();
      return jsonResponse(
        {
          code: result.code,
          webToken: result.webToken,
          paired: true,
          studioConnected: result.studioConnected,
          rev: result.rev,
        },
        200,
        origin
      );
    }

    if (request.method === "POST" && url.pathname === "/push") {
      if (!this.session.authorizeWeb(token, Date.now())) {
        return jsonResponse({ error: "Unauthorized or expired sync session." }, 401, origin);
      }
      const rawText = await request.text();
      const validated = validatePushPayload(rawText);
      if (!validated.ok) {
        return jsonResponse({ error: validated.error }, validated.status, origin);
      }
      const pushed = this.session.push(
        {
          sceneId: validated.sceneId,
          mode: validated.mode,
          document: validated.document,
        },
        Date.now()
      );
      if (!pushed.ok) {
        return jsonResponse({ error: pushed.error }, pushed.status, origin);
      }
      await this.touchAlarm();
      return jsonResponse(
        {
          ok: true,
          rev: pushed.rev,
          pushedAt: pushed.pushedAt,
          studioConnected: pushed.studioConnected,
        },
        200,
        origin
      );
    }

    if (request.method === "GET" && url.pathname === "/poll") {
      if (!this.session.authorizePlugin(token, Date.now())) {
        return jsonResponse({ error: "Unauthorized or expired sync session." }, 401, origin);
      }
      const sinceRaw = Number(url.searchParams.get("since") ?? "0");
      const since = Number.isFinite(sinceRaw) && sinceRaw >= 0 ? Math.floor(sinceRaw) : 0;
      const clientSawPaired = url.searchParams.get("paired") === "1";
      const timeoutRaw = Number(url.searchParams.get("timeout") ?? String(DEFAULT_POLL_TIMEOUT_MS));
      const timeoutMs =
        Number.isFinite(timeoutRaw) && timeoutRaw >= 0
          ? Math.min(timeoutRaw, DEFAULT_POLL_TIMEOUT_MS)
          : DEFAULT_POLL_TIMEOUT_MS;
      await this.touchAlarm();
      const result = await this.session.poll(since, Date.now(), timeoutMs, clientSawPaired);
      return jsonResponse(result, 200, origin);
    }

    if (request.method === "GET" && url.pathname === "/status") {
      if (!this.session.authorizeEither(token, Date.now())) {
        return jsonResponse({ error: "Unauthorized or expired sync session." }, 401, origin);
      }
      return jsonResponse(this.session.status(Date.now()), 200, origin);
    }

    if (request.method === "DELETE" && url.pathname === "/close") {
      if (!this.session.authorizeEither(token, Date.now())) {
        return jsonResponse({ error: "Unauthorized or expired sync session." }, 401, origin);
      }
      this.session.close();
      return jsonResponse({ ok: true, status: "closed" }, 200, origin);
    }

    return jsonResponse({ error: "Not found." }, 404, origin);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin");

    if (request.method === "OPTIONS") {
      if (origin && !resolveAllowedOrigin(origin)) {
        return new Response(null, { status: 403 });
      }
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    if (request.method === "GET" && url.pathname === "/health") {
      return jsonResponse(
        { ok: true, service: "roblox-gui-sync-relay", version: 1 },
        200,
        origin
      );
    }

    if (request.method === "POST" && url.pathname === "/v1/sessions") {
      const code = generatePairingCode();
      const stub = env.SYNC_SESSIONS.get(env.SYNC_SESSIONS.idFromName(code));
      return stub.fetch(
        new Request(`https://sync.internal/init?code=${encodeURIComponent(code)}`, {
          method: "POST",
          headers: origin ? { Origin: origin } : undefined,
        })
      );
    }

    const sessionMatch = /^\/v1\/sessions\/([^/]+)(?:\/(pair|push|poll|status))?$/.exec(
      url.pathname
    );
    if (sessionMatch) {
      const code = normalizePairingCode(decodeURIComponent(sessionMatch[1]!));
      if (!code) {
        return jsonResponse(
          { error: "Invalid pairing code. Expected 6 letters/digits (e.g. K7M9P2)." },
          400,
          origin
        );
      }
      const action = sessionMatch[2] ?? "";
      const stub = env.SYNC_SESSIONS.get(env.SYNC_SESSIONS.idFromName(code));

      if (request.method === "POST" && action === "pair") {
        return stub.fetch(
          new Request("https://sync.internal/pair", {
            method: "POST",
            headers: origin ? { Origin: origin } : undefined,
          })
        );
      }

      const authHeader = request.headers.get("Authorization");
      const forwardHeaders: Record<string, string> = {};
      if (origin) forwardHeaders.Origin = origin;
      if (authHeader) forwardHeaders.Authorization = authHeader;

      if (request.method === "POST" && action === "push") {
        forwardHeaders["Content-Type"] = request.headers.get("Content-Type") || "application/json";
        const bodyText = await request.text();
        return stub.fetch(
          new Request("https://sync.internal/push", {
            method: "POST",
            headers: forwardHeaders,
            body: bodyText,
          })
        );
      }

      if (request.method === "GET" && action === "poll") {
        return stub.fetch(
          new Request(`https://sync.internal/poll${url.search}`, {
            method: "GET",
            headers: forwardHeaders,
          })
        );
      }

      if (request.method === "GET" && action === "status") {
        return stub.fetch(
          new Request("https://sync.internal/status", {
            method: "GET",
            headers: forwardHeaders,
          })
        );
      }

      if (request.method === "DELETE" && action === "") {
        return stub.fetch(
          new Request("https://sync.internal/close", {
            method: "DELETE",
            headers: forwardHeaders,
          })
        );
      }
    }

    return jsonResponse({ error: "Not found." }, 404, origin);
  },
};
