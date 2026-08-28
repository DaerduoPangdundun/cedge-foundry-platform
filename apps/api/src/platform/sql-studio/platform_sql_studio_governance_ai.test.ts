import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type {
  DataConnectionMirroredDatasetRowRecord,
  DataConnectionSourceMirrorCheckpointRecord
} from "#shared/data-connection";
import type { SqlStudioHistoryItem, SqlStudioWorksheet } from "#shared/sql-studio";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type {
  PlatformObjectQueryRequest,
  PlatformObjectQueryResponse,
  PlatformObjectSetAccessRequest
} from "#shared/objects";
import type { PlatformPersistenceStatus } from "../../core/persistence/platform_persistence_primitives.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import {
  writeAipControlSettings as writeAipControlSettingsImpl,
  writeAipModelCredential as writeAipModelCredentialImpl
} from "../../aip_control/aip_control.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import type { DataConnectionMirrorDatasetPersistence } from "../../data_connection/storage/data_connection_mirror_dataset_persistence.js";
import type {
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../projects/platform_project_contract.js";
import { createSqlStudioService as createPlatformSqlStudioService } from "./platform_sql_studio.js";
import type { SqlStudioWorkspaceStateRecord } from "./platform_sql_studio_persistence.js";
import {
  SQL_AI_TEST_TENANT,
  createSqlStudioService,
  fakePersistence,
  inaccessibleProjectService,
  mirrorDatasetPersistence,
  mirrorDatasetResource,
  mirroredWindchillRow,
  projectServiceWithMirrorDatasetResources,
  serviceVisitsMirrorPersistence,
  serviceVisitsMirrorResource,
  serviceVisitsMirroredRows,
  sourceMirrorCheckpointPersistence,
  windchillCheckpoint,
  writeAipControlSettings,
  writeAipModelCredential
} from "./platform_sql_studio_test_support.js";

describe("SQL Studio governance and AI", () => {
  it("rejects write queries in Object mode", async () => {
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence: fakePersistence()
    });

    await assert.rejects(
      () => service.execute({
        sourceMode: "objectTypes",
        sql: "CREATE OR REPLACE TABLE `/Test/project-one/analytics_tables/Object Leak` AS SELECT * FROM contracts"
      }, { projectId: "project-one" }),
      /Object mode only supports read-only ontology object queries/
    );
  });

  it("rejects ontology object queries in Data mode", async () => {
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence: fakePersistence()
    });

    await assert.rejects(
      () => service.execute({
        sourceMode: "datasources",
        sql: "SELECT name FROM OBJECT_TYPE(`ri.ontology.main.object-type.franchisee`) LIMIT 100"
      }, { projectId: "project-one" }),
      /Data mode does not run ontology object queries/
    );
  });

  it("does not fall back to the default project when scoped project access is unavailable", async () => {
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence: fakePersistence(),
      projects: inaccessibleProjectService()
    });

    await assert.rejects(
      () => service.workspace({ projectId: "project-one", actor: "outsider" }),
      /sql studio project access is forbidden/
    );
  });

  it("propagates project service failures instead of reporting a false access denial", async () => {
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence: fakePersistence(),
      projects: {
        ...inaccessibleProjectService(),
        getProject: async () => {
          throw new Error("project persistence unavailable");
        }
      }
    });

    await assert.rejects(
      () => service.workspace({ projectId: "project-one", actor: "operator" }),
      /project persistence unavailable/
    );
  });

  it("requires explicit project scope for workspace state", async () => {
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence: fakePersistence()
    });

    await assert.rejects(
      () => service.workspace(),
      /sql studio access requires projectId/
    );
  });

  it("does not synthesize a project when the project service is missing", async () => {
    const service = createPlatformSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence: fakePersistence()
    });

    await assert.rejects(
      () => service.workspace({ projectId: "project-one" }),
      /sql studio project service is required/
    );
  });

  it("uses the current AIP Control model metadata and rejects missing credentials", async () => {
    const persistence = createMemoryPlatformPersistence();
    await writeAipControlSettings("", {
      actor: "admin",
      defaultChatModelId: "watsonx-sql",
      defaultEmbeddingModelId: "embedding-test",
      registeredModels: [
        {
          id: "watsonx-sql",
          kind: "chat",
          displayName: "IBM watsonx SQL Assistant",
          provider: "openai_compatible",
          model: "ibm/granite-3-8b-instruct",
          status: "enabled",
          apiBase: "https://watsonx.example.test/v1",
          capabilities: ["chat"],
          updatedAt: new Date(0).toISOString()
        },
        {
          id: "deepseek-legacy",
          kind: "chat",
          displayName: "Legacy DeepSeek",
          provider: "deepseek",
          model: "deepseek-v4-pro",
          status: "enabled",
          apiBase: "https://api.deepseek.example.test",
          capabilities: ["chat"],
          updatedAt: new Date(0).toISOString()
        },
        {
          id: "embedding-test",
          kind: "embedding",
          displayName: "Embedding Test",
          provider: "openai",
          model: "text-embedding-3-small",
          status: "enabled",
          apiBase: "https://api.openai.example.test/v1",
          capabilities: ["embeddings"],
          updatedAt: new Date(0).toISOString()
        }
      ]
    }, { namespace: "sql-studio-test" }, persistence);
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence
    });

    const workspace = await service.workspace({
      projectId: "project-one",
      ...SQL_AI_TEST_TENANT
    });
    assert.deepEqual(workspace.ai?.model, {
      id: "watsonx-sql",
      label: "IBM watsonx SQL Assistant",
      provider: "openai_compatible",
      model: "ibm/granite-3-8b-instruct",
      source: "unavailable",
      error: "The selected SQL assistant model has no configured credential."
    });

    await assert.rejects(
      () => service.aiSuggestion({
        question: "Explain current SQL",
        locale: "en-US",
        sourceMode: "datasources",
        sql: "select * from service_visits"
      }, {
        projectId: "project-one",
        ...SQL_AI_TEST_TENANT
      }),
      (error: unknown) => {
        const aiError = error as { status?: unknown; details?: Record<string, unknown> };
        assert.equal(aiError.status, 503);
        assert.equal(aiError.details?.code, SQL_STUDIO_QUERY_ERROR_CODES.aiUnavailable);
        assert.equal(aiError.details?.modelId, "watsonx-sql");
        return true;
      }
    );
  });

  it("rejects unavailable SQL AI infrastructure instead of returning deterministic SQL", async () => {
    const service = createSqlStudioService({
      storage: { namespace: "sql-studio-test" },
      persistence: fakePersistence()
    });

    await assert.rejects(
      () => service.aiSuggestion({
        question: "Generate SQL",
        locale: "en-US",
        sourceMode: "datasources",
        sql: "select * from service_visits"
      }, { projectId: "project-one" }),
      (error: unknown) => {
        const aiError = error as { status?: unknown; details?: Record<string, unknown> };
        assert.equal(aiError.status, 503);
        assert.equal(aiError.details?.code, SQL_STUDIO_QUERY_ERROR_CODES.aiUnavailable);
        assert.equal(aiError.details?.modelId, null);
        return true;
      }
    );
  });

  it("grounds the model with project-authoritative schemas instead of client-supplied tables", async () => {
    const persistence = createMemoryPlatformPersistence();
    const namespace = "sql-studio-ai-authoritative-schema-test";
    let capturedRequestBody = "";
    const server = createServer((request, response) => {
      request.setEncoding("utf8");
      request.on("data", (chunk: string) => {
        capturedRequestBody += chunk;
      });
      request.on("end", () => {
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(JSON.stringify({
          choices: [{
            message: {
              content: JSON.stringify({
                title: "Authoritative query",
                summary: "Uses the governed project table.",
                prompt: ["Run the query"],
                sql: "SELECT readiness FROM authoritative_target"
              })
            }
          }]
        }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;
    const apiBase = `http://127.0.0.1:${address.port}`;

    try {
      await writeAipControlSettings("", {
        actor: "admin",
        defaultChatModelId: "authoritative-sql-model",
        defaultEmbeddingModelId: "embedding-test",
        registeredModels: [{
          id: "authoritative-sql-model",
          kind: "chat",
          displayName: "Authoritative SQL Model",
          provider: "openai_compatible",
          model: "authoritative-sql-model",
          status: "enabled",
          apiBase,
          capabilities: ["chat"],
          updatedAt: new Date(0).toISOString()
        }]
      }, { namespace }, persistence);
      await writeAipModelCredential("", "authoritative-sql-model", {
        apiKey: "sk-sql-studio-test",
        scope: "user"
      }, {
        userId: "admin",
        username: "admin"
      }, { namespace }, persistence);
      const service = createSqlStudioService({
        storage: { namespace },
        persistence
      });
      const filters = {
        projectId: "project-one",
        actor: "admin",
        ...SQL_AI_TEST_TENANT
      };
      await service.execute({
        sql: "CREATE TABLE authoritative_target (port_call_id STRING, readiness STRING)"
      }, filters);

      await service.aiSuggestion({
        question: "Query readiness",
        sourceMode: "datasources",
        sql: "SELECT readiness FROM authoritative_target",
        tables: [{
          id: "forged",
          name: "forged",
          path: "/Other Project/forged",
          columns: [{ id: "secret", label: "secret", type: "string" }]
        }]
      }, filters);

      assert.match(capturedRequestBody, /authoritative_target/u);
      assert.match(capturedRequestBody, /readiness:string/u);
      assert.doesNotMatch(capturedRequestBody, /Other Project|secret/u);
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });

  it("rejects SQL AI responses wrapped in explanatory text instead of extracting embedded JSON", async () => {
    const persistence = createMemoryPlatformPersistence();
    const namespace = "sql-studio-ai-strict-json-test";
    const server = createServer((_request, response) => {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({
        choices: [{
          message: {
            content: `Here is the result: ${JSON.stringify({
              title: "Current visits",
              summary: "Reads current visits.",
              prompt: ["Run the query"],
              sql: "select * from service_visits"
            })}`
          }
        }]
      }));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;
    const apiBase = `http://127.0.0.1:${address.port}`;

    try {
      await writeAipControlSettings("", {
        actor: "admin",
        defaultChatModelId: "strict-sql-model",
        defaultEmbeddingModelId: "embedding-test",
        registeredModels: [{
          id: "strict-sql-model",
          kind: "chat",
          displayName: "Strict SQL Model",
          provider: "openai_compatible",
          model: "strict-sql-model",
          status: "enabled",
          apiBase,
          capabilities: ["chat"],
          updatedAt: new Date(0).toISOString()
        }]
      }, { namespace }, persistence);
      await writeAipModelCredential("", "strict-sql-model", {
        apiKey: "sk-sql-studio-test",
        scope: "user"
      }, {
        userId: "admin",
        username: "admin"
      }, { namespace }, persistence);
      const service = createSqlStudioService({
        storage: { namespace },
        persistence
      });

      await assert.rejects(
        () => service.aiSuggestion({
          question: "Generate SQL",
          locale: "en-US",
          sourceMode: "datasources",
          sql: "select * from service_visits"
        }, {
          projectId: "project-one",
          actor: "admin",
          ...SQL_AI_TEST_TENANT
        }),
        (error: unknown) => {
          const aiError = error as { status?: unknown; details?: Record<string, unknown> };
          assert.equal(aiError.status, 502);
          assert.equal(aiError.details?.code, SQL_STUDIO_QUERY_ERROR_CODES.aiInvalidResponse);
          return true;
        }
      );
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });
});
