import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import type { ModelStudioTrainingJobRecord } from "#shared";
import type { PlatformProjectService } from "../projects/platform_project_contract.js";
import { resolveModelStudioRuntimeDatasets } from "./platform_model_studio_dataset_handoff.js";

describe("model studio project Dataset runtime handoff", () => {
  it("hands off one digest-verified immutable release from the scoped project Dataset", async () => {
    const content = Buffer.from("feature,target\r\n1,ready\r\n", "utf8");
    const result = await resolveModelStudioRuntimeDatasets({
      job: job(),
      projects: projects(content),
      access: { actor: "operator-one", actorGroups: ["model-operators"] }
    });

    assert.equal(result.inputDataset.path, "project-dataset://project-one/training-v1/file-one");
    assert.equal(result.inputDataset.artifact?.sha256, createHash("sha256").update(content).digest("hex"));
    assert.equal(Buffer.from(result.inputDataset.artifact?.contentBase64 ?? "", "base64").toString("utf8"), content.toString("utf8"));
  });

  it("rejects empty releases and CSV files missing a required model column", async () => {
    await assert.rejects(
      () => resolveModelStudioRuntimeDatasets({ job: job(), projects: projects(undefined) }),
      /exactly one immutable release file/
    );
    await assert.rejects(
      () => resolveModelStudioRuntimeDatasets({
        job: job(),
        projects: projects(Buffer.from("feature,other\r\n1,value\r\n", "utf8"))
      }),
      /missing required columns: target/
    );
  });

  it("rejects content that no longer matches Dataset Kernel file metadata", async () => {
    const content = Buffer.from("feature,target\r\n1,ready\r\n", "utf8");
    await assert.rejects(
      () => resolveModelStudioRuntimeDatasets({ job: job(), projects: projects(content, "0".repeat(64)) }),
      /failed immutable file verification/
    );
  });
});

function job(): ModelStudioTrainingJobRecord {
  const now = new Date(0).toISOString();
  return {
    jobId: "job-one",
    name: "Job one",
    status: "queued",
    taskType: "classification",
    framework: "sklearn",
    createdAt: now,
    updatedAt: now,
    createdBy: "operator-one",
    projectBinding: {
      projectId: "project-one",
      resourceId: "job-one",
      resourceType: "model-training-job",
      resourceName: "Job one"
    },
    inputDataset: {
      datasetId: "training-v1",
      sourceId: "training-v1",
      projectId: "project-one",
      resourceId: "training-v1",
      resourceType: "dataset",
      name: "Training v1",
      path: "/untrusted/client/path.csv",
      schema: [
        { id: "feature", label: "Feature", type: "double", required: true },
        { id: "target", label: "Target", type: "string", required: true }
      ]
    },
    targetColumn: "target",
    featureColumns: ["feature"],
    trainSplit: 0.8,
    validationSplit: 0.2,
    metrics: [],
    diagnostics: []
  };
}

function projects(content?: Buffer, digest?: string): PlatformProjectService {
  const sha256 = digest ?? (content ? createHash("sha256").update(content).digest("hex") : "");
  const file = content ? {
    projectId: "project-one",
    resourceId: "training-v1",
    fileId: "file-one",
    fileName: "training.csv",
    mimeType: "text/csv; charset=utf-8",
    sizeBytes: content.byteLength,
    sha256,
    createdAt: new Date(0).toISOString(),
    createdBy: "approver-one"
  } : undefined;
  return {
    getResource: async () => ({
      resource: { resourceId: "training-v1", resourceType: "dataset", status: "active" }
    }),
    listResourceFiles: async () => ({
      total: file ? 1 : 0,
      items: file ? [file] : [],
      page: { limit: 100, nextCursor: null },
    }),
    readResourceFile: async () => ({ file: file!, content: content! })
  } as unknown as PlatformProjectService;
}
