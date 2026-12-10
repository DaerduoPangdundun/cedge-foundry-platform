import { createHmac, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type {
  PlatformIdentityCredentialSource,
  PlatformIdentityProviderMode,
  PlatformIdentitySessionDescriptor,
  PlatformIdentitySessionTokenFormat,
  PlatformIdentityStatusResponse,
  PlatformPrincipal,
  PlatformPrincipalResolutionInput,
  PlatformPrincipalResponse
} from "#shared/identity";
import {
  ANONYMOUS_PLATFORM_PRINCIPAL,
  normalizePlatformPrincipal,
  type PlatformActorLike
} from "./access/platform_principal.js";
import type { PlatformIdentityService } from "../../core/runtime/platform_runtime_services.js";
import {
  envValue,
  PLATFORM_IDENTITY_SESSION_AUDIENCE_ENV_FLAG,
  PLATFORM_IDENTITY_SESSION_ISSUER_ENV_FLAG,
  PLATFORM_IDENTITY_SESSION_SECRET_ENV_FLAG
} from "../../core/runtime/runtime_env.js";

export const PLATFORM_IDENTITY_SESSION_TOKEN_FORMAT: PlatformIdentitySessionTokenFormat = "platform_hmac_v1";
export const PLATFORM_IDENTITY_SESSION_TOKEN_PREFIX = "ph1";
export const PLATFORM_IDENTITY_SESSION_COOKIE = "platform_session";
export const PLATFORM_IDENTITY_SESSION_CREDENTIAL_SOURCES: PlatformIdentityCredentialSource[] = [
  "cookie",
  "bearer"
];

export const PLATFORM_IDENTITY_REQUEST_HEADERS: string[] = ["Authorization"];

export interface PlatformIdentityServiceOptions {
  runtimeId?: string;
  productionReady?: boolean;
  notes?: string[];
  nextActions?: string[];
  sessionSecret?: string;
  sessionIssuer?: string;
  sessionAudience?: string;
}

interface ResolvedPlatformIdentityServiceOptions {
  runtimeId: string;
  mode: PlatformIdentityProviderMode;
  productionReady: boolean;
  acceptedRequestHeaders: string[];
  notes: string[];
  nextActions: string[];
  sessionSecret?: string;
  sessionIssuer?: string;
  sessionAudience?: string;
}

interface PlatformSessionCredential {
  token: string;
  source: PlatformIdentityCredentialSource;
}

interface PlatformSignedSessionPayload {
  sub?: unknown;
  id?: unknown;
  userId?: unknown;
  name?: unknown;
  displayName?: unknown;
  roles?: unknown;
  groups?: unknown;
  permissions?: unknown;
  exp?: unknown;
  iat?: unknown;
  nbf?: unknown;
  sid?: unknown;
  jti?: unknown;
  iss?: unknown;
  aud?: unknown;
}

export function createConfiguredPlatformIdentityService(
  options: Pick<PlatformIdentityServiceOptions, "runtimeId"> = {}
): PlatformIdentityService {
  const sessionSecret = envValue(PLATFORM_IDENTITY_SESSION_SECRET_ENV_FLAG);
  return createPlatformIdentityService({
    runtimeId: options.runtimeId,
    sessionSecret,
    sessionIssuer: envValue(PLATFORM_IDENTITY_SESSION_ISSUER_ENV_FLAG),
    sessionAudience: envValue(PLATFORM_IDENTITY_SESSION_AUDIENCE_ENV_FLAG)
  });
}

export function createPlatformIdentityService(
  options: PlatformIdentityServiceOptions = {}
): PlatformIdentityService {
  const resolved = resolveIdentityServiceOptions(options);
  return {
    status: () => identityStatus(resolved),
    resolvePrincipal: (input) => principalResponse(input, resolved),
    resolveRequestPrincipal: (request, url, actor) =>
      principalResponse(resolveRequestPrincipal(request, url, actor, resolved), resolved)
  };
}

function identityStatus(options: ResolvedPlatformIdentityServiceOptions): PlatformIdentityStatusResponse {
  return {
    ok: true,
    kind: "platform_identity_status",
    generatedAt: new Date().toISOString(),
    mode: options.mode,
    productionReady: options.productionReady,
    acceptedRequestHeaders: options.acceptedRequestHeaders,
    verifiedSession: {
      enabled: Boolean(options.sessionSecret),
      ...(options.sessionSecret ? { tokenFormat: PLATFORM_IDENTITY_SESSION_TOKEN_FORMAT } : {}),
      credentialSources: PLATFORM_IDENTITY_SESSION_CREDENTIAL_SOURCES,
      requireVerifiedPrincipal: true,
      acceptsUnverifiedRequestContext: false,
      ...(options.sessionIssuer ? { issuer: options.sessionIssuer } : {}),
      ...(options.sessionAudience ? { audience: options.sessionAudience } : {})
    },
    notes: options.notes,
    nextActions: options.nextActions
  };
}

function resolveIdentityServiceOptions(
  options: PlatformIdentityServiceOptions
): ResolvedPlatformIdentityServiceOptions {
  const mode = "verified_session";
  const sessionSecret = textValue(options.sessionSecret);
  const productionReady = options.productionReady ?? (mode === "verified_session" && Boolean(sessionSecret));
  return {
    runtimeId: options.runtimeId ?? "platform-runtime",
    mode,
    productionReady,
    acceptedRequestHeaders: PLATFORM_IDENTITY_REQUEST_HEADERS,
    notes: options.notes ?? defaultIdentityNotes(mode, productionReady, Boolean(sessionSecret)),
    nextActions: options.nextActions ?? defaultIdentityNextActions(productionReady),
    ...(sessionSecret ? { sessionSecret } : {}),
    ...(textValue(options.sessionIssuer) ? { sessionIssuer: textValue(options.sessionIssuer) } : {}),
    ...(textValue(options.sessionAudience) ? { sessionAudience: textValue(options.sessionAudience) } : {})
  };
}

function resolveRequestPrincipal(
  request: IncomingMessage,
  _url: URL,
  actor: PlatformActorLike | undefined,
  options: ResolvedPlatformIdentityServiceOptions
): PlatformPrincipalResolutionInput {
  const actorResolution = verifiedActorResolution(actor);
  if (actorResolution) return actorResolution;

  const sessionResolution = platformSessionResolutionFromRequest(request, options);
  if (sessionResolution) return sessionResolution;

  return unauthenticatedResolution([
    "Verified identity is required, but no valid platform session token was supplied."
  ]);
}

function platformSessionResolutionFromRequest(
  request: IncomingMessage,
  options: ResolvedPlatformIdentityServiceOptions
): PlatformPrincipalResolutionInput | null {
  const credential = sessionCredentialFromRequest(request);
  if (!credential) return null;

  if (!options.sessionSecret) {
    return unauthenticatedResolution([
      "A platform session token was supplied, but PLATFORM_IDENTITY_SESSION_SECRET is not configured."
    ], credential.source);
  }

  const verification = verifyPlatformSessionToken(credential.token, options);
  if (!verification.ok) {
    return unauthenticatedResolution([verification.warning], credential.source);
  }

  const principal = principalFromSessionPayload(verification.payload);
  if (!principal) {
    return unauthenticatedResolution([
      "Verified platform session token did not contain a usable subject or principal."
    ], credential.source);
  }

  return {
    principal,
    source: "verified_session",
    authenticated: true,
    session: sessionDescriptorFromPayload(verification.payload, credential.source),
    warnings: []
  };
}

function principalResponse(
  input: PlatformPrincipalResolutionInput,
  options: ResolvedPlatformIdentityServiceOptions
): PlatformPrincipalResponse {
  const warnings = unique([
    ...(input.warnings ?? []),
    ...(!options.productionReady ? ["Identity provider is not production-ready; verified platform sessions are required."] : []),
    ...(options.mode === "verified_session" && !options.sessionSecret
      ? ["Verified-session mode is selected, but no session verification secret is configured."]
      : []),
  ]);
  return {
    ok: true,
    kind: "platform_principal",
    generatedAt: new Date().toISOString(),
    mode: options.mode,
    productionReady: options.productionReady,
    authenticated: input.authenticated === true,
    principal: input.principal,
    ...(input.session ? { session: input.session } : {}),
    diagnostics: {
      ...(input.source ? { source: input.source } : {}),
      ...(input.session?.credentialSource ? { credentialSource: input.session.credentialSource } : {}),
      acceptedRequestHeaders: options.acceptedRequestHeaders,
      warnings
    },
    nextActions: options.nextActions
  };
}

function verifyPlatformSessionToken(
  token: string,
  options: ResolvedPlatformIdentityServiceOptions
): { ok: true; payload: PlatformSignedSessionPayload } | { ok: false; warning: string } {
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== PLATFORM_IDENTITY_SESSION_TOKEN_PREFIX) {
    return { ok: false, warning: "Platform session token format is invalid." };
  }
  const [, payloadPart, signaturePart] = parts;
  const expected = createHmac("sha256", options.sessionSecret ?? "")
    .update(`${PLATFORM_IDENTITY_SESSION_TOKEN_PREFIX}.${payloadPart}`)
    .digest("base64url");
  if (!safeEqual(signaturePart, expected)) {
    return { ok: false, warning: "Platform session token signature is invalid." };
  }
  const payload = decodeSessionPayload(payloadPart);
  if (!payload) {
    return { ok: false, warning: "Platform session token payload is invalid." };
  }
  const nowSeconds = Math.floor(Date.now() / 1000);
  const exp = numberValue(payload.exp);
  if (exp !== undefined && exp <= nowSeconds) {
    return { ok: false, warning: "Platform session token is expired." };
  }
  const nbf = numberValue(payload.nbf);
  if (nbf !== undefined && nbf > nowSeconds) {
    return { ok: false, warning: "Platform session token is not valid yet." };
  }
  const issuer = textValue(payload.iss);
  if (options.sessionIssuer && issuer !== options.sessionIssuer) {
    return { ok: false, warning: "Platform session token issuer does not match this runtime." };
  }
  if (options.sessionAudience && !audienceContains(payload.aud, options.sessionAudience)) {
    return { ok: false, warning: "Platform session token audience does not match this runtime." };
  }
  return { ok: true, payload };
}

