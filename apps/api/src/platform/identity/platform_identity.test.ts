import assert from "node:assert/strict";
import { IncomingMessage } from "node:http";
import { describe, it } from "node:test";
import { createPlatformIdentityService } from "./platform_identity.js";
import { signSessionToken } from "./platform_auth_session_model.js";

describe("platform identity service", () => {
  it("does not accept unverified request principal headers", () => {
    const service = createPlatformIdentityService({ productionReady: true });
    const request = requestWithHeaders({
      "x-platform-principal": "header-actor",
      "x-user-id": "header-user"
    });

    const response = service.resolveRequestPrincipal(
      request,
      new URL("http://127.0.0.1/api/runtime/principal?actor=query-actor")
    );

    assert.equal(response.authenticated, false);
    assert.equal(response.principal.id, "anonymous");
    assert.deepEqual(response.diagnostics.acceptedRequestHeaders, ["Authorization"]);
  });

  it("uses a verified route actor as the resolved principal", () => {
    const service = createPlatformIdentityService({ productionReady: true });

    const response = service.resolveRequestPrincipal(
      requestWithHeaders({
        "x-platform-principal": "header-actor"
      }),
      new URL("http://127.0.0.1/api/runtime/principal?actor=query-actor"),
      {
        id: "admin",
        user: "admin",
        roles: ["platform-admin"],
        permissions: ["platform.admin"]
      }
    );

    assert.equal(response.authenticated, true);
    assert.equal(response.principal.id, "admin");
    assert.equal(response.principal.source, "verified_session");
    assert.deepEqual(response.principal.permissions, ["platform.admin"]);
  });

  it("accepts the same verified session through a native Bearer credential", () => {
    const secret = "native-session-secret-native-session-secret";
    const service = createPlatformIdentityService({ productionReady: true, sessionSecret: secret });
    const token = signSessionToken({
      sub: "mobile-user",
      name: "Mobile User",
      roles: ["operator"],
      groups: [],
      permissions: ["logic.run"],
      org: "org-mobile",
      space: "space-mobile",
      sid: "session-mobile",
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 60
    }, secret);
    const response = service.resolveRequestPrincipal(
      requestWithHeaders({ authorization: `Bearer ${token}` }),
      new URL("http://127.0.0.1/api/runtime/principal")
    );

    assert.equal(response.authenticated, true);
    assert.equal(response.principal.id, "mobile-user");
    assert.equal(response.session?.credentialSource, "bearer");
  });
});

function requestWithHeaders(headers: Record<string, string>): IncomingMessage {
  return {
    headers
  } as IncomingMessage;
}
