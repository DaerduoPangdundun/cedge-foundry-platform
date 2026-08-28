import assert from "node:assert/strict";
import type { IncomingMessage } from "node:http";
import { describe, it } from "node:test";
import {
  apiKeyCredentialFromRequest,
  createPlatformAuthApiKeyMaterial,
  inspectPlatformAuthApiKeyToken,
  locatorFromPlatformAuthApiKeyToken,
  platformAuthApiKeyTokenHash,
  shouldPersistPlatformAuthApiKeyLastUsed
} from "./platform_auth_api_keys.js";

describe("platform auth API keys", () => {
  it("extracts bearer and API key headers without treating them as session cookies", () => {
    assert.deepEqual(apiKeyCredentialFromRequest(request({
      authorization: "Bearer bearer-token"
    })), {
      token: "bearer-token",
      source: "authorization_bearer"
    });

    assert.deepEqual(apiKeyCredentialFromRequest(request({
      "x-platform-api-key": "platform-key"
    })), {
      token: "platform-key",
      source: "x_platform_api_key"
    });

    assert.deepEqual(apiKeyCredentialFromRequest(request({
      "x-api-key": "generic-key"
    })), {
      token: "generic-key",
      source: "x_api_key"
    });
  });

  it("creates a versioned tenant-bound token for database-backed API keys", () => {
    const locator = {
      apiKeyId: "apikey_2b1cd54c-ac68-439e-bcc5-3a634b5573e5",
      organizationId: "platform",
      spaceId: "platform-default"
    };
    const material = createPlatformAuthApiKeyMaterial(locator);

    assert.equal(material.token.startsWith("fpat_v2_2b1cd54cac68439ebcc53a634b5573e5_"), true);
    assert.equal(material.tokenHash, platformAuthApiKeyTokenHash(material.token));
    assert.equal(material.tokenPrefix, material.token.slice(0, 18));
    assert.deepEqual(locatorFromPlatformAuthApiKeyToken(material.token), locator);
    assert.deepEqual(inspectPlatformAuthApiKeyToken(material.token), {
      kind: "accepted",
      format: "v2",
      locator
    });
    assert.equal(locatorFromPlatformAuthApiKeyToken("plain-key"), null);
  });

  it("rejects tenant-bound legacy tokens", () => {
    const locator = {
      apiKeyId: "apikey_legacy",
      organizationId: "org-acme",
      spaceId: "space-farm-a"
    };
    const encodedLocator = Buffer.from(JSON.stringify({ ...locator, filler: "¿" }), "utf8").toString("base64url");
    assert.equal(encodedLocator.includes("_"), true);
    const legacyToken = `fpat_${encodedLocator}_legacy_secret_with_underscores`;

    assert.equal(locatorFromPlatformAuthApiKeyToken(legacyToken), null);
    assert.deepEqual(inspectPlatformAuthApiKeyToken(legacyToken), {
      kind: "invalid",
      format: "invalid",
      locator: null
    });
  });

  it("rejects tenantless legacy tokens", () => {
    const tenantlessToken = `fpat_2b1cd54cac68439ebcc53a634b5573e5_${"a".repeat(26)}`;

    assert.equal(locatorFromPlatformAuthApiKeyToken(tenantlessToken), null);
    assert.deepEqual(inspectPlatformAuthApiKeyToken(tenantlessToken), {
      kind: "invalid",
      format: "invalid",
      locator: null
    });
  });

  it("rejects tenantless, non-canonical, and malformed v2 locators", () => {
    const secret = "a".repeat(26);
    const tenantless = Buffer.from(JSON.stringify({ apiKeyId: "apikey_missing-scope" }), "utf8").toString("base64url");
    const apiKeyLocator = "2b1cd54cac68439ebcc53a634b5573e5";
    assert.equal(locatorFromPlatformAuthApiKeyToken(`fpat_v2_${apiKeyLocator}_${tenantless}_${secret}`), null);
    assert.equal(locatorFromPlatformAuthApiKeyToken(`fpat_v2_${apiKeyLocator}_%%%_${secret}`), null);
    assert.equal(locatorFromPlatformAuthApiKeyToken(`fpat_v2_${apiKeyLocator}_${"a".repeat(2049)}_${secret}`), null);
    assert.equal(locatorFromPlatformAuthApiKeyToken(`fpat_v2_not-a-key_${tenantless}_${secret}`), null);
  });

  it("rejects non-canonical tenant components when creating or parsing tokens", () => {
    assert.throws(() => createPlatformAuthApiKeyMaterial({
      apiKeyId: "apikey_2b1cd54c-ac68-439e-bcc5-3a634b5573e5",
      organizationId: " org-acme",
      spaceId: "space-farm-a"
    }), /canonical organization locator/);

    const encodedTenant = Buffer.from(JSON.stringify({
      organizationId: "org-acme",
      spaceId: "space-farm-a\n"
    }), "utf8").toString("base64url");
    assert.equal(locatorFromPlatformAuthApiKeyToken(
      `fpat_v2_2b1cd54cac68439ebcc53a634b5573e5_${encodedTenant}_${"a".repeat(26)}`
    ), null);
  });

  it("throttles last-used persistence without allowing time to move backwards", () => {
    assert.equal(shouldPersistPlatformAuthApiKeyLastUsed(undefined, "2026-08-20T00:00:00.000Z"), true);
    assert.equal(shouldPersistPlatformAuthApiKeyLastUsed("2026-08-20T00:00:00.000Z", "2026-08-20T00:04:59.999Z"), false);
    assert.equal(shouldPersistPlatformAuthApiKeyLastUsed("2026-08-20T00:00:00.000Z", "2026-08-20T00:05:00.000Z"), true);
    assert.equal(shouldPersistPlatformAuthApiKeyLastUsed("2026-08-20T00:05:00.000Z", "2026-08-20T00:00:00.000Z"), false);
  });
});

function request(headers: Record<string, string>): IncomingMessage {
  return { headers } as unknown as IncomingMessage;
}
