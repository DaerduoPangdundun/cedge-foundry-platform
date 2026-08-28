import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  OFFICIAL_DEMO_HALLOWEEN_RAG_LOGIC_RESOURCE_ID,
  type RegisteredToolDescriptor,
  type ToolRunResponse
} from "#shared";
import type { LogicFunctionDefinition } from "#shared/logic";
import type { PlatformObjectRecord, PlatformObjectSetAccessRequest } from "#shared/objects";
import type { PlatformVectorStoreSearchRequest, PlatformVectorStoreUpsertRequest } from "#shared/vector-store";
import type {
  PlatformObjectService,
  PlatformToolService,
  PlatformVectorStoreService
} from "../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectService } from "../projects/platform_project_contract.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createStaticLogicService } from "./platform_logic.js";
import type { LogicEmbeddingClient } from "./platform_logic_embedding_model.js";
import { buildLogicLlmMessages, type LogicLlmClient } from "./platform_logic_llm_model.js";
import { PLATFORM_CORE_LOGIC_FUNCTIONS } from "../../presets/core/platform_core_runtime_seed.js";

describe("platform logic execution", () => {
  it("passes abort signals into Logic execute_function tool calls", async () => {
    const controller = new AbortController();
    let observedSignal: AbortSignal | undefined;
    const logic = createStaticLogicService({
      version: "logic-execution-signal-test",
      functions: [toolBackedLogicFunction()],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence(),
      tools: logicToolService(async (_toolName, _input, options): Promise<ToolRunResponse> => {
        observedSignal = options?.signal;
        return {
          ok: true,
          compact: true,
          resultPreview: { answer: "ok" },
          toolCall: {
            name: "test.lookup",
            permission: "read",
            input: {},
            resultSummary: "Lookup completed."
          }
        };
      })
    });

    const preview = await logic.previewFunction({
      functionId: "logic.tool-backed",
      actor: "runner",
      input: { query: "bearing" }
    }, {
      signal: controller.signal
    });

    assert.equal(preview.run.status, "completed");
    assert.equal(preview.run.executionScope, "user_scoped");
    assert.ok(observedSignal);
    assert.equal(observedSignal.aborted, false);
  });

  it("persists a caller supplied by a governed internal wrapper", async () => {
    const logic = createStaticLogicService({
      version: "logic-caller-test",
      functions: [toolBackedLogicFunction()],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence(),
      tools: logicToolService(async (): Promise<ToolRunResponse> => ({
        ok: true,
        compact: true,
        resultPreview: { answer: "ok" },
        toolCall: {
          name: "test.lookup",
          permission: "read",
          input: {},
          resultSummary: "Lookup completed."
        }
      }))
    });

    const result = await logic.runFunction({
      functionId: "logic.tool-backed",
      actor: "runner",
      input: { query: "caller" }
    }, {
      caller: {
        resourceId: "workshop-one",
        resourceType: "runtime-workshop",
        projectId: "project-one"
      }
    });

    assert.deepEqual(result.run.caller, {
      resourceId: "workshop-one",
      resourceType: "runtime-workshop",
      projectId: "project-one"
    });
    const persisted = await logic.listRuns(10);
    assert.deepEqual(persisted[0]?.caller, result.run.caller);
  });

  it("formats semantic search matches into search context before the LLM block", async () => {
    let observedContext: Record<string, unknown> | undefined;
    const llm: LogicLlmClient = {
      complete: async (request) => {
        observedContext = request.executionContext;
        return {
          content: "preview answer",
          model: "test-chat"
        };
      }
    };
    const logic = createStaticLogicService({
      version: "logic-formatted-search-test",
      functions: [semanticSearchFormattedLogicFunction()],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence(),
      llm,
      tools: logicToolService(async (toolName, input): Promise<ToolRunResponse> => {
        assert.equal(toolName, "search.evidence");
        assert.deepEqual(input, {
          query: "The aircraft lined up on the wrong runway.",
          limit: 8
        });
        return {
          ok: true,
          compact: true,
          resultPreview: {
            matches: [
              { id: "faa-1", snippet: "Hold short instructions must be read back completely." },
              { id: "faa-2", extractedText: "Runway identifiers should be verified before lining up." }
            ]
          }
        };
      }, "search.evidence")
    });

    const preview = await logic.previewFunction({
      functionId: "logic.semantic-formatted",
      actor: "runner",
      input: { reportText: "The aircraft lined up on the wrong runway." }
    });

    const formatted = "Hold short instructions must be read back completely.\nRunway identifiers should be verified before lining up.";
    const formattedBlock = preview.run.blocks.find((block) => block.blockId === "format-semantic-search-results");
    assert.equal(formattedBlock?.outputPreview, formatted);
    assert.equal(observedContext?.formattedHandbookContext, formatted);
  });

  it("previews the official Halloween haunted-house recommendation Logic function", async () => {
    let observedContext: Record<string, unknown> | undefined;
    let observedPrompt = "";
    let observedObjectAccess: PlatformObjectSetAccessRequest | undefined;
    const vectorStore = capturingVectorStore();
    const definition = PLATFORM_CORE_LOGIC_FUNCTIONS.find((item) => item.id === "logic.findBestHauntedHouseForMonster");
    assert.ok(definition);
    assert.equal(definition.projectBinding?.resourceId, OFFICIAL_DEMO_HALLOWEEN_RAG_LOGIC_RESOURCE_ID);
    assert.equal(definition.projectBinding?.resourceType, "runtime-logic");
    assert.deepEqual(definition.publication?.surfaces, ["api", "agent_tool"]);
    const llm: LogicLlmClient = {
      complete: async (request) => {
        observedContext = request.executionContext;
        observedPrompt = buildLogicLlmMessages(
          request.block,
          request.definition,
          request.request,
          request.executionContext
        ).map((message) => message.content).join("\n");
        assert.equal(request.block.outputKey, "recommendHauntedHouse");
        return {
          content: "The Wicker Hollow is the perfect haunted house for the Pumpkin Fiend.",
          model: "deepseek-v4-pro"
        };
      }
    };
    const logic = createStaticLogicService({
      version: "logic-halloween-rag-test",
      projects: readableProjectService(),
      functions: [definition],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence(),
      llm,
      objects: objectServiceWithRecords([
        halloweenMonsterRecord(definition, {
          monsterName: "Pumpkin Fiend",
          monsterMobility: "lurching",
          monsterNotes: "It only gets spookier in foggy weather.",
          monsterPreferredVibe: "cozy autumnal dread",
          "Profile Text": "The Pumpkin Fiend likes long houses, open fire pits, and natural clearings close to fields, lantern-lit paths, and a cozy autumnal atmosphere.",
          profileText: "The Pumpkin Fiend likes long houses, open fire pits, and natural clearings close to fields, lantern-lit paths, and a cozy autumnal atmosphere.",
          monsterScareLevel: "medium",
          monsterType: "pumpkin spirit"
        }),
        {
          objectTypeId: String(definition.ontologyBinding.objectTypeIds[1]),
          objectId: "haunted-house-wicker-hollow",
          displayName: "The Wicker Hollow",
          properties: {
            Name: "The Wicker Hollow",
            Vibe: "cozy autumnal dread",
            Description: "Long haunted house with open fire pits, natural clearings, fields, lantern-lit paths, and cozy autumnal dread.",
            Embedding: "[0.1, 0.2, 0.3]"
          },
          links: {}
        },
        {
          objectTypeId: String(definition.ontologyBinding.objectTypeIds[1]),
          objectId: "haunted-house-glass-pier",
          displayName: "Glass Pier Hotel",
          properties: {
            Name: "Glass Pier Hotel",
            Vibe: "polished marble",
            Description: "Cold mirrored corridors and polished marble beside the sea.",
            Embedding: "[0.3, 0.2, 0.1]"
          },
          links: {}
        }
      ], (access) => {
        observedObjectAccess = access;
      }),
      embeddings: deterministicEmbeddingClient(),
      vectorStore
    });

    const preview = await logic.previewFunction({
      functionId: definition.id,
      actor: "runner",
      organizationId: "org-halloween",
      spaceId: "space-halloween",
      input: {
        monster: halloweenMonsterReference(definition)
      }
    }, verifiedLogicRunOptions("runner"));

    assert.equal(preview.run.status, "completed");
    assert.equal(preview.run.outputs.recommendHauntedHouse, "The Wicker Hollow is the perfect haunted house for the Pumpkin Fiend.");
    assert.match(String(observedContext?.formattedHandbookContext), /Pumpkin Fiend/);
    assert.match(String(observedContext?.formattedHandbookContext), /The Wicker Hollow/);
    assert.match(String(observedContext?.formattedHandbookContext), /Long haunted house with open fire pits/);
    assert.match(observedPrompt, /Monster details:/);
    assert.match(observedPrompt, /Name: monster\.Name/);
    assert.match(observedPrompt, /Preferred Vibe: monster\.Preferred Vibe/);
    assert.match(observedPrompt, /Recommended haunted house details: Find Best Haunted House for Monster - formatted/);
    assert.equal(vectorStore.upserts.length, 1);
    assert.equal(vectorStore.searches.length, 1);
    assert.equal(vectorStore.searches[0]?.organizationId, "org-halloween");
    assert.equal(vectorStore.searches[0]?.spaceId, "space-halloween");
    assert.equal(vectorStore.searches[0]?.projectId, "official-demo-project");
    assert.equal(vectorStore.upserts[0]?.records[0]?.organizationId, "org-halloween");
    assert.equal(vectorStore.upserts[0]?.records[0]?.spaceId, "space-halloween");
    assert.equal(observedObjectAccess?.organizationId, "org-halloween");
    assert.equal(observedObjectAccess?.spaceId, "space-halloween");
    assert.equal(vectorStore.upserts[0]?.records[0]?.datasetId, `logic-semantic:${definition.ontologyBinding.objectTypeIds[1]}`);
    assert.deepEqual(preview.run.blocks.map((block) => block.blockId), [
      "semantic-search",
      "format-semantic-search-results",
      "recommend-haunted-house"
    ]);
  });

  it("stops Halloween recommendation blocks when semantic retrieval is unavailable", async () => {
    let llmCalls = 0;
    const definition = PLATFORM_CORE_LOGIC_FUNCTIONS.find((item) => item.id === "logic.findBestHauntedHouseForMonster");
    assert.ok(definition);
    const llm: LogicLlmClient = {
      complete: async () => {
        llmCalls += 1;
        return {
          content: "This should not run without retrieved context.",
          model: "deepseek-v4-pro"
        };
      }
    };
    const logic = createStaticLogicService({
      version: "logic-halloween-rag-no-fallback-test",
      projects: readableProjectService(),
      functions: [definition],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence(),
      llm,
      objects: objectServiceWithRecords([
        halloweenMonsterRecord(definition, {
          Name: "Swamp Thing",
          Type: "swamp creature",
          Mobility: "wading",
          Notes: "Prefers shallow water and thick fog",
          "Preferred Vibe": "damp solitude",
          "Profile Text": "Swamp Thing is a wading swamp creature that prefers damp solitude and low scare pressure",
          "Scare Level": "low"
        }),
        {
          objectTypeId: String(definition.ontologyBinding.objectTypeIds[1]),
          objectId: "haunted-house-soggy-bog",
          displayName: "The Soggy Bog",
          properties: {
            Name: "The Soggy Bog",
            Embedding: "Damp Louisiana Bayou haunted house with shallow water and thick fog."
          },
          links: {}
        }
      ]),
      embeddings: deterministicEmbeddingClient(),
      vectorStore: unavailableVectorStore()
    });

    const preview = await logic.previewFunction({
      functionId: definition.id,
      actor: "runner",
      input: {
        monster: halloweenMonsterReference(definition)
      }
    }, verifiedLogicRunOptions("runner"));

    assert.equal(preview.run.status, "failed");
    assert.deepEqual(preview.run.outputs, {});
    assert.equal(llmCalls, 0);
    assert.equal(preview.run.blocks.find((block) => block.blockId === "semantic-search")?.diagnostics?.[0]?.code, "semantic_search_execution_failed");
    assert.equal(preview.run.blocks.find((block) => block.blockId === "format-semantic-search-results")?.diagnostics?.[0]?.code, "block_input_unavailable");
    assert.equal(preview.run.blocks.find((block) => block.blockId === "recommend-haunted-house")?.diagnostics?.[0]?.code, "block_input_unavailable");
  });

  it("stops Halloween recommendation blocks when project object retrieval is empty", async () => {
    let llmCalls = 0;
    const vectorStore = capturingVectorStore();
    const definition = PLATFORM_CORE_LOGIC_FUNCTIONS.find((item) => item.id === "logic.findBestHauntedHouseForMonster");
    assert.ok(definition);
    const logic = createStaticLogicService({
      version: "logic-halloween-rag-empty-retrieval-test",
      projects: readableProjectService(),
      functions: [definition],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence(),
      llm: {
        complete: async () => {
          llmCalls += 1;
          return {
            content: "This should not run without retrieved project objects.",
            model: "deepseek-v4-pro"
          };
        }
      },
      objects: objectServiceWithRecords([
        halloweenMonsterRecord(definition, {
          Name: "Swamp Thing",
          Type: "swamp creature",
          Mobility: "wading",
          Notes: "Prefers shallow water and thick fog",
          "Preferred Vibe": "damp solitude",
          "Profile Text": "Swamp Thing is a wading swamp creature that prefers damp solitude and low scare pressure",
          "Scare Level": "low"
        })
      ]),
      embeddings: deterministicEmbeddingClient(),
      vectorStore
    });

    const preview = await logic.previewFunction({
      functionId: definition.id,
      actor: "runner",
      input: {
        monster: halloweenMonsterReference(definition)
      }
    }, verifiedLogicRunOptions("runner"));

    assert.equal(preview.run.status, "failed");
    assert.deepEqual(preview.run.outputs, {});
    assert.equal(llmCalls, 0);
    assert.equal(vectorStore.upserts.length, 0);
    assert.equal(vectorStore.searches.length, 0);
    assert.equal(preview.run.blocks.find((block) => block.blockId === "semantic-search")?.diagnostics?.[0]?.code, "semantic_search_execution_failed");
    assert.equal(preview.run.blocks.find((block) => block.blockId === "format-semantic-search-results")?.diagnostics?.[0]?.code, "block_input_unavailable");
    assert.equal(preview.run.blocks.find((block) => block.blockId === "recommend-haunted-house")?.diagnostics?.[0]?.code, "block_input_unavailable");
  });

  it("indexes only objects that satisfy a configured governed citation contract", async () => {
    const vectorStore = capturingVectorStore();
    const definition = governedCitationLogicFunction();
    const logic = createStaticLogicService({
      version: "logic-governed-citation-test",
      projects: readableProjectService(),
      functions: [definition],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence(),
      objects: objectServiceWithRecords([
        governedKnowledgeRecord("approved", {
          statusField: "approved",
          sourceField: "https://school.example/policies/admissions"
        }),
        governedKnowledgeRecord("draft", {
          statusField: "draft",
          sourceField: "https://school.example/policies/draft"
        }),
        governedKnowledgeRecord("unsafe-uri", {
          statusField: "approved",
          sourceField: "file:///private/policy.txt"
        })
      ]),
      embeddings: deterministicEmbeddingClient(),
      vectorStore
    });

    const preview = await logic.previewFunction({
      functionId: definition.id,
      actor: "school-staff",
      organizationId: "org-school",
      spaceId: "space-school",
      input: { query: "What is the admissions policy?" }
    }, verifiedLogicRunOptions("school-staff"));

    assert.equal(preview.run.status, "completed");
    assert.equal(vectorStore.upserts[0]?.records.length, 1);
    const output = preview.run.blocks[0]?.outputPreview as {
      governance?: Record<string, unknown>;
      citations?: Array<Record<string, unknown>>;
      matches?: Array<Record<string, unknown>>;
    };
    assert.deepEqual(output.governance, {
      citationContract: "required",
      eligibleObjectCount: 1,
      rejectedObjectCount: 2
    });
    assert.deepEqual(output.citations, [{
      documentId: "document-approved",
      chunkId: "chunk-approved",
      title: "Admissions policy",
      version: "2026.1",
      sourceUri: "https://school.example/policies/admissions",
      citationLabel: "Admissions policy section 1",
      effectiveDate: "2026-08-01",
      checksum: "sha256-approved"
    }]);
    assert.deepEqual(output.matches?.[0]?.citation, output.citations?.[0]);
  });

  it("fails closed before embeddings when no object satisfies the citation contract", async () => {
    let embeddingCalls = 0;
    const vectorStore = capturingVectorStore();
    const definition = governedCitationLogicFunction();
    const logic = createStaticLogicService({
      version: "logic-governed-citation-empty-test",
      projects: readableProjectService(),
      functions: [definition],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence(),
      objects: objectServiceWithRecords([
        governedKnowledgeRecord("draft", { statusField: "draft" }),
        governedKnowledgeRecord("missing-version", { versionField: "" })
      ]),
      embeddings: {
        embed: async () => {
          embeddingCalls += 1;
          return { embedding: [0.1, 0.2, 0.3], model: "test", modelId: "test", provider: "local" };
        }
      },
      vectorStore
    });

    const preview = await logic.previewFunction({
      functionId: definition.id,
      actor: "school-staff",
      input: { query: "policy" }
    }, verifiedLogicRunOptions("school-staff"));

    assert.equal(preview.run.status, "failed");
    assert.equal(embeddingCalls, 0);
    assert.equal(vectorStore.upserts.length, 0);
    assert.match(String(preview.run.blocks[0]?.summary), /citation contract/);
  });

  it("resolves identity from configured weighted signals without echoing raw PII", async () => {
    const definition = identityResolutionLogicFunction();
    const logic = createStaticLogicService({
      version: "logic-identity-resolution-test",
      projects: readableProjectService(),
      functions: [definition],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence(),
      objects: objectServiceWithRecords([
        familyIdentityRecord("family-one", "Parent@Example.com", "OA-100"),
        familyIdentityRecord("family-two", "parent@example.com", "OA-200")
      ])
    });

    const preview = await logic.previewFunction({
      functionId: definition.id,
      actor: "admissions-staff",
      organizationId: "org-school",
      spaceId: "space-school",
      input: { senderEmail: " parent@example.com ", externalFamilyId: "OA-100" }
    }, verifiedLogicRunOptions("admissions-staff"));

    assert.equal(preview.run.status, "completed");
    const output = preview.run.blocks[0]?.outputPreview as {
      status?: string;
      confidence?: number;
      selectedObject?: { objectId?: string; matchedSignals?: Array<{ signalId?: string }> };
      governance?: Record<string, unknown>;
    };
    assert.equal(output.status, "matched");
    assert.equal(output.confidence, 1);
    assert.equal(output.selectedObject?.objectId, "family-one");
    assert.deepEqual(output.selectedObject?.matchedSignals?.map((signal) => signal.signalId), ["email", "external-family-id"]);
    assert.deepEqual(output.governance, {
      autoWriteAllowed: false,
      humanReviewRequired: false,
      evaluatedCandidateCount: 2,
      configuredSignalCount: 2,
      rawSignalValuesIncluded: false
    });
    const serialized = JSON.stringify(output);
    assert.doesNotMatch(serialized, /parent@example\.com/i);
    assert.doesNotMatch(serialized, /OA-100/);
  });

  it("returns reviewable candidates instead of auto-matching tied identities", async () => {
    const definition = identityResolutionLogicFunction();
    const logic = createStaticLogicService({
      version: "logic-identity-resolution-ambiguous-test",
      projects: readableProjectService(),
      functions: [definition],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence(),
      objects: objectServiceWithRecords([
        familyIdentityRecord("family-one", "shared@example.com", "OA-100"),
        familyIdentityRecord("family-two", "shared@example.com", "OA-200")
      ])
    });

    const preview = await logic.previewFunction({
      functionId: definition.id,
      actor: "admissions-staff",
      input: { senderEmail: "shared@example.com" }
    }, verifiedLogicRunOptions("admissions-staff"));

    const output = preview.run.blocks[0]?.outputPreview as {
      status?: string;
      selectedObject?: unknown;
      candidates?: unknown[];
      governance?: { humanReviewRequired?: boolean; autoWriteAllowed?: boolean };
    };
    assert.equal(preview.run.status, "completed");
    assert.equal(output.status, "candidate");
    assert.equal(output.selectedObject, null);
    assert.equal(output.candidates?.length, 2);
    assert.equal(output.governance?.humanReviewRequired, true);
    assert.equal(output.governance?.autoWriteAllowed, false);
  });

  it("rethrows Logic execute_function aborts instead of storing them as failed blocks", async () => {
    const controller = new AbortController();
    const abortError = new Error("logic cancelled");
    const logic = createStaticLogicService({
      version: "logic-execution-abort-test",
      functions: [toolBackedLogicFunction()],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence(),
      tools: logicToolService(async (_toolName, _input, options): Promise<ToolRunResponse> => {
        controller.abort(abortError);
        assert.equal(options?.signal, controller.signal);
        return {
          ok: true,
          compact: true,
          resultPreview: { answer: "late" }
        };
      })
    });

    await assert.rejects(
      () => logic.previewFunction({
        functionId: "logic.tool-backed",
        actor: "runner",
        input: { query: "bearing" }
      }, {
        signal: controller.signal
      }),
      abortError
    );
  });

  it("passes abort signals into Logic LLM blocks", async () => {
    const controller = new AbortController();
    let observedSignal: AbortSignal | undefined;
    const llm: LogicLlmClient = {
      complete: async (request) => {
        observedSignal = request.signal;
        return {
          content: "llm answer",
          model: "test-chat"
        };
      }
    };
    const logic = createStaticLogicService({
      version: "logic-llm-signal-test",
      functions: [llmBackedLogicFunction()],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence(),
      llm
    });

    const preview = await logic.previewFunction({
      functionId: "logic.llm-backed",
      actor: "runner",
      input: { query: "bearing" }
    }, {
      signal: controller.signal
    });

    const llmBlock = preview.run.blocks.find((block) => block.blockId === "answer");
    const llmInputPreview = llmBlock?.inputPreview as Record<string, unknown> | undefined;
    assert.equal(preview.run.status, "completed");
    assert.ok(observedSignal);
    assert.equal(observedSignal.aborted, false);
    assert.equal(llmInputPreview?.systemPrompt, "You execute one governed AIP Logic LLM block inside a backend workflow runtime.\n\nSummarize the query.\n\nReturn a concise plain-text answer.");
    assert.equal(llmInputPreview?.taskPrompt, "Test logic function.");
    assert.match(String(llmInputPreview?.generatedPrompt), /USER\n\{/);
    assert.deepEqual(llmInputPreview?.input, { query: "bearing" });
  });

  it("passes abort signals into Logic embedding blocks", async () => {
    const controller = new AbortController();
    let observedSignal: AbortSignal | undefined;
    const embeddings: LogicEmbeddingClient = {
      embed: async (request) => {
        observedSignal = request.signal;
        return {
          embedding: [0.1, 0.2, 0.3],
          model: "test-embedding"
        };
      }
    };
    const logic = createStaticLogicService({
      version: "logic-embedding-signal-test",
      functions: [embeddingBackedLogicFunction()],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence(),
      embeddings
    });

    const preview = await logic.previewFunction({
      functionId: "logic.embedding-backed",
      actor: "runner",
      input: { query: "bearing" }
    }, {
      signal: controller.signal
    });

    assert.equal(preview.run.status, "completed");
    assert.ok(observedSignal);
    assert.equal(observedSignal.aborted, false);
  });
});

function logicToolService(
  runAndStore: PlatformToolService["runAndStore"],
  name = "test.lookup"
): PlatformToolService {
  const descriptor: RegisteredToolDescriptor = {
    name,
    toolboxId: "test",
    description: "Lookup test data.",
    permission: "read",
    category: "data",
    inputSchema: {
      type: "object",
      properties: {}
    }
  };
  return {
    listToolboxes: () => [],
    listByToolbox: () => null,
    describe: (toolName) => toolName === descriptor.name ? descriptor : null,
    getResult: async () => null,
    run: async () => null,
    runAndStore
  };
}

function verifiedLogicRunOptions(actor: string) {
  return {
    principal: {
      id: actor,
      permissions: [],
      source: "verified_session" as const
    }
  };
}

function halloweenMonsterReference(definition: LogicFunctionDefinition) {
  return {
    objectTypeId: definition.inputs.find((input) => input.id === "monster")?.objectTypeId ?? "",
    objectId: "monster-under-test"
  };
}

function halloweenMonsterRecord(
  definition: LogicFunctionDefinition,
  properties: Record<string, unknown>
): PlatformObjectRecord {
  return {
    ...halloweenMonsterReference(definition),
    displayName: String(properties.Name ?? properties.monsterName ?? "Monster"),
    properties,
    links: {}
  };
}

function objectServiceWithRecords(
  records: PlatformObjectRecord[],
  onQueryAccess?: (access: PlatformObjectSetAccessRequest) => void
): PlatformObjectService {
  const query: PlatformObjectService["query"] = async (request, access = {}) => {
    onQueryAccess?.(access);
    const matchingRecords = records.filter((record) => record.objectTypeId === request.objectTypeId);
    return {
    ok: true as const,
    kind: "object_query" as const,
    generatedAt: new Date(0).toISOString(),
    total: matchingRecords.length,
    items: matchingRecords,
    page: { limit: Math.max(1, matchingRecords.length), nextCursor: null }
    };
  };
  return {
    query,
    rebuildIndex: async () => {
      throw new Error("online Logic execution must not rebuild the Object Index");
    },
    search: async () => query({ objectTypeId: "test-object-type" }),
    objectSet: async () => ({
      ok: true,
      kind: "object_set",
      generatedAt: new Date(0).toISOString(),
      objectSetId: "test-object-set",
      total: records.length,
      objectIds: records.map((record) => record.objectId),
      records
    }),
    get: async (objectTypeId, objectId) => records.find((record) =>
      record.objectTypeId === objectTypeId && record.objectId === objectId
    ) ?? null,
    traverse: async () => ({
      ok: true,
      kind: "object_link_traversal",
      generatedAt: new Date(0).toISOString(),
      source: null,
      linkTypeId: "",
      direction: "outgoing",
      total: 0,
      objectIds: [],
      missingObjectIds: [],
      records: []
    })
  };
}

function deterministicEmbeddingClient(): LogicEmbeddingClient {
  return {
    embed: async ({ input }) => ({
      embedding: input.toLowerCase().includes("wicker") || input.toLowerCase().includes("autumnal")
        ? [0.9, 0.1, 0.1]
        : [0.1, 0.9, 0.1],
      model: "test-embedding",
      modelId: "test-embedding",
      provider: "local"
    })
  };
}

function capturingVectorStore(): PlatformVectorStoreService & {
  upserts: PlatformVectorStoreUpsertRequest[];
  searches: PlatformVectorStoreSearchRequest[];
} {
  const upserts: PlatformVectorStoreUpsertRequest[] = [];
  const searches: PlatformVectorStoreSearchRequest[] = [];
  return {
    upserts,
    searches,
    status: async () => ({
      ok: true,
      kind: "vector_store_status",
      generatedAt: new Date(0).toISOString(),
      store: {
        kind: "milvus",
        mode: "standalone",
        address: "memory",
        configured: true,
        ready: true
      },
      defaultIndexes: []
    }),
    upsert: async (request) => {
      upserts.push(request);
      return {
        ok: true,
        kind: "vector_store_upsert",
        collectionName: request.collectionName ?? "memory",
        dimension: request.dimension ?? request.records[0]?.vector.length ?? 0,
        upserted: request.records.length
      };
    },
    search: async (request) => {
      searches.push(request);
      const records = upserts.at(-1)?.records ?? [];
      return {
        ok: true,
        kind: "vector_store_search",
        collectionName: request.collectionName ?? "memory",
        results: records.slice(0, request.limit ?? 10).map((record, index) => ({
          id: record.id,
          score: index === 0 ? 0.98 : 0.42,
          organizationId: record.organizationId,
          spaceId: record.spaceId,
          projectId: record.projectId,
          resourceId: record.resourceId,
          resourceType: record.resourceType,
          indexId: record.indexId,
          datasetId: record.datasetId,
          documentId: record.documentId,
          chunkId: record.chunkId,
          text: record.text,
          metadata: record.metadata
        }))
      };
    }
  };
}

function unavailableVectorStore(): PlatformVectorStoreService {
  return {
    status: async () => ({
      ok: true,
      kind: "vector_store_status",
      generatedAt: new Date(0).toISOString(),
      store: {
        kind: "milvus",
        mode: "standalone",
        address: "memory",
        configured: true,
        ready: false
      },
      defaultIndexes: []
    }),
    upsert: async () => {
      throw new Error("Milvus vector store is not ready: fetch failed");
    },
    search: async () => {
      throw new Error("Milvus vector store is not ready: fetch failed");
    }
  };
}

function readableProjectService(): PlatformProjectService {
  return {
    getResource: async (projectId: string, resourceId: string) => ({
      resource: {
        projectId,
        resourceId,
        resourceType: "runtime-logic",
        status: "active"
      }
    })
  } as unknown as PlatformProjectService;
}

function semanticSearchFormattedLogicFunction(): LogicFunctionDefinition {
  return {
    ...baseLogicFunction("logic.semantic-formatted"),
    inputs: [{
      id: "reportText",
      label: { default: "reportText" },
      type: "string",
      required: true
    }],
    outputs: [
      {
        id: "semanticSearch",
        label: { default: "Semantic search" },
        type: "object_set",
        required: true
      },
      {
        id: "formattedHandbookContext",
        label: { default: "Format semantic search results" },
        type: "string",
        required: true
      },
      {
        id: "answer",
        label: { default: "Answer" },
        type: "string",
        required: false
      }
    ],
    blocks: [
      {
        id: "semantic-search",
        kind: "execute_function",
        label: { default: "Semantic search" },
        toolName: "search.evidence",
        outputKey: "semanticSearch",
        inputRefs: ["reportText"],
        inputBindings: {
          query: "reportText",
          limit: "literal:8"
        }
      },
      {
        id: "format-semantic-search-results",
        kind: "create_variable",
        label: { default: "Format semantic search results" },
        inputRefs: ["semanticSearch"],
        outputKey: "formattedHandbookContext",
        textProjection: {
          sourceRef: "semanticSearch",
          definition: {
            id: "evidence-context",
            itemSourcePaths: ["resultPreview.matches"],
            itemTextPaths: ["snippet", "extractedText"],
            maxItems: 10
          }
        }
      },
      {
        id: "answer",
        kind: "use_llm",
        label: { default: "Answer" },
        outputKey: "answer",
        prompt: { default: "Use report text and semantic search context." },
        inputRefs: ["reportText", "formattedHandbookContext"]
      }
    ],
    toolBindings: [{
      toolName: "search.evidence",
      toolboxId: "core.search",
      permission: "read",
      reason: "Find relevant handbook pieces."
    }]
  };
}

function governedCitationLogicFunction(): LogicFunctionDefinition {
  return {
    ...baseLogicFunction("logic.governed-citation-search"),
    outputs: [{
      id: "results",
      label: { default: "Governed results" },
      type: "object_set",
      required: true
    }],
    blocks: [{
      id: "governed-search",
      kind: "create_variable",
      label: { default: "Governed semantic search" },
      inputRefs: ["query"],
      outputKey: "results",
      semanticSearch: {
        objectSetId: "ConfiguredKnowledgeObjectType",
        propertyId: "contentField",
        queryRef: "query",
        returnedObjectCount: 10,
        citations: {
          documentIdPropertyId: "documentField",
          chunkIdPropertyId: "chunkField",
          titlePropertyId: "titleField",
          versionPropertyId: "versionField",
          sourceUriPropertyId: "sourceField",
          citationLabelPropertyId: "citationField",
          effectiveDatePropertyId: "effectiveField",
          checksumPropertyId: "checksumField",
          statusPropertyId: "statusField",
          allowedStatusValues: ["approved"],
          sensitivityPropertyId: "sensitivityField",
          allowedSensitivityValues: ["internal", "public"],
          allowedSourceUriSchemes: ["https"]
        }
      }
    }],
    ontologyBinding: {
      objectTypeIds: ["ConfiguredKnowledgeObjectType"],
      readPolicy: "current_user"
    },
    projectBinding: {
      projectId: "configured-school-project",
      resourceId: "configured-school-logic",
      resourceType: "runtime-logic"
    }
  };
}

function governedKnowledgeRecord(
  id: string,
  overrides: Record<string, unknown> = {}
): PlatformObjectRecord {
  return {
    objectTypeId: "ConfiguredKnowledgeObjectType",
    objectId: `knowledge-${id}`,
    displayName: `Knowledge ${id}`,
    properties: {
      documentField: `document-${id}`,
      chunkField: `chunk-${id}`,
      titleField: "Admissions policy",
      contentField: "Admissions decisions follow the approved published policy.",
      versionField: "2026.1",
      sourceField: `https://school.example/policies/${id}`,
      citationField: "Admissions policy section 1",
      effectiveField: "2026-08-01",
      checksumField: `sha256-${id}`,
      statusField: "approved",
      sensitivityField: "internal",
      ...overrides
    },
    links: {}
  };
}

function identityResolutionLogicFunction(): LogicFunctionDefinition {
  return {
    ...baseLogicFunction("logic.identity-resolution"),
    inputs: [
      { id: "senderEmail", label: { default: "Sender email" }, type: "string", required: false },
      { id: "externalFamilyId", label: { default: "External family ID" }, type: "string", required: false }
    ],
    outputs: [{ id: "identity", label: { default: "Identity resolution" }, type: "object", required: true }],
    blocks: [{
      id: "resolve-identity",
      kind: "create_variable",
      label: { default: "Resolve identity" },
      outputKey: "identity",
      identityResolution: {
        objectTypeId: "ConfiguredFamilyProfile",
        signals: [
          {
            id: "email",
            label: "Sender email",
            sourceRef: "senderEmail",
            targetPropertyId: "configuredEmailProperty",
            normalizer: "email",
            weight: 0.4
          },
          {
            id: "external-family-id",
            label: "External family ID",
            sourceRef: "externalFamilyId",
            targetPropertyId: "configuredExternalIdProperty",
            normalizer: "exact",
            weight: 0.6
          }
        ],
        candidateMinimumScore: 0.3,
        matchedMinimumScore: 0.8,
        uniqueMatchMargin: 0.2,
        minimumMatchedSignals: 1,
        maxCandidates: 5,
        scanLimit: 100
      }
    }],
    ontologyBinding: { objectTypeIds: ["ConfiguredFamilyProfile"], readPolicy: "current_user" },
    projectBinding: {
      projectId: "configured-school-project",
      resourceId: "configured-identity-resolution",
      resourceType: "runtime-logic"
    }
  };
}

function familyIdentityRecord(id: string, email: string, externalId: string): PlatformObjectRecord {
  return {
    objectTypeId: "ConfiguredFamilyProfile",
    objectId: id,
    displayName: `Family ${id}`,
    properties: {
      configuredEmailProperty: email,
      configuredExternalIdProperty: externalId
    },
    links: {}
  };
}

function toolBackedLogicFunction(): LogicFunctionDefinition {
  return {
    id: "logic.tool-backed",
    title: { default: "Tool backed logic" },
    description: { default: "Runs a tool block." },
    version: "1.0.0",
    status: "beta",
    inputs: [{
      id: "query",
      label: { default: "Query" },
      type: "string",
      required: true
    }],
    outputs: [{
      id: "lookup",
      label: { default: "Lookup" },
      type: "object",
      required: false
    }],
    blocks: [{
      id: "lookup",
      kind: "execute_function",
      label: { default: "Lookup" },
      toolName: "test.lookup",
      outputKey: "lookup",
      inputRefs: ["query"]
    }],
    toolBindings: [{
      toolName: "test.lookup",
      toolboxId: "test",
      permission: "read",
      reason: "Lookup test data"
    }],
    actionBindings: [],
    ontologyBinding: {
      objectTypeIds: [],
      readPolicy: "current_user"
    },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "summary"
    },
    evalSuiteIds: [],
    tags: [],
    updatedAt: "2026-06-15T00:00:00.000Z"
  };
}

