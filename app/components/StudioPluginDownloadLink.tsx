"use client";

import { trackEvent } from "../lib/track";
import type { Locale } from "../i18n";

export function StudioPluginDownloadLink({
  locale = "en",
  className,
  children,
}: {
  locale?: Locale;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <a
      href="/studio-plugin/RobloxGuiMakerSync.lua"
      download="RobloxGuiMakerSync.lua"
      onClick={() => trackEvent("studio_plugin_download", { locale })}
      className={className}
    >
      {children}
    </a>
  );
}
