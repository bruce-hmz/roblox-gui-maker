// Safe browser clipboard and blob download helpers.
// Prevents unhandled clipboard permission rejections (with synchronous
// textarea + execCommand("copy") fallback) and avoids synchronous
// URL.revokeObjectURL() races that can cancel downloads in some browsers.

function fallbackExecCommandCopy(text: string): boolean {
  if (typeof document === "undefined" || !document.body) return false;
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.top = "-9999px";
  textarea.style.left = "-9999px";
  textarea.style.opacity = "0";
  const activeEl = document.activeElement as unknown as {
    focus?: () => void;
  } | null;
  const previousFocus =
    activeEl && typeof activeEl.focus === "function" ? activeEl : null;
  document.body.appendChild(textarea);
  try {
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    textarea.remove();
    try {
      previousFocus?.focus?.();
    } catch {
      /* ignore focus restore failure */
    }
  }
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (
    typeof navigator !== "undefined" &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === "function"
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Document not focused, permission denied, or insecure context — fall
      // back to synchronous textarea selection + execCommand("copy").
    }
  }
  return fallbackExecCommandCopy(text);
}

export function triggerBlobDownload(
  blob: Blob,
  filename: string,
  revokeDelayMs = 1000
): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.style.display = "none";
  const parent = document.body;
  if (parent) {
    parent.appendChild(link);
  }
  try {
    link.click();
  } finally {
    if (link.parentNode) {
      link.parentNode.removeChild(link);
    }
    setTimeout(() => {
      try {
        URL.revokeObjectURL(url);
      } catch {
        /* ignore revoke errors */
      }
    }, revokeDelayMs);
  }
}
