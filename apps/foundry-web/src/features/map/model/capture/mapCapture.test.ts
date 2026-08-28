import { describe, expect, it, vi } from "vitest";
import {
  mapCaptureFileName,
  supportsMapClipboardExport
} from "./mapCapture";

describe("map capture", () => {
  it("builds a deterministic filesystem-safe PNG name", () => {
    expect(mapCaptureFileName(
      "  Singapore / Vessel Map  ",
      new Date("2026-07-25T12:34:56.789Z")
    )).toBe("Singapore-Vessel-Map-2026-07-25T12-34-56-789Z.png");
    expect(mapCaptureFileName("", new Date("2026-01-01T00:00:00.000Z")))
      .toBe("map-2026-01-01T00-00-00-000Z.png");
  });

  it("requires both clipboard write and ClipboardItem support", () => {
    const write = vi.fn();
    const ClipboardItemStub = class {} as unknown as typeof ClipboardItem;
    expect(supportsMapClipboardExport({ write }, ClipboardItemStub)).toBe(true);
    expect(supportsMapClipboardExport(undefined, ClipboardItemStub)).toBe(false);
    expect(supportsMapClipboardExport({ write }, undefined)).toBe(false);
  });
});
