export interface PlatformSseEvent {
  event: string;
  id?: string;
  data: unknown;
}

export async function consumePlatformSse(
  response: Response,
  onEvent: (event: PlatformSseEvent) => void | Promise<void>
): Promise<void> {
  if (!response.body) throw new Error("Streaming response body is unavailable");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done }).replace(/\r\n/g, "\n");
    const frames = buffer.split("\n\n");
    buffer = frames.pop() ?? "";
    for (const frame of frames) await emitFrame(frame, onEvent);
    if (done) break;
  }
  if (buffer.trim()) await emitFrame(buffer, onEvent);
}

async function emitFrame(
  frame: string,
  onEvent: (event: PlatformSseEvent) => void | Promise<void>
): Promise<void> {
  let event = "message";
  let id: string | undefined;
  const data: string[] = [];
  for (const line of frame.split("\n")) {
    if (!line || line.startsWith(":")) continue;
    const separator = line.indexOf(":");
    const field = separator >= 0 ? line.slice(0, separator) : line;
    const value = separator >= 0 ? line.slice(separator + 1).replace(/^ /, "") : "";
    if (field === "event") event = value;
    else if (field === "id") id = value;
    else if (field === "data") data.push(value);
  }
  if (!data.length) return;
  const raw = data.join("\n");
  let parsed: unknown = raw;
  try { parsed = JSON.parse(raw); } catch { /* SSE data may intentionally be plain text. */ }
  await onEvent({ event, ...(id ? { id } : {}), data: parsed });
}
