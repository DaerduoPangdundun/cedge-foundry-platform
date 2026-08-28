import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { AddressInfo } from "node:net";
import type {
  LogicBlockDefinition,
  LogicFunctionDefinition,
  LogicFunctionRunRequest
} from "#shared/logic";
import {
  buildLogicLlmMessages,
  createDefaultLogicLlmClient,
  logicLlmBlockProviderConfig,
  tokenUsageForBlock
} from "./platform_logic_llm_model.js";
import {
  readAipControlSettings as readAipControlSettingsImpl,
  writeAipControlSettings as writeAipControlSettingsImpl,
  writeAipModelCredential as writeAipModelCredentialImpl
} from "../../aip_control/aip_control.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createPlatformModelResourceRegistryService } from "../model-resources/platform_model_resource_registry.js";

const TEST_TENANT = {
  organizationId: "org-logic-llm-test",
  spaceId: "space-logic-llm-test"
};

const readAipControlSettings = (...args: Parameters<typeof readAipControlSettingsImpl>) =>
  readAipControlSettingsImpl(args[0], args[1], args[2], args[3], args[4] ?? TEST_TENANT);

const writeAipControlSettings = (...args: Parameters<typeof writeAipControlSettingsImpl>) =>
  writeAipControlSettingsImpl(
    args[0],
    args[1],
    args[2],
    args[3],
    args[4],
    { ...args[5], tenant: args[5]?.tenant ?? TEST_TENANT }
  );

const writeAipModelCredential = (...args: Parameters<typeof writeAipModelCredentialImpl>) =>
  writeAipModelCredentialImpl(
    args[0],
    args[1],
    args[2],
    { ...args[3], ...TEST_TENANT },
    args[4],
    args[5],
    args[6]
  );

