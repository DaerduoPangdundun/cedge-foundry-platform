import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformAgentSessionRecord } from "#shared/agents";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import type { PlatformMemoryService, PlatformToolService } from "../../core/runtime/platform_runtime_services.js";
import {
  createPlatformAgentStudioService,
  PLATFORM_AGENT_SESSION_STATUS_CONCURRENCY
} from "./platform_agents.js";
import { createPlatformAgentSessionToolService } from "./platform_agent_session_tools.js";

const PROJECT_ID = "project-one";
const RESOURCE_ID = "resource-one";
const RESOURCE_TYPE = "runtime-agent";

describe("platform agent session runs", () => {
  it("injects session long-turn data into published run", async () => {
    let observedDatasetId: string | undefined;
    let observedScope: Parameters<PlatformMemoryService["searchLongTurn"]>[3] | undefined;
    let observedSearchOptions: Parameters<PlatformMemoryService["searchLongTurn"]>[4] | undefined;
    const memory = {
      searchLongTurn: async (
        query: string,
        datasetId: string | undefined,
        _limit: number | undefined,
        scope: Parameters<PlatformMemoryService["searchLongTurn"]>[3],
        options: Parameters<PlatformMemoryService["searchLongTurn"]>[4]
      ) => {
        observedDatasetId = datasetId;
        observedScope = scope;
        observedSearchOptions = options;
        return {
          ok: true,
          query,
          datasetId,
          organizationId: scope.organizationId,
          spaceId: scope.spaceId,
          projectId: scope.projectId,
          resourceId: scope.resourceId,
          resourceType: scope.resourceType,
          indexId: scope.indexId,
          retrieval: "keyword",
          results: [{
            chunkId: `${datasetId}:chunk-1`,
            datasetId: datasetId ?? "missing",
            organizationId: scope.organizationId,
            spaceId: scope.spaceId,
            projectId: scope.projectId,
            resourceId: scope.resourceId,
            resourceType: scope.resourceType,
            indexId: scope.indexId,
            documentId: "session-doc",
            documentTitle: "Session upload",
            chunkIndex: 0,
            title: "Session upload #1",
            text: "Session upload says the invoice must be checked against the customs declaration.",
            tags: ["session"],
            embedding: { status: "not_requested" },
            memoryId: "memory-one",
            updatedAt: "2026-07-06T12:00:00.000Z",
            score: 0.9
          }]
        };
      }
    } as Partial<PlatformMemoryService> as PlatformMemoryService;
    const service = createPlatformAgentStudioService({}, undefined, {
      runtimeId: "session-run-test",
      defaultModel: "test-model",
      memory,
      chatFactory: () => ({
        async completeWithTools(messages) {
          assert.match(messages.map((message) => message.content).join("\n"), /Session upload says/);
          return {
            content: "Use the session upload as evidence.",
            toolCalls: []
          };
        }
      })
    });
    const scope = {
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE as typeof RESOURCE_TYPE,
      projectBinding: {
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: RESOURCE_TYPE as typeof RESOURCE_TYPE
      }
    };
    const created = await service.create({
      name: "Session Agent",
      actor: "author",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });
    await service.publish(created.draft.agentId, {
      actor: "author",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });
    const session = await service.createSession!(created.draft.agentId, {
      actor: "runner",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });

    const run = await service.runSession!(created.draft.agentId, session.session.sessionId, {
      input: "Compare this invoice.",
      actor: "runner",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });

    assert.equal(run.status, "completed");
    if (!("sessionLogEvents" in run)) {
      assert.fail("A published Agent session run must return durable session log events");
    }
    assert.equal(
      run.sessionLogEvents
        ?.find((event) => event.content.event_name === "session_metadata")
        ?.content.payload.runtime_profile_id,
      "assist"
    );
    assert.equal(observedDatasetId, session.session.datasetId);
    assert.equal(observedScope?.projectId, PROJECT_ID);
    assert.equal(observedScope?.resourceId, session.session.knowledgeResourceId);
    assert.equal(observedScope?.resourceType, "runtime-agent-session");
    assert.equal(observedScope?.indexId, "platform_long_turn_memory");
    assert.equal(observedSearchOptions?.collectionName, "agent_ephemeral_kb");
    assert.equal(observedSearchOptions?.vectorNamespace, "agent_ephemeral_kb");
  });

  it("passes the session file manifest into Agent Lite model context", async () => {
    let modelContext = "";
    const memory = {
      startLongTurnIngestJob: async (request) => ({
        ok: true,
        job: {
          jobId: "job-manifest",
          datasetId: request.datasetId ?? "missing",
          status: "completed",
          createdAt: "2026-07-06T12:00:00.000Z",
          updatedAt: "2026-07-06T12:00:01.000Z",
          organizationId: request.organizationId ?? "org-one",
          spaceId: request.spaceId ?? "space-one",
          projectId: request.projectId ?? PROJECT_ID,
          resourceId: request.resourceId,
          resourceType: request.resourceType,
          indexId: request.indexId,
          requestedDocuments: request.documents.length,
          completedDocuments: request.documents.length,
          chunks: request.documents.length,
          embedded: request.documents.length,
          failedEmbeddings: 0
        }
      }),
      getLongTurnIngestJob: async (
        jobId: string,
        scope: Parameters<PlatformMemoryService["getLongTurnIngestJob"]>[1]
      ) => ({
        ok: true,
        job: {
          jobId,
          datasetId: "agent-session:session-manifest",
          status: "completed",
          createdAt: "2026-07-06T12:00:00.000Z",
          updatedAt: "2026-07-06T12:00:01.000Z",
          organizationId: scope.organizationId,
          spaceId: scope.spaceId,
          projectId: scope.projectId,
          resourceId: scope.resourceId,
          resourceType: scope.resourceType,
          indexId: scope.indexId,
          requestedDocuments: 2,
          completedDocuments: 2,
          chunks: 2,
          embedded: 2,
          failedEmbeddings: 0
        }
      }),
      searchLongTurn: async (
        query: string,
        datasetId: string | undefined,
        _limit: number | undefined,
        scope: Parameters<PlatformMemoryService["searchLongTurn"]>[3]
      ) => ({
        ok: true,
        query,
        datasetId,
        organizationId: scope.organizationId,
        spaceId: scope.spaceId,
        projectId: scope.projectId,
        resourceId: scope.resourceId,
        resourceType: scope.resourceType,
        indexId: scope.indexId,
        retrieval: "keyword",
        results: []
      })
    } as Partial<PlatformMemoryService> as PlatformMemoryService;
    const service = createPlatformAgentStudioService({}, undefined, {
      runtimeId: "session-file-manifest-test",
      defaultModel: "test-model",
      memory,
      chatFactory: () => ({
        async completeWithTools(messages) {
          modelContext = messages.map((message) => message.content).join("\n");
          return {
            content: "The manifest lists the current session files.",
            toolCalls: []
          };
        }
      })
    });
    const scope = {
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE as typeof RESOURCE_TYPE,
      projectBinding: {
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: RESOURCE_TYPE as typeof RESOURCE_TYPE
      }
    };
    const created = await service.create({
      name: "Session Manifest Agent",
      actor: "author",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });
    await service.publish(created.draft.agentId, {
      actor: "author",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });
    const session = await service.createSession!(created.draft.agentId, {
      actor: "runner",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });
    await service.uploadSessionFiles!(created.draft.agentId, session.session.sessionId, {
      actor: "runner",
      organizationId: "org-one",
      spaceId: "space-one",
      files: [{
        fileName: "invoice.xlsx",
        mimeType: "text/plain",
        text: "Invoice evidence table"
      }, {
        fileName: "declaration.pdf",
        mimeType: "text/plain",
        text: "Declaration evidence text"
      }],
      ...scope
    });

    const run = await service.runSession!(created.draft.agentId, session.session.sessionId, {
      input: "Which session files are available?",
      actor: "runner",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });

    assert.equal(run.status, "completed");
    assert.match(modelContext, /Agent Lite temporary session context/);
    assert.match(modelContext, /Session file manifest/);
    assert.match(modelContext, /fileName=\\"invoice\.xlsx\\"/);
    assert.match(modelContext, /fileName=\\"declaration\.pdf\\"/);
    assert.match(modelContext, /knowledgeStatus=indexed/);
    assert.match(modelContext, /uploadStatus=queued/);
    assert.match(modelContext, /use only Lite session tools/);
    assert.match(modelContext, /For file order, count, status, or size questions, call agent\.list_session_files/);
    assert.match(modelContext, /bottom file is the highest numbered file/);
    assert.match(modelContext, /For plain text uploads such as TXT or Markdown, call agent\.read_session_file/);
    assert.match(modelContext, /For spreadsheet rows, call agent\.inspect_session_excel/);
    assert.match(modelContext, /For PDF value checks, call agent\.inspect_session_pdf with queries/);
    assert.match(modelContext, /Do not perform raw text rereads after a spreadsheet\/PDF inspect result is present/);
    assert.doesNotMatch(modelContext, /no files are currently uploaded/);
  });

  it("bounds ingest job status reads across accumulated session files", async () => {
    let nextJob = 0;
    let statusCalls = 0;
    let activeStatuses = 0;
    let peakStatuses = 0;
    const memory = {
      startLongTurnIngestJob: async (request) => {
        const jobId = `job-status-${nextJob++}`;
        return {
          ok: true as const,
          job: {
            jobId,
            datasetId: request.datasetId ?? "missing",
            status: "queued" as const,
            createdAt: "2026-08-13T00:00:00.000Z",
            updatedAt: "2026-08-13T00:00:00.000Z",
            organizationId: request.organizationId ?? "org-one",
            spaceId: request.spaceId ?? "space-one",
            projectId: request.projectId ?? PROJECT_ID,
            resourceId: request.resourceId,
            resourceType: request.resourceType,
            indexId: request.indexId,
            requestedDocuments: request.documents.length,
            completedDocuments: 0,
            chunks: 0,
            embedded: 0,
            failedEmbeddings: 0
          }
        };
      },
      getLongTurnIngestJob: async (
        jobId: string,
        scope: Parameters<PlatformMemoryService["getLongTurnIngestJob"]>[1]
      ) => {
        statusCalls += 1;
        activeStatuses += 1;
        peakStatuses = Math.max(peakStatuses, activeStatuses);
        await new Promise((resolve) => setTimeout(resolve, 1));
        activeStatuses -= 1;
        return {
          ok: true as const,
          job: {
            jobId,
            datasetId: "agent-session:status-test",
            status: "completed" as const,
            createdAt: "2026-08-13T00:00:00.000Z",
            updatedAt: "2026-08-13T00:00:01.000Z",
            organizationId: scope.organizationId,
            spaceId: scope.spaceId,
            projectId: scope.projectId,
            resourceId: scope.resourceId,
            resourceType: scope.resourceType,
            indexId: scope.indexId,
            requestedDocuments: 1,
            completedDocuments: 1,
            chunks: 1,
            embedded: 1,
            failedEmbeddings: 0
          }
        };
      },
      searchLongTurn: async (
        query: string,
        datasetId: string | undefined,
        _limit: number | undefined,
        scope: Parameters<PlatformMemoryService["searchLongTurn"]>[3]
      ) => ({
        ok: true as const,
        query,
        datasetId,
        organizationId: scope.organizationId,
        spaceId: scope.spaceId,
        projectId: scope.projectId,
        resourceId: scope.resourceId,
        resourceType: scope.resourceType,
        indexId: scope.indexId,
        retrieval: "keyword" as const,
        results: []
      })
    } as Partial<PlatformMemoryService> as PlatformMemoryService;
    const service = createPlatformAgentStudioService({}, undefined, {
      runtimeId: "session-status-fanout-test",
      defaultModel: "test-model",
      memory,
      chatFactory: () => ({
        async completeWithTools() {
          return { content: "Session status inspection complete.", toolCalls: [] };
        }
      })
    });
    const resourceScope = {
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE as typeof RESOURCE_TYPE,
      projectBinding: {
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: RESOURCE_TYPE as typeof RESOURCE_TYPE
      }
    };
    const created = await service.create({
      name: "Session Status Agent",
      actor: "author",
      organizationId: "org-one",
      spaceId: "space-one",
      ...resourceScope
    });
    await service.publish(created.draft.agentId, {
      actor: "author",
      organizationId: "org-one",
      spaceId: "space-one",
      ...resourceScope
    });
    const session = await service.createSession!(created.draft.agentId, {
      actor: "runner",
      organizationId: "org-one",
      spaceId: "space-one",
      ...resourceScope
    });
    for (let index = 0; index < 12; index += 1) {
      await service.uploadSessionFiles!(created.draft.agentId, session.session.sessionId, {
        actor: "runner",
        organizationId: "org-one",
        spaceId: "space-one",
        files: [{
          fileName: `evidence-${index}.txt`,
          mimeType: "text/plain",
          text: `Evidence ${index}`
        }],
        ...resourceScope
      });
    }

    const run = await service.runSession!(created.draft.agentId, session.session.sessionId, {
      input: "Summarize the available evidence.",
      actor: "runner",
      organizationId: "org-one",
      spaceId: "space-one",
      ...resourceScope
    });

    assert.equal(run.status, "completed");
    assert.equal(statusCalls, 12);
    assert.equal(peakStatuses, PLATFORM_AGENT_SESSION_STATUS_CONCURRENCY);
  });

  it("exposes session-scoped file tools to Agent Lite runs without project file tools", async () => {
    const modelToolNames: string[][] = [];
    const executedToolNames: string[] = [];
    let turn = 0;
    const memory = {
      startLongTurnIngestJob: async (request: Parameters<PlatformMemoryService["startLongTurnIngestJob"]>[0]) => ({
        ok: true,
        job: {
          jobId: "session-tools-job",
          datasetId: request.datasetId ?? "missing",
          status: "completed",
          createdAt: "2026-07-06T12:00:00.000Z",
          updatedAt: "2026-07-06T12:00:00.000Z",
          organizationId: request.organizationId ?? "org-one",
          spaceId: request.spaceId ?? "space-one",
          projectId: request.projectId ?? PROJECT_ID,
          resourceId: request.resourceId,
          resourceType: request.resourceType,
          indexId: request.indexId,
          requestedDocuments: request.documents.length,
          completedDocuments: request.documents.length,
          chunks: request.documents.length,
          embedded: request.documents.length,
          failedEmbeddings: 0
        }
      }),
      runLongTurnIngestJobs: async () => ({
        ok: true,
        generatedAt: "2026-07-06T12:00:01.000Z",
        processed: 0,
        completed: 0,
        failed: 0,
        jobs: []
      }),
      searchLongTurn: async (
        query: string,
        datasetId: string | undefined,
        _limit: number | undefined,
        scope: Parameters<PlatformMemoryService["searchLongTurn"]>[3]
      ) => ({
        ok: true,
        query,
        datasetId,
        organizationId: scope.organizationId,
        spaceId: scope.spaceId,
        projectId: scope.projectId,
        resourceId: scope.resourceId,
        resourceType: scope.resourceType,
        indexId: scope.indexId,
        retrieval: "keyword" as const,
        results: [{
          chunkId: "session-tools-chunk",
          datasetId: datasetId ?? "missing",
          organizationId: scope.organizationId,
          spaceId: scope.spaceId,
          projectId: scope.projectId,
          resourceId: scope.resourceId,
          resourceType: scope.resourceType,
          indexId: scope.indexId,
          documentId: "session-tools-doc",
          documentTitle: "invoice.csv",
          chunkIndex: 0,
          title: "invoice.csv #1",
          text: "Type,QTY,N.W.,Unit Price,Amount\nMT-1000,1,1396.4,5630,5630",
          tags: ["session"],
          embedding: { status: "not_requested" as const },
          memoryId: "memory-session-tools",
          updatedAt: "2026-07-06T12:00:00.000Z",
          score: 0.9
        }]
      })
    } as Partial<PlatformMemoryService> as PlatformMemoryService;
    const service = createPlatformAgentStudioService({}, undefined, {
      runtimeId: "session-tools-run-test",
      defaultModel: "test-model",
      memory,
      chatFactory: () => ({
        async completeWithTools(messages, options) {
          modelToolNames.push((options?.tools ?? []).map((tool) => tool.function.name));
          turn += 1;
          if (turn === 1) {
            const excelTool = options?.tools?.find((tool) => tool.function.name === "agent_inspect_session_excel");
            const excelParameters = excelTool?.function.parameters as { properties?: Record<string, unknown> } | undefined;
            const excelProperties = excelParameters?.properties;
            assert.ok(excelProperties);
            assert.equal("maxRows" in excelProperties, false);
            assert.equal("rowCount" in excelProperties, true);
            const pdfTool = options?.tools?.find((tool) => tool.function.name === "agent_inspect_session_pdf");
            const pdfParameters = pdfTool?.function.parameters as { properties?: Record<string, unknown> } | undefined;
            const pdfProperties = pdfParameters?.properties;
            assert.ok(pdfProperties);
            assert.equal("maxChars" in pdfProperties, false);
            return {
              content: "",
              toolCalls: [{
                id: "call-inspect-session-excel",
                name: "agent_inspect_session_excel",
                arguments: { fileName: "invoice.csv", focusFields: ["Type", "QTY", "N.W.", "Unit Price", "Amount"] }
              }]
            };
          }
          assert.match(messages.map((message) => message.content).join("\n"), /agent_session_excel_inspection/);
          return {
            content: "Session scoped tools read and inspected invoice.csv.",
            toolCalls: []
          };
        }
      })
    });
    const scope = {
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE as typeof RESOURCE_TYPE,
      projectBinding: {
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: RESOURCE_TYPE as typeof RESOURCE_TYPE
      }
    };
    const created = await service.create({
      name: "Session Tools Agent",
      actor: "author",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });
    await service.publish(created.draft.agentId, {
      actor: "author",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });
    const session = await service.createSession!(created.draft.agentId, {
      actor: "runner",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });
    await service.uploadSessionFiles!(created.draft.agentId, session.session.sessionId, {
      actor: "runner",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope,
      files: [{
        fileName: "invoice.csv",
        mimeType: "text/csv",
        contentBase64: Buffer.from("Type,QTY,N.W.,Unit Price,Amount\nMT-1000,1,1396.4,5630,5630").toString("base64")
      }]
    });

    const run = await service.runSession!(created.draft.agentId, session.session.sessionId, {
      input: "Read invoice.csv and inspect the table fields.",
      actor: "runner",
      organizationId: "org-one",
      spaceId: "space-one",
      runtimeBudget: {
        maxModelTurns: 6,
        maxProviderCalls: 6,
        maxToolCalls: 10
      },
      ...scope
    });

    executedToolNames.push(...run.toolCalls.map((call) => call.name));
    assert.equal(run.status, "completed");
    assert.equal(run.answer, "Session scoped tools read and inspected invoice.csv.");
    assert.ok(modelToolNames[0]?.includes("agent_list_session_files"));
    assert.ok(modelToolNames[0]?.includes("agent_read_session_file"));
    assert.ok(modelToolNames[0]?.includes("agent_inspect_session_excel"));
    assert.ok(modelToolNames[0]?.includes("agent_inspect_session_pdf"));
    assert.equal(modelToolNames[0]?.includes("agent_search_session_knowledge"), false);
    assert.equal(modelToolNames[0]?.includes("agent_inspect_excel"), false);
    assert.equal(modelToolNames[0]?.includes("agent_inspect_pdf"), false);
    assert.equal(modelToolNames[0]?.includes("agent_read_resource_file"), false);
    assert.deepEqual(executedToolNames, [
      "agent.inspect_session_excel"
    ]);
    const readTrace = run.trace.find((event) => event.type === "read_instructions");
    assert.deepEqual(readTrace?.metadata?.sessionToolBindings, [
      "agent.list_session_files",
      "agent.read_session_file",
      "agent.inspect_session_excel",
      "agent.inspect_session_pdf"
    ]);
    assert.equal(readTrace?.metadata?.residentToolBindings, undefined);
    const taskPlanTrace = run.trace.find((event) => event.type === "task_plan");
    assert.equal(taskPlanTrace?.status, "completed");
    assert.equal(taskPlanTrace?.metadata?.evidenceScope, "current_session");
    assert.equal(taskPlanTrace?.metadata?.kind, "single_file_inspection");
  });

  it("reads deterministic spreadsheet row windows through the shared document inspection service", async () => {
    let baseToolCalls = 0;
    const baseTools: PlatformToolService = {
      listToolboxes: () => [],
      listByToolbox: () => null,
      describe: () => null,
      getResult: async () => null,
      run: async () => {
        baseToolCalls += 1;
        return null;
      },
      runAndStore: async () => ({ ok: false, compact: true, error: "not used" })
    };
    const session: PlatformAgentSessionRecord = {
      sessionId: "session-row-window",
      agentId: "agent-one",
      status: "active",
      createdAt: "2026-07-06T12:00:00.000Z",
      updatedAt: "2026-07-06T12:00:00.000Z",
      createdBy: "runner",
      updatedBy: "runner",
      lastHeartbeatAt: "2026-07-06T12:00:00.000Z",
      expiresAt: "2026-07-06T14:00:00.000Z",
      ttlSeconds: 7200,
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE,
      projectBinding: {
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: RESOURCE_TYPE
      },
      datasetId: "agent-session:session-row-window",
      knowledgeResourceId: "agent-session-resource",
      knowledgeResourceType: "runtime-agent-session",
      indexId: "platform_long_turn_memory",
      vectorIsolation: "dataset"
    };
    const fileRecord = {
      sessionId: session.sessionId,
      agentId: session.agentId,
      fileId: "file-invoice",
      fileName: "invoice.xlsx",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      sizeBytes: 1024,
      sha256: "sha",
      status: "queued" as const,
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
      createdBy: session.createdBy,
      updatedBy: session.updatedBy,
      organizationId: session.organizationId,
      spaceId: session.spaceId,
      projectId: session.projectId,
      resourceId: session.resourceId,
      resourceType: session.resourceType,
      projectBinding: session.projectBinding,
      datasetId: session.datasetId,
      documentId: "doc-invoice",
      ingestJobId: "job-one",
      textChars: 200
    };
    const service = createPlatformAgentSessionToolService({
      base: baseTools,
      session,
      listSessionFiles: async () => [fileRecord],
      readSessionFile: async () => ({
        ...fileRecord,
        content: Buffer.from("raw"),
        textPreview: [
          "[Sheet: Invoice]",
          "Invoice No.\t3202026043002",
          "No.\tDescription\tType\tQTY(PCS)\tAmount (USD)",
          "1\tItem 1\tT-1\t1\t100",
          "2\tItem 2\tT-2\t2\t200",
          "3\tItem 3\tT-3\t3\t300"
        ].join("\n")
      })
    });

    const run = await service.run("agent.inspect_session_excel", {
      fileName: "invoice.xlsx",
      sheetName: "Invoice",
      mode: "tail",
      rowCount: 2,
      columns: ["Description", "Type", "QTY", "Amount"]
    });

    assert.equal(run?.tool.name, "agent.inspect_session_excel");
    assert.equal(run?.tool.toolboxId, "platform.agent-lite-session");
    assert.equal(baseToolCalls, 0);
    const result = run?.result as {
      inspection?: {
        keyValuePairs?: Array<{ key?: string; value?: unknown }>;
        sheets?: Array<{
          keyValuePairs?: Array<{ key?: string; value?: unknown }>;
          headers?: unknown;
          previewRows?: unknown;
          rowWindow?: {
            mode?: string;
            requestedRowCount?: number;
            rows?: Array<Record<string, unknown>>;
            rowWindowComplete?: boolean;
            moreRowsAvailable?: boolean;
            rowsBeforeWindow?: number;
            rowsAfterWindow?: number;
          };
          truncated?: unknown;
        }>;
      };
      rowWindowRows?: Array<Record<string, unknown>>;
      structuredEvidence?: {
        kind?: string;
        rowWindowRows?: Array<Record<string, unknown>>;
        sheets?: Array<{
          rowWindow?: {
            rows?: Array<Record<string, unknown>>;
            rowWindowComplete?: boolean;
            moreRowsAvailable?: boolean;
          };
          truncated?: unknown;
        }>;
      };
    };
    assert.equal(result.inspection?.sheets?.[0]?.rowWindow?.mode, "tail");
    assert.equal(result.inspection?.sheets?.[0]?.truncated, undefined);
    assert.equal(result.inspection?.sheets?.[0]?.rowWindow?.rowWindowComplete, true);
    assert.equal(result.inspection?.sheets?.[0]?.rowWindow?.moreRowsAvailable, true);
    assert.equal(result.inspection?.sheets?.[0]?.rowWindow?.rowsBeforeWindow, 1);
    assert.equal(result.inspection?.sheets?.[0]?.rowWindow?.rowsAfterWindow, 0);
    assert.equal(result.inspection?.sheets?.[0]?.headers, undefined);
    assert.equal(result.inspection?.sheets?.[0]?.previewRows, undefined);
    assert.equal(result.inspection?.keyValuePairs?.[0]?.key, "Invoice No.");
    assert.equal(result.inspection?.keyValuePairs?.[0]?.value, "3202026043002");
    assert.equal(result.inspection?.sheets?.[0]?.keyValuePairs?.[0]?.key, "Invoice No.");
    assert.deepEqual(result.rowWindowRows?.map((row) => row.rowNumber), [2, 3]);
    assert.deepEqual(result.inspection?.sheets?.[0]?.rowWindow?.rows?.map((row) => row.rowNumber), [2, 3]);
    assert.equal(result.inspection?.sheets?.[0]?.rowWindow?.rows?.[1]?.Amount, "300");
    assert.equal(result.rowWindowRows?.[1]?.Amount, "300");
    assert.equal(result.structuredEvidence?.kind, "spreadsheet");
    assert.equal(result.structuredEvidence?.rowWindowRows?.[1]?.Amount, "300");
    assert.deepEqual(result.structuredEvidence?.sheets?.[0]?.rowWindow?.rows?.map((row) => row.rowNumber), [2, 3]);
    assert.equal(result.structuredEvidence?.sheets?.[0]?.truncated, undefined);
    assert.equal(result.structuredEvidence?.sheets?.[0]?.rowWindow?.rowWindowComplete, true);
    assert.equal(result.structuredEvidence?.sheets?.[0]?.rowWindow?.moreRowsAvailable, true);
    assert.equal(JSON.stringify(result.structuredEvidence).includes('"truncated"'), false);

    const defaultRun = await service.run("agent.inspect_session_excel", {
      fileName: "invoice.xlsx"
    });
    const defaultResult = defaultRun?.result as {
      inspection?: {
        sheets?: Array<{
          rowWindow?: {
            requestedRowCount?: number;
            rows?: Array<Record<string, unknown>>;
          };
        }>;
      };
    };
    assert.equal(defaultResult.inspection?.sheets?.[0]?.rowWindow?.requestedRowCount, 3);
    assert.deepEqual(defaultResult.inspection?.sheets?.[0]?.rowWindow?.rows?.map((row) => row.rowNumber), [1, 2, 3]);
  });

  it("does not inspect non-spreadsheet session uploads as Excel evidence", async () => {
    let baseToolCalls = 0;
    const baseTools: PlatformToolService = {
      listToolboxes: () => [],
      listByToolbox: () => null,
      describe: () => null,
      getResult: async () => null,
      run: async () => {
        baseToolCalls += 1;
        return null;
      },
      runAndStore: async () => ({ ok: false, compact: true, error: "not used" })
    };
    const session: PlatformAgentSessionRecord = {
      sessionId: "session-reject-text-as-excel",
      agentId: "agent-one",
      status: "active",
      createdAt: "2026-07-06T12:00:00.000Z",
      updatedAt: "2026-07-06T12:00:00.000Z",
      createdBy: "runner",
      updatedBy: "runner",
      lastHeartbeatAt: "2026-07-06T12:00:00.000Z",
      expiresAt: "2026-07-06T14:00:00.000Z",
      ttlSeconds: 7200,
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE,
      projectBinding: {
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: RESOURCE_TYPE
      },
      datasetId: "agent-session:session-reject-text-as-excel",
      knowledgeResourceId: "agent-session-resource",
      knowledgeResourceType: "runtime-agent-session",
      indexId: "platform_long_turn_memory",
      vectorIsolation: "dataset"
    };
    const textFile = {
      sessionId: session.sessionId,
      agentId: session.agentId,
      fileId: "file-notes",
      fileName: "notes.txt",
      mimeType: "text/plain",
      sizeBytes: 32,
      sha256: "sha",
      status: "queued" as const,
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
      createdBy: session.createdBy,
      updatedBy: session.updatedBy,
      organizationId: session.organizationId,
      spaceId: session.spaceId,
      projectId: session.projectId,
      resourceId: session.resourceId,
      resourceType: session.resourceType,
      projectBinding: session.projectBinding,
      datasetId: session.datasetId,
      documentId: "doc-notes",
      ingestJobId: "job-notes",
      textChars: 32
    };
    const service = createPlatformAgentSessionToolService({
      base: baseTools,
      session,
      listSessionFiles: async () => [textFile],
      readSessionFile: async () => ({
        ...textFile,
        content: Buffer.from("Type MT-1000"),
        textPreview: "Type MT-1000"
      })
    });

    const run = await service.run("agent.inspect_session_excel", {
      fileName: "notes.txt"
    });

    const result = run?.result as { ok?: boolean; expectedFileKind?: string; error?: string };
    assert.equal(result.ok, false);
    assert.equal(result.expectedFileKind, "excel");
    assert.match(result.error ?? "", /not a spreadsheet upload/);
    assert.equal(baseToolCalls, 0);
  });

  it("returns focused PDF query evidence through session tools", async () => {
    let baseToolCalls = 0;
    const baseTools: PlatformToolService = {
      listToolboxes: () => [],
      listByToolbox: () => null,
      describe: () => null,
      getResult: async () => null,
      run: async () => {
        baseToolCalls += 1;
        return null;
      },
      runAndStore: async () => ({ ok: false, compact: true, error: "not used" })
    };
    const session: PlatformAgentSessionRecord = {
      sessionId: "session-pdf-query",
      agentId: "agent-one",
      status: "active",
      createdAt: "2026-07-06T12:00:00.000Z",
      updatedAt: "2026-07-06T12:00:00.000Z",
      createdBy: "runner",
      updatedBy: "runner",
      lastHeartbeatAt: "2026-07-06T12:00:00.000Z",
      expiresAt: "2026-07-06T14:00:00.000Z",
      ttlSeconds: 7200,
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE,
      projectBinding: {
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: RESOURCE_TYPE
      },
      datasetId: "agent-session:session-pdf-query",
      knowledgeResourceId: "agent-session-resource",
      knowledgeResourceType: "runtime-agent-session",
      indexId: "platform_long_turn_memory",
      vectorIsolation: "dataset"
    };
    const fileRecord = {
      sessionId: session.sessionId,
      agentId: session.agentId,
      fileId: "file-declaration",
      fileName: "declaration.pdf",
      mimeType: "application/pdf",
      sizeBytes: 2048,
      sha256: "sha",
      status: "queued" as const,
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
      createdBy: session.createdBy,
      updatedBy: session.updatedBy,
      organizationId: session.organizationId,
      spaceId: session.spaceId,
      projectId: session.projectId,
      resourceId: session.resourceId,
      resourceType: session.resourceType,
      projectBinding: session.projectBinding,
      datasetId: session.datasetId,
      documentId: "doc-declaration",
      ingestJobId: "job-pdf",
      textChars: 240
    };
    const service = createPlatformAgentSessionToolService({
      base: baseTools,
      session,
      listSessionFiles: async () => [fileRecord],
      readSessionFile: async () => ({
        ...fileRecord,
        content: Buffer.from("raw"),
        textPreview: [
          "[PDF Page 1]",
          "Cover page validation text",
          "",
          "[PDF Page 2]",
          "Declaration goods detail Type MT-1000 Description Endoscopic Surgical System QTY 1 Amount 5630.00 Follow-up validation text"
        ].join("\n")
      })
    });

    const run = await service.run("agent.inspect_session_pdf", {
      fileName: "declaration.pdf",
      queries: ["MT-1000", "Endoscopic Surgical System", "missing-value"],
      maxMatches: 4
    });

    const result = run?.result as {
      structuredEvidence?: {
        pageCount?: number;
        pages?: Array<{ pageNumber?: number }>;
        queryMatches?: Array<{ query?: string; found?: boolean; excerpts?: Array<{ pageNumber?: number; excerpt?: string }> }>;
      };
      queryMatches?: Array<{ query?: string; found?: boolean; excerpts?: Array<{ pageNumber?: number; excerpt?: string }> }>;
    };
    const queryMatches = result.structuredEvidence?.queryMatches ?? result.queryMatches;
    assert.equal(run?.tool.name, "agent.inspect_session_pdf");
    assert.equal(baseToolCalls, 0);
    assert.equal(result.structuredEvidence?.pageCount, 2);
    assert.deepEqual(result.structuredEvidence?.pages?.map((page) => page.pageNumber), [1, 2]);
    assert.equal(queryMatches?.find((match) => match.query === "MT-1000")?.found, true);
    assert.equal(queryMatches?.find((match) => match.query === "MT-1000")?.excerpts?.[0]?.pageNumber, 2);
    assert.match(queryMatches?.find((match) => match.query === "MT-1000")?.excerpts?.[0]?.excerpt ?? "", /Amount 5630\.00/);
    assert.equal(queryMatches?.find((match) => match.query === "missing-value")?.found, false);
  });

  it("keeps concurrent user sessions on separate long-turn datasets", async () => {
    let userADatasetId = "";
    let userBDatasetId = "";
    let userAResourceId = "";
    let userBResourceId = "";
    const searchCalls: Array<{ datasetId: string | undefined; resourceId: string | undefined }> = [];
    const memory = {
      searchLongTurn: async (
        query: string,
        datasetId: string | undefined,
        _limit: number | undefined,
        scope: Parameters<PlatformMemoryService["searchLongTurn"]>[3]
      ) => {
        searchCalls.push({ datasetId, resourceId: scope.resourceId });
        const isUserA = datasetId === userADatasetId;
        const isUserB = datasetId === userBDatasetId;
        assert.equal(isUserA || isUserB, true);
        const text = isUserA
          ? "User A session upload says invoice A requires tariff code A."
          : "User B session upload says invoice B requires tariff code B.";
        return {
          ok: true,
          query,
          datasetId,
          organizationId: scope.organizationId,
          spaceId: scope.spaceId,
          projectId: scope.projectId,
          resourceId: scope.resourceId,
          resourceType: scope.resourceType,
          indexId: scope.indexId,
          retrieval: "keyword",
          results: [{
            chunkId: `${datasetId}:chunk-1`,
            datasetId: datasetId ?? "missing",
            organizationId: scope.organizationId,
            spaceId: scope.spaceId,
            projectId: scope.projectId,
            resourceId: scope.resourceId,
            resourceType: scope.resourceType,
            indexId: scope.indexId,
            documentId: isUserA ? "session-a-doc" : "session-b-doc",
            documentTitle: isUserA ? "Session A upload" : "Session B upload",
            chunkIndex: 0,
            title: isUserA ? "Session A upload #1" : "Session B upload #1",
            text,
            tags: ["session"],
            embedding: { status: "not_requested" },
            memoryId: isUserA ? "memory-a" : "memory-b",
            updatedAt: "2026-07-06T12:00:00.000Z",
            score: 0.9
          }]
        };
      }
    } as Partial<PlatformMemoryService> as PlatformMemoryService;
    const service = createPlatformAgentStudioService({}, undefined, {
      runtimeId: "session-dataset-isolation-test",
      defaultModel: "test-model",
      memory,
      chatFactory: () => ({
        async completeWithTools(messages) {
          const modelContext = messages.map((message) => message.content).join("\n");
          if (modelContext.includes("User A session upload")) {
            assert.doesNotMatch(modelContext, /User B session upload/);
            return {
              content: "Use session A upload.",
              toolCalls: []
            };
          }
          assert.match(modelContext, /User B session upload/);
          assert.doesNotMatch(modelContext, /User A session upload/);
          return {
            content: "Use session B upload.",
            toolCalls: []
          };
        }
      })
    });
    const scope = {
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE as typeof RESOURCE_TYPE,
      projectBinding: {
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: RESOURCE_TYPE as typeof RESOURCE_TYPE
      }
    };
    const created = await service.create({
      name: "Concurrent Session Agent",
      actor: "author",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });
    await service.publish(created.draft.agentId, {
      actor: "author",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });
    const userASession = await service.createSession!(created.draft.agentId, {
      actor: "runner-a",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });
    const userBSession = await service.createSession!(created.draft.agentId, {
      actor: "runner-b",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });
    userADatasetId = userASession.session.datasetId;
    userBDatasetId = userBSession.session.datasetId;
    userAResourceId = userASession.session.knowledgeResourceId;
    userBResourceId = userBSession.session.knowledgeResourceId;

    assert.notEqual(userADatasetId, userBDatasetId);
    assert.notEqual(userAResourceId, userBResourceId);

    const runA = await service.runSession!(created.draft.agentId, userASession.session.sessionId, {
      input: "Check invoice A.",
      actor: "runner-a",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });
    const runB = await service.runSession!(created.draft.agentId, userBSession.session.sessionId, {
      input: "Check invoice B.",
      actor: "runner-b",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });

    assert.equal(runA.answer, "Use session A upload.");
    assert.equal(runB.answer, "Use session B upload.");
    assert.deepEqual(searchCalls, [
      { datasetId: userADatasetId, resourceId: userAResourceId },
      { datasetId: userBDatasetId, resourceId: userBResourceId }
    ]);
  });

  it("keeps agent sessions private to the actor that created them", async () => {
    const service = createPlatformAgentStudioService({}, undefined, {
      runtimeId: "session-owner-test",
      defaultModel: "test-model",
      chatFactory: () => ({
        async completeWithTools() {
          return {
            content: "should not run",
            toolCalls: []
          };
        }
      })
    });
    const scope = {
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE as typeof RESOURCE_TYPE,
      projectBinding: {
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: RESOURCE_TYPE as typeof RESOURCE_TYPE
      }
    };
    const created = await service.create({
      name: "Private Session Agent",
      actor: "author",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });
    await service.publish(created.draft.agentId, {
      actor: "author",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });
    const session = await service.createSession!(created.draft.agentId, {
      actor: "runner",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });
    const intruderScope = {
      actor: "intruder",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    };

    await assert.rejects(
      service.getSession!(created.draft.agentId, session.session.sessionId, intruderScope),
      /agent session not found/
    );
    await assert.rejects(
      service.heartbeatSession!(created.draft.agentId, session.session.sessionId, intruderScope),
      /agent session not found/
    );
    await assert.rejects(
      service.uploadSessionFiles!(created.draft.agentId, session.session.sessionId, {
        ...intruderScope,
        files: [{
          fileName: "intruder.txt",
          contentBase64: Buffer.from("cross-user evidence").toString("base64")
        }]
      }),
      /agent session not found/
    );
    await assert.rejects(
      service.runSession!(created.draft.agentId, session.session.sessionId, {
        ...intruderScope,
        input: "Use someone else's files"
      }),
      /agent session not found/
    );
    await assert.rejects(
      service.closeSession!(created.draft.agentId, session.session.sessionId, intruderScope),
      /agent session not found/
    );

    const ownerRead = await service.getSession!(created.draft.agentId, session.session.sessionId, {
      actor: "runner",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });
    assert.equal(ownerRead.session.status, "active");
  });

  it("loads a runtime session from dedicated persistence in a fresh service instance", async () => {
    const persistence = createMemoryPlatformPersistence();
    const firstService = createPlatformAgentStudioService({ namespace: "durable-session-test" }, persistence, {
      runtimeId: "durable-session-test",
      defaultModel: "test-model"
    });
    const resourceScope = {
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE as typeof RESOURCE_TYPE,
      projectBinding: {
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: RESOURCE_TYPE as typeof RESOURCE_TYPE
      }
    };
    const created = await firstService.create({
      name: "Durable Session Agent",
      actor: "author",
      organizationId: "org-one",
      spaceId: "space-one",
      ...resourceScope
    });
    await firstService.publish(created.draft.agentId, {
      actor: "author",
      organizationId: "org-one",
      spaceId: "space-one",
      ...resourceScope
    });
    const createdSession = await firstService.createSession!(created.draft.agentId, {
      actor: "runner",
      organizationId: "org-one",
      spaceId: "space-one",
      ...resourceScope
    });

    const restartedService = createPlatformAgentStudioService({ namespace: "durable-session-test" }, persistence, {
      runtimeId: "durable-session-test",
      defaultModel: "test-model"
    });
    const loadedSession = await restartedService.getSession!(created.draft.agentId, createdSession.session.sessionId, {
      actor: "runner",
      organizationId: "org-one",
      spaceId: "space-one",
      ...resourceScope
    });

    assert.equal(loadedSession.session.sessionId, createdSession.session.sessionId);
    assert.equal(loadedSession.session.status, "active");
    assert.equal(loadedSession.session.createdBy, "runner");
  });

  it("rejects runs and uploads after the session TTL expires", async () => {
    const persistence = createMemoryPlatformPersistence();
    let sessionNow = new Date("2026-07-06T00:00:00.000Z");
    const service = createPlatformAgentStudioService({ namespace: "expired-session-test" }, persistence, {
      runtimeId: "expired-session-test",
      defaultModel: "test-model",
      sessionNow: () => sessionNow
    });
    const scope = {
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE as typeof RESOURCE_TYPE,
      projectBinding: {
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: RESOURCE_TYPE as typeof RESOURCE_TYPE
      }
    };
    const created = await service.create({
      name: "Expired Session Agent",
      actor: "author",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });
    await service.publish(created.draft.agentId, {
      actor: "author",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });
    const session = await service.createSession!(created.draft.agentId, {
      actor: "runner",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });
    sessionNow = new Date(Date.parse(session.session.expiresAt) + 1);

    await assert.rejects(
      service.runSession!(created.draft.agentId, session.session.sessionId, {
        input: "This should not run.",
        actor: "runner",
        organizationId: "org-one",
        spaceId: "space-one",
        ...scope
      }),
      /agent session is expired/
    );
    await assert.rejects(
      service.uploadSessionFiles!(created.draft.agentId, session.session.sessionId, {
        actor: "runner",
        organizationId: "org-one",
        spaceId: "space-one",
        files: [{
          fileName: "expired.txt",
          contentBase64: Buffer.from("expired upload").toString("base64")
        }],
        ...scope
      }),
      /agent session is expired/
    );
  });

  it("uses only the session retrieval context during a session run", async () => {
    const searchedDatasets: Array<string | undefined> = [];
    const memory = {
      searchLongTurn: async (
        query: string,
        datasetId: string | undefined,
        _limit: number | undefined,
        scope: Parameters<PlatformMemoryService["searchLongTurn"]>[3]
      ) => {
        searchedDatasets.push(datasetId);
        return {
          ok: true,
          query,
          datasetId,
          organizationId: scope.organizationId,
          spaceId: scope.spaceId,
          projectId: scope.projectId,
          resourceId: scope.resourceId,
          resourceType: scope.resourceType,
          indexId: scope.indexId,
          retrieval: "keyword",
          results: []
        };
      }
    } as Partial<PlatformMemoryService> as PlatformMemoryService;
    const service = createPlatformAgentStudioService({}, undefined, {
      runtimeId: "session-publish-settings-test",
      defaultModel: "test-model",
      memory,
      chatFactory: () => ({
        async completeWithTools() {
          return {
            content: "Session run completed.",
            toolCalls: []
          };
        }
      })
    });
    const scope = {
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE as typeof RESOURCE_TYPE,
      projectBinding: {
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: RESOURCE_TYPE as typeof RESOURCE_TYPE
      }
    };
    const created = await service.create({
      name: "Published Retrieval Agent",
      actor: "author",
      organizationId: "org-one",
      spaceId: "space-one",
      publishSettings: {
        function: { enabled: false },
        retrievalContexts: [{
          contextId: "published-kb",
          sourceType: "long_turn_memory",
          title: "Published KB",
          projectId: PROJECT_ID,
          resourceId: RESOURCE_ID,
          resourceType: RESOURCE_TYPE,
          datasetId: "published-dataset",
          indexId: "platform_long_turn_memory"
        }]
      },
      ...scope
    });
    await service.publish(created.draft.agentId, {
      actor: "author",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });
    const session = await service.createSession!(created.draft.agentId, {
      actor: "runner",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });

    const run = await service.runSession!(created.draft.agentId, session.session.sessionId, {
      input: "Use this conversation's uploaded context.",
      actor: "runner",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });
    const current = await service.get(created.draft.agentId, {
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });

    assert.equal(run.status, "completed");
    assert.deepEqual(searchedDatasets, [session.session.datasetId]);
    assert.deepEqual(current?.publishSettings?.retrievalContexts?.map((context) => context.contextId), ["published-kb"]);
    assert.equal(
      current?.publishSettings?.retrievalContexts?.some((context) => context.contextId === `agent-session:${session.session.sessionId}`),
      false
    );
  });

  it("reads session ingest jobs through the session knowledge scope", async () => {
    let observedScope: Parameters<PlatformMemoryService["getLongTurnIngestJob"]>[1] | undefined;
    const memory = {
      getLongTurnIngestJob: async (jobId: string, scope: Parameters<PlatformMemoryService["getLongTurnIngestJob"]>[1]) => {
        observedScope = scope;
        return {
          ok: true,
          job: {
            jobId,
            datasetId: "agent-session:session-one",
            status: "completed",
            createdAt: "2026-07-06T12:00:00.000Z",
            updatedAt: "2026-07-06T12:01:00.000Z",
            organizationId: scope.organizationId,
            spaceId: scope.spaceId,
            projectId: scope.projectId,
            resourceId: scope.resourceId,
            resourceType: scope.resourceType,
            indexId: scope.indexId,
            requestedDocuments: 1,
            completedDocuments: 1,
            chunks: 2,
            embedded: 2,
            failedEmbeddings: 0,
            vectorStore: {
              status: "indexed",
              collectionName: "agent_ephemeral_kb",
              upserted: 2
            }
          }
        };
      }
    } as Partial<PlatformMemoryService> as PlatformMemoryService;
    const service = createPlatformAgentStudioService({}, undefined, {
      runtimeId: "session-ingest-job-test",
      defaultModel: "test-model",
      memory
    });
    const scope = {
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE as typeof RESOURCE_TYPE,
      projectBinding: {
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: RESOURCE_TYPE as typeof RESOURCE_TYPE
      }
    };
    const created = await service.create({
      name: "Session Job Agent",
      actor: "author",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });
    await service.publish(created.draft.agentId, {
      actor: "author",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });
    const session = await service.createSession!(created.draft.agentId, {
      actor: "runner",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });

    const job = await service.getSessionIngestJob!(
      created.draft.agentId,
      session.session.sessionId,
      "session-ingest-job",
      {
        actor: "runner",
        organizationId: "org-one",
        spaceId: "space-one",
        ...scope
      }
    );

    assert.equal(job.kind, "agent_session_ingest_job");
    assert.equal(job.sessionId, session.session.sessionId);
    assert.equal(job.job.status, "completed");
    assert.equal(job.job.chunks, 2);
    assert.equal(job.job.vectorStore?.collectionName, "agent_ephemeral_kb");
    assert.equal(observedScope?.projectId, PROJECT_ID);
    assert.equal(observedScope?.resourceId, session.session.knowledgeResourceId);
    assert.equal(observedScope?.resourceType, "runtime-agent-session");
    assert.equal(observedScope?.indexId, "platform_long_turn_memory");
  });

  it("cleans up session files and long-turn dataset when the session closes", async () => {
    let observedDelete: {
      datasetId: string;
      scope: Parameters<PlatformMemoryService["deleteLongTurnDataset"]>[1];
      options: Parameters<PlatformMemoryService["deleteLongTurnDataset"]>[2];
    } | undefined;
    const memory = {
      startLongTurnIngestJob: async (request) => ({
        ok: true,
        job: {
          jobId: "job-one",
          datasetId: request.datasetId ?? "missing",
          status: "queued",
          createdAt: "2026-07-06T12:00:00.000Z",
          updatedAt: "2026-07-06T12:00:00.000Z",
          organizationId: request.organizationId ?? "org-one",
          spaceId: request.spaceId ?? "space-one",
          projectId: request.projectId ?? PROJECT_ID,
          resourceId: request.resourceId,
          resourceType: request.resourceType,
          indexId: request.indexId,
          requestedDocuments: request.documents.length,
          completedDocuments: 0,
          chunks: 0,
          embedded: 0,
          failedEmbeddings: 0
        }
      }),
      deleteLongTurnDataset: async (
        datasetId: string,
        scope: Parameters<PlatformMemoryService["deleteLongTurnDataset"]>[1],
        options: Parameters<PlatformMemoryService["deleteLongTurnDataset"]>[2]
      ) => {
        observedDelete = { datasetId, scope, options };
        return {
          ok: true,
          kind: "long_turn_memory_delete",
          datasetId,
          entriesDeleted: 1,
          chunksDeleted: 1,
          vectorStore: {
            status: "deleted",
            collectionName: "agent_ephemeral_kb",
            deleted: 1
          }
        };
      }
    } as Partial<PlatformMemoryService> as PlatformMemoryService;
    const service = createPlatformAgentStudioService({}, undefined, {
      runtimeId: "session-cleanup-test",
      defaultModel: "test-model",
      memory
    });
    const scope = {
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE as typeof RESOURCE_TYPE,
      projectBinding: {
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: RESOURCE_TYPE as typeof RESOURCE_TYPE
      }
    };
    const created = await service.create({
      name: "Session Cleanup Agent",
      actor: "author",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });
    await service.publish(created.draft.agentId, {
      actor: "author",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });
    const session = await service.createSession!(created.draft.agentId, {
      actor: "runner",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });
    const uploaded = await service.uploadSessionFiles!(created.draft.agentId, session.session.sessionId, {
      actor: "runner",
      organizationId: "org-one",
      spaceId: "space-one",
      files: [{
        fileName: "invoice.txt",
        mimeType: "text/plain",
        contentBase64: Buffer.from("Invoice cleanup evidence").toString("base64")
      }],
      ...scope
    });

    assert.equal(uploaded.queued, 1);

    const closed = await service.closeSession!(created.draft.agentId, session.session.sessionId, {
      actor: "runner",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });

    assert.equal(closed.session.status, "deleted");
    assert.equal(observedDelete?.datasetId, session.session.datasetId);
    assert.equal(observedDelete?.scope.projectId, PROJECT_ID);
    assert.equal(observedDelete?.scope.resourceId, session.session.knowledgeResourceId);
    assert.equal(observedDelete?.scope.resourceType, "runtime-agent-session");
    assert.equal(observedDelete?.scope.indexId, "platform_long_turn_memory");
    assert.equal(observedDelete?.options?.collectionName, "agent_ephemeral_kb");
    assert.equal(observedDelete?.options?.vectorNamespace, "agent_ephemeral_kb");

    const files = await service.listSessionFiles!(created.draft.agentId, session.session.sessionId, {
      actor: "runner",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });
    assert.deepEqual(files.files.map((file) => file.status), ["deleted"]);
  });

  it("deletes only the closed session dataset and files", async () => {
    const deletedDatasets: string[] = [];
    const memory = {
      startLongTurnIngestJob: async (request) => ({
        ok: true,
        job: {
          jobId: `job-${request.datasetId}`,
          datasetId: request.datasetId ?? "missing",
          status: "queued",
          createdAt: "2026-07-06T12:00:00.000Z",
          updatedAt: "2026-07-06T12:00:00.000Z",
          organizationId: request.organizationId ?? "org-one",
          spaceId: request.spaceId ?? "space-one",
          projectId: request.projectId ?? PROJECT_ID,
          resourceId: request.resourceId,
          resourceType: request.resourceType,
          indexId: request.indexId,
          requestedDocuments: request.documents.length,
          completedDocuments: 0,
          chunks: 0,
          embedded: 0,
          failedEmbeddings: 0
        }
      }),
      deleteLongTurnDataset: async (datasetId: string) => {
        deletedDatasets.push(datasetId);
        return {
          ok: true,
          kind: "long_turn_memory_delete",
          datasetId,
          entriesDeleted: 1,
          chunksDeleted: 1,
          vectorStore: {
            status: "deleted",
            collectionName: "agent_ephemeral_kb",
            deleted: 1
          }
        };
      }
    } as Partial<PlatformMemoryService> as PlatformMemoryService;
    const service = createPlatformAgentStudioService({}, undefined, {
      runtimeId: "session-delete-isolation-test",
      defaultModel: "test-model",
      memory
    });
    const scope = {
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE as typeof RESOURCE_TYPE,
      projectBinding: {
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: RESOURCE_TYPE as typeof RESOURCE_TYPE
      }
    };
    const created = await service.create({
      name: "Session Delete Isolation Agent",
      actor: "author",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });
    await service.publish(created.draft.agentId, {
      actor: "author",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });
    const userASession = await service.createSession!(created.draft.agentId, {
      actor: "runner-a",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });
    const userBSession = await service.createSession!(created.draft.agentId, {
      actor: "runner-b",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });

    await service.uploadSessionFiles!(created.draft.agentId, userASession.session.sessionId, {
      actor: "runner-a",
      organizationId: "org-one",
      spaceId: "space-one",
      files: [{
        fileName: "session-a.txt",
        contentBase64: Buffer.from("session A evidence").toString("base64")
      }],
      ...scope
    });
    await service.uploadSessionFiles!(created.draft.agentId, userBSession.session.sessionId, {
      actor: "runner-b",
      organizationId: "org-one",
      spaceId: "space-one",
      files: [{
        fileName: "session-b.txt",
        contentBase64: Buffer.from("session B evidence").toString("base64")
      }],
      ...scope
    });

    const closedA = await service.closeSession!(created.draft.agentId, userASession.session.sessionId, {
      actor: "runner-a",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });
    const filesA = await service.listSessionFiles!(created.draft.agentId, userASession.session.sessionId, {
      actor: "runner-a",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });
    const filesB = await service.listSessionFiles!(created.draft.agentId, userBSession.session.sessionId, {
      actor: "runner-b",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });
    const sessionB = await service.getSession!(created.draft.agentId, userBSession.session.sessionId, {
      actor: "runner-b",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });

    assert.equal(closedA.session.status, "deleted");
    assert.deepEqual(deletedDatasets, [userASession.session.datasetId]);
    assert.deepEqual(filesA.files.map((file) => file.status), ["deleted"]);
    assert.deepEqual(filesB.files.map((file) => file.status), ["queued"]);
    assert.equal(sessionB.session.status, "active");
  });

  it("retries cleanup_failed sessions through the advisory-locked cleanup sweep", async () => {
    const persistence = createMemoryPlatformPersistence();
    const lockKeys: string[] = [];
    const originalWithAdvisoryLock = persistence.withAdvisoryLock?.bind(persistence);
    persistence.withAdvisoryLock = async (key, task) => {
      lockKeys.push(key);
      return originalWithAdvisoryLock ? originalWithAdvisoryLock(key, task) : task();
    };
    let failDelete = true;
    const memory = {
      deleteLongTurnDataset: async (datasetId: string) => {
        if (failDelete) throw new Error("vector delete unavailable");
        return {
          ok: true,
          kind: "long_turn_memory_delete",
          datasetId,
          entriesDeleted: 0,
          chunksDeleted: 0,
          vectorStore: {
            status: "deleted",
            collectionName: "agent_ephemeral_kb",
            deleted: 0
          }
        };
      }
    } as Partial<PlatformMemoryService> as PlatformMemoryService;
    const service = createPlatformAgentStudioService({ namespace: "session-cleanup-lock-test" }, persistence, {
      runtimeId: "session-cleanup-retry-test",
      defaultModel: "test-model",
      memory
    });
    const scope = {
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: RESOURCE_TYPE as typeof RESOURCE_TYPE,
      projectBinding: {
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: RESOURCE_TYPE as typeof RESOURCE_TYPE
      }
    };
    const created = await service.create({
      name: "Session Cleanup Retry Agent",
      actor: "author",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });
    await service.publish(created.draft.agentId, {
      actor: "author",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });
    const session = await service.createSession!(created.draft.agentId, {
      actor: "runner",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });

    await assert.rejects(
      service.closeSession!(created.draft.agentId, session.session.sessionId, {
        actor: "runner",
        organizationId: "org-one",
        spaceId: "space-one",
        ...scope
      }),
      /agent session cleanup failed: vector delete unavailable/
    );
    const failed = await service.getSession!(created.draft.agentId, session.session.sessionId, {
      actor: "runner",
      organizationId: "org-one",
      spaceId: "space-one",
      ...scope
    });
    assert.equal(failed.session.status, "cleanup_failed");

    failDelete = false;
    const sweep = await service.cleanupSessions!({
      actor: "runner",
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: PROJECT_ID,
      limit: 10
    });

    assert.equal(sweep.cleaned, 1);
    assert.equal(sweep.sessions[0]?.sessionId, session.session.sessionId);
    assert.equal(sweep.sessions[0]?.previousStatus, "cleanup_failed");
    assert.equal(sweep.sessions[0]?.status, "deleted");
    assert.deepEqual(lockKeys, ["session-cleanup-lock-test:agents:session-cleanup:org-one:space-one"]);
  });
});
