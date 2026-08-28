import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { afterEach, describe, it } from "node:test";
import { PLATFORM_AUTH_NATIVE_REDIRECT_URIS_ENV_FLAG } from "../../core/runtime/runtime_env.js";
import { PlatformAuthError } from "./platform_auth_model.js";
import {
  exchangeNativeAuthorizationCode,
  nativeSsoCallbackRedirect,
  openNativeSsoRequest,
  sealNativeAuthorizationCode,
  sealNativeSsoRequest
} from "./platform_auth_native_sso.js";

const ORIGINAL_REDIRECT_URIS = process.env[PLATFORM_AUTH_NATIVE_REDIRECT_URIS_ENV_FLAG];
const SECRET = "native-sso-test-secret";
const VERIFIER = "v".repeat(43);
const CHALLENGE = createHash("sha256").update(VERIFIER, "ascii").digest("base64url");

afterEach(() => {
  if (ORIGINAL_REDIRECT_URIS === undefined) delete process.env[PLATFORM_AUTH_NATIVE_REDIRECT_URIS_ENV_FLAG];
  else process.env[PLATFORM_AUTH_NATIVE_REDIRECT_URIS_ENV_FLAG] = ORIGINAL_REDIRECT_URIS;
});

describe("platform native SSO authorization code", () => {
  it("seals the native request and only accepts an exact allowlisted redirect", () => {
    process.env[PLATFORM_AUTH_NATIVE_REDIRECT_URIS_ENV_FLAG] = "foundry://auth/callback,https://mobile.example.com/auth/callback";
    const sealed = sealNativeSsoRequest({
      organizationId: "org-acme",
      spaceId: "space-operations",
      redirectUri: "foundry://auth/callback",
      codeChallenge: CHALLENGE,
      codeChallengeMethod: "S256",
      device: { deviceId: "ios-001", platform: "ios", appId: "com.example.foundry" }
    }, SECRET);

    assert.equal(sealed.startsWith("pns1."), true);
    assert.equal(sealed.includes("ios-001"), false);
    assert.equal(sealed.includes("foundry://"), false);
    assert.deepEqual(openNativeSsoRequest(sealed, SECRET), {
      redirectUri: "foundry://auth/callback",
      codeChallenge: CHALLENGE,
      device: { deviceId: "ios-001", platform: "ios", appId: "com.example.foundry" }
    });

    assert.throws(
      () => sealNativeSsoRequest({
        organizationId: "org-acme",
        spaceId: "space-operations",
        redirectUri: "foundry://auth/callback?next=evil",
        codeChallenge: CHALLENGE,
        codeChallengeMethod: "S256",
        device: { deviceId: "ios-001", platform: "ios" }
      }, SECRET),
      (error) => error instanceof PlatformAuthError && error.status === 400
    );
  });

  it("binds the opaque authorization code to PKCE and rejects tampering", () => {
    process.env[PLATFORM_AUTH_NATIVE_REDIRECT_URIS_ENV_FLAG] = "foundry://auth/callback";
    const request = openNativeSsoRequest(sealNativeSsoRequest({
      organizationId: "org-acme",
      spaceId: "space-operations",
      redirectUri: "foundry://auth/callback",
      codeChallenge: CHALLENGE,
      codeChallengeMethod: "S256",
      device: { deviceId: "ios-001", platform: "ios" }
    }, SECRET), SECRET);
    const code = sealNativeAuthorizationCode("refresh-secret", request, SECRET);

    assert.equal(code.startsWith("pac1."), true);
    assert.equal(code.includes("refresh-secret"), false);
    assert.deepEqual(exchangeNativeAuthorizationCode(code, VERIFIER, SECRET), {
      refreshToken: "refresh-secret",
      deviceId: "ios-001"
    });
    assert.throws(
      () => exchangeNativeAuthorizationCode(code, "x".repeat(43), SECRET),
      (error) => error instanceof PlatformAuthError && error.status === 401
    );
    const tamperedParts = code.split(".");
    tamperedParts[2] = `${tamperedParts[2]![0] === "A" ? "B" : "A"}${tamperedParts[2]!.slice(1)}`;
    assert.throws(
      () => exchangeNativeAuthorizationCode(tamperedParts.join("."), VERIFIER, SECRET),
      (error) => error instanceof PlatformAuthError && error.status === 401
    );
  });

  it("returns only the opaque code and correlation state to the app callback", () => {
    process.env[PLATFORM_AUTH_NATIVE_REDIRECT_URIS_ENV_FLAG] = "foundry://auth/callback";
    const redirect = new URL(nativeSsoCallbackRedirect(
      "foundry://auth/callback",
      "pac1.opaque-code",
      "state-001"
    ));
    assert.equal(redirect.protocol, "foundry:");
    assert.equal(redirect.host, "auth");
    assert.equal(redirect.pathname, "/callback");
    assert.equal(redirect.searchParams.get("code"), "pac1.opaque-code");
    assert.equal(redirect.searchParams.get("state"), "state-001");
    assert.equal(redirect.searchParams.has("access_token"), false);
    assert.equal(redirect.searchParams.has("refresh_token"), false);
  });
});
