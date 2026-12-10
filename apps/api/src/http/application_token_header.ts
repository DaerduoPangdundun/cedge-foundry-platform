import type {IncomingMessage} from "node:http";
import {DEVELOPER_APPLICATION_TOKEN_HEADER} from "../platform/developer-applications/developer_application_token.js";

/** Transport parsing only; operation scope and token authorization remain with their native owners. */
export function applicationTokenFromRequest(request: IncomingMessage): string | undefined {
  const value = request.headers[DEVELOPER_APPLICATION_TOKEN_HEADER];
  return (Array.isArray(value) ? value[0] : value)?.trim() || undefined;
}

export function requestHasApplicationToken(request: IncomingMessage): boolean {
  return Boolean(applicationTokenFromRequest(request));
}
