import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { createPlatformApiKeySession, createPlatformAuthenticatedSession, platformSessionRequestJson } from "./platform_authenticated_api.mjs";

test("authenticates once and forwards cookie plus CSRF on writes", async () => {
  const seen = [];
  const server = createServer(async (request, response) => {
    const body = await readBody(request);
    seen.push({ url: request.url, method: request.method, cookie: request.headers.cookie, csrf: request.headers["x-platform-csrf-token"], body });
    response.setHeader("Content-Type", "application/json");
    if (request.url === "/api/auth/status") return response.end(JSON.stringify({ requireLogin: true, bootstrapRequired: false }));
    if (request.url === "/api/auth/login") {
      response.setHeader("Set-Cookie", ["platform_session=session-one; Path=/", "platform_csrf=csrf-one; Path=/"]);
      return response.end(JSON.stringify({ ok: true }));
    }
    response.end(JSON.stringify({ ok: true }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    process.env.PLATFORM_AUTH_DEV_ADMIN_PASSWORD = "secret-for-test";
    const session = await createPlatformAuthenticatedSession(`http://127.0.0.1:${address.port}`);
    const result = await platformSessionRequestJson(session, "/api/write", { method: "POST", body: { value: 1 } });
    assert.equal(result.ok, true);
    assert.equal(seen[2].cookie, "platform_session=session-one; platform_csrf=csrf-one");
    assert.equal(seen[2].csrf, "csrf-one");
    assert.deepEqual(seen[2].body, { value: 1 });
  } finally {
    delete process.env.PLATFORM_AUTH_DEV_ADMIN_PASSWORD;
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("forwards a service-account API key without cookie or CSRF state", async () => {
  let seen;
  const server = createServer(async (request, response) => {
    seen = {
      authorization: request.headers.authorization,
      cookie: request.headers.cookie,
      csrf: request.headers["x-platform-csrf-token"]
    };
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify({ ok: true }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    const session = createPlatformApiKeySession(`http://127.0.0.1:${address.port}`, "fpat_worker_key");
    const result = await platformSessionRequestJson(session, "/api/write", { method: "POST", body: {} });
    assert.equal(result.ok, true);
    assert.deepEqual(seen, { authorization: "Bearer fpat_worker_key", cookie: undefined, csrf: undefined });
    assert.throws(() => createPlatformApiKeySession("http://127.0.0.1:8790", " "), /API key is required/);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? JSON.parse(text) : undefined;
}
