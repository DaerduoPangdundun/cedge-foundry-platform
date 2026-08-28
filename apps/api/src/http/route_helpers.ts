import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import { readBody, sendJson } from "./http.js";
import { logPlatformHttpError } from "./platform_http_observability.js";

export const MAX_JSON_REQUEST_BODY_BYTES = 1024 * 1024;

export class HttpRouteError extends Error {
  readonly publicMessage: string;

  constructor(message: string, readonly status = 400) {
    super(message);
    this.publicMessage = message;
  }
}

export async function readJsonValue(request: IncomingMessage): Promise<unknown> {
  const raw = await readBody(request, MAX_JSON_REQUEST_BODY_BYTES);
  try {
    return JSON.parse(raw || "{}");
  } catch {
    throw new HttpRouteError("invalid JSON request body", 400);
  }
}

export async function readJsonValueWithLimit(
  request: IncomingMessage,
  maxBytes: number
): Promise<unknown> {
  const raw = await readBody(request, maxBytes);
  try {
    return JSON.parse(raw || "{}");
  } catch {
    throw new HttpRouteError("invalid JSON request body", 400);
  }
}

export async function readJsonBodyWithSchema<T>(
  request: IncomingMessage,
  schema: z.ZodType<T>
): Promise<T> {
  return parseRequestSchema(await readJsonValue(request), schema, "request body");
}

export async function readJsonBodyWithLimitAndSchema<T>(
  request: IncomingMessage,
  maxBytes: number,
  schema: z.ZodType<T>
): Promise<T> {
  return parseRequestSchema(await readJsonValueWithLimit(request, maxBytes), schema, "request body");
}

export function parseRequestSchema<T>(input: unknown, schema: z.ZodType<T>, source: string): T {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const error = new HttpRouteError(`invalid ${source}`, 400) as HttpRouteError & {
    details: Record<string, unknown>;
  };
  error.details = {
    code: "INVALID_REQUEST_SCHEMA",
    issues: result.error.issues.slice(0, 20).map((issue) => ({
      code: issue.code,
      message: issue.message,
      path: issue.path.length ? issue.path.map(String).join(".") : "$"
    }))
  };
  throw error;
}

export const DEFAULT_MAX_POSITIVE_INTEGER_QUERY_PARAM = 5_000;

export function readPositiveIntegerQueryParam(
  url: URL,
  name: string,
  fallback: number,
  maximum = DEFAULT_MAX_POSITIVE_INTEGER_QUERY_PARAM
): number {
  const raw = url.searchParams.get(name);
  if (raw === null || raw.trim() === "") {
    return fallback;
  }
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new HttpRouteError(`${name} must be a positive integer`, 400);
  }
  const effectiveMaximum = Math.max(fallback, maximum);
  if (parsed > effectiveMaximum) {
    throw new HttpRouteError(`${name} must be at most ${effectiveMaximum}`, 400);
  }
  return parsed;
}

export function readOptionalPositiveIntegerQueryParam(url: URL, name: string): number | undefined {
  const raw = url.searchParams.get(name);
  if (raw === null || raw.trim() === "") {
    return undefined;
  }
  return readPositiveIntegerQueryParam(url, name, 1);
}

export function matchRoutePath(url: URL, template: string): Record<string, string> | null {
  const routeSegments = url.pathname.split("/");
  const templateSegments = template.split("/");
  if (routeSegments.length !== templateSegments.length) {
    return null;
  }
  const params: Record<string, string> = {};
  for (let index = 0; index < templateSegments.length; index += 1) {
    const expected = templateSegments[index];
    const actual = routeSegments[index];
    if (expected.startsWith(":")) {
      const name = expected.slice(1);
      if (!name || actual === "") {
        return null;
      }
      try {
        params[name] = decodeURIComponent(actual);
      } catch {
        throw new HttpRouteError(`invalid ${name} route parameter`, 400);
      }
      continue;
    }
    if (actual !== expected) {
      return null;
    }
  }
  return params;
}

export function routeErrorStatus(error: unknown): number {
  const status = error && typeof error === "object" && "status" in error
    ? (error as { status?: unknown }).status
    : undefined;
  return typeof status === "number" && status >= 400 && status < 600 ? status : 500;
}

export type RouteErrorBody = { error: string } & Record<string, unknown>;

export function routeErrorBody(error: unknown): RouteErrorBody {
  const status = routeErrorStatus(error);
  const publicMessage = publicRouteErrorMessage(error);
  if (status >= 500) {
    return {
      error: publicMessage ?? "internal server error",
      ...publicRouteErrorDetails(error)
    };
  }
  // Errors that explicitly declare a public message must never fall back to
  // their raw message on client-error statuses either.
  const rawMessage = publicMessage ?? (error instanceof Error ? error.message : String(error));
  if (isSensitiveSystemError(rawMessage)) {
    return {
      error: "a system error occurred",
      ...routeErrorDetails(error)
    };
  }
  return {
    error: rawMessage,
    ...routeErrorDetails(error)
  };
}

function publicRouteErrorDetails(error: unknown): Record<string, unknown> {
  const code = routeErrorDetails(error).code;
  return typeof code === "string" && /^[A-Z][A-Z0-9_]{2,}$/u.test(code)
    ? { code }
    : {};
}

function publicRouteErrorMessage(error: unknown): string | undefined {
  const publicMessage = error && typeof error === "object" && "publicMessage" in error
    ? (error as { publicMessage?: unknown }).publicMessage
    : undefined;
  return typeof publicMessage === "string" && publicMessage.trim() ? publicMessage : undefined;
}

function routeErrorDetails(error: unknown): Record<string, unknown> {
  if (!error || typeof error !== "object" || !("details" in error)) return {};
  const details = (error as { details?: unknown }).details;
  return details && typeof details === "object" && !Array.isArray(details)
    ? details as Record<string, unknown>
    : {};
}

function isSensitiveSystemError(message: string): boolean {
  const normalized = message.toLowerCase();
  // Block SQL snippets and common DB error patterns
  if (
    normalized.includes("select ") ||
    normalized.includes("insert into") ||
    normalized.includes("update platform_") ||
    normalized.includes("delete from") ||
    normalized.includes("where ") ||
    normalized.includes("invalid input syntax for type") ||
    normalized.includes("duplicate key value violates unique constraint") ||
    normalized.includes("relation \"") ||
    normalized.includes("column \"")
  ) {
    return true;
  }
  // Block file system paths
  if (normalized.includes(":\\") || normalized.includes("/") && normalized.includes(".js")) {
    return true;
  }
  return false;
}

export function sendRouteError(response: ServerResponse, error: unknown): void {
  const status = routeErrorStatus(error);
  if (status >= 500) logPlatformHttpError(error, { statusCode: status });
  sendJson(response, routeErrorBody(error), status);
}
