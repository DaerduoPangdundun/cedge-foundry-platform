import { describe, expect, it } from "vitest";
import {
  buildEmbeddingPreviewDefinition,
  createAgentMemoryPreviewOutput,
  RUNTIME_DEFAULT_EMBEDDING_FUNCTION_ID
} from "./longTurnMemoryDemoModel";

describe("longTurnMemoryDemoModel", () => {
  it("builds the embedding preview function with the selected input order", () => {
    const definition = buildEmbeddingPreviewDefinition(["memoryTitle", "memoryText"]);

    expect(definition.blocks.find((block) => block.id === "memoryArray")).toMatchObject({
      inputRefs: ["memoryTitle", "memoryText"],
      kind: "create_array"
    });
    expect(definition.blocks.find((block) => block.id === RUNTIME_DEFAULT_EMBEDDING_FUNCTION_ID)).toMatchObject({
      functionId: RUNTIME_DEFAULT_EMBEDDING_FUNCTION_ID,
      inputRefs: ["memoryArray"],
      kind: "execute_function"
    });
  });

  it("falls back to memoryText when no visible inputs are selected", () => {
    const definition = buildEmbeddingPreviewDefinition([]);

    expect(definition.blocks.find((block) => block.id === "memoryArray")).toMatchObject({
      inputRefs: ["memoryText"]
    });
  });

  it("builds the agent memory action preview payload", () => {
    const preview = createAgentMemoryPreviewOutput(
      {
        memoryText: "workflowText",
        embedding: "",
        memoryTitle: "workflowTitle"
      },
      {
        embeddingPreview: [0.42],
        memoryText: "Frame evidence",
        memoryTitle: "Tutorial frame group"
      }
    );

    expect(preview).toMatchObject({
      actionTypeId: "create-agent-memory",
      input: {
        embedding: `${RUNTIME_DEFAULT_EMBEDDING_FUNCTION_ID}.embeddings`,
        memoryText: "Frame evidence",
        memoryTitle: "Tutorial frame group"
      },
      inputBindings: {
        memoryText: "workflowText",
        embedding: "",
        memoryTitle: "workflowTitle"
      },
      outputPreview: {
        embeddingPreview: [0.42],
        objectType: "AgentMemory",
        operation: "create"
      },
      proposed: true,
      reviewPolicy: "proposal_required"
    });
  });
});
