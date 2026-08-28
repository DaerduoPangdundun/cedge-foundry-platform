import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type { LogicFunctionDefinition } from "#shared/logic";
import { writeAipControlSettings } from "../../aip_control/aip_control.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createStaticLogicService } from "./platform_logic.js";

describe("platform logic loop preview", () => {
  it("exposes element and index for each loop iteration", async () => {
    const logic = createStaticLogicService({
      version: "test",
      functions: [],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence()
    });

    const result = await logic.previewFunction({
      function: loopDefinition(),
      input: {
        supportRequests: [
          { id: "req-1", text: "broken shower" },
          { id: "req-2", text: "late checkout" }
        ]
      },
      mode: "read_only",
      actor: "test",
      dryRun: true
    });

    const loopBlock = result.run.blocks[0];
    assert.equal(loopBlock?.status, "completed");
    assert.deepEqual(loopBlock?.outputPreview, {
      collectionRef: "supportRequests",
      elementVariable: "element",
      indexVariable: "index",
      inputKind: "list",
      arrayToListApplied: false,
      itemCount: 2,
      items: [
        { id: "req-1", text: "broken shower" },
        { id: "req-2", text: "late checkout" }
      ],
      iterations: [
        {
          element: { id: "req-1", text: "broken shower" },
          index: 0,
          transformedValue: { id: "req-1", text: "broken shower", loopIndex: 0, transformed: true }
        },
        {
          element: { id: "req-2", text: "late checkout" },
          index: 1,
          transformedValue: { id: "req-2", text: "late checkout", loopIndex: 1, transformed: true }
        }
      ]
    });
  });

  it("executes loop child blocks once for each element with scoped element and index variables", async () => {
    const logic = createStaticLogicService({
      version: "test",
      functions: [],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence()
    });

    const result = await logic.previewFunction({
      function: loopWithActionDefinition(),
      input: {
        supportRequests: [
          { id: "req-1", text: "broken shower" },
          { id: "req-2", text: "late checkout" }
        ]
      },
      mode: "proposal",
      actor: "test",
      dryRun: true
    });

    assert.equal(result.run.audit.actionProposals, 2, JSON.stringify(result.run.problems));
    assert.equal(result.run.blocks.length, 1);
    const loopBlock = result.run.blocks[0];
    const outputPreview = loopBlock?.outputPreview as {
      childBlockCount?: number;
      iterations?: Array<{ childBlocks?: Array<{ inputPreview?: unknown; outputPreview?: unknown }> }>;
      transformedValues?: unknown[];
    };
    assert.equal(outputPreview.childBlockCount, 2);
    assert.deepEqual(outputPreview.iterations?.map((iteration) => iteration.childBlocks?.[0]?.inputPreview), [
      { requestText: "broken shower", severityRank: 0 },
      { requestText: "late checkout", severityRank: 1 }
    ]);
    assert.deepEqual(outputPreview.transformedValues, [
      {
        proposed: true,
        actionTypeId: "ontology:SupportRequest:create",
        reviewPolicy: "proposal_required",
        input: { requestText: "broken shower", severityRank: 0 },
        rationale: "Create Support Request"
      },
      {
        proposed: true,
        actionTypeId: "ontology:SupportRequest:create",
        reviewPolicy: "proposal_required",
        input: { requestText: "late checkout", severityRank: 1 },
        rationale: "Create Support Request"
      }
    ]);
  });

  it("uses an Array-to-List block as the loop collection source", async () => {
    const logic = createStaticLogicService({
      version: "test",
      functions: [],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence()
    });

    const result = await logic.previewFunction({
      function: arrayToListLoopDefinition(),
      input: {
        supportRequests: [
          { id: "req-1", text: "broken shower" },
          { id: "req-2", text: "late checkout" }
        ]
      },
      mode: "proposal",
      actor: "test",
      dryRun: true
    });

    assert.equal(result.run.audit.actionProposals, 2, JSON.stringify(result.run.problems));
    assert.equal(result.run.blocks.length, 2);
    const arrayToListBlock = result.run.blocks[0];
    assert.deepEqual(arrayToListBlock?.outputPreview, [
      { id: "req-1", text: "broken shower" },
      { id: "req-2", text: "late checkout" }
    ]);
    const loopBlock = result.run.blocks[1];
    const outputPreview = loopBlock?.outputPreview as {
      iterations?: Array<{ childBlocks?: Array<{ inputPreview?: unknown }> }>;
    };
    assert.deepEqual(outputPreview.iterations?.map((iteration) => iteration.childBlocks?.[0]?.inputPreview), [
      { requestText: "broken shower", severityRank: 0 },
      { requestText: "late checkout", severityRank: 1 }
    ]);
  });

  it("creates an array from selected input refs", async () => {
    const logic = createStaticLogicService({
      version: "test",
      functions: [],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence()
    });

    const result = await logic.previewFunction({
      function: createArrayDefinition(),
      input: {
        memoryText: "Guest wants late checkout",
        memoryTitle: "Late checkout request"
      },
      mode: "read_only",
      actor: "test",
      dryRun: true
    });

    const createArrayBlock = result.run.blocks[0];
    assert.equal(createArrayBlock?.status, "completed");
    assert.deepEqual(createArrayBlock?.outputPreview, [
      "Guest wants late checkout",
      "Late checkout request"
    ]);
    assert.deepEqual(result.run.outputs, {
      memoryArray: [
        "Guest wants late checkout",
        "Late checkout request"
      ]
    });
  });

  it("runs the runtime embedding function over a created array", async () => {
    const persistence = createMemoryPlatformPersistence();
    const calls: Array<{ url?: string; body?: unknown; authorization?: string }> = [];
    const server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on("data", (chunk: Buffer) => chunks.push(chunk));
      request.on("end", () => {
        const bodyText = Buffer.concat(chunks).toString("utf8");
        calls.push({
          url: request.url,
          body: bodyText ? JSON.parse(bodyText) : undefined,
          authorization: request.headers.authorization
        });
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ data: [{ embedding: [0.1, 0.2, 0.3] }] }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;
    const apiBase = `http://127.0.0.1:${address.port}`;
    await writeAipControlSettings(process.cwd(), {
      actor: "admin",
      defaultChatModelId: "deepseek-test",
      defaultEmbeddingModelId: "local-embedding-test",
      registeredModels: [
        {
          id: "deepseek-test",
          kind: "chat",
          displayName: "DeepSeek Test",
          provider: "deepseek",
          model: "deepseek-test",
          status: "enabled",
          capabilities: ["chat"],
          updatedAt: new Date(0).toISOString()
        },
        {
          id: "local-embedding-test",
          kind: "embedding",
          displayName: "Local Embedding Test",
          provider: "local",
          model: "google/siglip2-base-patch16-224",
          status: "enabled",
          apiBase,
          apiPath: "/custom/embed",
          requestFormat: "input_only",
          capabilities: ["embeddings"],
          updatedAt: new Date(0).toISOString()
        }
      ]
    }, {}, persistence, undefined, {
      tenant: {
        organizationId: "org-logic-loop-test",
        spaceId: "space-logic-loop-test"
      }
    });
    const logic = createStaticLogicService({
      version: "test",
      functions: [],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence
    });

    try {
      const result = await logic.previewFunction({
        function: embeddingDefinition(),
        input: {
          memoryText: "I don't like oranges",
          memoryTitle: "citrus preference"
        },
        mode: "read_only",
        actor: "test",
        organizationId: "org-logic-loop-test",
        spaceId: "space-logic-loop-test",
        dryRun: true
      });

      assert.equal(
        result.run.blocks[1]?.status,
        "completed",
        JSON.stringify(result.run.blocks[1])
      );
      const outputPreview = result.run.blocks[1]?.outputPreview as {
        dimensions?: number;
        embeddings?: unknown;
        inputPreview?: string;
        model?: string;
        modelId?: string;
        provider?: string;
        usage?: { inputTokens?: number };
      };
      assert.equal(outputPreview.model, "google/siglip2-base-patch16-224");
      assert.equal(outputPreview.modelId, "local-embedding-test");
      assert.equal(outputPreview.provider, "local");
      assert.equal(outputPreview.dimensions, 3);
      assert.equal(outputPreview.inputPreview, "I don't like oranges\ncitrus preference");
      assert.deepEqual(outputPreview.embeddings, [[0.1, 0.2, 0.3]]);
      assert.equal(outputPreview.usage?.inputTokens, 6);
      assert.equal(calls.length, 1);
      assert.equal(calls[0]?.url, "/custom/embed");
      assert.deepEqual(calls[0]?.body, { input: "I don't like oranges\ncitrus preference" });
      assert.equal(calls[0]?.authorization, undefined);
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });
});

function loopDefinition(): LogicFunctionDefinition {
  return {
    id: "logic.draft.loop_preview",
    title: "Loop over support requests",
    description: "Preview each input support request.",
    version: "0.1.0",
    status: "draft",
    inputs: [
      { id: "supportRequests", label: "supportRequests", type: "list", elementType: "object", required: true }
    ],
    outputs: [
      { id: "loopResult", label: "Loop result", type: "object", required: true }
    ],
    blocks: [
      {
        id: "loop",
        kind: "loop",
        label: "Loop",
        condition: "supportRequests",
        outputKey: "loopResult"
      }
    ],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: { objectTypeIds: ["SupportRequest"], readPolicy: "current_user" },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "block"
    },
    evalSuiteIds: [],
    tags: [],
    updatedAt: "2026-06-14T00:00:00.000Z"
  };
}

function loopWithActionDefinition(): LogicFunctionDefinition {
  return {
    ...loopDefinition(),
    id: "logic.draft.loop_action_preview",
    outputs: [
      { id: "loopResult", label: "Loop result", type: "object", required: true }
    ],
    blocks: [
      {
        id: "loop",
        kind: "loop",
        label: "Loop",
        condition: "supportRequests",
        outputKey: "loopResult"
      },
      {
        id: "create-support-request",
        kind: "apply_action",
        label: "Create Support Request",
        actionTypeId: "ontology:SupportRequest:create",
        parentBlockId: "loop",
        parentPath: "then",
        inputBindings: {
          requestText: "element.text",
          severityRank: "index"
        },
        outputKey: "proposal"
      }
    ],
    actionBindings: [
      {
        actionTypeId: "ontology:SupportRequest:create",
        mode: "proposal_only",
        reviewPolicy: "proposal_required"
      }
    ],
    execution: {
      defaultMode: "proposal",
      allowedModes: ["read_only", "proposal"],
      reviewPolicy: "proposal_required",
      auditLevel: "block"
    }
  };
}

function arrayToListLoopDefinition(): LogicFunctionDefinition {
  return {
    ...loopWithActionDefinition(),
    id: "logic.draft.array_to_list_loop_action_preview",
    inputs: [
      { id: "supportRequests", label: "supportRequests", type: "array", elementType: "object", required: true }
    ],
    blocks: [
      {
        id: "array-to-list",
        kind: "array_to_list",
        label: "Array to List",
        condition: "supportRequests",
        inputRefs: ["supportRequests"],
        outputKey: "supportRequestList"
      },
      {
        id: "loop",
        kind: "loop",
        label: "Loop",
        condition: "supportRequestList",
        loop: {
          collectionRef: "supportRequestList",
          elementVariable: "element",
          indexVariable: "index",
          inputKind: "list"
        },
        outputKey: "loopResult"
      },
      {
        id: "create-support-request",
        kind: "apply_action",
        label: "Create Support Request",
        actionTypeId: "ontology:SupportRequest:create",
        parentBlockId: "loop",
        parentPath: "then",
        inputBindings: {
          requestText: "element.text",
          severityRank: "index"
        },
        outputKey: "proposal"
      }
    ],
    outputs: [
      { id: "supportRequestList", label: "Support request list", type: "list", elementType: "object", required: true },
      { id: "loopResult", label: "Loop result", type: "object", required: true }
    ]
  };
}

function createArrayDefinition(): LogicFunctionDefinition {
  return {
    ...loopWithActionDefinition(),
    id: "logic.draft.create_array_preview",
    blocks: [
      {
        id: "create-array",
        kind: "create_array",
        label: "Create Array",
        inputRefs: ["memoryText", "memoryTitle"],
        outputKey: "memoryArray"
      }
    ],
    inputs: [
      { id: "memoryText", label: "Memory text", type: "string", required: true },
      { id: "memoryTitle", label: "Memory title", type: "string", required: true }
    ],
    outputs: [
      { id: "memoryArray", label: "Memory array", type: "array", elementType: "string", required: true }
    ],
    actionBindings: []
  };
}

function embeddingDefinition(): LogicFunctionDefinition {
  return {
    ...createArrayDefinition(),
    id: "logic.draft.embedding_preview",
    blocks: [
      ...createArrayDefinition().blocks,
      {
        id: "runtime-default-embedding",
        kind: "execute_function",
        label: "Embedding",
        functionId: "runtime-default-embedding",
        inputRefs: ["memoryArray"],
        outputKey: "embedding"
      }
    ],
    outputs: [
      { id: "memoryArray", label: "Memory array", type: "array", elementType: "string", required: true },
      { id: "embedding", label: "Embedding", type: "object", required: true }
    ]
  };
}
