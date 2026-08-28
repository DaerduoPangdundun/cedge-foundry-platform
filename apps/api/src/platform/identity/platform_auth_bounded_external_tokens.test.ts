import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  PLATFORM_EXTERNAL_ID_TOKEN_MAX_ENCODED_CHARS,
  PLATFORM_SIGNED_TOKEN_MAX_ENCODED_CHARS
} from "../../core/limits/platform_bounded_encoding.js";
import {
  decodeJwtObject,
  signExternalLoginState,
  verifyExternalLoginState,
  verifyOidcIdToken
} from "./platform_auth_service_external_login.js";

describe("bounded external identity tokens", () => {
  it("accepts canonical signed state and rejects suffixes or oversized input", () => {
    const secret = "external-login-test-secret";
    const state = signExternalLoginState({
      version: 2,
      stateId: "state-1",
      sourceId: "source-1",
      realmId: "realm-1",
      organizationId: "org-1",
      spaceId: "space-1",
      nonce: "nonce-1",
      issuedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 60_000).toISOString()
    }, secret);

    assert.equal(verifyExternalLoginState(state, secret).stateId, "state-1");
    const unscopedLegacyState = signExternalLoginState({
      version: 1,
      stateId: "legacy-state",
      sourceId: "source-1",
      realmId: "realm-1",
      nonce: "nonce-1",
      issuedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 60_000).toISOString()
    }, secret);
    assert.throws(() => verifyExternalLoginState(unscopedLegacyState, secret), /state payload is invalid/);
    assert.throws(() => verifyExternalLoginState(`${state}.suffix`, secret), /state is invalid/);
    assert.throws(
      () => verifyExternalLoginState(
        "x".repeat(PLATFORM_SIGNED_TOKEN_MAX_ENCODED_CHARS + 1),
        secret
      ),
      /state is invalid/
    );
  });

  it("rejects oversized OIDC parts and complete tokens before remote key lookup", async () => {
    assert.throws(
      () => decodeJwtObject("x".repeat(PLATFORM_EXTERNAL_ID_TOKEN_MAX_ENCODED_CHARS + 1)),
      /OIDC id_token is invalid/
    );
    let fetched = false;
    await assert.rejects(
      () => verifyOidcIdToken(
        {} as Parameters<typeof verifyOidcIdToken>[0],
        "x".repeat(PLATFORM_EXTERNAL_ID_TOKEN_MAX_ENCODED_CHARS + 1),
        "nonce",
        async () => {
          fetched = true;
          return new Response();
        }
      ),
      /OIDC id_token is invalid/
    );
    assert.equal(fetched, false);
  });
});