function llmBackedLogicFunction(): LogicFunctionDefinition {
  return {
    ...baseLogicFunction("logic.llm-backed"),
    outputs: [{
      id: "answer",
      label: { default: "Answer" },
      type: "string",
      required: false
    }],
    blocks: [{
      id: "answer",
      kind: "use_llm",
      label: { default: "Answer" },
      outputKey: "answer",
      prompt: { default: "Summarize the query." },
      inputRefs: ["query"]
    }]
  };
}

function embeddingBackedLogicFunction(): LogicFunctionDefinition {
  return {
    ...baseLogicFunction("logic.embedding-backed"),
    outputs: [{
      id: "embedding",
      label: { default: "Embedding" },
      type: "object",
      required: false
    }],
    blocks: [{
      id: "embedding",
      kind: "execute_function",
      label: { default: "Embed" },
      functionId: "runtime-default-embedding",
      outputKey: "embedding",
      inputRefs: ["query"]
    }]
  };
}

function baseLogicFunction(id: string): LogicFunctionDefinition {
  return {
    id,
    title: { default: id },
    description: { default: "Test logic function." },
    version: "1.0.0",
    status: "beta",
    inputs: [{
      id: "query",
      label: { default: "Query" },
      type: "string",
      required: true
    }],
    outputs: [],
    blocks: [],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: {
      objectTypeIds: [],
      readPolicy: "current_user"
    },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "summary"
    },
    evalSuiteIds: [],
    tags: [],
    updatedAt: "2026-06-15T00:00:00.000Z"
  };
}
