import { describe, expect, it, vi } from "vitest";
import { copyTextToClipboard } from "./modelStudioClipboard";

describe("modelStudioClipboard", () => {
  it("writes non-empty text to the provided clipboard writer", async () => {
    const writer = vi.fn(() => Promise.resolve());

    await expect(copyTextToClipboard("ri.dataset.main.input", writer)).resolves.toBe(true);

    expect(writer).toHaveBeenCalledWith("ri.dataset.main.input");
  });

  it("reports failure for empty values, missing clipboard, or rejected writes", async () => {
    await expect(copyTextToClipboard("", vi.fn())).resolves.toBe(false);
    await expect(copyTextToClipboard("value", undefined)).resolves.toBe(false);
    await expect(copyTextToClipboard("value", vi.fn(() => Promise.reject(new Error("denied"))))).resolves.toBe(false);
  });
});
