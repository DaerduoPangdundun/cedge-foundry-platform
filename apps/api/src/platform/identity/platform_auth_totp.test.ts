import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createTotpSecret,
  matchingTotpCounter,
  totpCode,
  totpOtpauthUrl,
  verifyTotpCode
} from "./platform_auth_totp.js";

describe("platform auth TOTP", () => {
  it("generates base32 secrets and verifies current or adjacent window codes", () => {
    const secret = createTotpSecret();
    const now = Date.UTC(2026, 0, 1, 0, 0, 0);
    const code = totpCode(secret, now);

    assert.match(secret, /^[A-Z2-7]+$/);
    assert.equal(verifyTotpCode(secret, code, now), true);
    assert.equal(matchingTotpCounter(secret, code, now), Math.floor(now / 30_000));
    assert.equal(verifyTotpCode(secret, code, now + 30_000), true);
    assert.equal(verifyTotpCode(secret, "000000", now), false);
    assert.equal(matchingTotpCounter(secret, "not-a-code", now), null);
  });

  it("creates otpauth URLs for authenticator apps", () => {
    const url = new URL(totpOtpauthUrl({
      issuer: "Foundry Platform",
      accountName: "admin@example.com",
      secret: "JBSWY3DPEHPK3PXP"
    }));

    assert.equal(url.protocol, "otpauth:");
    assert.equal(url.hostname, "totp");
    assert.equal(url.searchParams.get("issuer"), "Foundry Platform");
    assert.equal(url.searchParams.get("digits"), "6");
    assert.equal(url.searchParams.get("period"), "30");
  });
});
