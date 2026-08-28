import { open } from "node:fs/promises";

export const PLATFORM_RUNTIME_EVENT_FILE_MAX_READ_BYTES = 4 * 1024 * 1024;
export const PLATFORM_RUNTIME_EVENT_MAX_LINE_BYTES = 256 * 1024;

export async function readPlatformRuntimeEventLines(path: string): Promise<string[]> {
  let handle: Awaited<ReturnType<typeof open>>;
  try {
    handle = await open(path, "r");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size <= 0) return [];
    const byteLength = Math.min(info.size, PLATFORM_RUNTIME_EVENT_FILE_MAX_READ_BYTES);
    const start = info.size - byteLength;
    const body = Buffer.allocUnsafe(byteLength);
    let offset = 0;
    while (offset < body.length) {
      const { bytesRead } = await handle.read(body, offset, body.length - offset, start + offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    let source = body.subarray(0, offset).toString("utf8");
    if (start > 0) {
      const firstNewline = source.indexOf("\n");
      source = firstNewline >= 0 ? source.slice(firstNewline + 1) : "";
    }
    return source
      .split(/\r?\n/u)
      .filter((line) => line.length > 0 && Buffer.byteLength(line, "utf8") <= PLATFORM_RUNTIME_EVENT_MAX_LINE_BYTES);
  } finally {
    await handle.close();
  }
}

export function serializePlatformRuntimeEvent(event: unknown): string {
  const line = JSON.stringify(event);
  if (Buffer.byteLength(line, "utf8") > PLATFORM_RUNTIME_EVENT_MAX_LINE_BYTES) {
    throw new Error(
      `Platform runtime event exceeds ${PLATFORM_RUNTIME_EVENT_MAX_LINE_BYTES} bytes`
    );
  }
  return `${line}\n`;
}

export function serializePlatformRuntimeEventHistory(
  events: unknown[],
  maxEvents: number
): string {
  const retained: string[] = [];
  let totalBytes = 0;
  for (let index = events.length - 1; index >= 0 && retained.length < maxEvents; index -= 1) {
    const line = serializePlatformRuntimeEvent(events[index]);
    const lineBytes = Buffer.byteLength(line, "utf8");
    if (totalBytes + lineBytes > PLATFORM_RUNTIME_EVENT_FILE_MAX_READ_BYTES) break;
    retained.push(line);
    totalBytes += lineBytes;
  }
  return retained.reverse().join("");
}
