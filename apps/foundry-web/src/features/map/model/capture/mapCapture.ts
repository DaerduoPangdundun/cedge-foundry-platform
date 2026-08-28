export type MapCaptureTarget = "clipboard" | "file";

export type MapCaptureResult =
  | "copied"
  | "downloaded"
  | "clipboard-unsupported"
  | "capture-failed"
  | "export-failed";

export function mapCaptureFileName(
  captureName: string,
  capturedAt = new Date()
): string {
  const safeName = captureName.trim().replace(/[^\p{L}\p{N}._-]+/gu, "-") || "map";
  return `${safeName}-${capturedAt.toISOString().replace(/[:.]/gu, "-")}.png`;
}

export function supportsMapClipboardExport(
  clipboard: Pick<Clipboard, "write"> | undefined,
  clipboardItem: typeof ClipboardItem | undefined
): boolean {
  return typeof clipboard?.write === "function" && typeof clipboardItem === "function";
}