function sessionCredentialFromRequest(request: IncomingMessage): PlatformSessionCredential | null {
  const cookieToken = cookieValue(request, PLATFORM_IDENTITY_SESSION_COOKIE);
  if (cookieToken) {
    return { token: cookieToken, source: "cookie" };
  }
  const authorization = headerValue(request, "authorization")?.trim();
  const bearer = authorization?.match(/^Bearer\s+(ph1\.[^\s]+)$/iu)?.[1];
  if (bearer) {
    return { token: bearer, source: "bearer" };
  }
  return null;
}

function headerValue(request: IncomingMessage, name: string): string | undefined {
  const value = request.headers[name.toLowerCase()];
  return Array.isArray(value) ? value[0] : value;
}

function principalFromSessionPayload(payload: PlatformSignedSessionPayload): PlatformPrincipal | undefined {
  return normalizePlatformPrincipal({
    id: textValue(payload.sub) ?? textValue(payload.id) ?? textValue(payload.userId),
    displayName: textValue(payload.name) ?? textValue(payload.displayName),
    roles: stringListValue(payload.roles),
    groups: stringListValue(payload.groups),
    permissions: stringListValue(payload.permissions),
    source: "verified_session"
  });
}

function verifiedActorResolution(actor: PlatformActorLike | undefined): PlatformPrincipalResolutionInput | null {
  const principal = normalizePlatformPrincipal({
    id: textValue(actor?.id) ?? textValue(actor?.user),
    displayName: textValue(actor?.user),
    roles: actor?.roles,
    permissions: actor?.permissions,
    source: "verified_session"
  });
  if (!principal) return null;
  return {
    principal,
    source: "verified_session",
    authenticated: true,
    warnings: []
  };
}

