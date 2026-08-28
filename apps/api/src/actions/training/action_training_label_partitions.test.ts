import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformObjectRecord } from "#shared/objects";
import { partitionActionTrainingLabels } from "./action_training_label_partitions.js";

const contract = {
  allowedLabelValues: ["ready", "not_ready"],
  evidenceSnapshotPropertyId: "evidenceSnapshot",
  labelPropertyId: "label",
  sourceObjectIdPropertyId: "sourceObjectId"
};

const binding = {
  evaluationPercent: 50,
  featurePropertyIds: ["feature"],
  minimumRecordsPerLabelPerPartition: 1,
  partitionSalt: "stable-test-salt"
};

describe("action training label partitions", () => {
  it("selects the latest non-conflicting source record and partitions deterministically", () => {
    const records = [
      record("ready-old", "ready-a", "ready", "2026-01-01T00:00:00.000Z"),
      record("ready-new", "ready-a", "ready", "2026-01-02T00:00:00.000Z"),
      record("ready-b", "ready-b", "ready"),
      record("not-a", "not-a", "not_ready"),
      record("not-b", "not-b", "not_ready"),
      record("conflict-ready", "conflict", "ready"),
      record("conflict-not-ready", "conflict", "not_ready")
    ];

    const first = partitionActionTrainingLabels(records, contract, binding);
    const second = partitionActionTrainingLabels(records, contract, binding);
    const selectedIds = [...first.training, ...first.evaluation].map(({ objectId }) => objectId).sort();

    assert.deepEqual(first, second);
    assert.deepEqual(selectedIds, ["not-a", "not-b", "ready-b", "ready-new"]);
    assert.equal(first.training.length, 2);
    assert.equal(first.evaluation.length, 2);
    assert.deepEqual(first.blockers, ["label_conflict:conflict"]);
  });

  it("reports missing feature snapshots after source de-duplication", () => {
    const missing = record("missing-feature", "source-one", "ready");
    missing.properties.evidenceSnapshot = { properties: {} };

    const result = partitionActionTrainingLabels([missing], contract, binding);

    assert.ok(result.blockers.includes("feature_snapshot:source-one:feature"));
  });
});

function record(
  objectId: string,
  sourceObjectId: string,
  label: "ready" | "not_ready",
  updatedAt = "2026-01-01T00:00:00.000Z"
): PlatformObjectRecord {
  return {
    objectTypeId: "TrainingLabel",
    objectId,
    updatedAt,
    properties: {
      sourceObjectId,
      label,
      evidenceSnapshot: { properties: { feature: `${sourceObjectId}-value` } }
    }
  };
}
