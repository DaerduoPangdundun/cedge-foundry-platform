import { createHmac } from "node:crypto";
import type { PlatformAuthUser } from "./platform_auth_model.js";
import { constantTimeStringEqual } from "./platform_auth_session_model.js";

const PREFIX = "fprt1";
const MAX_TTL_SECONDS = 300;

export const PLATFORM_FUNCTION_RUNTIME_API_SCOPES = [
  "api:admin-read",
  "api:functions-read",
  "api:ontologies-read",
  "api:orchestration-read",
  "api:usage:mediasets-read",
  "api:usage:ontologies-write"
] as const;

export const PLATFORM_FUNCTION_RUNTIME_PERMISSIONS = [
  "logic.run"
] as const;

export interface PlatformFunctionRuntimeTokenClaims {
  sub: string;
  org: string;
  space: string;
  functionId: string;
  runId: string;
  scopes: string[];
  permissions: string[];
  projectScope?: PlatformFunctionRuntimeProjectScope;
  iat: number;
  exp: number;
}

export interface PlatformFunctionRuntimeProjectScope {
  kind: "project_scope";
  projectId: string;
  principalId: string;
}

export function issuePlatformFunctionRuntimeToken(
  user: PlatformAuthUser,
  input: {
    functionId: string;
    runId: string;
    ttlSeconds?: number;
    tenant?: { organizationId: string; spaceId: string };
    projectScope?: PlatformFunctionRuntimeProjectScope;
  },
  secret: string
): { token: string; expiresAt: string; scopes: string[] } {
  const organizationId = (input.tenant?.organizationId ?? user.organizationId)?.trim();
  const spaceId = (input.tenant?.spaceId ?? user.defaultSpaceId)?.trim();
  if (!organizationId || !spaceId) throw new Error("Function runtime token requires tenant-bound user identity");
  const subject = requiredClaim(user.userId, "subject");
  const organization = requiredClaim(organizationId, "organization");
  const space = requiredClaim(spaceId, "space");
  const functionId = requiredClaim(input.functionId, "functionId");
  const runId = requiredClaim(input.runId, "runId");
  const projectScope = input.projectScope
    ? {
        kind: "project_scope" as const,
        projectId: requiredClaim(input.projectScope.projectId, "projectScope.projectId"),
        principalId: requiredClaim(input.projectScope.principalId, "projectScope.principalId")
    }
    : undefined;
  const scopes = projectScope ? [] : [...PLATFORM_FUNCTION_RUNTIME_API_SCOPES];
  const permissions = projectScope ? [] : [...PLATFORM_FUNCTION_RUNTIME_PERMISSIONS];
  const issuedAt = Math.floor(Date.now() / 1000);
  const ttl = Math.max(1, Math.min(MAX_TTL_SECONDS, Math.trunc(input.ttlSeconds ?? 300)));
  const claims: PlatformFunctionRuntimeTokenClaims = {
    sub: subject,
    org: organization,
    space,
    functionId,
    runId,
    scopes,
    permissions,
    ...(projectScope ? { projectScope } : {}),
    iat: issuedAt,
    exp: issuedAt + ttl
  };
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const signature = sign(payload, secret);
  return {
    token: `${PREFIX}.${payload}.${signature}`,
    expiresAt: new Date(claims.exp * 1000).toISOString(),
    scopes: claims.scopes
  };
}

export function verifyPlatformFunctionRuntimeToken(
  token: string,
  secret: string
): { ok: true; claims: PlatformFunctionRuntimeTokenClaims } | { ok: false; warning: string } {
  if (token.length > 16_384) return { ok: false, warning: "invalid Function runtime token" };
  const [prefix, payload, signature, ...rest] = token.split(".");
  if (prefix !== PREFIX || !payload || !signature || rest.length) {
    return { ok: false, warning: "invalid Function runtime token" };
  }
  if (!constantTimeStringEqual(signature, sign(payload, secret))) {
    return { ok: false, warning: "invalid Function runtime token signature" };
  }
  let claims: PlatformFunctionRuntimeTokenClaims;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, warning: "invalid Function runtime token payload" };
    }
    claims = parsed as PlatformFunctionRuntimeTokenClaims;
  } catch {
    return { ok: false, warning: "invalid Function runtime token payload" };
  }
  const now = Math.floor(Date.now() / 1000);
  if (
    !validClaim(claims.sub) || !validClaim(claims.org) || !validClaim(claims.space)
    || !validClaim(claims.functionId) || !validClaim(claims.runId)
    || !Number.isInteger(claims.iat) || !Number.isInteger(claims.exp)
    || claims.exp <= now || claims.iat > now + 30 || claims.exp - claims.iat > MAX_TTL_SECONDS
    || !validProjectScope(claims.projectScope)
    || JSON.stringify(claims.scopes) !== JSON.stringify(
      claims.projectScope ? [] : PLATFORM_FUNCTION_RUNTIME_API_SCOPES
    )
    || JSON.stringify(claims.permissions) !== JSON.stringify(
      claims.projectScope ? [] : PLATFORM_FUNCTION_RUNTIME_PERMISSIONS
    )
  ) {
    return { ok: false, warning: "invalid or expired Function runtime token claims" };
  }
  return { ok: true, claims };
}

function validProjectScope(value: unknown): value is PlatformFunctionRuntimeProjectScope | undefined {
  if (value === undefined) return true;
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const scope = value as Partial<PlatformFunctionRuntimeProjectScope> & Record<string, unknown>;
  return Object.keys(scope).length === 3
    && scope.kind === "project_scope"
    && validClaim(scope.projectId)
    && validClaim(scope.principalId);
}

export function isPlatformFunctionRuntimeToken(token: string): boolean {
  return token.startsWith(`${PREFIX}.`);
}

function sign(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(`${PREFIX}.${payload}`).digest("base64url");
}

function requiredClaim(value: string, name: string): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > 512) throw new Error(`Function runtime token ${name} is invalid`);
  return normalized;
}

function validClaim(value: unknown): value is string {
  return typeof value === "string" && Boolean(value.trim()) && value.length <= 512;
}
