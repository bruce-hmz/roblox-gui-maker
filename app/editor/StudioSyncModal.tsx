"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Copy, Radio, RefreshCw, Unplug, X } from "lucide-react";
import {
  normalizePairingCode,
  type StudioSyncMode,
  type StudioSyncSession,
} from "./studio-sync";

type Props = {
  open: boolean;
  onClose: () => void;
  session: StudioSyncSession | null;
  pairing: boolean;
  pushing: boolean;
  error: string | null;
  onPair: (rawCode: string) => void;
  onPushNow: () => void;
  onDisconnect: () => void;
  onChangeMode: (mode: StudioSyncMode) => void;
  onToggleAutoSync: (enabled: boolean) => void;
  onCopyPluginJson: () => void;
  pluginJsonCopied: boolean;
  nodeCount: number;
};

export function StudioSyncModal({
  open,
  onClose,
  session,
  pairing,
  pushing,
  error,
  onPair,
  onPushNow,
  onDisconnect,
  onChangeMode,
  onToggleAutoSync,
  onCopyPluginJson,
  pluginJsonCopied,
  nodeCount,
}: Props) {
  const [codeInput, setCodeInput] = useState("");

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const validCode = normalizePairingCode(codeInput);

  return (
    <div
      data-editor-shortcuts="ignore"
      role="dialog"
      aria-modal="true"
      aria-labelledby="studio-sync-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-2xl border border-line bg-panel p-5 shadow-2xl shadow-black/60">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <span
              className={`grid h-8 w-8 place-items-center rounded-lg border ${
                session
                  ? "border-success/40 bg-success/15 text-success"
                  : "border-focus/40 bg-focus/15 text-focus"
              }`}
            >
              <Radio className="h-4 w-4" />
            </span>
            <div>
              <h2 id="studio-sync-title" className="text-base font-semibold text-ink">
                Roblox Studio Live Sync
              </h2>
              <p className="text-xs text-ink-mute">
                {session
                  ? `Paired · Code ${session.code} · Rev #${session.rev}`
                  : "Push GUI updates straight into Roblox Studio in 1 click"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Studio Sync dialog"
            className="grid h-7 w-7 place-items-center rounded-md text-ink-mute transition hover:bg-raised hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <p
            role="alert"
            className="mt-3 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger"
          >
            {error}
          </p>
        )}

        {!session ? (
          <div className="mt-4 space-y-4">
            <ol className="space-y-1.5 rounded-xl border border-line bg-page px-3.5 py-3 text-xs text-ink-dim">
              <li>
                <span className="font-semibold text-ink">1.</span> Install{" "}
                <Link
                  href="/studio-plugin"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-focus hover:underline"
                >
                  RobloxGuiMakerSync.lua v2
                </Link>{" "}
                in your Studio Plugins folder.
              </li>
              <li>
                <span className="font-semibold text-ink">2.</span> Open{" "}
                <span className="font-mono text-ink">Plugins → Studio Sync</span> and click{" "}
                <span className="font-semibold text-ink">Connect Live Sync</span>.
              </li>
              <li>
                <span className="font-semibold text-ink">3.</span> Enter the 6-character pairing code
                below:
              </li>
            </ol>

            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (!pairing) onPair(codeInput);
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={codeInput}
                onChange={(event) => setCodeInput(event.target.value.toUpperCase())}
                placeholder="K7M9P2"
                maxLength={12}
                autoFocus
                spellCheck={false}
                autoComplete="off"
                aria-label="6-character Studio pairing code"
                className="min-w-0 flex-1 rounded-lg border border-line bg-page px-3 py-2 font-mono text-base tracking-[0.22em] text-ink uppercase placeholder:tracking-normal placeholder:text-ink-mute focus:border-focus focus:outline-none"
              />
              <button
                type="submit"
                disabled={pairing || !validCode}
                className="shrink-0 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {pairing ? "Pairing…" : "Connect"}
              </button>
            </form>

            <div className="flex items-center justify-between gap-2 border-t border-line pt-3 text-xs">
              <span className="text-ink-mute">Prefer zero-network offline mode?</span>
              <button
                type="button"
                onClick={onCopyPluginJson}
                className="inline-flex items-center gap-1.5 rounded-md border border-line bg-raised px-2.5 py-1.5 font-medium text-ink transition hover:border-focus"
              >
                {pluginJsonCopied ? (
                  <Check className="h-3.5 w-3.5 text-success" />
                ) : (
                  <Copy className="h-3.5 w-3.5 text-ink-dim" />
                )}
                {pluginJsonCopied ? "Plugin JSON Copied" : "Copy Plugin JSON"}
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <div className="flex items-center justify-between rounded-xl border border-success/40 bg-success/10 px-3.5 py-2.5 text-xs">
              <div className="flex items-center gap-2 text-ink">
                <span className="h-2 w-2 rounded-full bg-success" />
                <span>
                  {session.studioConnected
                    ? "Roblox Studio listening"
                    : "Waiting for Studio poll"}
                </span>
              </div>
              <span className="font-mono text-ink-dim">
                {nodeCount} node{nodeCount === 1 ? "" : "s"}
              </span>
            </div>

            <button
              type="button"
              onClick={onPushNow}
              disabled={pushing}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-on-primary transition hover:brightness-110 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${pushing ? "animate-spin" : ""}`} />
              {pushing ? "Pushing to Studio…" : "Push to Studio Now (⌘⇧S)"}
            </button>

            <div className="space-y-3 rounded-xl border border-line bg-page p-3.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="font-medium text-ink">Update mode</p>
                  <p className="text-ink-mute">
                    In-place keeps your custom LocalScripts intact
                  </p>
                </div>
                <div className="flex rounded-md border border-line bg-panel p-0.5">
                  {(["upsert", "new"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => onChangeMode(m)}
                      className={`rounded px-2.5 py-1 font-medium transition ${
                        session.mode === m
                          ? "bg-raised text-ink"
                          : "text-ink-mute hover:text-ink"
                      }`}
                    >
                      {m === "upsert" ? "In-Place" : "New Copy"}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex cursor-pointer items-center justify-between gap-3 border-t border-line pt-3">
                <div>
                  <p className="font-medium text-ink">Auto-Sync on edit</p>
                  <p className="text-ink-mute">
                    Automatically pushes 350ms after canvas or property changes
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={session.autoSync}
                  onChange={(event) => onToggleAutoSync(event.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
              </label>
            </div>

            <div className="flex items-center justify-between border-t border-line pt-3 text-xs">
              <span className="text-ink-mute">
                {session.lastPushedAt
                  ? `Last pushed at ${new Date(session.lastPushedAt).toLocaleTimeString()}`
                  : "Not pushed yet in this session"}
              </span>
              <button
                type="button"
                onClick={onDisconnect}
                className="inline-flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1.5 font-medium text-ink-dim transition hover:border-danger/60 hover:text-danger"
              >
                <Unplug className="h-3.5 w-3.5" />
                Disconnect
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
