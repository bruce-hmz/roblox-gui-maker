const RAW_SITE_LOGO_SRC = process.env.NEXT_PUBLIC_SITE_LOGO_SRC || "/logo.png";

export function getSiteLogoSrc(): string {
  if (typeof window !== "undefined" && RAW_SITE_LOGO_SRC.startsWith("/_a/")) {
    const previewPrefix = window.location.pathname.match(/^(\/_preview\/[^/]+)/)?.[1];
    if (previewPrefix) return `${previewPrefix}${RAW_SITE_LOGO_SRC}`;
  }
  return RAW_SITE_LOGO_SRC;
}
