import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allowedCorsOriginValue } from "./cors.js";

const originalOrigins = process.env.PLATFORM_CORS_ALLOW_ORIGINS;

afterEach(() => {
  if (originalOrigins === undefined) delete process.env.PLATFORM_CORS_ALLOW_ORIGINS;
  else process.env.PLATFORM_CORS_ALLOW_ORIGINS = originalOrigins;
});

describe("credentialed CORS origin policy", () => {
  it("rejects cross-origin requests when no allow list is configured", () => {
    delete process.env.PLATFORM_CORS_ALLOW_ORIGINS;
    assert.equal(allowedCorsOriginValue("http://127.0.0.1:5174"), null);
  });

  it("rejects wildcard configuration instead of reflecting arbitrary credentialed origins", () => {
    process.env.PLATFORM_CORS_ALLOW_ORIGINS = "*";
    assert.equal(allowedCorsOriginValue("https://attacker.example"), null);
  });

  it("accepts only explicitly configured origins", () => {
    process.env.PLATFORM_CORS_ALLOW_ORIGINS = "https://foundry.example,https://admin.example";
    assert.equal(allowedCorsOriginValue("https://foundry.example"), "https://foundry.example");
    assert.equal(allowedCorsOriginValue("https://attacker.example"), null);
  });

  it("does not expand an explicitly configured host into an arbitrary port wildcard", () => {
    process.env.PLATFORM_CORS_ALLOW_ORIGINS = "http://localhost";
    assert.equal(allowedCorsOriginValue("http://localhost"), "http://localhost");
    assert.equal(allowedCorsOriginValue("http://localhost:5174"), null);
  });
});
