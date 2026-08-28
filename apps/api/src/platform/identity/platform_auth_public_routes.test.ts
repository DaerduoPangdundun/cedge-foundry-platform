import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isPlatformAuthPublicRoute } from "./platform_auth_service.js";

describe("platform auth public routes", () => {
  it("allows only the dedicated Agent Lite public prefix", () => {
    assert.equal(isPlatformAuthPublicRoute("GET", "/api/public/agent-lite/agent-one/app"), true);
    assert.equal(isPlatformAuthPublicRoute("POST", "/api/public/agent-lite/agent-one/sessions"), true);
    assert.equal(isPlatformAuthPublicRoute("GET", "/api/agents/apps/agent-one"), false);
    assert.equal(isPlatformAuthPublicRoute("POST", "/api/agents/agent-one/sessions"), false);
    assert.equal(isPlatformAuthPublicRoute("GET", "/api/public/agent-lites"), false);
  });

  it("keeps bounded map assets public while requiring authentication for geocoding operations", () => {
    assert.equal(isPlatformAuthPublicRoute("GET", "/api/map/health"), true);
    assert.equal(isPlatformAuthPublicRoute("GET", "/api/map/basemaps"), true);
    assert.equal(isPlatformAuthPublicRoute("GET", "/api/map/geocoding/status"), true);
    assert.equal(isPlatformAuthPublicRoute("GET", "/api/map/gotham_osm_land/10/808/508"), true);
    assert.equal(isPlatformAuthPublicRoute("GET", "/api/map/font/Noto%20Sans%20SC%20Regular/0-255"), true);
    assert.equal(isPlatformAuthPublicRoute("GET", "/api/map/geocoding/search?q=Bedok"), false);
    assert.equal(isPlatformAuthPublicRoute("GET", "/api/map/geocoding/search"), false);
    assert.equal(isPlatformAuthPublicRoute("GET", "/api/map/geocoding/reverse"), false);
    assert.equal(isPlatformAuthPublicRoute("GET", "/api/map/private/path"), false);
  });

  it("keeps only enumerated pre-authentication auth endpoints public", () => {
    assert.equal(isPlatformAuthPublicRoute("GET", "/api/auth/status"), true);
    assert.equal(isPlatformAuthPublicRoute("GET", "/api/auth/session"), true);
    assert.equal(isPlatformAuthPublicRoute("POST", "/api/auth/bootstrap"), true);
    assert.equal(isPlatformAuthPublicRoute("POST", "/api/auth/register"), true);
    assert.equal(isPlatformAuthPublicRoute("POST", "/api/auth/login"), true);
    assert.equal(isPlatformAuthPublicRoute("POST", "/api/auth/native/login"), true);
    assert.equal(isPlatformAuthPublicRoute("POST", "/api/auth/native/refresh"), true);
    assert.equal(isPlatformAuthPublicRoute("POST", "/api/auth/native/sso/corporate/start"), true);
    assert.equal(isPlatformAuthPublicRoute("POST", "/api/auth/native/sso/exchange"), true);
    assert.equal(isPlatformAuthPublicRoute("GET", "/api/auth/native/sso/corporate/start"), false);
    assert.equal(isPlatformAuthPublicRoute("POST", "/api/auth/login-options"), true);
    assert.equal(isPlatformAuthPublicRoute("POST", "/api/auth/logout"), true);
    assert.equal(isPlatformAuthPublicRoute("POST", "/api/auth/change-password"), true);
    assert.equal(isPlatformAuthPublicRoute("POST", "/api/auth/password-recovery/question"), true);
    assert.equal(isPlatformAuthPublicRoute("POST", "/api/auth/password-recovery/reset"), true);
    assert.equal(isPlatformAuthPublicRoute("POST", "/api/auth/webauthn/authenticate/options"), true);
    assert.equal(isPlatformAuthPublicRoute("POST", "/api/auth/webauthn/authenticate"), true);
    assert.equal(isPlatformAuthPublicRoute("GET", "/api/auth/subscription-plans"), true);
    assert.equal(isPlatformAuthPublicRoute("POST", "/api/auth/subscription/stripe-webhook"), true);
    assert.equal(isPlatformAuthPublicRoute("GET", "/api/auth/sso/google/start"), true);
    assert.equal(isPlatformAuthPublicRoute("POST", "/api/auth/sso/google/callback"), true);
    assert.equal(isPlatformAuthPublicRoute("GET", "/api/auth/mfa"), true);
    assert.equal(isPlatformAuthPublicRoute("POST", "/api/auth/mfa/totp/setup"), true);
    assert.equal(isPlatformAuthPublicRoute("POST", "/api/auth/webauthn/register/options"), true);
    assert.equal(isPlatformAuthPublicRoute("POST", "/api/auth/webauthn/register"), true);
    assert.equal(isPlatformAuthPublicRoute("DELETE", "/api/auth/webauthn/credentials/cred-one"), true);
    assert.equal(isPlatformAuthPublicRoute("GET", "/api/auth/me/sessions"), true);
    assert.equal(isPlatformAuthPublicRoute("POST", "/api/auth/me/sessions/revoke-others"), true);
    assert.equal(isPlatformAuthPublicRoute("OPTIONS", "/api/auth/users"), true);
  });

  it("requires router authentication for auth administration and account mutation surfaces", () => {
    assert.equal(isPlatformAuthPublicRoute("GET", "/api/auth/admin/sessions"), false);
    assert.equal(isPlatformAuthPublicRoute("DELETE", "/api/auth/admin/sessions/session-one"), false);
    assert.equal(isPlatformAuthPublicRoute("GET", "/api/auth/users"), false);
    assert.equal(isPlatformAuthPublicRoute("POST", "/api/auth/users"), false);
    assert.equal(isPlatformAuthPublicRoute("GET", "/api/auth/groups"), false);
    assert.equal(isPlatformAuthPublicRoute("GET", "/api/auth/events"), false);
    assert.equal(isPlatformAuthPublicRoute("GET", "/api/auth/grant-catalog"), false);
    assert.equal(isPlatformAuthPublicRoute("GET", "/api/auth/authorization-model"), false);
    assert.equal(isPlatformAuthPublicRoute("GET", "/api/auth/identity-sources"), false);
    assert.equal(isPlatformAuthPublicRoute("GET", "/api/auth/service-accounts"), false);
    assert.equal(isPlatformAuthPublicRoute("GET", "/api/auth/subscription"), false);
    assert.equal(isPlatformAuthPublicRoute("POST", "/api/auth/subscription/checkout"), false);
    assert.equal(isPlatformAuthPublicRoute("POST", "/api/auth/subscription/manual-activation"), false);
    assert.equal(isPlatformAuthPublicRoute("GET", "/api/auth/status-adjacent"), false);
    assert.equal(isPlatformAuthPublicRoute("GET", "/api/auth"), false);
  });
});
