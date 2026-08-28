import assert from "node:assert/strict";
import type { IncomingMessage } from "node:http";
import { describe, it } from "node:test";
import { PLATFORM_IDENTITY_SESSION_COOKIE } from "./platform_identity.js";
import {
  configurePlatformAuthSessionSecret,
  cookieSecure,
  createPlatformAuthCsrfToken,
  headerText,
  platformAuthClearCsrfCookie,
  platformAuthClearCookie,
  platformAuthCsrfCookie,
  platformAuthCookie,
  latestPlatformAuthSessionLastSeen,
  nativeAccessTtlSeconds,
  nativeRefreshTtlSeconds,
  requestIp,
  sessionCredentialFromRequest,
  sessionTtlSeconds,
  shouldPersistPlatformAuthSessionLastSeen,
  signSessionToken,
  signNativeRefreshToken,
  tokenHash,
  verifySessionToken,
  verifyNativeRefreshToken
} from "./platform_auth_session_model.js";
import {
  PLATFORM_AUTH_COOKIE_SECURE_ENV_FLAG,
  PLATFORM_AUTH_NATIVE_ACCESS_TTL_MINUTES_ENV_FLAG,
  PLATFORM_AUTH_NATIVE_REFRESH_TTL_DAYS_ENV_FLAG,
  PLATFORM_AUTH_SESSION_TTL_HOURS_ENV_FLAG,
  PLATFORM_AUTH_TRUSTED_PROXY_CIDRS_ENV_FLAG,
  PLATFORM_IDENTITY_MODE_ENV_FLAG,
  PLATFORM_IDENTITY_SESSION_AUDIENCE_ENV_FLAG,
  PLATFORM_IDENTITY_SESSION_ISSUER_ENV_FLAG,
  PLATFORM_IDENTITY_SESSION_SECRET_ENV_FLAG
} from "../../core/runtime/runtime_env.js";
import { PLATFORM_SIGNED_TOKEN_MAX_ENCODED_CHARS } from "../../core/limits/platform_bounded_encoding.js";

const ENV_KEYS = [
  "NODE_ENV",
  PLATFORM_AUTH_COOKIE_SECURE_ENV_FLAG,
  PLATFORM_AUTH_NATIVE_ACCESS_TTL_MINUTES_ENV_FLAG,
  PLATFORM_AUTH_NATIVE_REFRESH_TTL_DAYS_ENV_FLAG,
  PLATFORM_AUTH_SESSION_TTL_HOURS_ENV_FLAG,
  PLATFORM_AUTH_TRUSTED_PROXY_CIDRS_ENV_FLAG,
  PLATFORM_IDENTITY_MODE_ENV_FLAG,
  PLATFORM_IDENTITY_SESSION_AUDIENCE_ENV_FLAG,
  PLATFORM_IDENTITY_SESSION_ISSUER_ENV_FLAG,
  PLATFORM_IDENTITY_SESSION_SECRET_ENV_FLAG
];

