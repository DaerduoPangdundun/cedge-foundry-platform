import assert from "node:assert/strict";
import { test } from "node:test";
import { exportPlatformHttpTrace } from "./platform_http_observability.js";

test("exports completed HTTP spans through OTLP without delaying the response path", async (context) => {
  const originalEndpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
  const originalServiceName = process.env.OTEL_SERVICE_NAME;
  const originalFetch = globalThis.fetch;
  context.after(() => {
    if (originalEndpoint === undefined) delete process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
    else process.env.OTEL_EXPORTER_OTLP_ENDPOINT = originalEndpoint;
    if (originalServiceName === undefined) delete process.env.OTEL_SERVICE_NAME;
    else process.env.OTEL_SERVICE_NAME = originalServiceName;
    globalThis.fetch = originalFetch;
  });
  process.env.OTEL_EXPORTER_OTLP_ENDPOINT = "https://otel.example.test/";
  process.env.OTEL_SERVICE_NAME = "foundry-api-test";
  const requests: Array<{ body: unknown; url: string }> = [];
  globalThis.fetch = (async (input, init) => {
    requests.push({
      body: JSON.parse(String(init?.body)),
      url: String(input)
    });
    return new Response(null, { status: 200 });
  }) as typeof fetch;

  await exportPlatformHttpTrace({
    durationMs: 12.5,
    method: "GET",
    pathname: "/api/ready",
    requestId: "request-1",
    spanId: "00f067aa0ba902b7",
    startedAtUnixNano: "1787356800000000000",
    statusCode: 200,
    traceId: "4bf92f3577b34da6a3ce929d0e0e4736"
  });

  assert.equal(requests[0]?.url, "https://otel.example.test/v1/traces");
  assert.match(JSON.stringify(requests[0]?.body), /foundry-api-test/u);
  assert.match(JSON.stringify(requests[0]?.body), /4bf92f3577b34da6a3ce929d0e0e4736/u);
});
