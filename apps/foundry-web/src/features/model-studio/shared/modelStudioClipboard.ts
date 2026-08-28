export type ClipboardWriter = (text: string) => Promise<void>;

export async function copyTextToClipboard(
  text: string,
  writer: ClipboardWriter | undefined = defaultClipboardWriter()
): Promise<boolean> {
  if (!text) return false;
  if (!writer) return false;
  try {
    await writer(text);
    return true;
  } catch {
    return false;
  }
}

function defaultClipboardWriter(): ClipboardWriter | undefined {
  if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) return undefined;
  return (text) => navigator.clipboard.writeText(text);
}
