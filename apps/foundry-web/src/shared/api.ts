export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: unknown,
    readonly retryAfterMs?: number
  ) {
    super(message);
  }
}

export const API_AUTH_REQUIRED_EVENT = "platform-api-auth-required";
export function platformApiPath(path: string): string {
  if (path !== "/api" && !path.startsWith("/api/")) {
    throw new Error("Platform API paths must start with /api/");
  }
  return path;
}

async function fetchStaticAsset(url: URL | string, accept: string, signal?: AbortSignal): Promise<Response> {
  const response = await fetch(url, {
    credentials: "same-origin",
    headers: { Accept: accept },
    ...(signal ? { signal } : {})
  });
  if (!response.ok) {
    throw new ApiError(`Static asset ${String(url)} returned ${response.status}`, response.status, undefined);
  }
  return response;
}

export async function loadStaticJsonAsset<T>(url: URL | string, signal?: AbortSignal): Promise<T> {
  const response = await fetchStaticAsset(url, "application/json", signal);
  return await response.json() as T;
}

export async function loadStaticTextAsset(url: URL | string, signal?: AbortSignal): Promise<string> {
  const response = await fetchStaticAsset(url, "text/plain, application/octet-stream", signal);
  if (response.headers.get("content-type")?.toLowerCase().includes("text/html")) {
    throw new ApiError("Expected a text asset but received HTML", response.status, undefined);
  }
  return response.text();
}

export async function loadStaticBinaryAsset(url: URL | string, accept = "application/octet-stream"): Promise<ArrayBuffer> {
  const response = await fetchStaticAsset(url, accept);
  return response.arrayBuffer();
}

async function parseErrorBody(response: Response): Promise<unknown> {
  const contentType = response.headers.get("content-type") ?? "";
  try {
    return contentType.includes("application/json")
      ? await response.json()
      : await response.text();
  } catch {
    return undefined;
  }
}

function notifyAuthRequired(path: string, status: number, body: unknown, suppressAuthRequired = false): void {
  if (suppressAuthRequired || status !== 401 || path.startsWith("/api/auth/") || typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(API_AUTH_REQUIRED_EVENT, { detail: { path, status, body } }));
}

function apiErrorMessage(path: string, status: number, body: unknown): string {
  if (body && typeof body === "object" && !Array.isArray(body)) {
    const record = body as Record<string, unknown>;
    const message = typeof record.error === "string"
      ? record.error
      : typeof record.message === "string"
        ? record.message
        : "";
    if (message.trim()) return message;
  }
  if (typeof body === "string" && body.trim()) return body;
  return `${path} returned ${status}`;
}

async function checkedApiFetch(path: string, init: RequestInit, options: ApiRequestOptions): Promise<Response> {
  const requestSession = apiSession;
  const response = await apiFetch(path, init);
  if (response.ok) return response;
  const body = await parseErrorBody(response);
  if (requestSession === apiSession && !options.signal?.aborted) {
    notifyAuthRequired(path, response.status, body, options.suppressAuthRequired);
  }
  throw new ApiError(
    apiErrorMessage(path, response.status, body),
    response.status,
    body,
    retryAfterMilliseconds(response.headers.get("retry-after"))
  );
}

export function retryAfterMilliseconds(value: string | null, now = Date.now()): number | undefined {
  if (!value?.trim()) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds * 1_000);
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? Math.max(0, timestamp - now) : undefined;
}

export type ApiRetryOptions = {
  maxAttempts?: number;
  maxDelayMs?: number;
};

type ApiRequestOptions = {
  dedupe?: boolean;
  headers?: Record<string, string>;
  retry?: false | ApiRetryOptions;
  signal?: AbortSignal;
  suppressAuthRequired?: boolean;
};

const DEFAULT_GET_RETRY_ATTEMPTS = 3;
const DEFAULT_GET_RETRY_MAX_DELAY_MS = 60_000;
const inFlightJsonGets = new Map<string, Promise<unknown>>();
let apiSession = new AbortController();

export function apiSessionSignal(): AbortSignal {
  return apiSession.signal;
}

/** Never attach a new session to a pending read made with the previous credentials. */
export function invalidateApiSession(): void {
  const previous = apiSession;
  apiSession = new AbortController();
  inFlightJsonGets.clear();
  previous.abort(new DOMException("API session changed", "AbortError"));
}

export function platformApiHeaders(headers?: HeadersInit): Headers {
  const result = new Headers(headers);
  if (!result.has("X-Requested-With")) {
    result.set("X-Requested-With", "XMLHttpRequest");
  }
  const csrfToken = platformCsrfToken();
  if (csrfToken && !result.has("X-Platform-CSRF-Token")) {
    result.set("X-Platform-CSRF-Token", csrfToken);
  }
  return result;
}

function platformCsrfToken(): string | undefined {
  if (typeof document === "undefined") return undefined;
  for (const cookie of document.cookie.split(";")) {
    const [rawName, ...rawValue] = cookie.split("=");
    if (rawName.trim() !== "platform_csrf") continue;
    try {
      return decodeURIComponent(rawValue.join("=").trim());
    } catch {
      return rawValue.join("=").trim();
    }
  }
  return undefined;
}

