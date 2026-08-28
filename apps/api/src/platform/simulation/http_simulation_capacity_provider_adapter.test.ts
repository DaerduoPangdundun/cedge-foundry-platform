import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createHttpSimulationCapacityProviderAdapter } from "./http_simulation_capacity_provider_adapter.js";

describe("HTTP Simulation capacity provider adapter", () => {
  it("uses versioned observation, CAS, and idempotency contracts", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const adapter = createHttpSimulationCapacityProviderAdapter({
      endpoint: "https://capacity.example.test",
      apiToken: "provider-token",
      fetchImpl: async (input, init) => {
        calls.push({ url: String(input), init });
        if (init?.method === "GET") return Response.json({
          schemaVersion: "platform.simulation-capacity-provider-observation/v1",
          observedSlots: 2,
          readySlots: 2,
          observedAt: "2026-07-23T03:00:00.000Z",
          revision: "revision-two"
        });
        return Response.json({
          schemaVersion: "platform.simulation-capacity-provider-operation/v1",
          operationId: "operation-one",
          providerRequestId: "request-one",
          acceptedAt: "2026-07-23T03:00:01.000Z"
        });
      }
    });
    const observed = await adapter.observe({ projectId: "project one" });
    assert.equal(observed.observedSlots, 2);
    const applied = await adapter.applyDesiredCapacity({
      projectId: "project one",
      clientToken: "intent-one",
      expectedObservedSlots: 2,
      expectedRevision: observed.revision,
      desiredSlots: 4
    });
    assert.equal(applied.operationId, "operation-one");
    assert.equal(calls[0]?.url, "https://capacity.example.test/v1/fleets/project%20one/capacity");
    assert.equal(new Headers(calls[1]?.init?.headers).get("Idempotency-Key"), "intent-one");
    assert.equal(new Headers(calls[1]?.init?.headers).get("If-Match"), "revision-two");
    assert.deepEqual(JSON.parse(String(calls[1]?.init?.body)), {
      schemaVersion: "platform.simulation-capacity-provider-command/v1",
      clientToken: "intent-one",
      expectedObservedSlots: 2,
      desiredSlots: 4
    });
  });

  it("rejects insecure remote endpoints and unknown response schemas", async () => {
    assert.throws(() => createHttpSimulationCapacityProviderAdapter({
      endpoint: "http://capacity.example.test",
      apiToken: "token"
    }), /requires HTTPS/i);
    const adapter = createHttpSimulationCapacityProviderAdapter({
      endpoint: "http://127.0.0.1:9000",
      apiToken: "token",
      fetchImpl: async () => Response.json({ schemaVersion: "unknown/v1" })
    });
    await assert.rejects(adapter.observe({ projectId: "project-one" }), /schema is not supported/i);
  });
});
