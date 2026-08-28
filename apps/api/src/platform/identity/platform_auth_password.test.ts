import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PASSWORD_ALGORITHM, PASSWORD_MIN_LENGTH, PlatformAuthError } from "./platform_auth_model.js";
import {
  assertPlatformAuthPasswordPolicy,
  hashPlatformAuthPassword,
  platformAuthPasswordPolicyRisk,
  verifyPlatformAuthPassword
} from "./platform_auth_password.js";

describe("platform auth password policy", () => {
  it("requires at least ten characters for local passwords", async () => {
    assert.equal(PASSWORD_MIN_LENGTH, 10);

    await assert.rejects(
      () => hashPlatformAuthPassword("short-123"),
      (error) => error instanceof PlatformAuthError
        && error.status === 400
        && error.message === "password must be at least 10 characters"
    );

    await assert.doesNotReject(() => hashPlatformAuthPassword("valid-2026"));
  });

  it("hashes and verifies passwords that satisfy the minimum length", async () => {
    const hash = await hashPlatformAuthPassword("valid-pass-2026");

    assert.equal(hash.startsWith(`${PASSWORD_ALGORITHM}$`), true);
    assert.equal(await verifyPlatformAuthPassword("valid-pass-2026", hash), true);
    assert.equal(await verifyPlatformAuthPassword("wrong-pass-2026", hash), false);
  });

  it("rejects common breached password patterns even when they satisfy length", async () => {
    for (const password of ["Password123!", "admin-password-123", "aaaaaaaaaaaa", "123456789012"]) {
      await assert.rejects(
        () => hashPlatformAuthPassword(password),
        (error) => error instanceof PlatformAuthError
          && error.status === 400
          && error.message === "password is too common or has appeared in breach corpuses"
      );
    }
  });

  it("allows an explicitly approved weak administrator password while retaining a warning", async () => {
    const password = "1234567890";
    const hash = await hashPlatformAuthPassword(password, { allowWeak: true });

    assert.equal(await verifyPlatformAuthPassword(password, hash), true);
    assert.deepEqual(platformAuthPasswordPolicyRisk(password, "2026-08-22T00:00:00.000Z"), {
      changeRequired: true,
      reason: "legacy_weak_password",
      detectedAt: "2026-08-22T00:00:00.000Z",
      message: "This account uses a weak password. Change it to a unique password of at least 10 characters before production use."
    });
    await assert.rejects(
      () => hashPlatformAuthPassword("", { allowWeak: true }),
      (error) => error instanceof PlatformAuthError
        && error.status === 400
        && error.message === "password is required"
    );
  });

  it("rejects passwords found in a pwned password hash range", async () => {
    await assert.rejects(
      () => assertPlatformAuthPasswordPolicy("valid-pass-2026", {
        pwnedRangeLookup: async () => "D7E034E9173E645A55040161AF5BD969292:12"
      }),
      (error) => error instanceof PlatformAuthError
        && error.status === 400
        && error.message === "password is too common or has appeared in breach corpuses"
    );
  });

  it("can require the online breach check to be available", async () => {
    const previous = process.env.PLATFORM_AUTH_PWNED_PASSWORD_CHECK;
    process.env.PLATFORM_AUTH_PWNED_PASSWORD_CHECK = "required";
    try {
      await assert.rejects(
        () => assertPlatformAuthPasswordPolicy("valid-pass-2026", {
          pwnedRangeLookup: async () => {
            throw new Error("offline");
          }
        }),
        (error) => error instanceof PlatformAuthError
          && error.status === 503
          && error.message === "password breach check is unavailable"
      );
    } finally {
      if (previous === undefined) delete process.env.PLATFORM_AUTH_PWNED_PASSWORD_CHECK;
      else process.env.PLATFORM_AUTH_PWNED_PASSWORD_CHECK = previous;
    }
  });
});
