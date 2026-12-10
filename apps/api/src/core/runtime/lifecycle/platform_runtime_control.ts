import { createHash, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { sendJson } from "../../../http/http.js";

export const PLATFORM_RUNTIME_CONTROL_TOKEN_ENV = "FOUNDRY_RUNTIME_CONTROL_TOKEN";
export const PLATFORM_RUNTIME_CONTROL_HEADER = "x-foundry-runtime-control";
export const PLATFORM_RUNTIME_SHUTDOWN_PATH = "/api/runtime/control/shutdown";

export interface PlatformRuntimeControlOptions {
  token?: string;
  requestShutdown(): void;
  schedule?: (task: () => void) => void;
}

export async function handlePlatformRuntimeControlRequest(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  options: PlatformRuntimeControlOptions
): Promise<boolean> {
  if (url.pathname !== PLATFORM_RUNTIME_SHUTDOWN_PATH) return false;
  if (request.method !== "POST") {
    sendJson(response, { error: "method not allowed" }, 405);
    return true;
  }
  const expectedToken = normalizedControlToken(options.token);
  if (!expectedToken) {
    sendJson(response, { error: "not found" }, 404);
    return true;
  }
  if (!isLoopbackAddress(request.socket.remoteAddress)) {
    sendJson(response, { error: "runtime control requires a loopback connection" }, 403);
    return true;
  }
  const suppliedToken = headerValue(request.headers[PLATFORM_RUNTIME_CONTROL_HEADER]);
  if (!suppliedToken || !constantTimeTokenEqual(expectedToken, suppliedToken)) {
    sendJson(response, { error: "runtime control authentication failed" }, 403);
    return true;
  }
  sendJson(response, {
    ok: true,
    kind: "platform_runtime_shutdown_accepted",
    acceptedAt: new Date().toISOString()
  }, 202);
  const schedule = options.schedule ?? ((task: () => void) => setImmediate(task));
  schedule(options.requestShutdown);
  return true;
}

export function platformRuntimeControlToken(value = process.env[PLATFORM_RUNTIME_CONTROL_TOKEN_ENV]): string | undefined {
  return normalizedControlToken(value);
}

export function isLoopbackAddress(address: string | undefined): boolean {
  if (!address) return false;
  const normalized = address.trim().toLowerCase();
  return normalized === "127.0.0.1" || normalized === "::1" || normalized === "::ffff:127.0.0.1";
}

function normalizedControlToken(value: string | undefined): string | undefined {
  const token = value?.trim();
  return token && token.length >= 32 ? token : undefined;
}

function headerValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0]?.trim() : value?.trim();
}

function constantTimeTokenEqual(expected: string, supplied: string): boolean {
  const expectedDigest = createHash("sha256").update(expected).digest();
  const suppliedDigest = createHash("sha256").update(supplied).digest();
  return timingSafeEqual(expectedDigest, suppliedDigest);
}
