import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PlatformAuthError } from "./platform_auth_model.js";
import {
  PLATFORM_AUTH_EXTERNAL_JSON_MAX_BYTES,
  assertPlatformAuthExternalFetchUrl,
  createPlatformAuthExternalFetch,
  isPublicIpAddress,
  platformAuthHttpUrl,
  platformAuthExternalRequest,
  readPlatformAuthJsonObject
} from "./platform_auth_external_http.js";

describe("platform auth external HTTP", () => {
  it("adds a deadline without replacing a caller signal", () => {
    const generated = platformAuthExternalRequest();
    assert.equal(generated.signal instanceof AbortSignal, true);
    assert.equal(generated.redirect, "error");
    const controller = new AbortController();
    const callerControlled = platformAuthExternalRequest({ signal: controller.signal, redirect: "manual" });
    assert.equal(callerControlled.signal, controller.signal);
    assert.equal(callerControlled.redirect, "manual");
  });

  it("accepts only HTTP identity-provider URLs without embedded credentials", () => {
    assert.equal(platformAuthHttpUrl("https://login.example.com/oidc", "invalid").hostname, "login.example.com");
    for (const value of ["javascript:alert(1)", "file:///etc/passwd", "https://user:secret@login.example.com"]) {
      assert.throws(
        () => platformAuthHttpUrl(value, "identity URL is invalid"),
        (error: unknown) => error instanceof PlatformAuthError
          && error.status === 409
          && error.message === "identity URL is invalid"
      );
    }
  });

  it("rejects private, loopback, link-local, and insecure external identity targets", async () => {
    for (const value of [
      "http://login.example.com/token",
      "https://127.0.0.1/token",
      "https://169.254.169.254/latest/meta-data",
      "https://[::1]/token",
      "https://[::ffff:7f00:1]/token",
      "https://[::ffff:a00:8]/token",
      "https://metadata.google.internal/token"
    ]) {
      await assert.rejects(
        assertPlatformAuthExternalFetchUrl(value, { resolve: async () => [] }),
        (error: unknown) => error instanceof PlatformAuthError && error.status === 409
      );
    }
  });

  it("rejects hostnames when any resolved address is non-public", async () => {
    await assert.rejects(
      assertPlatformAuthExternalFetchUrl("https://login.example.com/token", {
        resolve: async () => [
          { address: "203.0.114.10", family: 4 },
          { address: "10.0.0.8", family: 4 }
        ]
      }),
      (error: unknown) => error instanceof PlatformAuthError
        && error.message === "external identity URL resolves to a non-public address"
    );
  });

  it("permits public HTTPS targets and explicit private IdP allow-list entries", async () => {
    assert.equal(
      (await assertPlatformAuthExternalFetchUrl("https://login.example.com/token", {
        resolve: async () => [{ address: "203.0.114.10", family: 4 }]
      })).hostname,
      "login.example.com"
    );
    assert.equal(
      (await assertPlatformAuthExternalFetchUrl("http://idp.corp.local/token", {
        allowedHosts: ["*.corp.local"],
        resolve: async () => [{ address: "10.0.0.8", family: 4 }]
      })).hostname,
      "idp.corp.local"
    );
  });

  it("applies the SSRF guard before invoking the external transport", async () => {
    let calls = 0;
    const guardedFetch = createPlatformAuthExternalFetch({
      fetch: async () => {
        calls += 1;
        return new Response("{}");
      },
      resolve: async () => [{ address: "127.0.0.1", family: 4 }]
    });
    await assert.rejects(guardedFetch("https://login.example.com/.well-known/openid-configuration"));
    assert.equal(calls, 0);
  });

  it("classifies public and non-public IP ranges", () => {
    for (const value of [
      "10.0.0.1",
      "100.64.0.1",
      "127.0.0.1",
      "169.254.169.254",
      "192.168.1.1",
      "::1",
      "::ffff:127.0.0.1",
      "::ffff:7f00:1",
      "0:0:0:0:0:ffff:a00:1",
      "fd00::1",
      "fe80::1",
      "2001:db8::1"
    ]) {
      assert.equal(isPublicIpAddress(value), false, value);
    }
    for (const value of ["1.1.1.1", "8.8.8.8", "::ffff:808:808", "2606:4700:4700::1111"]) {
      assert.equal(isPublicIpAddress(value), true, value);
    }
  });

  it("rejects oversized identity-provider JSON before buffering", async () => {
    const response = new Response("{}", {
      headers: { "content-length": String(PLATFORM_AUTH_EXTERNAL_JSON_MAX_BYTES + 1) }
    });
    await assert.rejects(
      readPlatformAuthJsonObject(response, "OIDC discovery"),
      (error: unknown) => error instanceof PlatformAuthError
        && error.status === 502
        && /exceeded/.test(error.message)
    );
  });

  it("preserves the existing empty-object behavior for invalid JSON", async () => {
    assert.deepEqual(await readPlatformAuthJsonObject(new Response("not-json"), "OIDC JWKS"), {});
  });
});
