export const CONNECTOR_CONTROL_RESPONSE_MAX_BYTES = 1 * 1024 * 1024;
export const CONNECTOR_PAGE_RESPONSE_MAX_BYTES = 8 * 1024 * 1024;
export const CONNECTOR_DOCUMENT_RESPONSE_MAX_BYTES = 8 * 1024 * 1024;

export async function readBoundedConnectorResponseText(
  response: Response,
  maxBytes: number,
  label: string
): Promise<string> {
  const bytes = await readBoundedConnectorResponseBytes(response, maxBytes, label);
  return new TextDecoder().decode(bytes);
}

export async function readBoundedConnectorResponseJson(
  response: Response,
  maxBytes: number,
  label: string
): Promise<unknown> {
  const text = await readBoundedConnectorResponseText(response, maxBytes, label);
  if (!text.trim()) return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error(`${label} returned invalid JSON.`);
  }
}

async function readBoundedConnectorResponseBytes(
  response: Response,
  maxBytes: number,
  label: string
): Promise<Uint8Array> {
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
  if (!response.body) return new Uint8Array();

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (!chunk.value.byteLength) continue;
      totalBytes += chunk.value.byteLength;
      if (totalBytes > maxBytes) {
        await cancelReader(reader);
        throw new Error(`${label} response exceeded ${maxBytes} bytes.`);
      }
      chunks.push(chunk.value);
    }
  } finally {
    reader.releaseLock();
  }

  const body = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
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
