import { AsyncLocalStorage } from "node:async_hooks";
import type { ProviderConfig, ProviderKind } from "./config.js";

const providerHeaders = {
  openai: ["x-request-id"],
  openai_compatible: ["x-request-id", "request-id"],
  openai_mimo: ["x-request-id", "request-id"],
  azure_openai: ["apim-request-id", "x-request-id"],
  anthropic: ["request-id", "x-request-id"],
  google: ["x-request-id", "request-id"],
  local: ["x-request-id", "request-id"]
} as const satisfies Record<ProviderKind, readonly string[]>;

type RequestIdHeader = typeof providerHeaders[ProviderKind][number];
const requestIdPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u;

export interface LlmProviderAttemptEvidence {
  provider: ProviderKind;
  httpStatus?: number;
  requestId?: string;
  requestIdHeader?: RequestIdHeader;
}

const capture = new AsyncLocalStorage<LlmProviderAttemptEvidence[]>();

/** An internal handle for durable settlement; public chat results and budget snapshots omit this evidence. */
export function withLlmProviderAttemptEvidence<T>(sink: LlmProviderAttemptEvidence[], run: () => Promise<T>): Promise<T> {
  return capture.run(sink, run);
}

function knownProvider(provider: unknown): provider is ProviderKind {
  return typeof provider === "string" && Object.hasOwn(providerHeaders, provider);
}

export function isLlmProviderAttemptEvidence(value: unknown): value is LlmProviderAttemptEvidence {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const evidence = value as Record<string, unknown>;
  if (Object.keys(evidence).some((key) => !["provider", "httpStatus", "requestId", "requestIdHeader"].includes(key))
    || !knownProvider(evidence.provider)) return false;
  const { provider, httpStatus, requestId, requestIdHeader } = evidence;
  if (httpStatus !== undefined && (typeof httpStatus !== "number" || !Number.isInteger(httpStatus) || httpStatus < 100 || httpStatus > 599)) return false;
  if (requestId === undefined && requestIdHeader === undefined) return true;
  return httpStatus !== undefined && typeof requestId === "string" && requestIdPattern.test(requestId)
    && typeof requestIdHeader === "string" && providerHeaders[provider].some((header) => header === requestIdHeader);
}

/** Collect response metadata before reading/parsing its body, including error and interrupted bodies. */
export async function fetchLlmProviderWithEvidence(config: Pick<ProviderConfig, "provider" | "apiKey">, endpoint: string,
  init: RequestInit, onAttempt?: (attempt: LlmProviderAttemptEvidence) => void): Promise<Response> {
  const sink = capture.getStore();
  if ((!sink && !onAttempt) || !knownProvider(config.provider)) return fetch(endpoint, init);

  const attempt: LlmProviderAttemptEvidence = { provider: config.provider };
  sink?.push(attempt);
  onAttempt?.(attempt);

  const response = await fetch(endpoint, init);
  if (!Number.isInteger(response.status) || response.status < 100 || response.status > 599) return response;
  attempt.httpStatus = response.status;
  const credential = config.apiKey?.trim();
  for (const header of providerHeaders[config.provider]) {
    const value = response.headers.get(header);
    if (!value || !requestIdPattern.test(value) || (credential && value.includes(credential))) continue;
    attempt.requestId = value;
    attempt.requestIdHeader = header;
    break;
  }
  return response;
}
