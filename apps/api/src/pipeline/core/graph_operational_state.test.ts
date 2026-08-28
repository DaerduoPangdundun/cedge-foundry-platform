import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DataConnectionSource, DataConnectionSync } from "#shared/data-connection";
import {
  pipelineOutputOperationalState,
  pipelineSourceOperationalState,
  pipelineSyncOperationalState
} from "./graph_operational_state.js";

describe("pipeline graph operational state", () => {
  it("does not present an unconfigured connector template as runnable", () => {
    const state = pipelineSourceOperationalState(source({
      status: "ready",
      health: {
        configured: false,
        summary: "Run a connection test.",
        diagnostics: ["Credential is missing."]
      }
    }));

    assert.equal(state.kind, "configuration_required");
    assert.equal(state.runnable, false);
    assert.deepEqual(state.blockers, ["Credential is missing.", "Run a connection test."]);
  });

  it("propagates source health blockers into a declared sync", () => {
    const state = pipelineSyncOperationalState(
      sync(),
      source({
        status: "blocked",
        health: {
          configured: true,
          summary: "Connector runtime is offline.",
          diagnostics: ["Agent is unreachable."]
        }
      })
    );

    assert.equal(state.kind, "blocked");
    assert.equal(state.runnable, false);
    assert.deepEqual(state.blockers, ["Agent is unreachable.", "Connector runtime is offline."]);
  });

  it("does not present expired source-health evidence as current readiness", () => {
    const state = pipelineSourceOperationalState(
      source({
        health: {
          configured: true,
          lastCheckedAt: "2026-07-22T00:00:00.000Z",
          diagnostics: []
        }
      }),
      Date.parse("2026-07-30T00:00:00.000Z")
    );

    assert.equal(state.kind, "stale");
    assert.equal(state.runnable, false);
    assert.deepEqual(state.blockers, [
      "Source health evidence is stale; run a connection test."
    ]);
  });

  it("turns readiness gaps into explicit sync blockers", () => {
    const state = pipelineSyncOperationalState(
      sync({
        status: "partial",
        readiness: {
          requiredObjectRefs: ["entityset:ProdMgmt/Parts"],
          availableObjectRefs: [],
          missingObjectRefs: ["entityset:ProdMgmt/Parts"],
          unknownDomains: ["ProdMgmt"]
        }
      }),
      source()
    );

    assert.equal(state.kind, "blocked");
    assert.deepEqual(state.blockers, [
      "Required source object is unavailable: entityset:ProdMgmt/Parts.",
      "Source domain could not be verified: ProdMgmt."
    ]);
  });

  it("keeps a materialized output available when its refresh sync is blocked", () => {
    const state = pipelineOutputOperationalState(
      [sync({ status: "blocked", blockers: ["Connector runtime is offline."] })],
      { activeRowCount: 85, latestUpdatedAt: "2026-07-23T00:00:00.000Z" }
    );

    assert.equal(state.kind, "materialized_output");
    assert.equal(state.activeRowCount, 85);
    assert.equal(state.latestMaterializedAt, "2026-07-23T00:00:00.000Z");
    assert.deepEqual(state.blockers, []);
  });

  it("surfaces the latest committed mirror checkpoint when the registry has no run timestamp", () => {
    const state = pipelineSyncOperationalState(
      sync({ lastRunAt: undefined }),
      source(),
      { latestUpdatedAt: "2026-08-01T17:27:28.730Z" }
    );

    assert.equal(state.lastRunAt, "2026-08-01T17:27:28.730Z");
  });
});

function source(overrides: Partial<DataConnectionSource> = {}): DataConnectionSource {
  return {
    id: "source-windchill",
    name: "Windchill",
    kind: "windchill-wrs",
    status: "ready",
    runtime: "live_wrs_client",
    system: "PTC Windchill",
    description: "Windchill source",
    owner: "platform",
    authMode: "basic",
    ontologyDataSources: [],
    capabilities: [],
    syncIds: ["sync-parts"],
    agentIds: [],
    webhookIds: [],
    health: { configured: true, diagnostics: [] },
    ...overrides
  };
}

function sync(overrides: Partial<DataConnectionSync> = {}): DataConnectionSync {
  return {
    id: "sync-parts",
    sourceId: "source-windchill",
    name: "Windchill parts",
    mode: "batch",
    status: "ready",
    target: "Parts",
    description: "Parts snapshot",
    schedule: "On demand",
    tools: [],
    blockers: [],
    ...overrides
  };
}
