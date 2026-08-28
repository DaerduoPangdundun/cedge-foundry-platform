import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ModelStudioModelRecord, ModelStudioModelVersionRecord } from "#shared";
import { modelStudioVersionContractDigest } from "./platform_model_studio_contract.js";

describe("Model Studio version contract", () => {
  it("is stable for mutable lifecycle metadata and changes with immutable inference inputs", () => {
    const model = modelRecord();
    const version = model.versions[0]!;
    const digest = modelStudioVersionContractDigest(model, version);
    const lifecycleOnly = modelStudioVersionContractDigest(
      model,
      { ...version, status: "archived", metrics: [{ id: "f1", label: "F1", value: 0.9 }] }
    );
    const changedSchema = modelStudioVersionContractDigest(model, {
      ...version,
      inputSchema: [...version.inputSchema, { id: "status", label: "Status", type: "string", required: true }]
    });
    const changedArtifact = modelStudioVersionContractDigest(model, {
      ...version,
      artifactUri: "model-artifacts://readiness/v2"
    });
    const changedArtifactDigest = modelStudioVersionContractDigest(model, {
      ...version,
      artifactDigest: "b".repeat(64)
    });
    const changedDatasetEvidence = modelStudioVersionContractDigest(model, {
      ...version,
      datasetEvidence: {
        ...version.datasetEvidence!,
        evaluation: { ...version.datasetEvidence!.evaluation!, sha256: "d".repeat(64) }
      }
    });

    assert.match(digest, /^[a-f0-9]{64}$/);
    assert.equal(lifecycleOnly, digest);
    assert.notEqual(changedSchema, digest);
    assert.notEqual(changedArtifact, digest);
    assert.notEqual(changedArtifactDigest, digest);
    assert.notEqual(changedDatasetEvidence, digest);
  });
});

function modelRecord(): ModelStudioModelRecord {
  const version: ModelStudioModelVersionRecord = {
    versionId: "v1",
    modelId: "readiness",
    status: "validated",
    framework: "custom",
    createdAt: "2026-07-22T00:00:00.000Z",
    createdBy: "model-governance",
    artifactUri: "model-artifacts://readiness/v1",
    artifactDigest: "a".repeat(64),
    datasetEvidence: {
      input: { projectId: "project-one", resourceId: "training-v1", fileId: "training.csv", sha256: "b".repeat(64) },
      evaluation: { projectId: "project-one", resourceId: "evaluation-v1", fileId: "evaluation.csv", sha256: "c".repeat(64) }
    },
    adapter: { kind: "python", entrypoint: "model/predict.py" },
    inputSchema: [{ id: "portCallId", label: "Port call ID", type: "string", required: true }],
    outputSchema: [{ id: "readinessScore", label: "Readiness score", type: "double", required: true }],
    metrics: []
  };
  return {
    modelId: version.modelId,
    name: "Readiness",
    status: "validated",
    taskType: "classification",
    createdAt: version.createdAt,
    updatedAt: version.createdAt,
    createdBy: version.createdBy,
    versions: [version],
    consumers: []
  };
}
