import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { platformPersistenceProjectionHealth } from "./platform_persistence_projection_health.js";

describe("platform persistence projection health model", () => {
  it("classifies projection lag and stale leases without exposing checkpoint state", () => {
    const health = platformPersistenceProjectionHealth({
      generatedAt: "2026-06-19T10:00:00.000Z",
      status: { enabled: true, backend: "postgres", state: "ready" },
      projections: [
        {
          namespace: "foundry",
          area: "objects",
          projectionId: "object-index",
          stream: "objects",
          checkpointSeq: 10,
          latestTransactionSeq: 10
        },
        {
          namespace: "foundry",
          area: "lineage",
          projectionId: "workflow-lineage",
          stream: "lineage",
          checkpointSeq: 10,
          latestTransactionSeq: 13
        },
        {
          namespace: "foundry",
          area: "search",
          projectionId: "global-search",
          stream: "search",
          checkpointSeq: 4,
          latestTransactionSeq: 4,
          lease: {
            workerId: "worker-active",
            claimedAt: "2026-06-19T09:59:00.000Z",
            leaseUntil: "2026-06-19T10:05:00.000Z"
          }
        },
        {
          namespace: "foundry",
          area: "config",
          projectionId: "ontology-definitions",
          stream: "config",
          checkpointSeq: 7,
          latestTransactionSeq: 7,
          lease: {
            workerId: "worker-stale",
            claimedAt: "2026-06-19T09:00:00.000Z",
            leaseUntil: "2026-06-19T09:05:00.000Z"
          }
        }
      ]
    });

    assert.equal(health.ok, false);
    assert.deepEqual(health.summary, {
      projections: 4,
      ready: 1,
      lagging: 1,
      leased: 1,
      staleLeases: 1,
      activeLeases: 1,
      pendingTransactions: 3,
      maxPendingTransactions: 3
    });
    assert.deepEqual(health.projections.map((projection) => projection.status), [
      "stale_lease",
      "lagging",
      "ready",
      "leased"
    ]);
    assert.equal(health.projections.some((projection) => "state" in projection), false);
  });
});
