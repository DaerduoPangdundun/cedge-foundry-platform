import { describe, expect, it } from "vitest";
import type { ModelStudioModelRecord, ModelStudioModelVersionRecord, ModelStudioSchemaField } from "#shared";
import { createI18n } from "../../../i18n";
import {
  canPromoteModelVersion,
  modelApiSchemaCode,
  modelDisplayLabel,
  modelFrameworkLabel,
  modelVersionDisplayLabel,
  modelVersionShortLabel,
  schemaFieldType
} from "./modelStudioFormat";

function field(type: ModelStudioSchemaField["type"]): ModelStudioSchemaField {
  return {
    id: type,
    label: type,
    type,
    required: true
  };
}

describe("modelStudioFormat", () => {
  it("localizes schema field type labels", () => {
    const i18n = createI18n("en-US");

    expect(schemaFieldType(field("double"), i18n)).toBe("Double");
    expect(schemaFieldType(field("integer"), i18n)).toBe("Integer");
    expect(schemaFieldType(field("string"), i18n)).toBe("String");
    expect(schemaFieldType(field("boolean"), i18n)).toBe("Boolean");
    expect(schemaFieldType(field("timestamp"), i18n)).toBe("Timestamp");
  });

  it("serializes the model API schema for code view", () => {
    const version: ModelStudioModelVersionRecord = {
      versionId: "version-1",
      modelId: "model-1",
      status: "published",
      framework: "sklearn",
      createdAt: "2026-06-03T00:00:00.000Z",
      createdBy: "tester",
      artifactUri: "model://version-1",
      adapter: {
        kind: "sklearn",
        entrypoint: "predict"
      },
      inputSchema: [
        { id: "field_id", label: "Field ID", type: "string", required: true }
      ],
      outputSchema: [
        { id: "yield_prediction", label: "Yield prediction", type: "double", required: false }
      ],
      metrics: [],
      trainingJobId: "job-1"
    };

    expect(JSON.parse(modelApiSchemaCode(version))).toEqual({
      inputs: [{
        name: "input_df",
        kind: "dataset",
        required: true,
        fields: [{
          name: "field_id",
          type: "string",
          required: true
        }]
      }],
      outputs: [{
        name: "output_df",
        kind: "dataset",
        required: true,
        fields: [{
          name: "yield_prediction",
          type: "double",
          required: false
        }]
      }]
    });
  });

  it("builds readable model and version labels without RID strings", () => {
    const i18n = createI18n("en-US");
    const version = modelVersion({ versionId: "v0", framework: "pytorch" });
    const model = modelRecord({
      modelId: "model-crop-yield-prediction",
      name: "Crop Yield Prediction Model",
      projectBinding: {
        projectId: "demo-manufacturing-ops",
        resourceId: "model-crop-yield-prediction",
        resourceType: "model",
        resourceName: "Crop Yield Prediction Model"
      }
    });

    expect(modelDisplayLabel(model)).toBe("Crop Yield Prediction Model");
    expect(modelVersionShortLabel(version)).toBe("v0");
    expect(modelFrameworkLabel("pytorch")).toBe("PyTorch");
    expect(modelVersionDisplayLabel(version, i18n)).toBe("v0 / PyTorch / Published");
    expect(modelVersionDisplayLabel(version, i18n)).not.toContain("ri.models");
  });

  it("collapses model version RID values to readable version labels", () => {
    const version = modelVersion({
      versionId: "ri.models.main.model-version.7c7bc3da-9130-4583-9e8b-456ccfdbbfd4",
      artifactUri: "model-artifacts://crop-yield"
    });

    expect(modelVersionShortLabel(version)).toBe("v7");
  });

  it("marks only non-current or unpublished model versions as promotable", () => {
    const currentVersion = modelVersion({ versionId: "version-1", status: "published" });
    const candidateVersion = modelVersion({ versionId: "version-2", status: "validated" });
    const model = modelRecord({
      status: "published",
      latestVersionId: currentVersion.versionId,
      versions: [currentVersion, candidateVersion]
    });

    expect(canPromoteModelVersion(model, currentVersion)).toBe(false);
    expect(canPromoteModelVersion(model, candidateVersion)).toBe(true);
    expect(canPromoteModelVersion(modelRecord({
      ...model,
      status: "validated",
      versions: [{ ...currentVersion, status: "validated" }]
    }), { ...currentVersion, status: "validated" })).toBe(true);
  });
});

function modelVersion(overrides: Partial<ModelStudioModelVersionRecord> = {}): ModelStudioModelVersionRecord {
  return {
    versionId: "version-1",
    modelId: "model-1",
    status: "published",
    framework: "sklearn",
    createdAt: "2026-06-03T00:00:00.000Z",
    createdBy: "tester",
    artifactUri: "model://version-1",
    adapter: {
      kind: "sklearn",
      entrypoint: "predict"
    },
    inputSchema: [],
    outputSchema: [],
    metrics: [],
    ...overrides
  };
}

function modelRecord(overrides: Partial<ModelStudioModelRecord> = {}): ModelStudioModelRecord {
  return {
    modelId: "model-1",
    name: "Model 1",
    status: "published",
    taskType: "regression",
    createdAt: "2026-06-03T00:00:00.000Z",
    updatedAt: "2026-06-03T00:00:00.000Z",
    createdBy: "tester",
    latestVersionId: "version-1",
    versions: [modelVersion()],
    consumers: [],
    ...overrides
  };
}
