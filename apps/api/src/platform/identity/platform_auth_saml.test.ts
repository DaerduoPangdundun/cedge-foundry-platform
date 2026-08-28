import assert from "node:assert/strict";
import test from "node:test";
import { ValidateInResponseTo } from "@node-saml/node-saml";
import type { PlatformAuthStoredIdentitySource } from "./platform_auth_model.js";
import { samlClient } from "./platform_auth_service_external_login.js";

test("SAML clients require and share bounded one-time request ID validation", async () => {
  const source = {
    sourceId: "source-corporate-saml",
    realmId: "corporate",
    type: "saml",
    ssoUrl: "https://identity.example.com/sso",
    x509Certificate: "test-certificate",
    entityId: "foundry-platform"
  } as PlatformAuthStoredIdentitySource;
  const callbackUrl = "https://foundry.example.com/api/auth/sso/source-corporate-saml/callback";
  const startClient = samlClient(source, callbackUrl);
  const callbackClient = samlClient(source, callbackUrl);

  assert.equal(startClient.options.validateInResponseTo, ValidateInResponseTo.always);
  assert.equal(startClient.options.requestIdExpirationPeriodMs, 10 * 60 * 1000);
  assert.equal(startClient.cacheProvider, callbackClient.cacheProvider);
  const otherTenantClient = samlClient({
    ...source,
    organizationId: "organization-other",
    defaultSpaceId: "space-other"
  }, callbackUrl);
  assert.notEqual(startClient.cacheProvider, otherTenantClient.cacheProvider);

  await startClient.cacheProvider.saveAsync("request-id", new Date().toISOString());
  assert.ok(await callbackClient.cacheProvider.getAsync("request-id"));
  assert.equal(await callbackClient.cacheProvider.removeAsync("request-id"), "request-id");
  assert.equal(await callbackClient.cacheProvider.getAsync("request-id"), null);
});

test("SAML request cache registry fails closed at its global capacity", () => {
  const callbackUrl = "https://foundry.example.com/api/auth/sso/source/callback";
  for (let index = 0; index < 998; index += 1) {
    samlClient({
      sourceId: `capacity-source-${index}`,
      realmId: `capacity-realm-${index}`,
      type: "saml",
      ssoUrl: "https://identity.example.com/sso",
      x509Certificate: "test-certificate",
      entityId: "foundry-platform",
      organizationId: "organization-capacity",
      defaultSpaceId: "space-capacity"
    } as PlatformAuthStoredIdentitySource, callbackUrl);
  }
  assert.throws(
    () => samlClient({
      sourceId: "capacity-overflow",
      realmId: "capacity-overflow",
      type: "saml",
      ssoUrl: "https://identity.example.com/sso",
      x509Certificate: "test-certificate",
      entityId: "foundry-platform",
      organizationId: "organization-capacity",
      defaultSpaceId: "space-capacity"
    } as PlatformAuthStoredIdentitySource, callbackUrl),
    /SAML request cache registry capacity exceeded/
  );
});
