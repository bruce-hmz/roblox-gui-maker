// Shared security headers used by both next.config.ts and direct Worker
// API / fallback responses so every route keeps an identical CSP policy.

export function buildCspHeader(isProd: boolean): string {
  return [
    "default-src 'self'",
    isProd
      ? "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://www.pvuv.ai https://us-assets.i.posthog.com"
      : "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https:",
    "font-src 'self' data:",
    "connect-src 'self' https://thumbnails.roblox.com https://www.google.com https://www.googletagmanager.com https://www.google-analytics.com https://*.google-analytics.com https://analytics.google.com https://*.analytics.google.com https://stats.g.doubleclick.net https://in.pvuv.ai https://us.i.posthog.com https://us-assets.i.posthog.com",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
}

export function buildSecurityHeaders(
  isProd: boolean
): Array<{ key: string; value: string }> {
  return [
    { key: "Content-Security-Policy", value: buildCspHeader(isProd) },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Permissions-Policy",
      value: "camera=(), microphone=(), geolocation=(), interest-cohort=()",
    },
    { key: "X-Frame-Options", value: "DENY" },
  ];
}

export function applySecurityHeaders(
  response: Response,
  isProd = true
): Response {
  const headers = new Headers(response.headers);
  for (const { key, value } of buildSecurityHeaders(isProd)) {
    if (!headers.has(key)) {
      headers.set(key, value);
    }
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
