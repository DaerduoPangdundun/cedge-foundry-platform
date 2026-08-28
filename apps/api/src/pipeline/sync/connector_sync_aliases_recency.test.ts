import assert from "node:assert/strict";
import test from "node:test";
import type { DataConnectionSync } from "#shared/data-connection";
import {
  pipelineConnectorSyncMaterializationSourceIds,
  preferredPipelineConnectorSyncMirrorCandidate
} from "./connector_sync_aliases.js";

function sync(id: string, lastRunAt: string): DataConnectionSync {
  return {
    id,
    sourceId: `source-${id}`,
    name: id,
    mode: "batch",
    status: "ready",
    target: "entityset:ProdMgmt/Parts",
    description: "",
    schedule: "manual",
    lastRunAt,
    tools: [],
    blockers: []
  };
}

test("connector alias mirror selection prefers the newest active row checkpoint", () => {
  const oldSavedChild = sync("saved-child", "2026-07-23T02:15:32.449Z");
  const currentRoot = sync("configured-root", "2026-08-01T17:27:19.006Z");

  const selected = preferredPipelineConnectorSyncMirrorCandidate([
    {
      sync: oldSavedChild,
      rows: [{ updatedAt: "2026-07-23T02:15:32.449Z", lastRunId: "old-run" }]
    },
    {
      sync: currentRoot,
      rows: [{ updatedAt: "2026-08-01T17:27:28.730Z", lastRunId: "current-run" }]
    }
  ]);

  assert.equal(selected?.sync.id, "configured-root");
  assert.equal(selected?.rows[0]?.lastRunId, "current-run");
});

test("connector alias mirror selection ignores aliases without active rows", () => {
  const selected = preferredPipelineConnectorSyncMirrorCandidate([
    { sync: sync("newer-empty", "2026-08-02T00:00:00.000Z"), rows: [] },
    {
      sync: sync("materialized", "2026-08-01T00:00:00.000Z"),
      rows: [{ updatedAt: "2026-08-01T00:00:01.000Z" }]
    }
  ]);

  assert.equal(selected?.sync.id, "materialized");
});

test("connector sync materialization includes its configured and connector source identities", () => {
  assert.deepEqual(pipelineConnectorSyncMaterializationSourceIds({
    ...sync("configured-root", "2026-08-01T00:00:00.000Z"),
    sourceId: "configured-source",
    connectorSourceId: "source-windchill-wrs-core"
  }), ["configured-source", "source-windchill-wrs-core"]);
});