function sessionDescriptorFromPayload(
  payload: PlatformSignedSessionPayload,
  credentialSource: PlatformIdentityCredentialSource
): PlatformIdentitySessionDescriptor {
  return {
    tokenFormat: PLATFORM_IDENTITY_SESSION_TOKEN_FORMAT,
    credentialSource,
    ...(textValue(payload.sid) ?? textValue(payload.jti)
      ? { sessionId: textValue(payload.sid) ?? textValue(payload.jti) }
      : {}),
    ...(textValue(payload.iss) ? { issuer: textValue(payload.iss) } : {}),
    ...(firstAudience(payload.aud) ? { audience: firstAudience(payload.aud) } : {}),
    ...(numberValue(payload.iat) !== undefined ? { issuedAt: epochSecondsToIso(numberValue(payload.iat)) } : {}),
    ...(numberValue(payload.exp) !== undefined ? { expiresAt: epochSecondsToIso(numberValue(payload.exp)) } : {})
  };
}

function unauthenticatedResolution(
  warnings: string[],
  credentialSource: PlatformIdentityCredentialSource = "none"
): PlatformPrincipalResolutionInput {
  return {
    principal: ANONYMOUS_PLATFORM_PRINCIPAL,
    source: ANONYMOUS_PLATFORM_PRINCIPAL.source,
    authenticated: false,
    session: { credentialSource },
    warnings
  };
}

