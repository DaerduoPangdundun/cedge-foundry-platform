import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  diagnosticPathname,
  PlatformRuntimeRequestDiagnostics
} from "./platform_runtime_request_diagnostics.js";

describe("PlatformRuntimeRequestDiagnostics", () => {
  it("reports active requests without retaining query strings", () => {
    let nowMs = Date.parse("2026-07-23T00:00:00.000Z");
    const diagnostics = new PlatformRuntimeRequestDiagnostics({
      now: () => new Date(nowMs),
      memoryUsage: () => ({ rss: 100, heapUsed: 50 }),
      processId: 42
    });
    diagnostics.begin("get", "/api/search?query=secret");
    nowMs += 125;
    assert.deepEqual(diagnostics.snapshot().activeRequests, [{
      requestId: "42-1",
      method: "GET",
      pathname: "/api/search",
      startedAt: "2026-07-23T00:00:00.000Z",
      durationMs: 125
    }]);
  });

  it("retains bounded slow and memory-growing requests", () => {
    let nowMs = 0;
    let memory = { rss: 100, heapUsed: 50 };
    const diagnostics = new PlatformRuntimeRequestDiagnostics({
      now: () => new Date(nowMs),
      memoryUsage: () => memory,
      slowRequestMs: 100,
      memoryGrowthBytes: 25,
      maxRecentRequests: 1,
      processId: 7
    });
    const fast = diagnostics.begin("GET", "/api/fast");
    nowMs = 20;
    fast.end(200);
    assert.equal(diagnostics.snapshot().recentHighCostRequests.length, 0);

    const slow = diagnostics.begin("POST", "/api/slow");
    nowMs = 150;
    memory = { rss: 110, heapUsed: 55 };
    slow.end(201);
    const growing = diagnostics.begin("GET", "/api/growing");
    memory = { rss: 150, heapUsed: 90 };
    growing.end(200);

    assert.deepEqual(diagnostics.snapshot().recentHighCostRequests, [{
      requestId: "7-3",
      method: "GET",
      pathname: "/api/growing",
      startedAt: "1970-01-01T00:00:00.150Z",
      durationMs: 0,
      statusCode: 200,
      rssDeltaBytes: 40,
      heapUsedDeltaBytes: 35
    }]);
  });

  it("ends a request only once", () => {
    const diagnostics = new PlatformRuntimeRequestDiagnostics({
      slowRequestMs: 1,
      memoryUsage: () => ({ rss: 1, heapUsed: 1 })
    });
    const request = diagnostics.begin("GET", "/api/value");
    request.end(200);
    request.end(500);
    assert.equal(diagnostics.snapshot().activeRequests.length, 0);
    assert.equal(diagnostics.snapshot().recentHighCostRequests.length <= 1, true);
  });

  it("retains rate-limit rejections even when they are fast and cheap", () => {
    const diagnostics = new PlatformRuntimeRequestDiagnostics({
      now: () => new Date("2026-08-03T00:00:00.000Z"),
      memoryUsage: () => ({ rss: 100, heapUsed: 50 }),
      processId: 9
    });
    diagnostics.recordRejected("get", "/api/projects?cursor=secret");
    assert.deepEqual(diagnostics.snapshot().recentHighCostRequests, [{
      requestId: "9-1",
      method: "GET",
      pathname: "/api/projects",
      startedAt: "2026-08-03T00:00:00.000Z",
      durationMs: 0,
      statusCode: 429,
      rssDeltaBytes: 0,
      heapUsedDeltaBytes: 0
    }]);
  });

  it("does not let observability reads attribute themselves", () => {
    const diagnostics = new PlatformRuntimeRequestDiagnostics();
    diagnostics.begin("GET", "/api/runtime/diagnostics?limit=10");
    diagnostics.begin("GET", "/api/runtime/diagnostic-alerts");
    assert.deepEqual(diagnostics.snapshot(), {
      activeRequests: [],
      recentHighCostRequests: []
    });
  });
});

describe("diagnosticPathname", () => {
  it("normalizes a path and removes query parameters", () => {
    assert.equal(diagnosticPathname("api/value?token=secret"), "/api/value");
    assert.equal(diagnosticPathname(""), "/");
  });
});
