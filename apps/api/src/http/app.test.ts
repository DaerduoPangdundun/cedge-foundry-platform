import assert from "node:assert/strict";
import type { ServerResponse } from "node:http";
import { describe, it } from "node:test";
import { createApp } from "./app.js";
import { readBody, sendJson } from "./http.js";
import { HttpRouteError } from "./route_helpers.js";
import { createInMemoryPlatformRateLimitService } from "../core/limits/platform_rate_limit.js";
import { PLATFORM_IDENTITY_SESSION_COOKIE } from "../platform/identity/platform_identity.js";

function staticNotFound(_urlPath: string, response: ServerResponse): Promise<void> {
  response.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify({ error: "not found" }));
  return Promise.resolve();
}

describe("api app error handling", () => {
  it("applies browser security headers to API, rejected, and static responses", async () => {
    const app = await createApp({
      handleApi: async (_request, response) => sendJson(response, { ok: true }),
      serveStatic: staticNotFound,
      serveMicroportStatic: staticNotFound,
      serveWeichaiStatic: staticNotFound
    });
    try {
      for (const response of [
        await app.inject({ method: "GET", url: "/api/v1/example" }),
        await app.inject({ method: "POST", url: "/api/v1/example", payload: "{}" }),
        await app.inject({ method: "GET", url: "/foundry/" })
      ]) {
        assert.equal(response.headers["x-frame-options"], "DENY");
        assert.equal(response.headers["x-content-type-options"], "nosniff");
        assert.equal(response.headers["x-xss-protection"], "0");
        assert.match(String(response.headers["content-security-policy"] ?? ""), /default-src 'self'/u);
        assert.match(String(response.headers["permissions-policy"] ?? ""), /camera=\(\)/u);
      }
    } finally {
      await app.close();
    }
  });

  it("serves load-balancer readiness independently from business routes", async () => {
    let ready = false;
    let businessCalls = 0;
    const app = await createApp({
      handleApi: async () => { businessCalls += 1; },
      readiness: () => ({
        kind: "platform_runtime_readiness",
        ok: ready,
        state: ready ? "ready" : "draining",
        generatedAt: "2026-07-15T08:00:00.000Z",
        startedAt: "2026-07-15T07:00:00.000Z",
        shutdownTimeoutMs: 30_000
      }),
      serveStatic: staticNotFound,
      serveMicroportStatic: staticNotFound,
      serveWeichaiStatic: staticNotFound
    });

    try {
      const draining = await app.inject({ method: "GET", url: "/api/ready" });
      assert.equal(draining.statusCode, 503);
      assert.equal(draining.json().state, "draining");
      ready = true;
      const accepting = await app.inject({ method: "GET", url: "/api/ready" });
      assert.equal(accepting.statusCode, 200);
      assert.equal(accepting.json().state, "ready");
      assert.equal(businessCalls, 0);
    } finally {
      await app.close();
    }
  });

  it("rejects unversioned business paths and dispatches v1 through the internal router", async () => {
    const observedPaths: string[] = [];
    const app = await createApp({
      handleApi: async (_request, response, url) => {
        observedPaths.push(url.pathname);
        sendJson(response, { ok: true });
      },
      serveStatic: staticNotFound,
      serveMicroportStatic: staticNotFound,
      serveWeichaiStatic: staticNotFound
    });
    try {
      const legacy = await app.inject({ method: "GET", url: "/api/projects" });
      assert.equal(legacy.statusCode, 410);
      assert.deepEqual(legacy.json(), {
        error: "business API paths must use /api/v1",
        code: "API_VERSION_REQUIRED",
        canonicalPrefix: "/api/v1"
      });
      const current = await app.inject({ method: "GET", url: "/api/v1/projects?limit=25" });
      assert.equal(current.statusCode, 200);
      assert.equal(current.headers["x-foundry-api-version"], "v1");
      assert.deepEqual(observedPaths, ["/api/projects"]);
    } finally {
      await app.close();
    }
  });

  it("returns bounded request and W3C trace correlation headers", async () => {
    const app = await createApp({
      handleApi: async (_request, response) => sendJson(response, { ok: true }),
      serveStatic: staticNotFound,
      serveMicroportStatic: staticNotFound,
      serveWeichaiStatic: staticNotFound
    });
    try {
      const accepted = await app.inject({
        method: "GET",
        url: "/api/v1/example",
        headers: {
          "x-request-id": "gateway.request-42",
          traceparent: "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01"
        }
      });
      assert.equal(accepted.headers["x-request-id"], "gateway.request-42");
      assert.match(String(accepted.headers.traceparent), /^00-4bf92f3577b34da6a3ce929d0e0e4736-[\da-f]{16}-01$/u);

      const rejected = await app.inject({
        method: "GET",
        url: "/api/v1/example",
        headers: { "x-request-id": "invalid request id with spaces" }
      });
      assert.match(String(rejected.headers["x-request-id"]), /^[\da-f-]{36}$/u);
      assert.notEqual(rejected.headers["x-request-id"], "invalid request id with spaces");
    } finally {
      await app.close();
    }
  });

  it("preserves route error statuses from the API handler", async () => {
    const app = await createApp({
      handleApi: async () => {
        throw new HttpRouteError("invalid JSON request body", 400);
      },
      serveStatic: staticNotFound,
      serveMicroportStatic: staticNotFound,
      serveWeichaiStatic: staticNotFound,
    });

    try {
      const response = await app.inject({
        method: "POST",
        url: "/api/v1/example",
        headers: { Authorization: "Bearer test-api-client" },
        payload: "{"
      });
      assert.equal(response.statusCode, 400);
      assert.deepEqual(response.json(), { error: "invalid JSON request body" });
    } finally {
      await app.close();
    }
  });

  it("does not redirect removed Foundry compatibility paths", async () => {
    const app = await createApp({
      handleApi: async () => undefined,
      serveStatic: staticNotFound,
      serveMicroportStatic: staticNotFound,
      serveWeichaiStatic: staticNotFound,
    });

    try {
      const foundry = await app.inject({ method: "GET", url: "/foundry/?section=sqlStudio" });
      assert.equal(foundry.statusCode, 404);
      assert.deepEqual(foundry.json(), { error: "not found" });

      const legacyAipLogic = await app.inject({ method: "GET", url: "/foo/aip-logic/bar" });
      assert.equal(legacyAipLogic.statusCode, 404);
      assert.deepEqual(legacyAipLogic.json(), { error: "not found" });
    } finally {
      await app.close();
    }
  });

  it("hides unexpected internal API errors", async () => {
    const app = await createApp({
      handleApi: async () => {
        throw new Error("secret connection string");
      },
      serveStatic: staticNotFound,
      serveMicroportStatic: staticNotFound,
      serveWeichaiStatic: staticNotFound,
    });

    try {
      const response = await app.inject({ method: "GET", url: "/api/v1/example" });
      assert.equal(response.statusCode, 500);
      assert.deepEqual(response.json(), { error: "internal server error" });
    } finally {
      await app.close();
    }
  });

  it("keeps CSRF protection for cookie-style mutations but allows bearer API clients", async () => {
    const app = await createApp({
      handleApi: async (_request, response) => {
        sendJson(response, { ok: true });
      },
      serveStatic: staticNotFound,
      serveMicroportStatic: staticNotFound,
      serveWeichaiStatic: staticNotFound,
    });

    try {
      const blocked = await app.inject({
        method: "POST",
        url: "/api/v1/example",
        headers: { "Content-Type": "application/json" },
        payload: "{}"
      });
      assert.equal(blocked.statusCode, 403);
      assert.deepEqual(blocked.json(), {
        error: "CSRF protection: state-changing requests require an external API credential, a valid session CSRF token, or an approved authentication recovery route"
      });

      const headerOnlyBypass = await app.inject({
        method: "POST",
        url: "/api/v1/example",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest"
        },
        payload: "{}"
      });
      assert.equal(headerOnlyBypass.statusCode, 403);

      const blockedCookieSession = await app.inject({
        method: "POST",
        url: "/api/v1/example",
        headers: {
          "Content-Type": "application/json",
          "Cookie": "platform_session=session-token; platform_csrf=csrf-token",
          "X-Requested-With": "XMLHttpRequest"
        },
        payload: "{}"
      });
      assert.equal(blockedCookieSession.statusCode, 403);
      assert.deepEqual(blockedCookieSession.json(), {
        error: "CSRF protection: valid X-Platform-CSRF-Token header is required for cookie-authenticated state-changing requests"
      });

      const allowedCookieSession = await app.inject({
        method: "POST",
        url: "/api/v1/example",
        headers: {
          "Content-Type": "application/json",
          "Cookie": "platform_session=session-token; platform_csrf=csrf-token",
          "X-Platform-CSRF-Token": "csrf-token"
        },
        payload: "{}"
      });
      assert.equal(allowedCookieSession.statusCode, 200);
      assert.deepEqual(allowedCookieSession.json(), { ok: true });

      const untrustedAuthRecovery = await app.inject({
        method: "POST",
        url: "/api/v1/auth/login-options",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest"
        },
        payload: "{}"
      });
      assert.equal(untrustedAuthRecovery.statusCode, 403);

      const authRecovery = await app.inject({
        method: "POST",
        url: "/api/v1/auth/login-options",
        headers: {
          "Content-Type": "application/json",
          "Cookie": "platform_session=stale-session-token",
          "X-Requested-With": "XMLHttpRequest",
          "Sec-Fetch-Site": "same-origin"
        },
        payload: "{}"
      });
      assert.equal(authRecovery.statusCode, 200);
      assert.deepEqual(authRecovery.json(), { ok: true });

      const nativeLogin = await app.inject({
        method: "POST",
        url: "/api/v1/auth/native/login",
        headers: { "Content-Type": "application/json" },
        payload: "{}"
      });
      assert.equal(nativeLogin.statusCode, 200);
      assert.deepEqual(nativeLogin.json(), { ok: true });

      const nativeRefresh = await app.inject({
        method: "POST",
        url: "/api/v1/auth/native/refresh",
        headers: { "Content-Type": "application/json" },
        payload: "{}"
      });
      assert.equal(nativeRefresh.statusCode, 200);

      const nativeLoginWithCookie = await app.inject({
        method: "POST",
        url: "/api/v1/auth/native/login",
        headers: {
          "Content-Type": "application/json",
          "Cookie": "platform_session=session-token"
        },
        payload: "{}"
      });
      assert.equal(nativeLoginWithCookie.statusCode, 403);

      const bearer = await app.inject({
        method: "POST",
        url: "/api/v1/example",
        headers: {
          Authorization: "Bearer external-api-key",
          "Content-Type": "application/json"
        },
        payload: "{}"
      });
      assert.equal(bearer.statusCode, 200);
      assert.deepEqual(bearer.json(), { ok: true });
    } finally {
      await app.close();
    }
  });

  it("does not let read-only auth recovery requests consume the global API rate limit", async () => {
    const app = await createApp({
      handleApi: async (_request, response, url) => {
        sendJson(response, { ok: true, path: url.pathname });
      },
      serveStatic: staticNotFound,
      serveMicroportStatic: staticNotFound,
      serveWeichaiStatic: staticNotFound,
    });

    try {
      for (let index = 0; index < 225; index += 1) {
        const authStatus = await app.inject({
          method: "GET",
          remoteAddress: "192.0.2.44",
          url: "/api/v1/auth/status"
        });
        assert.equal(authStatus.statusCode, 200);
      }

      const firstBusinessRequest = await app.inject({
        method: "GET",
        remoteAddress: "192.0.2.44",
        url: "/api/v1/runtime"
      });
      assert.equal(firstBusinessRequest.statusCode, 200);
      assert.deepEqual(firstBusinessRequest.json(), { ok: true, path: "/api/runtime" });

      for (let index = 0; index < 200; index += 1) {
        const allowed = await app.inject({
          method: "GET",
          remoteAddress: "192.0.2.45",
          url: "/api/v1/runtime"
        });
        assert.equal(allowed.statusCode, 200);
      }
      const limited = await app.inject({
        method: "GET",
        remoteAddress: "192.0.2.45",
        url: "/api/v1/runtime"
      });
      assert.equal(limited.statusCode, 429);
      assert.deepEqual(limited.json(), { error: "too many requests, please try again later" });
    } finally {
      await app.close();
    }
  });

  it("rate limits map geocoding operations while leaving bounded public map assets cacheable", async () => {
    const app = await createApp({
      handleApi: async (_request, response, url) => sendJson(response, { ok: true, path: url.pathname }),
      rateLimit: { maxRequests: 1, windowMs: 60_000 },
      serveStatic: staticNotFound,
      serveMicroportStatic: staticNotFound,
      serveWeichaiStatic: staticNotFound
    });

    try {
      const remoteAddress = "192.0.2.46";
      assert.equal((await app.inject({ method: "GET", remoteAddress, url: "/api/v1/map/health" })).statusCode, 200);
      assert.equal((await app.inject({ method: "GET", remoteAddress, url: "/api/v1/map/health" })).statusCode, 200);
      assert.equal((await app.inject({ method: "GET", remoteAddress, url: "/api/v1/map/geocoding/search?q=Bedok" })).statusCode, 200);
      assert.equal((await app.inject({ method: "GET", remoteAddress, url: "/api/v1/map/geocoding/search?q=Bedok" })).statusCode, 429);
    } finally {
      await app.close();
    }
  });

  it("does not let workspace reads exhaust the mutation rate-limit bucket", async () => {
    const app = await createApp({
      handleApi: async (_request, response, url) => {
        sendJson(response, { ok: true, path: url.pathname });
      },
      rateLimit: { maxRequests: 2, windowMs: 60_000 },
      serveStatic: staticNotFound,
      serveMicroportStatic: staticNotFound,
      serveWeichaiStatic: staticNotFound
    });

    try {
      const remoteAddress = "192.0.2.46";
      for (let index = 0; index < 2; index += 1) {
        const read = await app.inject({
          method: "GET",
          remoteAddress,
          url: "/api/v1/pipeline/workspace"
        });
        assert.equal(read.statusCode, 200);
      }
      assert.equal((await app.inject({
        method: "GET",
        remoteAddress,
        url: "/api/v1/pipeline/workspace"
      })).statusCode, 429);

      const save = await app.inject({
        method: "POST",
        remoteAddress,
        url: "/api/v1/pipeline/workspace",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer test-api-client"
        },
        payload: "{}"
      });
      assert.equal(save.statusCode, 200);
      assert.deepEqual(save.json(), { ok: true, path: "/api/pipeline/workspace" });
    } finally {
      await app.close();
    }
  });

  it("does not let unrelated reads exhaust the authoritative pipeline workspace read bucket", async () => {
    const app = await createApp({
      handleApi: async (_request, response, url) => {
        sendJson(response, { ok: true, path: url.pathname });
      },
      rateLimit: { maxRequests: 2, windowMs: 60_000 },
      serveStatic: staticNotFound,
      serveMicroportStatic: staticNotFound,
      serveWeichaiStatic: staticNotFound
    });

    try {
      const remoteAddress = "192.0.2.47";
      for (let index = 0; index < 2; index += 1) {
        assert.equal((await app.inject({
          method: "GET",
          remoteAddress,
          url: "/api/v1/runtime"
        })).statusCode, 200);
      }
      assert.equal((await app.inject({
        method: "GET",
        remoteAddress,
        url: "/api/v1/runtime"
      })).statusCode, 429);

      const workspace = await app.inject({
        method: "GET",
        remoteAddress,
        url: "/api/v1/pipeline/workspace"
      });
      assert.equal(workspace.statusCode, 200);
      assert.deepEqual(workspace.json(), { ok: true, path: "/api/pipeline/workspace" });
    } finally {
      await app.close();
    }
  });

  it("does not let unrelated reads exhaust project resource restoration", async () => {
    const app = await createApp({
      handleApi: async (_request, response, url) => {
        sendJson(response, { ok: true, path: url.pathname });
      },
      rateLimit: { maxRequests: 2, windowMs: 60_000 },
      serveStatic: staticNotFound,
      serveMicroportStatic: staticNotFound,
      serveWeichaiStatic: staticNotFound
    });

    try {
      const remoteAddress = "192.0.2.48";
      for (let index = 0; index < 2; index += 1) {
        assert.equal((await app.inject({
          method: "GET",
          remoteAddress,
          url: "/api/v1/runtime"
        })).statusCode, 200);
      }
      assert.equal((await app.inject({
        method: "GET",
        remoteAddress,
        url: "/api/v1/runtime"
      })).statusCode, 429);

      const resource = await app.inject({
        method: "GET",
        remoteAddress,
        url: "/api/v1/projects/project-one/resources/map-one"
      });
      assert.equal(resource.statusCode, 200);
      assert.deepEqual(resource.json(), {
        ok: true,
        path: "/api/projects/project-one/resources/map-one"
      });

      const catalog = await app.inject({
        method: "GET",
        remoteAddress,
        url: "/api/v1/ontology/catalog?projectId=project-one"
      });
      assert.equal(catalog.statusCode, 200);
      assert.deepEqual(catalog.json(), {
        ok: true,
        path: "/api/ontology/catalog"
      });
    } finally {
      await app.close();
    }
  });

  it("isolates project directory and Control Panel reads from a noisy runtime surface", async () => {
    const rejected: Array<{ pathname: string; scope: string; subjectKind: string }> = [];
    const app = await createApp({
      handleApi: async (_request, response, url) => {
        sendJson(response, { ok: true, path: url.pathname });
      },
      rateLimit: {
        maxRequests: 2,
        onRejected: (event) => { rejected.push(event); },
        windowMs: 60_000
      },
      serveStatic: staticNotFound,
      serveMicroportStatic: staticNotFound,
      serveWeichaiStatic: staticNotFound
    });

    try {
      const remoteAddress = "192.0.2.49";
      for (let index = 0; index < 2; index += 1) {
        assert.equal((await app.inject({
          method: "GET",
          remoteAddress,
          url: "/api/v1/runtime"
        })).statusCode, 200);
      }
      const limited = await app.inject({
        method: "GET",
        remoteAddress,
        url: "/api/v1/runtime"
      });
      assert.equal(limited.statusCode, 429);
      assert.equal(limited.headers["x-ratelimit-scope"], "runtime:read");
      assert.deepEqual(rejected, [{
        count: 3,
        limit: 2,
        method: "GET",
        pathname: "/api/runtime",
        retryAfterSeconds: 60,
        scope: "runtime:read",
        subjectKind: "network"
      }]);

      assert.equal((await app.inject({
        method: "GET",
        remoteAddress,
        url: "/api/v1/projects"
      })).statusCode, 200);
      assert.equal((await app.inject({
        method: "GET",
        remoteAddress,
        url: "/api/v1/projects/project-one"
      })).statusCode, 200);
      assert.equal((await app.inject({
        method: "GET",
        remoteAddress,
        url: "/api/v1/control-panel/modules"
      })).statusCode, 200);
    } finally {
      await app.close();
    }
  });

  it("isolates signed-in sessions behind one network while retaining a network guard", async () => {
    const app = await createApp({
      handleApi: async (_request, response) => sendJson(response, { ok: true }),
      rateLimit: { maxRequests: 1, networkGuardMultiplier: 3, windowMs: 60_000 },
      serveStatic: staticNotFound,
      serveMicroportStatic: staticNotFound,
      serveWeichaiStatic: staticNotFound
    });

    try {
      const remoteAddress = "192.0.2.50";
      const firstSession = { Cookie: `${PLATFORM_IDENTITY_SESSION_COOKIE}=session-one` };
      const secondSession = { Cookie: `${PLATFORM_IDENTITY_SESSION_COOKIE}=session-two` };
      assert.equal((await app.inject({
        headers: firstSession,
        method: "GET",
        remoteAddress,
        url: "/api/v1/projects"
      })).statusCode, 200);
      const firstSessionLimited = await app.inject({
        headers: firstSession,
        method: "GET",
        remoteAddress,
        url: "/api/v1/projects"
      });
      assert.equal(firstSessionLimited.statusCode, 429);
      assert.equal(firstSessionLimited.headers["x-ratelimit-scope"], "project-directory:read");

      const secondSessionAllowed = await app.inject({
        headers: secondSession,
        method: "GET",
        remoteAddress,
        url: "/api/v1/projects"
      });
      assert.equal(secondSessionAllowed.statusCode, 200);
      const thirdSessionAllowed = await app.inject({
        headers: { Cookie: `${PLATFORM_IDENTITY_SESSION_COOKIE}=session-three` },
        method: "GET",
        remoteAddress,
        url: "/api/v1/projects"
      });
      assert.equal(thirdSessionAllowed.statusCode, 200);
      const networkGuardLimited = await app.inject({
        headers: { Cookie: `${PLATFORM_IDENTITY_SESSION_COOKIE}=session-four` },
        method: "GET",
        remoteAddress,
        url: "/api/v1/projects"
      });
      assert.equal(networkGuardLimited.statusCode, 429);
    } finally {
      await app.close();
    }
  });

  it("isolates local fallback rate limits between app instances", async () => {
    const options = {
      handleApi: async (_request: unknown, response: ServerResponse) => sendJson(response, { ok: true }),
      rateLimit: { maxRequests: 1, windowMs: 60_000 },
      serveStatic: staticNotFound,
      serveMicroportStatic: staticNotFound,
      serveWeichaiStatic: staticNotFound
    };
    const firstApp = await createApp(options);
    const secondApp = await createApp(options);

    try {
      assert.equal((await firstApp.inject({ method: "GET", remoteAddress: "192.0.2.60", url: "/api/v1/runtime" })).statusCode, 200);
      assert.equal((await firstApp.inject({ method: "GET", remoteAddress: "192.0.2.60", url: "/api/v1/runtime" })).statusCode, 429);
      assert.equal((await secondApp.inject({ method: "GET", remoteAddress: "192.0.2.60", url: "/api/v1/runtime" })).statusCode, 200);
    } finally {
      await Promise.all([firstApp.close(), secondApp.close()]);
    }
  });

  it("keeps public Agent Lite bootstrap available and isolates its mutations from the workspace bucket", async () => {
    const app = await createApp({
      handleApi: async (_request, response, url) => sendJson(response, { ok: true, path: url.pathname }),
      rateLimit: { maxRequests: 1, windowMs: 60_000 },
      serveStatic: staticNotFound,
      serveMicroportStatic: staticNotFound,
      serveWeichaiStatic: staticNotFound
    });

    try {
      const remoteAddress = "192.0.2.63";
      assert.equal((await app.inject({
        method: "GET",
        remoteAddress,
        url: "/api/v1/runtime"
      })).statusCode, 200);
      assert.equal((await app.inject({
        method: "GET",
        remoteAddress,
        url: "/api/v1/public/agent-lite/agent-one/app"
      })).statusCode, 200);
      assert.equal((await app.inject({
        method: "GET",
        remoteAddress,
        url: "/api/v1/public/agent-lite/agent-one/app"
      })).statusCode, 200);
      assert.equal((await app.inject({
        method: "GET",
        remoteAddress,
        url: "/api/v1/runtime"
      })).statusCode, 429);
      assert.equal((await app.inject({
        method: "POST",
        remoteAddress,
        url: "/api/v1/public/agent-lite/agent-one/sessions",
        headers: { "Content-Type": "application/json", Authorization: "Bearer test-api-client" },
        payload: "{}"
      })).statusCode, 200);
      assert.equal((await app.inject({
        method: "POST",
        remoteAddress,
        url: "/api/v1/public/agent-lite/agent-one/sessions",
        headers: { "Content-Type": "application/json", Authorization: "Bearer test-api-client" },
        payload: "{}"
      })).statusCode, 429);
    } finally {
      await app.close();
    }
  });

  it("shares an injected rate limit service across app instances", async () => {
    const service = createInMemoryPlatformRateLimitService();
    const options = {
      handleApi: async (_request: unknown, response: ServerResponse) => sendJson(response, { ok: true }),
      rateLimit: { maxRequests: 1, service, windowMs: 60_000 },
      serveStatic: staticNotFound,
      serveMicroportStatic: staticNotFound,
      serveWeichaiStatic: staticNotFound
    };
    const firstApp = await createApp(options);
    const secondApp = await createApp(options);

    try {
      assert.equal((await firstApp.inject({ method: "GET", remoteAddress: "192.0.2.61", url: "/api/v1/runtime" })).statusCode, 200);
      const limited = await secondApp.inject({ method: "GET", remoteAddress: "192.0.2.61", url: "/api/v1/runtime" });
      assert.equal(limited.statusCode, 429);
      assert.equal(limited.headers["retry-after"], "60");
    } finally {
      await Promise.all([firstApp.close(), secondApp.close()]);
    }
  });

  it("falls back to local protection when the shared rate limit backend is unavailable", async () => {
    const app = await createApp({
      handleApi: async (_request, response) => sendJson(response, { ok: true }),
      rateLimit: {
        maxRequests: 1,
        service: {
          consume: async () => { throw new Error("rate limit backend unavailable"); },
          reset: async () => undefined
        },
        windowMs: 60_000
      },
      serveStatic: staticNotFound,
      serveMicroportStatic: staticNotFound,
      serveWeichaiStatic: staticNotFound
    });

    try {
      assert.equal((await app.inject({ method: "GET", remoteAddress: "192.0.2.62", url: "/api/v1/runtime" })).statusCode, 200);
      assert.equal((await app.inject({ method: "GET", remoteAddress: "192.0.2.62", url: "/api/v1/runtime" })).statusCode, 429);
    } finally {
      await app.close();
    }
  });

  it("accepts API bodies above the default Fastify parser limit", async () => {
    const app = await createApp({
      handleApi: async (request, response) => {
        const body = await readBody(request);
        sendJson(response, { bytes: Buffer.byteLength(body, "utf8") });
      },
      serveStatic: staticNotFound,
      serveMicroportStatic: staticNotFound,
      serveWeichaiStatic: staticNotFound,
    });

    try {
      const payload = JSON.stringify({ content: "x".repeat(2 * 1024 * 1024) });
      const response = await app.inject({
        method: "POST",
        url: "/api/v1/example",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer test-api-client"
        },
        payload
      });
      assert.equal(response.statusCode, 200);
      assert.deepEqual(response.json(), { bytes: Buffer.byteLength(payload, "utf8") });
    } finally {
      await app.close();
    }
  });
});
