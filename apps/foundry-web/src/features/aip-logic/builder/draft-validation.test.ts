import { describe, expect, it } from "vitest";
import { createI18n } from "../../../i18n";
import type { LogicFunctionDefinition } from "../../../shared/types";
import type { LogicDraftBuilderConfig } from "./logic-models";
import { validateLogicDraft } from "./draft-validation";

describe("validateLogicDraft", () => {
  it("does not require an evidence tool for ontology semantic-search blocks", () => {
    const problems = validateLogicDraft(
      semanticSearchDefinition({ objectBacked: true }),
      draftConfig({ evidenceToolEnabled: false }),
      { monster: "{}" },
      createI18n("en-US")
    );

    expect(problems.map((problem) => problem.code)).not.toContain("draft_missing_evidence_tool");
  });

  it("still warns when legacy tool-backed semantic search has no evidence tool", () => {
    const problems = validateLogicDraft(
      semanticSearchDefinition({ objectBacked: false }),
      draftConfig({ evidenceToolEnabled: false }),
      { monster: "{}" },
      createI18n("en-US")
    );

    expect(problems.map((problem) => problem.code)).toContain("draft_missing_evidence_tool");
  });
});

function draftConfig(overrides: Partial<LogicDraftBuilderConfig> = {}): LogicDraftBuilderConfig {
  return {
    systemPrompt: "Match monsters to haunted houses.",
    taskPrompt: "Use retrieved haunted-house details.",
    model: "deepseek-v4-pro",
    outputType: "string",
    evidenceToolEnabled: false,
    ...overrides
  };
}

function semanticSearchDefinition({ objectBacked }: { objectBacked: boolean }): LogicFunctionDefinition {
  return {
    id: "logic.findBestHauntedHouseForMonster",
    title: "Find Best Haunted House for Monster",
    description: "Recommend a haunted house from retrieved project objects.",
    version: "1.0.0",
    status: "draft",
    inputs: [{
      id: "monster",
      label: "monster",
      type: "object",
      required: true,
      objectTypeId: "Monster"
    }],
    outputs: [{
      id: "recommendHauntedHouse",
      label: "Recommend Haunted House",
      type: "string",
      required: true
    }],
    blocks: [
      {
        id: "semantic-search",
        kind: "create_variable",
        label: "Find Best Haunted House for Monster",
        outputKey: "hauntedHouseCandidates",
        inputRefs: ["monster"],
        ...(objectBacked ? {
          semanticSearch: {
            objectSetId: "Haunted House",
            objectSetDisplayLabel: "All Haunted Houses",
            propertyId: "Embedding",
            returnedObjectCount: 2,
            queryRef: "monster.Profile Text"
          }
        } : {})
      },
      {
        id: "recommend-haunted-house",
        kind: "use_llm",
        label: "Recommend Haunted House",
        outputKey: "recommendHauntedHouse",
        inputRefs: ["monster", "hauntedHouseCandidates"]
      }
    ],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: {
      objectTypeIds: ["Monster", "Haunted House"],
      readPolicy: "current_user"
    },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "block"
    },
    evalSuiteIds: [],
    tags: ["halloween-rag"],
    updatedAt: "2026-06-22T00:00:00.000Z"
  };
}
