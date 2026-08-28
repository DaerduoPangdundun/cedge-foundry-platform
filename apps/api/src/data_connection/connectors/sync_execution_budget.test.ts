import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DataConnectionRegistryResponse } from "#shared/data-connection";
import { syncExecutionBudget } from "./service.js";

describe("Data Connection sync execution budget", () => {
  it("uses the tightest projected sync maximum duration with inherited schedule budget", () => {
    const registry = registryFixture();
    const budget = syncExecutionBudget(registry, { syncIds: ["sync-one", "sync-two"] }, {
      maxSyncs: 2,
      maxConnectorCalls: 4,
      maxWallClockMs: 60_000
    });

    assert.deepEqual(budget, {
      maxSyncs: 2,
      maxConnectorCalls: 4,
      maxWallClockMs: 15_000
    });
  });

  it("leaves unconfigured runs unchanged", () => {
    const registry = registryFixture();
    registry.syncs[0]!.configuration = undefined;
    assert.equal(syncExecutionBudget(registry, { syncIds: ["sync-one"] }, undefined), undefined);
  });
});

function registryFixture(): DataConnectionRegistryResponse {
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt: "2026-08-02T00:00:00.000Z",
    version: "test",
    summary: { sources: 1, syncs: 2, agents: 0, webhooks: 0, ready: 2, partial: 0, blocked: 0, planned: 0 },
    sources: [],
    sourceInstances: [],
    syncs: [
      {
        id: "sync-one",
        sourceId: "source-one",
        name: "One",
        mode: "batch",
        status: "ready",
        target: "one",
        description: "one",
        schedule: "manual",
        tools: [],
        blockers: [],
        configuration: {
          version: 1,
          transactionType: "snapshot",
          maximumDurationMs: 30_000,
          allowSchemaChanges: false
        }
      },
      {
        id: "sync-two",
        sourceId: "source-one",
        name: "Two",
        mode: "batch",
        status: "ready",
        target: "two",
        description: "two",
        schedule: "manual",
        tools: [],
        blockers: [],
        configuration: {
          version: 1,
          transactionType: "snapshot",
          maximumDurationMs: 15_000,
          allowSchemaChanges: false
        }
      }
    ],
    agents: [],
    webhooks: [],
    configuration: {
      configured: true,
      root: "test",
      mode: "configured_overlay",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: { credentialStorage: "test", writebackPolicy: "read-only", audit: [] },
    gaps: [],
    nextActions: []
  };
}
