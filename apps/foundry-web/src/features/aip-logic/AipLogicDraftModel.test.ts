import { describe, expect, it } from "vitest";
import type { LogicFunctionDefinition } from "../../shared/types";
import {
  addBuilderBlockToDraftDefinition,
  createDraftDefinition,
  updateBlockConfigurationInDraftDefinition
} from "./AipLogicDraftModel";

describe("AipLogicDraftModel block configuration", () => {
  it("persists Query objects configuration and its output contract", () => {
    const definition = addBuilderBlockToDraftDefinition(createDraftDefinition("Query vessels"), "query_objects");
    const block = definition.blocks.find((candidate) => candidate.kind === "query_objects");
    if (!block?.objectQuery) throw new Error("Expected a Query objects block with a default configuration.");

    const updated = updateBlockConfigurationInDraftDefinition(
      definition,
      block.id,
      { objectQuery: { ...block.objectQuery, objectTypeId: "Vessel", limit: 42 } },
      { type: "object_set" }
    );

    expect(updated.blocks.find((candidate) => candidate.id === block.id)?.objectQuery).toMatchObject({
      objectTypeId: "Vessel",
      limit: 42
    });
    expect(updated.outputs.find((output) => output.id === block.outputKey)?.type).toBe("object_set");
  });

  it("persists semantic search configuration on an execute-function block", () => {
    const definition: LogicFunctionDefinition = {
      ...createDraftDefinition("Semantic search"),
      blocks: [{
        id: "semantic-search",
        kind: "execute_function",
        label: "logic.semanticSearch",
        outputKey: "semanticSearch"
      }]
    };

    const updated = updateBlockConfigurationInDraftDefinition(definition, "semantic-search", {
      semanticSearch: {
        objectSetId: "RuntimeManualChunk",
        objectSetDisplayLabel: "Runtime Manual Chunk",
        propertyId: "embeddingVector",
        queryRef: "reportText",
        returnedObjectCount: 8
      }
    });

    expect(updated.blocks[0]?.semanticSearch).toEqual({
      objectSetId: "RuntimeManualChunk",
      objectSetDisplayLabel: "Runtime Manual Chunk",
      propertyId: "embeddingVector",
      queryRef: "reportText",
      returnedObjectCount: 8
    });
  });

  it("adds a selected Logic function with its contract and same-name bindings", () => {
    const definition = createDraftDefinition("Orchestrate vessel triage");
    definition.inputs = [{ id: "vessel", label: "Vessel", type: "object", required: true }];
    const selectedFunction: LogicFunctionDefinition = {
      ...createDraftDefinition("Classify vessel"),
      id: "logic.classify-vessel",
      title: "Classify vessel",
      version: "2.4.1",
      status: "beta",
      inputs: [{ id: "vessel", label: "Vessel", type: "object", required: true }],
      outputs: [{ id: "classification", label: "Classification", type: "string", required: true }]
    };

    const updated = addBuilderBlockToDraftDefinition(definition, "execute_function", selectedFunction);
    const block = updated.blocks.find((candidate) => candidate.functionId === selectedFunction.id);

    expect(block).toMatchObject({
      kind: "execute_function",
      functionId: "logic.classify-vessel",
      inputBindings: { vessel: "vessel" }
    });
    expect(updated.outputs.find((output) => output.id === block?.outputKey)).toMatchObject({
      type: "string",
      label: "Classification"
    });
  });
});
