import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import { describe, it } from "node:test";
import { handlePlatformOpenApiRoute } from "./platform_openapi.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";

describe("platform OpenAPI route", () => {
  it("does not claim unrelated routes", async () => {
    assert.equal(await handlePlatformOpenApiRoute(
      request("GET"),
      response(),
      new URL("http://localhost/api/projects"),
      undefined
    ), false);
  });

  it("fails closed when no verified identity service is configured", async () => {
    await assert.rejects(
      handlePlatformOpenApiRoute(
        request("GET"),
        response(),
        new URL("http://localhost/api/openapi.json"),
        undefined
      ),
      /authentication required/
    );
  });

  it("serves the generated inventory to a verified identity with immutable evidence", async () => {
    const output = capturedResponse();
    const handled = await handlePlatformOpenApiRoute(
      request("GET"),
      output.response,
      new URL("http://localhost/api/openapi.json"),
      {
        currentSession: async () => ({
          authenticated: true,
          principal: { id: "user-one", source: "verified_session" },
          user: { userId: "user-one", username: "user-one" }
        })
      } as unknown as PlatformAuthService
    );

    assert.equal(handled, true);
    assert.match(String(output.headers.get("ETag")), /^"[a-f0-9]{64}"$/u);
    const document = JSON.parse(output.body()) as Record<string, unknown>;
    assert.equal(document.openapi, "3.1.0");
    assert.equal(document["x-foundry-contract-level"], "route-inventory");
    assert.equal(typeof document["x-foundry-generated-operation-count"], "number");
  });
});

function request(method: string): IncomingMessage {
  const stream = new PassThrough() as unknown as IncomingMessage;
  stream.method = method;
  stream.headers = {};
  return stream;
}

function response(): ServerResponse {
  return {
    setHeader() {},
    writeHead() {},
    end() {}
  } as unknown as ServerResponse;
}

function capturedResponse(): {
  response: ServerResponse;
  headers: Map<string, unknown>;
  body(): string;
} {
  const headers = new Map<string, unknown>();
  let value = "";
  return {
    response: {
      setHeader(name: string, header: unknown) { headers.set(name, header); },
      writeHead() {},
      end(body?: unknown) { value = Buffer.isBuffer(body) ? body.toString("utf8") : String(body ?? ""); }
    } as unknown as ServerResponse,
    headers,
    body: () => value
  };
}