describe("platform logic llm model", () => {
  it("builds governed LLM messages with structured output instructions", () => {
    const messages = buildLogicLlmMessages(
      llmBlock(),
      logicDefinition(),
      runRequest(),
      { supportRequestText: "the shower will not turn on" }
    );

    assert.equal(messages[0]?.role, "system");
    assert.match(messages[0]?.content ?? "", /Guardrails:\n- Do not expose PII/);
    assert.match(messages[0]?.content ?? "", /category: string/);
    assert.match(messages[0]?.content ?? "", /severity: string/);

    const payload = JSON.parse(messages[1]?.content ?? "{}") as Record<string, unknown>;
    assert.equal(payload.functionId, "logic.support");
    assert.deepEqual(payload.input, {
      requestText: "the shower will not turn on"
    });
    assert.deepEqual(payload.expectedOutput, {
      id: "llmAnswer",
      type: "object",
      description: "Structured answer",
      structFields: [
        { name: "category", type: "string", required: true, description: "Support category" },
        { name: "severity", type: "string", required: true, description: "Priority" }
      ]
    });
  });

  it("uses an auth-none Omni registration through the normal Logic LLM block", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "platform-logic-omni-"));
    const persistence = createMemoryPlatformPersistence();
    let authorization: string | undefined;
    let body: {
      messages?: Array<{ content?: unknown }>;
      temperature?: number;
      max_tokens?: number;
      thinking?: { type?: string };
    } | undefined;
    const server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      authorization = request.headers.authorization;
      request.on("data", (chunk: Buffer) => chunks.push(chunk));
      request.on("end", () => {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as typeof body;
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ choices: [{ message: { content: "image inspected" } }] }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const apiBase = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const updatedAt = new Date(0).toISOString();
      await writeAipControlSettings(appRoot, {
        actor: "admin",
        defaultChatModelId: "omni-test",
        providerConnections: [{
          id: "omni-test-provider",
          kind: "omni",
          provider: "openai_compatible",
          displayName: "Omni test",
          status: "enabled",
          authMode: "none",
          apiBase,
          updatedAt
        }],
        registeredModels: [{
          id: "omni-test",
          kind: "omni",
          displayName: "Omni test",
          provider: "openai_compatible",
          providerConnectionId: "omni-test-provider",
          model: "omni-test-model",
          status: "enabled",
          capabilities: ["chat", "vision"],
          updatedAt
        }]
      }, {}, persistence);
      const block: LogicBlockDefinition = {
        ...llmBlock(),
        model: "omni-test",
        llmConfiguration: { temperature: 0.25, maxTokens: 2048, thinkingMode: "disabled" },
        contentInputRefs: ["image"]
      };
      const image = { type: "image_url" as const, image_url: { url: "https://example.test/inspection.png" } };
      const result = await createDefaultLogicLlmClient({ appRoot, persistence }).complete({
        block,
        definition: logicDefinition(),
        request: { ...runRequest(), input: { requestText: "inspect", image } },
        executionContext: { requestText: "inspect", image }
      });

      assert.equal(result.content, "image inspected");
      assert.equal(authorization, undefined);
      const userContent = body?.messages?.[1]?.content;
      assert.ok(Array.isArray(userContent));
      assert.equal((userContent[1] as { type?: string }).type, "image_url");
      assert.equal(body?.temperature, 0.25);
      assert.equal(body?.max_tokens, 2048);
      assert.deepEqual(body?.thinking, { type: "disabled" });
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("sends dry-run requests to the configured AIP model", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "platform-logic-llm-"));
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
        response.end(JSON.stringify({
          choices: [{
            message: {
              content: JSON.stringify({
                category: "maintenance",
                severity: "low"
              })
            }
          }],
          usage: {
            prompt_tokens: 11,
            completion_tokens: 7,
            total_tokens: 18
          }
        }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;
    const apiBase = `http://127.0.0.1:${address.port}`;

    try {
      await writeAipControlSettings(appRoot, {
        actor: "admin",
        defaultChatModelId: "deepseek-v4-pro",
        defaultEmbeddingModelId: "embedding-test",
        registeredModels: [
          {
            id: "deepseek-v4-pro",
            kind: "chat",
            displayName: "DeepSeek V4 Pro",
            provider: "deepseek",
            model: "deepseek-v4-pro",
            status: "enabled",
            apiBase,
            capabilities: ["chat"],
            updatedAt: new Date(0).toISOString()
          },
          {
            id: "embedding-test",
            kind: "embedding",
            displayName: "Embedding Test",
            provider: "local",
            model: "embedding-test",
            status: "enabled",
            capabilities: ["embeddings"],
            updatedAt: new Date(0).toISOString()
          }
        ]
      }, {}, persistence);
      await writeAipModelCredential(appRoot, "deepseek-v4-pro", {
        apiKey: "sk-logic-test",
        scope: "user"
      }, {
        userId: "test",
        username: "test"
      }, {}, persistence);

      const result = await createDefaultLogicLlmClient({
        appRoot,
        persistence
      }).complete({
        block: llmBlock(),
        definition: logicDefinition(),
        request: runRequest(),
        executionContext: { supportRequestText: "the shower wont turn on" }
      });

      assert.deepEqual(JSON.parse(result.content), {
        category: "maintenance",
        severity: "low"
      });
      assert.equal(result.model, "deepseek-v4-pro");
      assert.equal(result.tokenUsage?.model, "deepseek-v4-pro");
      assert.equal(calls.length, 1);
      assert.equal(calls[0]?.url, "/chat/completions");
      assert.equal(calls[0]?.authorization, "Bearer sk-logic-test");
      assert.equal((calls[0]?.body as { model?: string } | undefined)?.model, "deepseek-v4-pro");
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("resolves inherited Logic LLM blocks from the model resource registry default", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "platform-logic-llm-"));
    const persistence = createMemoryPlatformPersistence();
    const calls: Array<{ body?: unknown; authorization?: string }> = [];
    const server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on("data", (chunk: Buffer) => chunks.push(chunk));
      request.on("end", () => {
        const bodyText = Buffer.concat(chunks).toString("utf8");
        calls.push({
          body: bodyText ? JSON.parse(bodyText) : undefined,
          authorization: request.headers.authorization
        });
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(JSON.stringify({
          choices: [{
            message: { content: "flash answer" }
          }]
        }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;
    const apiBase = `http://127.0.0.1:${address.port}`;

    try {
      await writeAipControlSettings(appRoot, {
        actor: "admin",
        allowExperimentalModels: false,
        defaultChatModelId: "deepseek-v4-pro",
        defaultEmbeddingModelId: "embedding-test",
        registeredModels: [
          {
            id: "deepseek-v4-pro",
            kind: "chat",
            displayName: "DeepSeek V4 Pro",
            provider: "deepseek",
            model: "deepseek-v4-pro",
            status: "enabled",
            apiBase: "https://api.deepseek.com",
            capabilities: ["chat"],
            updatedAt: new Date(0).toISOString()
          },
          {
            id: "deepseek-v4-flash",
            kind: "chat",
            displayName: "DeepSeek V4 Flash",
            provider: "deepseek",
            model: "deepseek-v4-flash",
            status: "enabled",
            experimental: true,
            apiBase,
            capabilities: ["chat"],
            updatedAt: new Date(0).toISOString()
          },
          {
            id: "embedding-test",
            kind: "embedding",
            displayName: "Embedding Test",
            provider: "local",
            model: "embedding-test",
            status: "enabled",
            capabilities: ["embeddings"],
            updatedAt: new Date(0).toISOString()
          }
        ]
      }, {}, persistence);
      await writeAipModelCredential(appRoot, "deepseek-v4-flash", {
        apiKey: "sk-flash-test",
        scope: "platform"
      }, {
        userId: "admin",
        username: "admin"
      }, {}, persistence);

      const modelResources = createPlatformModelResourceRegistryService({
        appRoot,
        persistence,
        seedSettings: () => readAipControlSettings(appRoot, {}, persistence)
      });
      const settingsWithCredential = await readAipControlSettings(appRoot, {}, persistence);
      await modelResources.replaceFromAipControlSettings({
        ...settingsWithCredential,
        defaultChatModelId: "deepseek-v4-flash"
      }, "admin", TEST_TENANT);

      const result = await createDefaultLogicLlmClient({
        appRoot,
        persistence,
        modelResources
      }).complete({
        block: llmBlock(null),
        definition: {
          ...logicDefinition(),
          blocks: [llmBlock(null)]
        },
        request: runRequest(),
        executionContext: { supportRequestText: "the shower wont turn on" }
      });

      assert.equal(result.content, "flash answer");
      assert.equal(result.model, "deepseek-v4-flash");
      assert.equal(result.tokenUsage?.model, "deepseek-v4-flash");
      assert.equal(calls[0]?.authorization, "Bearer sk-flash-test");
      assert.equal((calls[0]?.body as { model?: string } | undefined)?.model, "deepseek-v4-flash");
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("estimates token usage from prompt and execution context", () => {
    const usage = tokenUsageForBlock(llmBlock(), runRequest(), {
      supportRequestText: "short request"
    }, "test-model");

    assert.equal(usage.model, "test-model");
    assert.equal(usage.limit, 8000);
    assert.equal(usage.totalTokens, usage.inputTokens + usage.outputTokens);
  });

  it("applies versioned Use LLM block parameters without mutating the model registration", () => {
    const registered = {
      name: "registered-model",
      provider: "openai_compatible" as const,
      model: "model-one",
      apiBase: "http://127.0.0.1:9999/v1",
      apiKey: "",
      authMode: "none" as const,
      temperature: 0.7,
      maxTokens: 4096,
      timeoutMs: 60_000,
      maxRetries: 1,
      trustEnv: false,
      thinkingMode: "enabled" as const
    };
    const block = {
      ...llmBlock(),
      llmConfiguration: { temperature: 0.15, maxTokens: 12_000, thinkingMode: "disabled" as const }
    };
    const configured = logicLlmBlockProviderConfig(registered, block);

    assert.deepEqual({
      temperature: configured.temperature,
      maxTokens: configured.maxTokens,
      thinkingMode: configured.thinkingMode
    }, { temperature: 0.15, maxTokens: 12_000, thinkingMode: "disabled" });
    assert.deepEqual({
      temperature: registered.temperature,
      maxTokens: registered.maxTokens,
      thinkingMode: registered.thinkingMode
    }, { temperature: 0.7, maxTokens: 4096, thinkingMode: "enabled" });
    assert.equal(tokenUsageForBlock(block, runRequest()).limit, 12_000);
  });
});

function llmBlock(model: string | null = "deepseek-v4-pro"): LogicBlockDefinition {
  return {
    id: "use-llm",
    kind: "use_llm",
    label: "Use LLM",
    outputKey: "llmAnswer",
    prompt: "Categorize support request and severity",
    guardrails: ["Do not expose PII"],
    inputBindings: {
      requestText: "supportRequestText"
    },
    ...(model ? { model } : {})
  };
}

function runRequest(): LogicFunctionRunRequest {
  return {
    functionId: "logic.support",
    input: {
      supportRequestText: "the shower will not turn on"
    },
    mode: "read_only",
    actor: "test",
    ...TEST_TENANT,
    dryRun: true
  };
}

function logicDefinition(): LogicFunctionDefinition {
  return {
    id: "logic.support",
    title: "Support triage",
    description: "Triage guest support requests",
    version: "0.1.0",
    status: "draft",
    inputs: [
      { id: "supportRequestText", label: "Support Request", type: "string", required: true }
    ],
    outputs: [
      {
        id: "llmAnswer",
        label: "LLM Answer",
        type: "object",
        required: true,
        description: "Structured answer",
        structFields: [
          { id: "category", name: "category", type: "string", required: true, description: "Support category" },
          { id: "severity", name: "severity", type: "string", required: true, description: "Priority" }
        ]
      }
    ],
    blocks: [llmBlock()],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: { objectTypeIds: [], readPolicy: "current_user" },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "summary"
    },
    evalSuiteIds: [],
    tags: [],
    updatedAt: "2026-05-26T00:00:00.000Z"
  };
}
