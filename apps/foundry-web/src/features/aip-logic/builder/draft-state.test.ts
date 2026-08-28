import { describe, expect, it } from "vitest";
import type { LogicDraftRecord, LogicFunctionDefinition } from "../../../shared/types";
import {
  draftBuilderConfigFromRecord,
  draftRunInputDraftsFromDefinition,
  draftSnapshotFromRecord
} from "./draft-state";
import type { LogicDraftBuilderConfig } from "./logic-models";

describe("draft-state", () => {
  it("normalizes saved builder config and preserves base config for invalid records", () => {
    const baseConfig: LogicDraftBuilderConfig = {
      systemPrompt: "default system",
      taskPrompt: "default task",
      model: "known-model",
      outputType: "string",
      evidenceToolEnabled: true
    };

    expect(draftBuilderConfigFromRecord(null, baseConfig, ["known-model"])).toBe(baseConfig);
    expect(draftBuilderConfigFromRecord({ systemPrompt: "missing fields" }, baseConfig, ["known-model"])).toBe(baseConfig);
    expect(draftBuilderConfigFromRecord({
      systemPrompt: "saved system",
      taskPrompt: "saved task",
      model: "missing-model",
      outputStructFields: [{ id: "category", name: "category", type: "string" }],
      outputType: "boolean",
      evidenceToolEnabled: false
    }, baseConfig, ["known-model"])).toEqual({
      systemPrompt: "saved system",
      taskPrompt: "saved task",
      model: "known-model",
      outputStructFields: [{ id: "category", name: "category", type: "string" }],
      outputType: "boolean",
      evidenceToolEnabled: false
    });
  });

  it("builds draft snapshots from platform records", () => {
    const config = builderConfig();
    const draft = draftRecord({
      config: { ...config },
      inputDrafts: { reportText: "saved report" },
      validationProblems: [{ id: "draft.problem", severity: "warning", code: "problem", message: "Problem" }]
    });

    expect(draftSnapshotFromRecord(draft, config)).toMatchObject({
      version: 1,
      draftId: "draft-1",
      definitionId: "logic-1",
      inputDrafts: { reportText: "saved report" },
      validationProblems: [{ code: "problem" }]
    });
  });

  it("prefers matching saved input drafts and otherwise leaves inputs empty", () => {
    const currentDefinition = definition();

    expect(draftRunInputDraftsFromDefinition(currentDefinition)).toMatchObject({
      reportText: ""
    });

    expect(draftRunInputDraftsFromDefinition(currentDefinition, {
      version: 1,
      definitionId: "logic-1",
      savedAt: "2026-05-24T00:00:00.000Z",
      definition: currentDefinition,
      draftConfig: builderConfig(),
      inputDrafts: { reportText: "saved report" },
      validationProblems: []
    })).toMatchObject({
      reportText: "saved report"
    });
  });
});

function builderConfig(): LogicDraftBuilderConfig {
  return {
    systemPrompt: "system",
    taskPrompt: "task",
    model: "known-model",
    outputType: "string",
    evidenceToolEnabled: true
  };
}

function draftRecord(patch: Partial<LogicDraftRecord> = {}): LogicDraftRecord {
  return {
    draftId: "draft-1",
    status: "draft",
    title: "Draft",
    definition: definition(),
    config: {},
    inputDrafts: {},
    validationProblems: [],
    createdAt: "2026-05-24T00:00:00.000Z",
    updatedAt: "2026-05-24T00:00:00.000Z",
    ...patch
  };
}

function definition(): LogicFunctionDefinition {
  return {
    id: "logic-1",
    title: "Logic",
    description: "Logic description",
    version: "1.0.0",
    status: "preview",
    inputs: [{
      id: "reportText",
      label: "Report text",
      type: "string",
      required: true
    }],
    outputs: [{
      id: "result",
      label: "Result",
      type: "string",
      required: true
    }],
    blocks: [{
      id: "llm",
      kind: "use_llm",
      label: "Use LLM"
    }],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: { objectTypeIds: [], readPolicy: "current_user" },
    execution: {
      defaultMode: "proposal",
      allowedModes: ["proposal"],
      reviewPolicy: "proposal_required",
      auditLevel: "summary"
    },
    evalSuiteIds: [],
    tags: [],
    updatedAt: "2026-05-24T00:00:00.000Z"
  };
}
