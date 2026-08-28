import { describe, expect, it } from "vitest";
import {
  emptyIdentitySourceProtocolDraft,
  identitySourceProtocolRequest
} from "./identitySourceProtocolModel";

describe("identitySourceProtocolRequest", () => {
  it("submits only OIDC fields for OIDC and ADFS providers", () => {
    const request = identitySourceProtocolRequest("adfs", {
      ...emptyIdentitySourceProtocolDraft(),
      authorizationEndpoint: " https://adfs.example.test/authorize ",
      tokenEndpoint: "https://adfs.example.test/token",
      jwksUri: "https://adfs.example.test/keys",
      clientId: " foundry-client ",
      clientSecret: "secret",
      scopes: "openid, email\nopenid",
      ssoUrl: "https://saml.example.test/sso",
      x509Certificate: "SAML CERT"
    });

    expect(request).toEqual({
      authorizationEndpoint: "https://adfs.example.test/authorize",
      tokenEndpoint: "https://adfs.example.test/token",
      jwksUri: "https://adfs.example.test/keys",
      clientId: "foundry-client",
      clientSecret: "secret",
      scopes: ["openid", "email"]
    });
    expect(request).not.toHaveProperty("ssoUrl");
    expect(request).not.toHaveProperty("x509Certificate");
  });

  it("submits only SAML fields for SAML providers", () => {
    const request = identitySourceProtocolRequest("saml", {
      ...emptyIdentitySourceProtocolDraft(),
      discoveryUrl: "https://oidc.example.test/.well-known/openid-configuration",
      clientId: "oidc-client",
      ssoUrl: " https://idp.example.test/saml/sso ",
      entityId: "urn:example:idp",
      x509Certificate: "-----BEGIN CERTIFICATE-----\nabc\n-----END CERTIFICATE-----"
    });

    expect(request).toEqual({
      ssoUrl: "https://idp.example.test/saml/sso",
      entityId: "urn:example:idp",
      x509Certificate: "-----BEGIN CERTIFICATE-----\nabc\n-----END CERTIFICATE-----"
    });
    expect(request).not.toHaveProperty("discoveryUrl");
    expect(request).not.toHaveProperty("clientId");
  });
});
