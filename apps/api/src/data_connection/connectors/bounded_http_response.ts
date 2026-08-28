export const DATA_CONNECTION_CONTROL_RESPONSE_MAX_BYTES = 1 * 1024 * 1024;

export async function readBoundedDataConnectionResponseText(
  response: Response,
  maxBytes: number,
  label: string
): Promise<string> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) {
    throw new Error(`${label} response byte limit must be a positive safe integer.`);
  }
  const declaredLength = response.headers.get("content-length")?.trim();
  if (declaredLength && /^\d+$/.test(declaredLength)) {
    const bytes = Number(declaredLength);
    if (Number.isFinite(bytes) && bytes > maxBytes) {
      await cancelResponseBody(response.body);
      throw new Error(`${label} response exceeded ${maxBytes} bytes.`);
    }
  }
  if (!response.body) return "";

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const decodedChunks: string[] = [];
  let receivedBytes = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (!chunk.value.byteLength) continue;
      receivedBytes += chunk.value.byteLength;
      if (receivedBytes > maxBytes) {
        await cancelReader(reader);
        throw new Error(`${label} response exceeded ${maxBytes} bytes.`);
      }
      decodedChunks.push(decoder.decode(chunk.value, { stream: true }));
    }
    decodedChunks.push(decoder.decode());
    return decodedChunks.join("");
  } finally {
    reader.releaseLock();
  }
}

export async function readBoundedDataConnectionResponseJson(
  response: Response,
  maxBytes: number,
  label: string
): Promise<unknown> {
  const text = await readBoundedDataConnectionResponseText(response, maxBytes, label);
  if (!text.trim()) return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error(`${label} returned invalid JSON.`);
  }
}

async function cancelResponseBody(body: ReadableStream<Uint8Array> | null): Promise<void> {
  try {
    await body?.cancel();
  } catch {
    // The caller still fails closed if the transport cannot be cancelled.
  }
}

async function cancelReader(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<void> {
  try {
    await reader.cancel();
  } catch {
    // The caller still fails closed if the transport cannot be cancelled.
  }
}
