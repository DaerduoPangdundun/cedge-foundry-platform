import { AipControlSettingsError } from "../aip_control_errors.js";

export const AIP_EMBEDDING_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

export const AIP_SPEECH_AUDIO_MAX_RESPONSE_BYTES = 32 * 1024 * 1024;

export const AIP_SPEECH_JSON_MAX_RESPONSE_BYTES = 48 * 1024 * 1024;

export const AIP_ERROR_MAX_RESPONSE_BYTES = 64 * 1024;

export async function readAipResponseText(response: Response, maxBytes: number, label: string): Promise<string> {
  return new TextDecoder().decode(await readAipResponseBytes(response, maxBytes, label));
}

export async function readAipResponseBytes(response: Response, maxBytes: number, label: string): Promise<Uint8Array> {
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    await response.body?.cancel().catch(() => undefined);
    throw new AipControlSettingsError(`${label} exceeded ${maxBytes} bytes`, 502);
  }
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new AipControlSettingsError(`${label} exceeded ${maxBytes} bytes`, 502);
    }
    chunks.push(value);
  }
  const body = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

export function applyAipApiKeyHeader(
  headers: Record<string, string>,
  apiKey: string,
  authMode: "api_key" | "api_key_header" | "none" | undefined
): void {
  if (!apiKey) return;
  if (authMode === "api_key_header") headers["api-key"] = apiKey;
  else headers.Authorization = `Bearer ${apiKey}`;
}
