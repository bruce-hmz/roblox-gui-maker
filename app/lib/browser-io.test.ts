import { afterEach, describe, expect, it, vi } from "vitest";
import { copyTextToClipboard, triggerBlobDownload } from "./browser-io";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("copyTextToClipboard", () => {
  it("uses navigator.clipboard.writeText when available and resolves true", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });

    await expect(copyTextToClipboard("print('hi')")).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith("print('hi')");
  });

  it("falls back to textarea + document.execCommand('copy') when navigator.clipboard rejects", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("NotAllowedError"));
    vi.stubGlobal("navigator", { clipboard: { writeText } });

    const appended: unknown[] = [];
    const removed = vi.fn();
    const fakeTextarea = {
      value: "",
      style: {} as Record<string, string>,
      setAttribute: vi.fn(),
      focus: vi.fn(),
      select: vi.fn(),
      setSelectionRange: vi.fn(),
      remove: removed,
    };
    const execCommand = vi.fn().mockReturnValue(true);
    vi.stubGlobal("document", {
      activeElement: null,
      body: {
        appendChild: vi.fn((node: unknown) => {
          appended.push(node);
          return node;
        }),
      },
      createElement: vi.fn(() => fakeTextarea),
      execCommand,
    });

    await expect(copyTextToClipboard("local a = 1")).resolves.toBe(true);
    expect(appended).toHaveLength(1);
    expect(fakeTextarea.value).toBe("local a = 1");
    expect(execCommand).toHaveBeenCalledWith("copy");
    expect(removed).toHaveBeenCalledTimes(1);
  });

  it("returns false without throwing when both clipboard and execCommand fail", async () => {
    vi.stubGlobal("navigator", {});
    vi.stubGlobal("document", undefined);
    await expect(copyTextToClipboard("fail")).resolves.toBe(false);
  });
});

describe("triggerBlobDownload", () => {
  it("clicks anchor and revokes object URL asynchronously after delay", () => {
    vi.useFakeTimers();
    const createObjectURL = vi.fn(() => "blob:mock-url");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { createObjectURL, revokeObjectURL });

    const click = vi.fn();
    const removeChild = vi.fn();
    const anchor = {
      href: "",
      download: "",
      style: {} as Record<string, string>,
      click,
      parentNode: { removeChild },
    };
    const appendChild = vi.fn();
    vi.stubGlobal("document", {
      body: { appendChild, removeChild },
      createElement: vi.fn(() => anchor),
    });

    triggerBlobDownload(new Blob(["hello"]), "test.lua");

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(anchor.href).toBe("blob:mock-url");
    expect(anchor.download).toBe("test.lua");
    expect(appendChild).toHaveBeenCalledWith(anchor);
    expect(click).toHaveBeenCalledTimes(1);
    expect(removeChild).toHaveBeenCalledWith(anchor);
    // Must not revoke synchronously before the browser starts the download.
    expect(revokeObjectURL).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1000);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock-url");
  });
});
