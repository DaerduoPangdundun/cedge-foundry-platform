import { ensureDirectConnectionForLocalModelEndpoint } from "#agent";
import { AipControlSettingsError } from "../aip_control_errors.js";
import type { AipEmbeddingProviderConfig } from "../contracts/aip_control_contracts.js";
import { embeddingEndpoint } from "../providers/aip_provider_endpoints.js";
import { applyAipApiKeyHeader, readAipResponseText, AIP_EMBEDDING_MAX_RESPONSE_BYTES } from "./aip_provider_response.js";

export async function requestAipEmbedding(
  config: AipEmbeddingProviderConfig,
  input: string,
  options: { signal?: AbortSignal } = {}
): Promise<number[]> {
  const endpoint = embeddingEndpoint(config);
  ensureDirectConnectionForLocalModelEndpoint(endpoint);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json"
  };
  applyAipApiKeyHeader(headers, config.apiKey, config.authMode);
  const body = config.requestFormat === "input_only"
    ? { input }
    : { model: config.model, input };
  const controller = new AbortController();
  const abortFromCaller = () => controller.abort(options.signal?.reason);
  if (options.signal?.aborted) controller.abort(options.signal.reason);
  options.signal?.addEventListener("abort", abortFromCaller, { once: true });
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);
  try {
    await config.authorizeRequest?.();
    const response = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      redirect: "error",
      signal: controller.signal
    });
    const text = await readAipResponseText(response, AIP_EMBEDDING_MAX_RESPONSE_BYTES, "Embedding provider response");
    if (!response.ok) {
      throw new AipControlSettingsError(`Embedding provider returned ${response.status}: ${text.slice(0, 300)}`, response.status);
    }
    const result = extractEmbeddingVector(JSON.parse(text));
    await config.authorizeRequest?.();
    return result;
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", abortFromCaller);
  }
}

function extractEmbeddingVector(value: unknown): number[] {
  if (!value || typeof value !== "object") {
    throw new AipControlSettingsError("Embedding provider response must be an object", 502);
  }
  const data = (value as { data?: unknown }).data;
  if (!Array.isArray(data) || !data.length || typeof data[0] !== "object" || data[0] === null) {
    throw new AipControlSettingsError("Embedding provider response must include data[0]", 502);
  }
  const embedding = (data[0] as { embedding?: unknown }).embedding;
  if (!Array.isArray(embedding) || !embedding.length || !embedding.every((item) => typeof item === "number" && Number.isFinite(item))) {
    throw new AipControlSettingsError("Embedding provider response must include a numeric embedding vector", 502);
  }
  return embedding;
}