describe("platform auth session model", () => {
  it("builds auth cookies from session config", () => withEnv({
    [PLATFORM_AUTH_COOKIE_SECURE_ENV_FLAG]: "true",
    [PLATFORM_AUTH_SESSION_TTL_HOURS_ENV_FLAG]: "2"
  }, () => {
    assert.equal(sessionTtlSeconds(), 7200);
    assert.equal(cookieSecure(), true);
    assert.equal(platformAuthCookie("token value", 60), `${PLATFORM_IDENTITY_SESSION_COOKIE}=token%20value; Max-Age=60; Path=/; HttpOnly; SameSite=Lax; Secure`);
    assert.equal(platformAuthClearCookie(), `${PLATFORM_IDENTITY_SESSION_COOKIE}=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax; Secure`);
    assert.equal(platformAuthCsrfCookie("csrf value", 60), "platform_csrf=csrf%20value; Max-Age=60; Path=/; SameSite=Lax; Secure");
    assert.equal(platformAuthClearCsrfCookie(), "platform_csrf=; Max-Age=0; Path=/; SameSite=Lax; Secure");
    assert.equal(createPlatformAuthCsrfToken().length > 20, true);
  }));

  it("defaults production cookies to Secure and caps session lifetime", () => withEnv({
    NODE_ENV: "production",
    [PLATFORM_AUTH_SESSION_TTL_HOURS_ENV_FLAG]: "1000"
  }, () => {
    assert.equal(cookieSecure(), true);
    assert.equal(sessionTtlSeconds(), 24 * 60 * 60);
  }));

  it("defaults session lifetime to eight hours", () => withEnv({}, () => {
    assert.equal(sessionTtlSeconds(), 8 * 60 * 60);
  }));

  it("uses bounded native access and refresh lifetimes", () => withEnv({
    [PLATFORM_AUTH_NATIVE_ACCESS_TTL_MINUTES_ENV_FLAG]: "1000",
    [PLATFORM_AUTH_NATIVE_REFRESH_TTL_DAYS_ENV_FLAG]: "1000"
  }, () => {
    assert.equal(nativeAccessTtlSeconds(), 60 * 60);
    assert.equal(nativeRefreshTtlSeconds(), 90 * 24 * 60 * 60);
  }));

  it("coalesces last-seen writes without moving session activity backwards", () => {
    const persistedAt = "2026-08-10T00:00:00.000Z";
    assert.equal(shouldPersistPlatformAuthSessionLastSeen(
      persistedAt,
      "2026-08-10T00:00:59.999Z"
    ), false);
    assert.equal(shouldPersistPlatformAuthSessionLastSeen(
      persistedAt,
      "2026-08-10T00:01:00.000Z"
    ), true);
    assert.equal(latestPlatformAuthSessionLastSeen(
      persistedAt,
      "2026-08-09T23:59:59.000Z"
    ), persistedAt);
    assert.equal(latestPlatformAuthSessionLastSeen(
      "invalid",
      "2026-08-10T00:01:00.000Z"
    ), "2026-08-10T00:01:00.000Z");
  });

  it("generates a session secret and enables verified session identity mode", () => withEnv({}, () => {
    const secret = configurePlatformAuthSessionSecret();

    assert.equal(secret.length > 20, true);
    assert.equal(process.env[PLATFORM_IDENTITY_SESSION_SECRET_ENV_FLAG], secret);
    assert.equal(process.env[PLATFORM_IDENTITY_MODE_ENV_FLAG], "verified_session");
  }));

  it("rejects weak configured session signing secrets", () => withEnv({
    [PLATFORM_IDENTITY_SESSION_SECRET_ENV_FLAG]: "too-short"
  }, () => {
    assert.throws(() => configurePlatformAuthSessionSecret(), /at least 32 bytes/u);
  }));

  it("signs and verifies session tokens with issuer and audience checks", () => withEnv({
    [PLATFORM_IDENTITY_SESSION_ISSUER_ENV_FLAG]: "issuer-1",
    [PLATFORM_IDENTITY_SESSION_AUDIENCE_ENV_FLAG]: "audience-1"
  }, () => {
    const token = signSessionToken({
      sub: "user-1",
      sid: "session-1",
      org: "org-one",
      space: "space-one",
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 60,
      iss: "issuer-1",
      aud: "audience-1"
    }, "secret");

    const verified = verifySessionToken(token, "secret");
    assert.equal(verified.ok, true);
    assert.equal(verified.ok ? verified.payload.sid : undefined, "session-1");
    assert.equal(verifySessionToken(`${token.slice(0, -1)}x`, "secret").ok, false);
    const tenantlessToken = signSessionToken({
      sub: "user-1",
      sid: "legacy-session",
      org: "",
      space: "",
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 60
    }, "secret");
    assert.deepEqual(verifySessionToken(tenantlessToken, "secret"), {
      ok: false,
      warning: "session tenant context is missing"
    });
    assert.deepEqual(
      verifySessionToken("x".repeat(PLATFORM_SIGNED_TOKEN_MAX_ENCODED_CHARS + 1), "secret"),
      { ok: false, warning: "invalid session token" }
    );

    process.env[PLATFORM_IDENTITY_SESSION_AUDIENCE_ENV_FLAG] = "other-audience";
    assert.deepEqual(verifySessionToken(token, "secret"), {
      ok: false,
      warning: "session audience mismatch"
    });
  }));

  it("extracts credentials and request metadata", () => {
    const headerOnlyRequest = request({
      authorization: "Bearer ph1.payload.signature",
      "x-platform-session": "header-token"
    });
    assert.deepEqual(sessionCredentialFromRequest(headerOnlyRequest), {
      token: "ph1.payload.signature",
      source: "bearer"
    });

    const cookieRequest = request({
      cookie: `other=1; ${PLATFORM_IDENTITY_SESSION_COOKIE}=cookie%20token`,
      "x-forwarded-for": "203.0.113.4, 10.0.0.1"
    }, "127.0.0.1");
    assert.deepEqual(sessionCredentialFromRequest(cookieRequest), {
      token: "cookie token",
      source: "cookie"
    });
    assert.equal(headerText(cookieRequest, "cookie")?.includes(PLATFORM_IDENTITY_SESSION_COOKIE), true);
    assert.equal(requestIp(cookieRequest), "127.0.0.1");
    assert.equal(tokenHash("token").length, 64);
  });

  it("signs bounded, rotating native refresh tokens", () => {
    const now = Math.floor(Date.now() / 1000);
    const token = signNativeRefreshToken({
      sid: "session-native",
      sub: "user-native",
      org: "org-one",
      space: "space-one",
      generation: 2,
      jti: "refresh-id",
      amr: ["password", "totp"],
      acr: "multi_factor",
      iat: now,
      exp: now + 60
    }, "secret");
    const verified = verifyNativeRefreshToken(token, "secret");
    assert.equal(verified.ok, true);
    assert.equal(verified.ok ? verified.payload.generation : undefined, 2);
    assert.equal(verifyNativeRefreshToken(`${token.slice(0, -1)}x`, "secret").ok, false);
    const expired = signNativeRefreshToken({
      sid: "session-native",
      sub: "user-native",
      org: "org-one",
      space: "space-one",
      generation: 1,
      jti: "expired",
      iat: now - 120,
      exp: now - 60
    }, "secret");
    assert.deepEqual(verifyNativeRefreshToken(expired, "secret"), {
      ok: false,
      warning: "native refresh token expired"
    });
  });

  it("uses the first untrusted hop only when the direct proxy is trusted", () => withEnv({
    [PLATFORM_AUTH_TRUSTED_PROXY_CIDRS_ENV_FLAG]: "127.0.0.0/8,10.0.0.1"
  }, () => {
    assert.equal(requestIp(request({
      "x-forwarded-for": "198.51.100.9, 203.0.113.4, 10.0.0.1"
    }, "127.0.0.1")), "203.0.113.4");
    assert.equal(requestIp(request({
      "x-forwarded-for": "198.51.100.9"
    }, "192.0.2.10")), "192.0.2.10");
    assert.equal(requestIp(request({
      "x-forwarded-for": "198.51.100.9, not-an-ip"
    }, "127.0.0.1")), "127.0.0.1");
    assert.equal(requestIp(request({
      "x-forwarded-for": Array.from({ length: 65 }, () => "10.0.0.1").join(",")
    }, "127.0.0.1")), "127.0.0.1");
  }));
});

function request(headers: Record<string, string>, remoteAddress?: string): IncomingMessage {
  return {
    headers,
    socket: { remoteAddress }
  } as unknown as IncomingMessage;
}

function withEnv<T>(patch: Record<string, string>, task: () => T): T {
  const previous = new Map(ENV_KEYS.map((key) => [key, process.env[key]]));
  try {
    for (const key of ENV_KEYS) {
      delete process.env[key];
    }
    for (const [key, value] of Object.entries(patch)) {
      process.env[key] = value;
    }
    return task();
  } finally {
    for (const key of ENV_KEYS) {
      const value = previous.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}