function configuredIdentityMode(): PlatformIdentityProviderMode {
  return "verified_session";
}

function defaultIdentityNotes(
  mode: PlatformIdentityProviderMode,
  productionReady: boolean,
  sessionSecretConfigured: boolean
): string[] {
  if (productionReady) {
    return [
      "Principal context is resolved by a verified platform session token.",
      "Unverified request principals are rejected for protected runtime access."
    ];
  }
  if (mode === "verified_session" && !sessionSecretConfigured) {
    return [
      "Verified-session mode is selected, but session token verification is not configured.",
      `Set ${PLATFORM_IDENTITY_SESSION_SECRET_ENV_FLAG} before treating principal context as authenticated.`
    ];
  }
  return [
    "Verified-session mode is selected, but session token verification is not configured.",
    "Request principal headers and query parameters are rejected."
  ];
}

function defaultIdentityNextActions(productionReady: boolean): string[] {
  return productionReady
    ? [
        "Keep ObjectSet and asset graph authorization consuming verified PlatformPrincipal responses.",
        "Rotate the platform session signing secret through deployment secret management."
      ]
    : [
        `Configure ${PLATFORM_IDENTITY_SESSION_SECRET_ENV_FLAG}.`,
        "Continue routing ObjectSet, action, scenario, and asset graph access checks through PlatformIdentityService."
      ];
}

function decodeSessionPayload(payloadPart: string): PlatformSignedSessionPayload | null {
  try {
    const decoded = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8")) as unknown;
    return isRecord(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

function audienceContains(value: unknown, expected: string): boolean {
  if (typeof value === "string") return value === expected;
  if (!Array.isArray(value)) return false;
  return value.some((item) => item === expected);
}

function firstAudience(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (Array.isArray(value)) return value.find((item): item is string => typeof item === "string" && Boolean(item.trim()));
  return undefined;
}

function cookieValue(request: IncomingMessage, name: string): string | undefined {
  const cookieHeader = headerText(request, "cookie");
  if (!cookieHeader) return undefined;
  for (const cookie of cookieHeader.split(";")) {
    const [rawName, ...rawValue] = cookie.split("=");
    if (rawName.trim() === name) {
      const value = rawValue.join("=").trim();
      return value ? decodeURIComponent(value) : undefined;
    }
  }
  return undefined;
}

function headerText(request: IncomingMessage, name: string): string | undefined {
  const value = request.headers[name.toLowerCase()];
  if (Array.isArray(value)) return textValue(value[0]);
  return textValue(value);
}

function safeEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

function epochSecondsToIso(value: number | undefined): string | undefined {
  return value === undefined ? undefined : new Date(value * 1000).toISOString();
}

function stringListValue(value: unknown): string[] | undefined {
  if (Array.isArray(value)) {
    const values = value.map((item) => textValue(item)).filter((item): item is string => Boolean(item));
    return values.length ? unique(values) : undefined;
  }
  const text = textValue(value);
  if (!text) return undefined;
  const values = text.split(",").map((item) => item.trim()).filter(Boolean);
  return values.length ? unique(values) : undefined;
}

function numberValue(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function textValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function unique(values: string[]): string[] {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}