export function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(platformApiPath(path), {
    ...init,
    credentials: init.credentials ?? "same-origin",
    headers: platformApiHeaders(init.headers)
  });
}

export async function apiGet<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const retry = options.retry === false ? null : options.retry ?? {};
  const maxAttempts = retry ? positiveInteger(retry.maxAttempts, DEFAULT_GET_RETRY_ATTEMPTS) : 1;
  const maxDelayMs = retry ? positiveInteger(retry.maxDelayMs, DEFAULT_GET_RETRY_MAX_DELAY_MS) : 0;
  const dedupeKey = options.dedupe === false || options.signal || options.headers
    ? null
    : JSON.stringify([path, Boolean(options.suppressAuthRequired), maxAttempts, maxDelayMs]);
  const existing = dedupeKey ? inFlightJsonGets.get(dedupeKey) : undefined;
  if (existing) return existing as Promise<T>;
  const request = apiGetWithRetry<T>(path, options, maxAttempts, maxDelayMs);
  if (!dedupeKey) return request;
  const shared = request.finally(() => {
    if (inFlightJsonGets.get(dedupeKey) === shared) inFlightJsonGets.delete(dedupeKey);
  });
  inFlightJsonGets.set(dedupeKey, shared);
  return shared;
}

async function apiGetWithRetry<T>(
  path: string,
  options: ApiRequestOptions,
  maxAttempts: number,
  maxDelayMs: number
): Promise<T> {
  const requestSession = apiSession;
  let attempt = 0;
  while (attempt < maxAttempts) {
    if (requestSession !== apiSession) throw new DOMException("API session changed", "AbortError");
    attempt += 1;
    try {
      const response = await checkedApiFetch(path, { headers: options.headers, signal: options.signal }, options);
      const result = (await response.json()) as T;
      if (requestSession !== apiSession) throw new DOMException("API session changed", "AbortError");
      return result;
    } catch (error) {
      if (requestSession !== apiSession || attempt >= maxAttempts || !retryableGetError(error) || options.signal?.aborted) throw error;
      const lifetime = options.signal ? AbortSignal.any([requestSession.signal, options.signal]) : requestSession.signal;
      await abortableDelay(apiGetRetryDelayMs(error, attempt, maxDelayMs), lifetime);
    }
  }
  throw new Error(`GET ${path} exhausted its retry policy`);
}

function retryableGetError(error: unknown): boolean {
  if (error instanceof ApiError) return [429, 502, 503, 504].includes(error.status);
  return error instanceof TypeError;
}

export function apiGetRetryDelayMs(error: unknown, attempt: number, maxDelayMs: number): number {
  if (error instanceof ApiError && error.retryAfterMs !== undefined) {
    return Math.min(maxDelayMs, Math.max(0, error.retryAfterMs));
  }
  return Math.min(maxDelayMs, 250 * (2 ** Math.max(0, attempt - 1)));
}

export function abortableDelay(delayMs: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(signal.reason ?? new Error("request aborted"));
  return new Promise((resolve, reject) => {
    const timeoutId = window.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, delayMs);
    const onAbort = () => {
      window.clearTimeout(timeoutId);
      reject(signal?.reason ?? new Error("request aborted"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function positiveInteger(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : fallback;
}

export async function apiBlob(path: string, options: ApiRequestOptions = {}): Promise<Blob> {
  const requestSession = apiSession;
  const response = await checkedApiFetch(path, { headers: options.headers, signal: options.signal }, options);
  const result = await response.blob();
  requestSession.signal.throwIfAborted();
  return result;
}

async function apiJsonMutation<T>(
  method: "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  body: unknown,
  options: ApiRequestOptions
): Promise<T> {
  const requestSession = apiSession;
  const response = await checkedApiFetch(path, {
    method,
    headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...options.headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: options.signal
  }, options);
  requestSession.signal.throwIfAborted();
  // A write may affect several resources. A refresh must not join an older read.
  inFlightJsonGets.clear();
  if (response.status === 204 || response.status === 205) return undefined as T;
  const result = await response.json() as T;
  requestSession.signal.throwIfAborted();
  return result;
}

export function apiPost<T>(path: string, body: unknown = {}, options: ApiRequestOptions = {}): Promise<T> {
  return apiJsonMutation<T>("POST", path, body, options);
}

export function apiPut<T>(path: string, body: unknown = {}, options: ApiRequestOptions = {}): Promise<T> {
  return apiJsonMutation<T>("PUT", path, body, options);
}

export function apiPatch<T>(path: string, body: unknown = {}, options: ApiRequestOptions = {}): Promise<T> {
  return apiJsonMutation<T>("PATCH", path, body, options);
}

export function apiDelete<T>(path: string, body?: unknown, options: ApiRequestOptions = {}): Promise<T> {
  return apiJsonMutation<T>("DELETE", path, body, options);
}
