import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformAuthUser } from "../platform/identity/platform_auth.js";
import { normalizeWorkshopDraftPayload } from "#shared/workshop";
import type {
  WorkflowLineageStorageKernelMetadata,
  WorkflowLineageStorageReadSurfaceSource
} from "#shared/workflow-lineage";
import type { FoundryConfigDraftRecord } from "#shared/foundry-config";
import type { LogicFunctionRunRecord } from "#shared/logic";
import {
  platformDatasetKernelWriteProjectionFromWorkflowLineageRebuild
} from "#shared/platform-dataset-kernel";
import { PLATFORM_STORAGE_KERNEL_READ_SURFACE_CONTRACT_VERSION } from "#shared/platform-storage-kernel";
import {
  appendPlatformDatasetKernelProjectionTestEntry,
  listPlatformDatasetKernelActiveViewTestRecords,
  listPlatformDatasetKernelPrimitiveTestRecords,
  listPlatformDatasetKernelProjectionTestEntries
} from "../core/persistence/platform_dataset_kernel_projection_test_support.js";
import { createMemoryPlatformPersistence } from "../core/persistence/platform_persistence_memory.test_support.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../core/persistence/platform_persistence_service.js";
import type { PlatformRuntime } from "../core/runtime/platform_runtime_core.js";
import type {
  PlatformWorkflowLineageRelationshipState,
  PlatformWorkflowLineageSettingsRecord
} from "./persistence/platform_workflow_lineage_persistence.js";
import {
  createWorkflowLineageService,
  resolveWorkflowLineageActor
} from "./workflow_lineage_service.js";
import { upsertWorkflowLineageRelationship } from "./relationships/relationships.js";
import {
  decodeFoundryConfigDraftCursor,
  foundryConfigDraftAfterCursor
} from "../platform/foundry-config/foundry_config_persistence.js";

describe("workflow lineage service", () => {
  it("fails closed when relationship overlay pagination stalls", async () => {
    const persistence = fakePersistence([]);
    const stalledCursor = {
      updatedAt: "2026-07-22T00:00:00.000Z",
      id: "relationship-stalled"
    };
    persistence.workflowLineage!.listRelationshipStatesPage = async () => ({
      states: [],
      nextCursor: stalledCursor
    });
    persistence.workflowLineage!.listRemovedEdgeStatesPage = async () => ({
      states: [],
      nextCursor: stalledCursor
    });
    const service = createWorkflowLineageService(fakeRuntime(), persistence);

    await assert.rejects(
      service.relationships(undefined, { projectId: "project-a" }),
      /workflow lineage (relationship state|removed edge state) pagination cursor did not advance/
    );
  });

  it("fails closed when relationship overlays exceed the rebuild row budget", async () => {
    const persistence = fakePersistence([]);
    persistence.workflowLineage!.listRelationshipStatesPage = async () => ({
      states: Array.from({ length: 50_001 }, () => ({} as PlatformWorkflowLineageRelationshipState))
    });
    persistence.workflowLineage!.listRemovedEdgeStatesPage = async () => ({ states: [] });
    const service = createWorkflowLineageService(fakeRuntime(), persistence);

    await assert.rejects(
      service.relationships(undefined, { projectId: "project-a" }),
      /workflow lineage relationship state pagination exceeded the rebuild row budget/
    );
  });

  it("requires PostgreSQL persistence for workflow lineage reads and writes", async () => {
    const service = createWorkflowLineageService(fakeRuntime());

    await assert.rejects(
      () => service.lineage("en-US"),
      /PostgreSQL persistence is required for workflow lineage settings/
    );
    await assert.rejects(
      () => service.relationships(),
      /PostgreSQL persistence is required for workflow lineage relationships/
    );
    await assert.rejects(
      () => service.saveSettings({ workflowName: "Blocked" }, writableUser()),
      /PostgreSQL persistence is required for workflow lineage settings/
    );
    await assert.rejects(
      () => upsertWorkflowLineageRelationship(
        "runtime-1",
        { from: "source-node", to: "target-node", relationType: "feeds" },
        "editor",
        { validNodeIds: new Set(["source-node", "target-node"]) }
      ),
      /PostgreSQL persistence is required for workflow lineage relationships/
    );
  });

  it("writes settings through the workflow lineage use-case service", async () => {
    const writes: PlatformPersistenceWriteOperation[][] = [];
    const service = createWorkflowLineageService(fakeRuntime(), fakePersistence(writes));

    const result = await service.saveSettings({
      workflowName: "  Manufacturing   release  ",
      actor: "request-actor"
    }, writableUser());

    assert.equal(result.ok, true);
    assert.equal(result.runtimeId, "runtime-1");
    assert.equal(result.settings.workflowName, "Manufacturing release");
    assert.equal(result.settings.updatedBy, "Ada Lovelace");
    assert.equal(writes.length, 1);
    assert.equal(writes[0]?.some((operation) => operation.kind === "workflow-lineage.settings.upsert"), true);
    assert.equal(writes[0]?.some((operation) => operation.kind === "event.append"), true);
  });

  it("reads a project-scoped workflow summary without materializing the lineage graph", async () => {
    const storedSettings: PlatformWorkflowLineageSettingsRecord = {
      version: 1,
      runtimeId: "org:platform::space:platform-default::project:project-a::runtime:runtime-1",
      organizationId: "platform",
      spaceId: "platform-default",
      projectId: "project-a",
      workflowName: "Manufacturing release",
      updatedAt: "2026-07-10T00:00:00.000Z",
      updatedBy: "Ada Lovelace"
    };
    const service = createWorkflowLineageService(fakeRuntime(), fakePersistence([], storedSettings));

    const result = await service.settings?.("en-US", { projectId: "project-a" });

    assert.equal(result?.ok, true);
    assert.equal(result?.runtimeId, "runtime-1");
    assert.equal(result?.settings.workflowName, "Manufacturing release");
    assert.equal(result?.settings.updatedBy, "Ada Lovelace");
  });

  it("persists and returns a saved graph without replacing the stored workflow name", async () => {
    const writes: PlatformPersistenceWriteOperation[][] = [];
    const storedSettings: PlatformWorkflowLineageSettingsRecord = {
      version: 1,
      runtimeId: "runtime-1",
      workflowName: "Manufacturing release",
      updatedAt: "2026-07-10T00:00:00.000Z",
      updatedBy: "Ada Lovelace"
    };
    const service = createWorkflowLineageService(fakeRuntime(), fakePersistence(writes, storedSettings));
    const graph = {
      version: 4 as const,
      colorMode: "resourcePermission" as const,
      dependencyScope: "direct" as const,
      filter: "objects" as const,
      leftCollapsed: true,
      nodePositions: {
        "object-type:part": { x: 320, y: 180 }
      },
      previewCollapsed: false,
      rightCollapsed: true,
      selectedNodeIds: ["object-type:part"],
      memberNodeIds: ["object-type:part"],
      hiddenNodeIds: ["dataset:legacy-parts"],
      viewport: { x: 48, y: 72, zoom: 1.25 },
      textNodes: [{
        id: "text-context",
        markdown: "## Release context\n\nReview **blocked** actions.",
        x: 64,
        y: 80,
        width: 320,
        height: 180,
        color: "#eaf3ff"
      }],
      presentationFrames: [{
        id: "frame-overview",
        name: "Frame (1)",
        colorMode: "actionRule" as const,
        nodePositions: { "object-type:part": { x: 320, y: 180 } },
        textNodes: [{
          id: "text-context",
          markdown: "## Release context\n\nReview **blocked** actions.",
          x: 64,
          y: 80,
          width: 320,
          height: 180,
          color: "#eaf3ff"
        }],
        viewport: { x: 48, y: 72, zoom: 1.25 }
      }],
      activePresentationFrameId: "frame-overview"
    };

    const result = await service.saveSettings({ graph }, writableUser());

    assert.equal(result.settings.workflowName, "Manufacturing release");
    assert.deepEqual(result.settings.graph, graph);
    const settingsWrite = writes[0]?.find((operation) => operation.kind === "workflow-lineage.settings.upsert");
    assert.equal(settingsWrite?.kind, "workflow-lineage.settings.upsert");
    if (settingsWrite?.kind !== "workflow-lineage.settings.upsert") {
      throw new Error("expected workflow lineage settings write");
    }
    assert.deepEqual(settingsWrite.settings.graph, graph);
  });

  it("migrates legacy version 1 graph state to the graph-membership capable contract", async () => {
    const service = createWorkflowLineageService(fakeRuntime(), fakePersistence([]));

    const result = await service.saveSettings({
      graph: {
        version: 1,
        colorMode: "nodeType",
        dependencyScope: "all",
        filter: "all",
        leftCollapsed: false,
        nodePositions: {},
        previewCollapsed: true,
        rightCollapsed: true,
        selectedNodeIds: [],
        viewport: { x: 0, y: 0, zoom: 1 }
      }
    }, writableUser());

    assert.equal(result.settings.graph?.version, 4);
    assert.equal(result.settings.graph?.memberNodeIds, undefined);
    assert.deepEqual(result.settings.graph?.hiddenNodeIds, []);
    assert.deepEqual(result.settings.graph?.textNodes, []);
    assert.deepEqual(result.settings.graph?.presentationFrames, []);
  });

  it("rejects invalid saved graph viewport state", async () => {
    const service = createWorkflowLineageService(fakeRuntime(), fakePersistence([]));

    await assert.rejects(
      () => service.saveSettings({
        graph: {
          version: 1,
          colorMode: "nodeType",
          dependencyScope: "all",
          filter: "all",
          leftCollapsed: false,
          nodePositions: {},
          previewCollapsed: false,
          rightCollapsed: false,
          selectedNodeIds: [],
          viewport: { x: 0, y: 0, zoom: 4 }
        }
      }, writableUser()),
      /graph\.viewport\.zoom is out of range/
    );
  });

  it("scopes workflow settings persistence by project id", async () => {
    const writes: PlatformPersistenceWriteOperation[][] = [];
    const service = createWorkflowLineageService(fakeRuntime(), fakePersistence(writes));

    await service.saveSettings({
      workflowName: "Project workflow",
      actor: "request-actor"
    }, writableUser(), { projectId: "project-a" });

    const batch = writes[0] ?? [];
    const valueOperation = batch.find((operation) => operation.kind === "workflow-lineage.settings.upsert");
    const eventOperation = batch.find((operation) => operation.kind === "event.append");
    assert.equal(valueOperation?.kind, "workflow-lineage.settings.upsert");
    assert.equal(eventOperation?.kind, "event.append");
    if (valueOperation?.kind !== "workflow-lineage.settings.upsert" || eventOperation?.kind !== "event.append") {
      throw new Error("expected settings value and event writes");
    }
    assert.equal(valueOperation.settings.organizationId, "platform");
    assert.equal(valueOperation.settings.spaceId, "platform-default");
    assert.equal(valueOperation.settings.runtimeId, "org:platform::space:platform-default::project:project-a::runtime:runtime-1");
    assert.equal(valueOperation.settings.projectId, "project-a");
    assert.equal(eventOperation.event.organizationId, "platform");
    assert.equal(eventOperation.event.spaceId, "platform-default");
    assert.equal(eventOperation.event.recordId, "org:platform::space:platform-default::project:project-a::runtime:runtime-1");
    assert.equal(eventOperation.event.payload.runtimeId, "runtime-1");
    assert.equal(eventOperation.event.payload.organizationId, "platform");
    assert.equal(eventOperation.event.payload.projectId, "project-a");
  });

  it("passes project scope into lineage dependency services", async () => {
    const dataConnectionScopes: unknown[] = [];
    const foundryConfigFilters: unknown[] = [];
    const service = createWorkflowLineageService(
      fakeRuntimeWithLineageDependencies(dataConnectionScopes, foundryConfigFilters),
      fakePersistence([])
    );

    const result = await service.lineage("en-US", {
      projectId: "project-a",
      organizationId: "org-a",
      spaceId: "space-a"
    });

    assert.equal(result.ok, true);
    assert.deepEqual(result.branchResources, []);
    assert.equal(result.stats.resources, 0);
    assert.equal(result.kernel?.dataset?.datasetId, "workflow-lineage:project-a:runtime-1");
    assert.equal(result.kernel?.activeView?.rowCount, result.nodes.length + result.edges.length);
    assert.deepEqual(result.nodes, []);
    assert.deepEqual(result.edges, []);
    assert.equal(result.kernel?.lineage?.evidence.length, 1);
    assert.match(result.kernel?.lineage?.evidence[0] ?? "", /^workflow-lineage:fnv1a128:/);
    assertWorkflowLineageReadSurface(result.storage, {
      source: "workflow_lineage_graph",
      surfaceId: "workflow-lineage.graph",
      readerId: "workflow-lineage.graph.read"
    });
    const graphKernelRead = result.storage?.kernelRead;
    assert.ok(graphKernelRead);
    assert.equal(graphKernelRead.kind, "workflow_lineage_dataset_kernel_read_diagnostic");
    assert.equal(graphKernelRead.datasetId, "workflow-lineage:project-a:runtime-1");
    assert.equal(graphKernelRead.status, "missing_active_view");
    assert.equal(graphKernelRead.recommendedAction, "refresh_materialization");
    assert.equal(graphKernelRead.failedProofStep, "active_view");
    assert.equal("proofChain" in graphKernelRead, false);
    assert.deepEqual(dataConnectionScopes, [{
      projectId: "project-a",
      organizationId: "org-a",
      spaceId: "space-a"
    }]);
    assert.deepEqual(foundryConfigFilters, [{
      limit: 500,
      projectId: "project-a",
      organizationId: "org-a",
      spaceId: "space-a"
    }]);
  });

  it("passes the complete tenant scope into Logic registry, draft, and run reads", async () => {
    const base = fakeRuntimeWithLineageDependencies([], []);
    const logicRegistryScopes: unknown[] = [];
    const logicDraftFilters: unknown[] = [];
    const logicRunFilters: unknown[] = [];
    const runtime = {
      ...base,
      capabilities: {
        getService: (name: string) => {
          if (name === "logic") {
            return {
              registry: async (scope: unknown) => {
                logicRegistryScopes.push(scope);
                return {
                  ok: true,
                  generatedAt: "2026-07-29T00:00:00.000Z",
                  version: "test",
                  functions: [],
                  evalSuites: [],
                  gaps: [],
                  nextActions: []
                };
              },
              listDrafts: async (_limit: number, filters: unknown) => {
                logicDraftFilters.push(filters);
                return [];
              },
              listRuns: async (_limit: number, filters: unknown) => {
                logicRunFilters.push(filters);
                return [];
              }
            };
          }
          return base.capabilities.getService(name as never);
        }
      }
    } as unknown as PlatformRuntime;
    const service = createWorkflowLineageService(runtime, fakePersistence([]));
    const scope = {
      projectId: "project-a",
      organizationId: "org-a",
      spaceId: "space-a"
    };

    const result = await service.lineage("en-US", scope);

    assert.equal(result.ok, true);
    assert.deepEqual(logicRegistryScopes, [scope]);
    assert.deepEqual(logicDraftFilters, [scope]);
    assert.deepEqual(logicRunFilters, [scope]);
  });

  it("projects tenant-scoped Logic runs into an AND-filtered Workflow Lineage history", async () => {
    const base = fakeRuntimeWithLineageDependencies([], []);
    const requestedFilters: unknown[] = [];
    const run = (options: {
      runId: string;
      status: "completed" | "failed";
      actor: string;
      startedAt: string;
      completedAt: string;
      failureType?: string;
      caller?: LogicFunctionRunRecord["caller"];
    }): LogicFunctionRunRecord => ({
      runId: options.runId,
      functionId: "logic-quality",
      functionVersion: "2.0.0",
      projectId: "project-a",
      resourceId: "logic-resource",
      status: options.status,
      mode: "read_only",
      actor: options.actor,
      ...(options.caller ? { caller: options.caller } : {}),
      startedAt: options.startedAt,
      completedAt: options.completedAt,
      input: {},
      outputs: {},
      blocks: [],
      trace: [],
      problems: options.failureType ? [{
        id: "problem-1",
        severity: "error",
        code: options.failureType,
        message: options.failureType
      }] : [],
      proposalRequired: false,
      audit: { toolCalls: 0, actionProposals: 0, llmBlocks: 0 }
    });
    const runs = [
      run({
        runId: "run-match",
        status: "failed",
        actor: "operator",
        startedAt: "2026-07-01T10:00:00.000Z",
        completedAt: "2026-07-01T10:00:01.000Z",
        failureType: "rate_limit",
        caller: { resourceType: "runtime-workshop", resourceId: "workshop-one", projectId: "project-a" }
      }),
      run({
        runId: "run-wrong-user",
        status: "failed",
        actor: "other",
        startedAt: "2026-07-01T10:00:00.000Z",
        completedAt: "2026-07-01T10:00:01.000Z",
        failureType: "rate_limit"
      }),
      run({
        runId: "run-success",
        status: "completed",
        actor: "operator",
        startedAt: "2026-07-01T10:00:00.000Z",
        completedAt: "2026-07-01T10:00:01.000Z"
      })
    ];
    const runtime = {
      ...base,
      capabilities: {
        getService: (name: string) => name === "logic"
          ? {
              listRuns: async (_limit: number, filters: unknown) => {
                requestedFilters.push(filters);
                return runs;
              }
            }
          : base.capabilities.getService(name as never)
      }
    } as unknown as PlatformRuntime;

    const result = await createWorkflowLineageService(runtime, fakePersistence([])).runHistory?.({
      functionId: "logic-quality",
      sourceExecutor: "logic",
      status: "failure",
      user: "operator",
      caller: "runtime-workshop:workshop-one",
      minRuntimeMs: 1_000,
      maxRuntimeMs: 1_000,
      failureType: "rate_limit",
      limit: 10
    }, {
      projectId: "project-a",
      organizationId: "org-a",
      spaceId: "space-a"
    });

    assert.ok(result);
    assert.deepEqual(result.runs.map((item) => item.runId), ["run-match"]);
    assert.equal(result.runs[0]?.status, "failure");
    assert.equal(result.runs[0]?.durationMs, 1_000);
    assert.equal(result.runs[0]?.failureType, "rate_limit");
    assert.deepEqual(result.capabilities.unsupportedFilters, []);
    assert.equal(result.capabilities.callerCoverage, "partial");
    assert.deepEqual(result.runs[0]?.caller, {
      resourceType: "runtime-workshop",
      resourceId: "workshop-one",
      projectId: "project-a"
    });
    assert.deepEqual(requestedFilters, [{
      projectId: "project-a",
      organizationId: "org-a",
      spaceId: "space-a",
      functionId: "logic-quality"
    }]);
  });

  it("does not block an ontology-only graph on Logic run history", async () => {
    const base = fakeRuntimeWithLineageDependencies([], []);
    let runReads = 0;
    const runtime = {
      ...base,
      capabilities: {
        getService: (name: string) => {
          if (name === "logic") {
            return {
              listFunctions: async () => [],
              listDrafts: async () => [],
              listRuns: async () => {
                runReads += 1;
                throw new Error("Logic history should not be queried for an ontology-only graph");
              }
            };
          }
          return base.capabilities.getService(name as never);
        }
      }
    } as unknown as PlatformRuntime;

    const result = await createWorkflowLineageService(runtime, fakePersistence([])).lineage(
      "en-US",
      { projectId: "project-a" }
    );

    assert.equal(result.ok, true);
    assert.equal(runReads, 0);
    assert.doesNotMatch(result.provenance.diagnostics.join("\n"), /Logic run history/);
  });

  it("localizes workflow history instead of returning English-only audit labels", async () => {
    const service = createWorkflowLineageService(
      fakeRuntimeWithLineageDependencies([], []),
      fakePersistence([])
    );

    const zh = await service.lineage("zh-CN", { projectId: "project-a" });
    const en = await service.lineage("en-US", { projectId: "project-a" });

    assert.deepEqual(zh.history.map((item) => item.title), [
      "评审视图已准备",
      "分支资源已解析",
      "关系快照已生成"
    ]);
    assert.deepEqual(en.history.map((item) => item.title), [
      "Review prepared",
      "Branch resources resolved",
      "Snapshot generated"
    ]);
  });

  it("does not cap workflow branch resources at the first Foundry Config draft page", async () => {
    const foundryConfigFilters: unknown[] = [];
    const service = createWorkflowLineageService(
      fakeRuntimeWithFoundryConfigDrafts(
        Array.from({ length: 620 }, (_, index) => foundryConfigDraft(`draft-${String(index).padStart(3, "0")}`)),
        foundryConfigFilters
      ),
      fakePersistence([])
    );

    const result = await service.lineage("en-US", { projectId: "project-a" });

    assert.equal(result.branchResources.length, 620);
    assert.equal(result.stats.resources, 620);
    assert.equal(foundryConfigFilters.length, 2);
    assert.deepEqual(foundryConfigFilters[0], {
      limit: 500,
      projectId: "project-a"
    });
    assert.equal(typeof (foundryConfigFilters[1] as { cursor?: unknown }).cursor, "string");
    assert.deepEqual(
      { ...(foundryConfigFilters[1] as Record<string, unknown>), cursor: "cursor" },
      {
        limit: 500,
        projectId: "project-a",
        cursor: "cursor"
      }
    );
  });

  it("fails closed when the workflow branch draft cursor does not advance", async () => {
    const foundryConfigFilters: unknown[] = [];
    const base = fakeRuntimeWithLineageDependencies([], foundryConfigFilters);
    const stalledPage = Array.from({ length: 500 }, (_, index) =>
      foundryConfigDraft(`draft-stalled-${String(index).padStart(3, "0")}`)
    );
    const runtime = {
      ...base,
      capabilities: {
        getService: (name: string) => name === "foundryConfig"
          ? {
              listDrafts: async (filters: unknown) => {
                foundryConfigFilters.push(filters);
                return stalledPage;
              }
            }
          : base.capabilities.getService(name as never)
      }
    } as unknown as PlatformRuntime;
    const service = createWorkflowLineageService(runtime, fakePersistence([]));

    await assert.rejects(
      service.lineage("en-US", { projectId: "project-a" }),
      /workflow lineage branch draft pagination cursor did not advance/
    );
    assert.equal(foundryConfigFilters.length, 2);
  });

  it("projects real Workshop draft and publication identities instead of a generic application node", async () => {
    const service = createWorkflowLineageService(fakeRuntimeWithWorkshopDrafts(), fakePersistence([]));

    const result = await service.lineage("en-US", { projectId: "project-a" });
    const workshopNodes = result.nodes.filter((node) => node.kind === "workshop");

    assert.deepEqual(workshopNodes.map((node) => node.id), ["workshop-orders", "workshop-quality"]);
    assert.equal(workshopNodes.some((node) => node.id === "app-workshop"), false);
    assert.equal(workshopNodes[0]?.branchState, "changed");
    assert.equal(workshopNodes[1]?.branchState, "live");
    assert.deepEqual(
      workshopNodes.map((node) => (node.payload as { workflowLineagePublication?: { state?: string } }).workflowLineagePublication?.state),
      ["unpublished_changes", "latest_published"]
    );
    const functionUpgrades = (workshopNodes[0]?.payload as {
      workflowLineageFunctionUpgrades?: Array<{ functionId?: string; compatibility?: string; canUpgrade?: boolean }>;
    }).workflowLineageFunctionUpgrades;
    assert.deepEqual(functionUpgrades?.map((upgrade) => ({
      functionId: upgrade.functionId,
      compatibility: upgrade.compatibility,
      canUpgrade: upgrade.canUpgrade
    })), [
      { functionId: "logic.orders.lookup", compatibility: "compatible", canUpgrade: true },
      { functionId: "logic.orders.submit", compatibility: "breaking", canUpgrade: true }
    ]);
    assert.deepEqual(
      result.edges
        .filter((edge) => edge.to === "workshop-orders")
        .map((edge) => ({
          from: edge.from,
          relationType: edge.relationType,
          sourceContract: edge.provenance.sourceContract,
          confidence: edge.provenance.confidence
        }))
        .sort((left, right) => left.from.localeCompare(right.from)),
      [{
        from: "aip-logic-orders-lookup",
        relationType: "workshop_uses_function",
        sourceContract: "workshop.draft.payload.widgets.configuration.functionId",
        confidence: "declared"
      }, {
        from: "aip-logic-orders-submit",
        relationType: "workshop_uses_function",
        sourceContract: "workshop.draft.payload.widgets.configuration.functionId",
        confidence: "declared"
      }]
    );
  });

  it("keeps a published Workshop app visible when its editable draft is gone", async () => {
    const service = createWorkflowLineageService(fakeRuntimeWithPublishedOnlyWorkshop(), fakePersistence([]));

    const result = await service.lineage("en-US", { projectId: "project-a" });
    const publishedOnly = result.nodes.find((node) => node.id === "workshop-archived");

    assert.equal(publishedOnly?.kind, "workshop");
    assert.equal(publishedOnly?.status, "ready");
    assert.equal(publishedOnly?.branchState, "live");
    assert.equal(publishedOnly?.provenance.sourceContract, "workshop.published_apps");
  });

  it("projects governed Action Type draft identity and source payload for real bulk criteria updates", async () => {
    const service = createWorkflowLineageService(fakeRuntimeWithGovernedActionDraft(), fakePersistence([]));

    const result = await service.lineage("en-US", { projectId: "project-a" });
    const actionNode = result.nodes.find((node) => node.id === "action-inspect-part");
    const logicNode = result.nodes.find((node) => node.id === "aip-logic-inspect-part");
    const objectNode = result.nodes.find((node) => node.id === "ontology-Part");
    const partNumberProvenance = objectNode?.provenance.properties?.find((property) => property.propertyId === "partNumber");
    const modelReplacement = (logicNode?.payload as {
      workflowLineageModelReplacement?: { draftId?: string; modelIds?: string[]; canReplaceModels?: boolean };
    } | undefined)?.workflowLineageModelReplacement;
    const governance = (actionNode?.payload as {
      workflowLineageGovernance?: {
        actionTypeId?: string;
        sourceDraftId?: string;
        sourceDraftStatus?: string;
        projectId?: string;
        canUpdateSubmissionCriteria?: boolean;
        sourcePayload?: Record<string, unknown>;
        functionUpgrade?: Record<string, unknown>;
      };
    } | undefined)?.workflowLineageGovernance;
    const actionFunction = (actionNode?.payload as {
      workflowLineageActionFunction?: { id?: string; source?: { code?: string } };
    } | undefined)?.workflowLineageActionFunction;

    assert.equal(actionNode?.kind, "action");
    assert.equal(actionNode?.branchState, "live");
    assert.equal(actionFunction?.id, "logic.inspect-part");
    assert.equal(actionFunction?.source?.code, "return inspectPart(inputs);");
    assert.deepEqual(actionNode?.actionRule, {
      classification: "runs_function",
      rules: ["runs_function"],
      sourceContract: "ontology.action_type.draft"
    });
    assert.equal(logicNode?.kind, "aip");
    assert.equal(logicNode?.resourceId, "logic-inspect-part-resource");
    assert.equal(modelReplacement?.draftId, "logic-inspect-part-draft");
    assert.equal(modelReplacement?.canReplaceModels, true);
    assert.deepEqual(modelReplacement?.modelIds, ["model-old"]);
    assert.equal(result.edges.some((edge) => edge.from === "action-inspect-part" && edge.to === "aip-logic-inspect-part"), true);
    assert.equal(partNumberProvenance?.sourceField, "PART_NO");
    assert.equal(partNumberProvenance?.usageCount, 2);
    assert.equal(partNumberProvenance?.sourceNodeIds.length, 0);
    assert.deepEqual(
      partNumberProvenance?.usages.map((usage) => ({ nodeId: usage.nodeId, paths: usage.paths })),
      [
        { nodeId: "ontology-Part", paths: ["primaryKey"] },
        { nodeId: "aip-logic-inspect-part", paths: ["blocks[0].semanticSearch.propertyId"] }
      ]
    );
    assert.deepEqual(governance, {
      actionTypeId: "inspect-part",
      sourceDraftId: "action-inspect-part-v1",
      sourceDraftStatus: "published",
      sourceRevision: 4,
      projectId: "project-a",
      resourceId: "inspect-part-resource",
      resourceType: "action-type",
      resourceName: "Inspect Part",
      sourcePayload: {
        id: "inspect-part",
        title: "Inspect Part",
        submissionCriteria: {
          scope: "organization",
          submitterMode: "everyone_in_scope",
          approvalRequired: true,
          submittingActions: "visible_to_submitters"
        },
        executor: {
          name: "logic_function",
          supported: true,
          function: {
            functionId: "logic.inspect-part",
            version: "1.0.0",
            autoUpgrade: false
          }
        }
      },
      functionUpgrade: {
        functionId: "logic.inspect-part",
        currentVersion: "1.0.0",
        latestVersion: "2.0.0",
        latestTitle: "Inspect Part Logic",
        autoUpgrade: false,
        canUpgrade: true
      },
      canUpdateSubmissionCriteria: true
    });
  });

  it("does not project action types that have no Workshop object binding", async () => {
    const base = fakeRuntimeWithGovernedActionDraft();
    const baseGetService = base.capabilities.getService.bind(base.capabilities);
    const actionService = baseGetService("actions");
    assert.ok(actionService);
    const actionRegistry = actionService.registry();
    const boundAction = actionRegistry.actionTypes[0];
    assert.ok(boundAction);
    const unboundAction = {
      ...boundAction,
      id: "unbound-action",
      objectTypes: [],
      ontology: { primaryObjectType: "", affectedObjectTypes: [], effectObjectTypes: [] },
      requiredToolboxes: []
    };
    const runtime = {
      ...base,
      capabilities: {
        getService: (name: string) => name === "actions"
          ? {
              registry: () => ({ ...actionRegistry, actionTypes: [...actionRegistry.actionTypes, unboundAction] }),
              registryForScope: () => ({ ...actionRegistry, actionTypes: [...actionRegistry.actionTypes, unboundAction] })
            }
          : baseGetService(name as never)
      }
    } as unknown as PlatformRuntime;
    const service = createWorkflowLineageService(runtime, fakePersistence([]));

    const result = await service.lineage("en-US", { projectId: "project-a" });

    assert.equal(result.nodes.some((node) => node.id === "action-unbound-action"), false);
    assert.equal(result.nodes.some((node) => node.id === "action-inspect-part"), true);
  });

  it("does not hide dependency service failures behind fallback lineage", async () => {
    const service = createWorkflowLineageService(
      fakeRuntimeWithFailingLineageDependency(),
      fakePersistence([])
    );

    await assert.rejects(
      () => service.lineage("en-US", { projectId: "project-a" }),
      /data connection unavailable/
    );
  });


  it("scopes relationship persistence keys and event payloads by project id", async () => {
    const writes: PlatformPersistenceWriteOperation[][] = [];

    await upsertWorkflowLineageRelationship(
      "runtime-1",
      { from: "source-node", to: "target-node", relationType: "feeds" },
      "editor",
      { validNodeIds: new Set(["source-node", "target-node"]) },
      fakePersistence(writes),
      { projectId: "project-a" }
    );

    const batch = writes[0] ?? [];
    const valueOperation = batch.find((operation) => operation.kind === "workflow-lineage.relationships.upsert");
    const relationshipOperation = batch.find((operation) => operation.kind === "workflow-lineage.relationship-state.upsert");
    const eventOperation = batch.find((operation) => operation.kind === "event.append");
    const datasetKernelTransaction = batch.find((operation) => operation.kind === "transaction.append");
    assert.equal(valueOperation?.kind, "workflow-lineage.relationships.upsert");
    assert.equal(relationshipOperation?.kind, "workflow-lineage.relationship-state.upsert");
    assert.equal(eventOperation?.kind, "event.append");
    assert.equal(datasetKernelTransaction?.kind, "transaction.append");
    if (
      valueOperation?.kind !== "workflow-lineage.relationships.upsert"
      || relationshipOperation?.kind !== "workflow-lineage.relationship-state.upsert"
      || eventOperation?.kind !== "event.append"
      || datasetKernelTransaction?.kind !== "transaction.append"
    ) {
      throw new Error("expected relationship value, state, event, and DatasetKernel writes");
    }
    assert.equal(valueOperation.snapshot.organizationId, "platform");
    assert.equal(valueOperation.snapshot.spaceId, "platform-default");
    assert.equal(valueOperation.snapshot.runtimeId, "org:platform::space:platform-default::project:project-a::runtime:runtime-1");
    assert.equal(valueOperation.snapshot.projectId, "project-a");
    assert.equal(relationshipOperation.state.organizationId, "platform");
    assert.equal(relationshipOperation.state.spaceId, "platform-default");
    assert.equal(relationshipOperation.state.runtimeId, "org:platform::space:platform-default::project:project-a::runtime:runtime-1");
    assert.match(relationshipOperation.state.relationshipId, /^custom-/);
    assert.equal(relationshipOperation.state.projectId, "project-a");
    assert.equal(eventOperation.event.organizationId, "platform");
    assert.equal(eventOperation.event.spaceId, "platform-default");
    assert.equal(eventOperation.event.recordId, "org:platform::space:platform-default::project:project-a::runtime:runtime-1");
    assert.equal(eventOperation.event.payload.runtimeId, "runtime-1");
    assert.equal(eventOperation.event.payload.organizationId, "platform");
    assert.equal(eventOperation.event.payload.projectId, "project-a");
    assert.equal(datasetKernelTransaction.transaction.transactionId, `dataset-kernel:workflow_lineage:${valueOperation.snapshot.runtimeId}@${valueOperation.snapshot.updatedAt}`);
  });

  it("rejects authenticated users without workflow lineage write access", async () => {
    const service = createWorkflowLineageService(fakeRuntime(), fakePersistence([]));

    await assert.rejects(
      () => service.saveSettings({ workflowName: "Blocked" }, readOnlyUser()),
      { status: 403 }
    );
    await assert.rejects(
      () => service.saveSettings(
        { workflowName: "Legacy role blocked" },
        { ...readOnlyUser(), roles: ["admin", "platform-admin"] }
      ),
      { status: 403 }
    );
  });

  it("lists relationship query responses through the service boundary", async () => {
    const service = createWorkflowLineageService(fakeRuntime(), fakePersistence([]));

    const result = await service.relationships({
      includeDeleted: true,
      limit: 5
    });

    assert.equal(result.ok, true);
    assert.equal(result.runtimeId, "runtime-1");
    assert.equal(result.query?.includeDeleted, true);
    assert.equal(result.query?.limit, 5);
    assert.deepEqual(result.relationships.relationships, []);
    assert.deepEqual(result.relationshipRecords, []);
    assert.equal(result.kernel?.dataset?.datasetId, "workflow-lineage:runtime-1");
    assert.equal(result.kernel?.activeView?.rowCount, 0);
    assert.deepEqual(result.kernel?.lineage?.upstream.map((ref) => ref.provider), ["workflow_lineage"]);
    assertWorkflowLineageReadSurface(result.storage, {
      source: "workflow_lineage_relationships",
      surfaceId: "workflow-lineage.relationships",
      readerId: "workflow-lineage.relationships.read"
    });
    const relationshipsKernelRead = result.storage?.kernelRead;
    assert.ok(relationshipsKernelRead);
    assert.equal(relationshipsKernelRead.kind, "workflow_lineage_dataset_kernel_read_diagnostic");
    assert.equal(relationshipsKernelRead.datasetId, "workflow-lineage:runtime-1");
    assert.equal(relationshipsKernelRead.status, "missing_active_view");
    assert.equal(relationshipsKernelRead.recommendedAction, "refresh_materialization");
    assert.equal(relationshipsKernelRead.failedProofStep, "active_view");
    assert.equal("proofChain" in relationshipsKernelRead, false);
  });

  it("does not cap relationship history fallback at the first overlay query window", async () => {
    const persistence = fakePersistence([]);
    const relationshipPageCalls: Array<{ limit?: number; cursor?: { updatedAt: string; id: string } }> = [];
    const newerStates: PlatformWorkflowLineageRelationshipState[] = Array.from({ length: 1000 }, (_, index) => ({
      version: 1,
      runtimeId: "org:platform::space:platform-default::project:project-a::runtime:runtime-1",
      projectId: "project-a",
      relationshipId: `newer-${String(index).padStart(3, "0")}`,
      state: "active",
      relationship: {
        id: `newer-${String(index).padStart(3, "0")}`,
        from: "source-node",
        to: `target-${index}`,
        relationType: "feeds",
        updatedAt: "2026-06-21T00:00:00.000Z",
        updatedBy: "editor"
      },
      updatedAt: "2026-06-21T00:00:00.000Z",
      updatedBy: "editor"
    }));
    const targetState: PlatformWorkflowLineageRelationshipState = {
      version: 1,
      runtimeId: "org:platform::space:platform-default::project:project-a::runtime:runtime-1",
      projectId: "project-a",
      relationshipId: "target-edge",
      state: "active",
      relationship: {
        id: "target-edge",
        from: "source-node",
        to: "target-node",
        relationType: "feeds",
        updatedAt: "2026-06-20T00:00:00.000Z",
        updatedBy: "editor"
      },
      updatedAt: "2026-06-20T00:00:00.000Z",
      updatedBy: "editor"
    };
    const states = [...newerStates, targetState].sort((left, right) =>
      right.updatedAt.localeCompare(left.updatedAt) || right.relationshipId.localeCompare(left.relationshipId)
    );
    persistence.workflowLineage!.listRelationshipStatesPage = async (_namespace, _runtimeId, _scope, options = {}) => {
      relationshipPageCalls.push({ limit: options.limit, cursor: options.cursor });
      const remaining = states.filter((state) => !options.cursor
        || state.updatedAt < options.cursor.updatedAt
        || (state.updatedAt === options.cursor.updatedAt && state.relationshipId < options.cursor.id));
      const limit = options.limit ?? 1000;
      const page = remaining.slice(0, limit);
      const last = remaining.length > limit ? page.at(-1) : undefined;
      return {
        states: page,
        ...(last ? { nextCursor: { updatedAt: last.updatedAt, id: last.relationshipId } } : {})
      };
    };
    const service = createWorkflowLineageService(fakeRuntime(), persistence);

    const result = await service.relationshipHistory("target-edge", 10, { projectId: "project-a" });

    assert.equal(result.ok, true);
    assert.equal(result.history.length, 1);
    assert.equal(result.history[0]?.relationshipId, "target-edge");
    assert.equal(result.history[0]?.relationship?.from, "source-node");
    assert.deepEqual(relationshipPageCalls, [
      { limit: 1000, cursor: undefined },
      { limit: 1000, cursor: { updatedAt: "2026-06-21T00:00:00.000Z", id: "newer-000" } }
    ]);
  });

  it("confirms relationship reads from persisted dataset kernel active views", async () => {
    const persistence = createMemoryPlatformPersistence();
    const generatedAt = "2026-06-21T00:00:00.000Z";
    const writeProjection = platformDatasetKernelWriteProjectionFromWorkflowLineageRebuild({
      generatedAt,
      runtimeId: "runtime-1",
      projectId: "project-a",
      snapshotId: "workflow-lineage-snapshot-one",
      relationships: {
        relationships: [{
          id: "edge-one",
          from: "source-node",
          to: "target-node",
          relationType: "feeds",
          updatedAt: generatedAt,
          updatedBy: "worker"
        }],
        removedEdgeIds: [],
        updatedAt: generatedAt,
        updatedBy: "worker"
      }
    });
    await appendPlatformDatasetKernelProjectionTestEntry(persistence, writeProjection, {
      organizationId: "platform",
      spaceId: "platform-default",
      createdAt: generatedAt
    });
    const service = createWorkflowLineageService(fakeRuntime(), persistence);

    const result = await service.relationships(undefined, {
      projectId: "project-a",
      organizationId: "platform",
      spaceId: "platform-default"
    });

    assert.equal(result.storage?.activeView?.dataset.datasetId, "workflow-lineage:project-a:runtime-1");
    assert.equal(result.storage?.activeView?.transactionId, "workflow-lineage-snapshot-one");
    const confirmedKernelRead = result.storage?.kernelRead;
    assert.ok(confirmedKernelRead);
    assert.equal(confirmedKernelRead.kind, "workflow_lineage_dataset_kernel_read_diagnostic");
    assert.equal(confirmedKernelRead.datasetId, "workflow-lineage:project-a:runtime-1");
    assert.equal(confirmedKernelRead.status, "ready");
    assert.equal(confirmedKernelRead.recommendedAction, "serve_current_view");
    assert.equal(confirmedKernelRead.activeViewTransactionId, "workflow-lineage-snapshot-one");
    assert.equal(confirmedKernelRead.ledgerTransactionId, "dataset-kernel:workflow_lineage:workflow-lineage-snapshot-one");
    assert.equal(result.kernel?.activeView?.transactionId, result.storage?.activeView?.transactionId);
    assert.equal(result.kernel?.activeView?.rowCount, 1);

    const schemaGovernance = await listPlatformDatasetKernelPrimitiveTestRecords(persistence, "schema_governance", {
      organizationId: "platform",
      spaceId: "platform-default",
      provider: "workflow_lineage",
      limit: 10
    });
    assert.deepEqual(schemaGovernance.map((record) => {
      assert.equal("schemaVersion" in record.payload, true);
      return (record.payload as { schemaVersion: string }).schemaVersion;
    }), ["workflow-lineage.relationships.v1"]);
  });

  it("confirms projection rebuilds from persisted dataset kernel active views", async () => {
    const persistence = createMemoryPlatformPersistence();
    persistence.workflowLineage = {
      async getSettings() {
        return null;
      },
      async getRelationshipsSnapshot() {
        return null;
      },
      async listRelationshipStates() {
        return [];
      },
      async listRemovedEdgeStates() {
        return [];
      },
      async listRelationshipHistory() {
        return [];
      },
      async listRelationshipStatesPage() {
        return {
          states: [{
            version: 1,
            runtimeId: "org:platform::space:platform-default::project:project-a::runtime:runtime-1",
            organizationId: "platform",
            spaceId: "platform-default",
            projectId: "project-a",
            relationshipId: "custom-edge",
            state: "active",
            relationship: {
              id: "custom-edge",
              from: "source-node",
              to: "target-node",
              relationType: "feeds",
              updatedAt: "2026-06-20T00:00:00.000Z",
              updatedBy: "editor"
            },
            updatedAt: "2026-06-20T00:00:00.000Z",
            updatedBy: "editor"
          }],
          nextCursor: undefined
        };
      },
      async listRemovedEdgeStatesPage() {
        return {
          states: [],
          nextCursor: undefined
        };
      }
    } as NonNullable<PlatformPersistenceService["workflowLineage"]>;
    const service = createWorkflowLineageService(fakeRuntime(), persistence);

    const result = await service.rebuildProjection?.({
      projectId: "project-a",
      organizationId: "platform",
      spaceId: "platform-default"
    }, { actor: "worker-one" });
    assert.ok(result);
    const writeProjection = result.writeProjection;
    const activeView = result.activeView;
    const publishReceipt = result.publishReceipt;
    assert.ok(writeProjection);
    assert.ok(activeView);
    assert.ok(publishReceipt);
    const activeViews = await listPlatformDatasetKernelActiveViewTestRecords(persistence, {
      namespace: "default",
      datasetId: "workflow-lineage:project-a:runtime-1",
      transactionId: result.snapshotId,
      organizationId: "platform",
      spaceId: "platform-default",
      limit: 1
    });

    assert.equal(writeProjection.activeView.transactionId, result.snapshotId);
    assert.equal(activeView.transactionId, result.snapshotId);
    assert.deepEqual(activeView, activeViews[0]?.payload);
    assert.equal(publishReceipt.kind, "platform_dataset_kernel_projection_publish_receipt");
    assert.equal(publishReceipt.provider, "workflow_lineage");
    assert.equal(publishReceipt.transactionId, result.snapshotId);
    const receiptActiveView = publishReceipt.activeView;
    assert.ok(receiptActiveView);
    assert.equal(receiptActiveView.transactionId, result.snapshotId);
  });

  it("keeps Workflow Lineage DatasetKernel active views isolated by tenant", async () => {
    const persistence = createMemoryPlatformPersistence();
    const updatedAt = "2026-06-20T00:00:00.000Z";
    persistence.workflowLineage = {
      async getSettings() {
        return null;
      },
      async getRelationshipsSnapshot() {
        return null;
      },
      async listRelationshipStates() {
        return [];
      },
      async listRemovedEdgeStates() {
        return [];
      },
      async listRelationshipHistory() {
        return [];
      },
      async listRelationshipStatesPage(_namespace, runtimeId, scope) {
        const tenantScope = (scope ?? {}) as { organizationId?: string; spaceId?: string; projectId?: string };
        return {
          states: [{
            version: 1,
            runtimeId,
            organizationId: tenantScope.organizationId,
            spaceId: tenantScope.spaceId,
            projectId: tenantScope.projectId,
            relationshipId: `custom-edge-${tenantScope.organizationId}`,
            state: "active",
            relationship: {
              id: `custom-edge-${tenantScope.organizationId}`,
              from: "source-node",
              to: "target-node",
              relationType: "feeds",
              updatedAt,
              updatedBy: "worker"
            },
            updatedAt,
            updatedBy: "worker"
          }],
          nextCursor: undefined
        };
      },
      async listRemovedEdgeStatesPage() {
        return {
          states: [],
          nextCursor: undefined
        };
      }
    } as NonNullable<PlatformPersistenceService["workflowLineage"]>;
    const service = createWorkflowLineageService(fakeRuntime(), persistence);
    const tenantA = { projectId: "project-a", organizationId: "org-lineage-a", spaceId: "space-lineage-a" };
    const tenantB = { projectId: "project-a", organizationId: "org-lineage-b", spaceId: "space-lineage-b" };

    const rebuiltA = await service.rebuildProjection?.(tenantA, { actor: "worker-a" });
    const rebuiltB = await service.rebuildProjection?.(tenantB, { actor: "worker-b" });
    assert.ok(rebuiltA);
    assert.ok(rebuiltB);
    const writeProjectionA = rebuiltA.writeProjection;
    const writeProjectionB = rebuiltB.writeProjection;
    assert.ok(writeProjectionA);
    assert.ok(writeProjectionB);
    const readA = await service.relationships(undefined, tenantA);
    const readB = await service.relationships(undefined, tenantB);
    const ledgerA = await listPlatformDatasetKernelProjectionTestEntries(persistence, {
      namespace: "default",
      organizationId: tenantA.organizationId,
      spaceId: tenantA.spaceId
    });
    const ledgerB = await listPlatformDatasetKernelProjectionTestEntries(persistence, {
      namespace: "default",
      organizationId: tenantB.organizationId,
      spaceId: tenantB.spaceId
    });
    const activeViewsA = await listPlatformDatasetKernelActiveViewTestRecords(persistence, {
      namespace: "default",
      datasetId: "workflow-lineage:project-a:runtime-1",
      organizationId: tenantA.organizationId,
      spaceId: tenantA.spaceId,
      limit: 10
    });
    const activeViewsB = await listPlatformDatasetKernelActiveViewTestRecords(persistence, {
      namespace: "default",
      datasetId: "workflow-lineage:project-a:runtime-1",
      organizationId: tenantB.organizationId,
      spaceId: tenantB.spaceId,
      limit: 10
    });
    const publishReceiptA = rebuiltA.publishReceipt;
    const publishReceiptB = rebuiltB.publishReceipt;
    assert.ok(publishReceiptA);
    assert.ok(publishReceiptB);

    assert.equal(writeProjectionA.activeView.dataset.datasetId, "workflow-lineage:project-a:runtime-1");
    assert.equal(writeProjectionB.activeView.dataset.datasetId, "workflow-lineage:project-a:runtime-1");
    assert.equal(publishReceiptA.status, "published");
    assert.equal(publishReceiptB.status, "published");
    assert.equal(readA.storage?.activeView?.transactionId, rebuiltA.snapshotId);
    assert.equal(readB.storage?.activeView?.transactionId, rebuiltB.snapshotId);
    assert.equal(readA.kernel?.activeView?.transactionId, rebuiltA.snapshotId);
    assert.equal(readB.kernel?.activeView?.transactionId, rebuiltB.snapshotId);
    assert.deepEqual(ledgerA.map((entry) => entry.transactionId), [
      `dataset-kernel:workflow_lineage:${rebuiltA.snapshotId}`
    ]);
    assert.deepEqual(ledgerB.map((entry) => entry.transactionId), [
      `dataset-kernel:workflow_lineage:${rebuiltB.snapshotId}`
    ]);
    assert.equal(activeViewsA[0]?.organizationId, tenantA.organizationId);
    assert.equal(activeViewsB[0]?.organizationId, tenantB.organizationId);
    assert.deepEqual(activeViewsA.map((record) => record.payload.transactionId), [rebuiltA.snapshotId]);
    assert.deepEqual(activeViewsB.map((record) => record.payload.transactionId), [rebuiltB.snapshotId]);
  });

  it("rebuilds the workflow lineage projection snapshot from paged relationship overlays", async () => {
    const writes: PlatformPersistenceWriteOperation[][] = [];
    const persistence = fakePersistence(writes);
    const workflowLineagePersistence = persistence.workflowLineage;
    if (!workflowLineagePersistence) {
      throw new Error("expected workflow lineage persistence");
    }
    const storageRuntimeId = "org:platform::space:platform-default::project:project-a::runtime:runtime-1";
    const relationshipPageCalls: Array<{ limit?: number; cursor?: { updatedAt: string; id: string } }> = [];
    const removedEdgePageCalls: Array<{ limit?: number; cursor?: { updatedAt: string; id: string } }> = [];
    persistence.workflowLineage = {
      ...workflowLineagePersistence,
      async getRelationshipsSnapshot() {
        return {
          version: 1,
          runtimeId: storageRuntimeId,
          projectId: "project-a",
          relationships: [
            {
              id: "snapshot-edge",
              from: "source-node",
              to: "old-target",
              relationType: "feeds",
              updatedAt: "2026-06-18T00:00:00.000Z",
              updatedBy: "snapshot"
            }
          ],
          removedEdgeIds: ["generated-edge"],
          updatedAt: "2026-06-18T00:00:00.000Z",
          updatedBy: "snapshot"
        };
      },
      async listRelationshipStatesPage(_namespace: string, _runtimeId: string, _scope: unknown, options: { limit?: number; cursor?: { updatedAt: string; id: string } } = {}) {
        relationshipPageCalls.push({ limit: options.limit, cursor: options.cursor });
        if (!options.cursor) {
          return {
            states: [{
              version: 1,
              runtimeId: storageRuntimeId,
              projectId: "project-a",
              relationshipId: "snapshot-edge",
              state: "deleted",
              updatedAt: "2026-06-19T00:00:00.000Z",
              updatedBy: "editor",
              deletedAt: "2026-06-19T00:00:00.000Z"
            }],
            nextCursor: { updatedAt: "2026-06-19T00:00:00.000Z", id: "snapshot-edge" }
          };
        }
        return {
          states: [{
            version: 1,
            runtimeId: storageRuntimeId,
            projectId: "project-a",
            relationshipId: "custom-edge",
            state: "active",
            relationship: {
              id: "custom-edge",
              from: "source-node",
              to: "target-node",
              relationType: "feeds",
              updatedAt: "2026-06-20T00:00:00.000Z",
              updatedBy: "editor"
            },
            updatedAt: "2026-06-20T00:00:00.000Z",
            updatedBy: "editor"
          }]
        };
      },
      async listRemovedEdgeStatesPage(_namespace: string, _runtimeId: string, _scope: unknown, options: { limit?: number; cursor?: { updatedAt: string; id: string } } = {}) {
        removedEdgePageCalls.push({ limit: options.limit, cursor: options.cursor });
        if (!options.cursor) {
          return {
            states: [{
              version: 1,
              runtimeId: storageRuntimeId,
              projectId: "project-a",
              edgeId: "generated-edge",
              state: "inactive",
              updatedAt: "2026-06-19T00:00:00.000Z",
              updatedBy: "editor"
            }],
            nextCursor: { updatedAt: "2026-06-19T00:00:00.000Z", id: "generated-edge" }
          };
        }
        return {
          states: [{
            version: 1,
            runtimeId: storageRuntimeId,
            projectId: "project-a",
            edgeId: "generated-edge-two",
            state: "active",
            updatedAt: "2026-06-20T00:00:00.000Z",
            updatedBy: "editor"
          }]
        };
      }
    };
    const service = createWorkflowLineageService(fakeRuntime(), persistence);

    const result = await service.rebuildProjection?.({ projectId: "project-a" }, { actor: "worker-one" });

    assert.ok(result);
    const writeProjection = result.writeProjection;
    const publishReceipt = result.publishReceipt;
    assert.ok(writeProjection);
    assert.ok(publishReceipt);
    assert.equal(result.ok, true);
    assert.equal(result.relationshipCount, 1);
    assert.equal(result.removedEdgeCount, 1);
    assert.deepEqual(relationshipPageCalls, [
      { limit: 1000, cursor: undefined },
      { limit: 1000, cursor: { updatedAt: "2026-06-19T00:00:00.000Z", id: "snapshot-edge" } }
    ]);
    assert.deepEqual(removedEdgePageCalls, [
      { limit: 1000, cursor: undefined },
      { limit: 1000, cursor: { updatedAt: "2026-06-19T00:00:00.000Z", id: "generated-edge" } }
    ]);
    assert.equal(result.storageRuntimeId, storageRuntimeId);
    assert.equal(writeProjection.projectionPlan.status, "ready");
    assert.equal(writeProjection.transactions[0]?.transactionId, result.snapshotId);
    assert.equal(writeProjection.transactions[0]?.operation, "snapshot");
    assert.equal(writeProjection.activeView.transactionId, result.snapshotId);
    assert.equal(writeProjection.activeView.rowCount, 2);
    assert.equal(publishReceipt.kind, "platform_dataset_kernel_projection_publish_receipt");
    assert.equal(publishReceipt.status, "published");
    assert.equal(publishReceipt.provider, "workflow_lineage");
    assert.equal(publishReceipt.transactionId, result.snapshotId);
    assert.equal(publishReceipt.ledgerTransactionId, `dataset-kernel:workflow_lineage:${result.snapshotId}`);
    assert.equal(publishReceipt.rowEventCount, 2);
    assert.deepEqual(writeProjection.rowEvents.map((event) => event.operation), ["upsert", "delete"]);
    assert.deepEqual(writeProjection.rowEvents.map((event) => event.transactionId), [
      result.snapshotId,
      result.snapshotId
    ]);
    const batch = writes[0] ?? [];
    assert.deepEqual(batch.map((operation) => operation.kind), [
      "workflow-lineage.relationships.upsert",
      "event.append",
      "transaction.append",
      "record.upsert",
      "record.upsert",
      "record.upsert",
      "record.upsert",
      "record.upsert",
      "record.upsert"
    ]);
    const snapshot = batch.find((operation) => operation.kind === "workflow-lineage.relationships.upsert");
    const event = batch.find((operation) => operation.kind === "event.append");
    const datasetKernelTransaction = batch.find((operation) => operation.kind === "transaction.append");
    assert.equal(snapshot?.kind, "workflow-lineage.relationships.upsert");
    assert.equal(event?.kind, "event.append");
    assert.equal(datasetKernelTransaction?.kind, "transaction.append");
    if (snapshot?.kind !== "workflow-lineage.relationships.upsert" || event?.kind !== "event.append") {
      throw new Error("expected projection snapshot and rebuild event writes");
    }
    if (datasetKernelTransaction?.kind !== "transaction.append") {
      throw new Error("expected DatasetKernel projection transaction write");
    }
    assert.deepEqual(snapshot.snapshot.relationships.map((relationship) => relationship.id), ["custom-edge"]);
    assert.deepEqual(snapshot.snapshot.removedEdgeIds, ["generated-edge-two"]);
    assert.equal(snapshot.snapshot.projectId, "project-a");
    assert.equal(event.event.eventType, "workflow-lineage.projection.rebuilt");
    assert.equal(event.event.payload.updatedBy, "worker-one");
    assert.equal(datasetKernelTransaction.transaction.transactionId, `dataset-kernel:workflow_lineage:${result.snapshotId}`);
  });

  it("compacts workflow lineage overlay rows only after a snapshot exists", async () => {
    const writes: PlatformPersistenceWriteOperation[][] = [];
    const persistence = fakePersistence(writes);
    const workflowLineagePersistence = persistence.workflowLineage;
    if (!workflowLineagePersistence) {
      throw new Error("expected workflow lineage persistence");
    }
    const compactCalls: unknown[] = [];
    const storageRuntimeId = "org:platform::space:platform-default::project:project-a::runtime:runtime-1";
    persistence.workflowLineage = {
      ...workflowLineagePersistence,
      async getRelationshipsSnapshot() {
        return {
          version: 1,
          runtimeId: storageRuntimeId,
          projectId: "project-a",
          relationships: [],
          removedEdgeIds: [],
          updatedAt: "2026-06-20T00:00:00.000Z",
          updatedBy: "snapshot"
        };
      },
      async compactRelationshipOverlays(namespace, runtimeId, tenantScope, options) {
        compactCalls.push({ namespace, runtimeId, tenantScope, options });
        return {
          relationshipRowsDeleted: 4,
          removedEdgeRowsDeleted: 2,
          updatedAtThrough: options.updatedAtThrough
        };
      }
    };
    const service = createWorkflowLineageService(fakeRuntime(), persistence);

    const result = await service.compactProjection?.({ projectId: "project-a" }, { actor: "worker-one", limit: 100 });

    assert.equal(result?.ok, true);
    assert.equal(result?.relationshipRowsDeleted, 4);
    assert.equal(result?.removedEdgeRowsDeleted, 2);
    assert.deepEqual(compactCalls, [{
      namespace: "default",
      runtimeId: storageRuntimeId,
      tenantScope: {
        organizationId: "platform",
        spaceId: "platform-default",
        projectId: "project-a"
      },
      options: {
        updatedAtThrough: "2026-06-20T00:00:00.000Z",
        limit: 100
      }
    }]);
    const eventBatch = writes[0] ?? [];
    const event = eventBatch.find((operation) => operation.kind === "event.append");
    assert.equal(event?.kind, "event.append");
    if (event?.kind !== "event.append") {
      throw new Error("expected compaction event write");
    }
    assert.equal(event.event.eventType, "workflow-lineage.projection.compacted");
    assert.equal(event.event.payload.relationshipRowsDeleted, 4);
    assert.equal(event.event.payload.removedEdgeRowsDeleted, 2);
    assert.equal(event.event.payload.compactedBy, "worker-one");
  });

  it("resolves the runtime lazily for preset and plugin service composition", async () => {
    let runtimeReads = 0;
    const service = createWorkflowLineageService(() => {
      runtimeReads += 1;
      return fakeRuntime("runtime-lazy");
    }, fakePersistence([]));

    assert.equal(runtimeReads, 0);

    const result = await service.relationships();

    assert.equal(result.runtimeId, "runtime-lazy");
    assert.equal(runtimeReads, 1);
  });

  it("projects measured Logic model requests, token usage, rate limits, and model nodes", async () => {
    const service = createWorkflowLineageService(fakeRuntimeWithAipUsage(), fakePersistence([]));

    const result = await service.lineage("en-US", { projectId: "project-a" });

    const logicNode = result.nodes.find((node) => node.id === "aip-logic-quality-check");
    const modelNode = result.nodes.find((node) => node.id === "model-model-quality-v1");
    assert.ok(logicNode);
    assert.ok(modelNode);
    const logicPayload = logicNode.payload as { workflowLineageLogic?: { usage?: Record<string, unknown> } };
    const modelPayload = modelNode.payload as {
      workflowLineageAipUsage?: Record<string, unknown>;
      workflowLineageModel?: Record<string, unknown>;
    };
    assert.equal(logicPayload.workflowLineageLogic?.usage?.attemptedRequests, 2);
    assert.equal(logicPayload.workflowLineageLogic?.usage?.successfulRequests, 1);
    assert.equal(logicPayload.workflowLineageLogic?.usage?.rateLimitedRequests, 1);
    assert.equal(logicPayload.workflowLineageLogic?.usage?.attemptedTokens, 35);
    assert.equal(logicPayload.workflowLineageLogic?.usage?.successfulTokens, 30);
    assert.equal(logicPayload.workflowLineageLogic?.usage?.rateLimitedTokens, 5);
    assert.equal(modelPayload.workflowLineageAipUsage?.sourceContract, "logic.run_history");
    assert.equal(modelPayload.workflowLineageModel?.provider, "openai");
    assert.equal(modelPayload.workflowLineageModel?.contextWindow, 128_000);
    assert.equal(modelPayload.workflowLineageModel?.updatedBy, "model-admin");
    assert.equal(result.edges.some((edge) => edge.from === logicNode.id && edge.to === modelNode.id && edge.relationType === "logic_uses_language_model"), true);
  });

  it("keeps the complete ontology object catalog available for graph search", async () => {
    const service = createWorkflowLineageService(fakeRuntimeWithOntologyCatalog(7), fakePersistence([]));

    const result = await service.lineage("en-US", { projectId: "project-a" });

    assert.deepEqual(
      result.nodes.filter((node) => node.kind === "ontology").map((node) => node.id),
      Array.from({ length: 7 }, (_, index) => `ontology-Object${index + 1}`)
    );
  });

  it("preserves the Ontology-configured icon on object nodes", async () => {
    const service = createWorkflowLineageService(fakeRuntimeWithOntologyCatalog(1), fakePersistence([]));

    const result = await service.lineage("en-US", { projectId: "project-a" });

    assert.equal(result.nodes.find((node) => node.id === "ontology-Object1")?.icon, "box");
  });

  it("keeps graph node ids unique when an ontology registry repeats a resource", async () => {
    const service = createWorkflowLineageService(fakeRuntimeWithDuplicateOntologyCatalog(), fakePersistence([]));

    const result = await service.lineage("en-US", { projectId: "project-a" });
    const nodeIds = result.nodes.map((node) => node.id);

    assert.equal(new Set(nodeIds).size, nodeIds.length);
    assert.equal(nodeIds.filter((nodeId) => nodeId === "ontology-Object1").length, 1);
  });

  it("keeps raw Data Connection sources and syncs out of the Workflow Lineage graph", async () => {
    const service = createWorkflowLineageService(fakeRuntimeWithProjectDataSources(), fakePersistence([]));

    const result = await service.lineage("en-US", { projectId: "project-a" });

    assert.equal(result.nodes.some((node) => node.kind === "source" || node.kind === "sync"), false);
    assert.equal(result.edges.some((edge) =>
      edge.relationType === "source_syncs_to_runtime" || edge.relationType === "sync_materializes_object_type"
    ), false);
    assert.equal(result.nodes.some((node) => node.id === "ontology-PortCall"), true);
    assert.equal(result.nodes.some((node) => ["branch-global", "app-workshop", "app-aip", "app-output"].includes(node.id)), false);
  });

  it("keeps toolbox bindings as action metadata instead of graph resources", async () => {
    const service = createWorkflowLineageService(fakeRuntimeWithToolboxBinding(), fakePersistence([]));

    const result = await service.lineage("en-US", { projectId: "project-a" });

    assert.equal(result.nodes.some((node) => node.kind === "toolbox"), false);
    assert.equal(result.edges.some((edge) => edge.relationType === "toolbox_supports_action"), false);
  });

  it("projects declared ontology links with exact usages and branch edit evidence", async () => {
    const service = createWorkflowLineageService(fakeRuntimeWithOntologyLinkUsage(), fakePersistence([]));

    const result = await service.lineage("en-US", { projectId: "project-a" });

    const linkEdge = result.edges.find((edge) => edge.id === "edge-object-link-vessel-at-port");
    assert.ok(linkEdge);
    assert.equal(linkEdge.from, "ontology-Vessel");
    assert.equal(linkEdge.to, "ontology-Port");
    assert.equal(linkEdge.provenance.sourceContract, "ontology.link_type");
    assert.deepEqual(linkEdge.objectLink, {
      linkTypeId: "vessel-at-port",
      fromObjectTypeId: "Vessel",
      toObjectTypeId: "Port",
      cardinality: "many_to_one",
      description: "Current vessel port",
      joinMethod: "foreign_key",
      sourceProperty: "portId",
      targetProperty: "id",
      implemented: true,
      usageCount: 3,
      usages: [{
        nodeId: "ontology-Vessel",
        nodeLabel: "Vessel",
        nodeKind: "ontology",
        paths: ["from"],
        confidence: "declared",
        edited: false
      }, {
        nodeId: "ontology-Port",
        nodeLabel: "Port",
        nodeKind: "ontology",
        paths: ["to"],
        confidence: "declared",
        edited: false
      }, {
        nodeId: "branch-resource-ontology-link-draft",
        nodeLabel: "Edit vessel port link",
        nodeKind: "draft",
        paths: ["ontologyWorkingState.affectedResources[0].id"],
        confidence: "derived",
        edited: true
      }]
    });
    assert.equal(
      linkEdge.objectLink?.usages.some((usage) => usage.nodeId === "branch-resource-ontology-link-snapshot"),
      false
    );
  });

  it("inherits Ontology definition permissions from the selected user's project role", async () => {
    const service = createWorkflowLineageService(
      fakeRuntimeWithGovernedActionDraft(),
      fakePersistence([])
    );

    const result = await service.securityAnalysis?.("en-US", {
      principalId: "user-operator",
      displayName: "Operator",
      groups: ["group-operators"],
      permissions: [],
      projectRole: "member"
    }, {
      projectId: "project-a",
      organizationId: "platform",
      spaceId: "platform-default"
    });

    assert.equal(result?.principal.principalId, "user-operator");
    assert.deepEqual(result?.permissions.find((permission) => permission.resourceId === "Part"), {
      nodeId: "ontology-Part",
      resourceKind: "object_type",
      resourceId: "Part",
      inheritedFromProject: true,
      projectRole: "member",
      effectivePermission: "editor"
    });
    assert.equal(
      result?.permissions.find((permission) => permission.resourceId === "inspect-part")?.effectivePermission,
      "editor"
    );
    assert.equal(result?.summary.accessible, 2);
    assert.equal(result?.summary.noAccess, 0);
    assert.ok(result?.resourcePermissions.every((permission) =>
      permission.inheritedFromProject
      && permission.projectRole === "member"
      && permission.effectivePermission === "editor"
    ));
  });

  it("distinguishes missing project access and platform administrator bypass", async () => {
    const noAccessService = createWorkflowLineageService(
      fakeRuntimeWithGovernedActionDraft(),
      fakePersistence([])
    );
    const noAccess = await noAccessService.securityAnalysis?.("en-US", {
      principalId: "user-default",
      displayName: "Default User",
      groups: [],
      permissions: [],
      projectRole: null
    }, { projectId: "project-a" });
    assert.ok(noAccess?.permissions.every((permission) => permission.effectivePermission === "no_access"));
    assert.equal(noAccess?.summary.noAccess, 2);
    assert.ok(noAccess?.resourcePermissions.every((permission) =>
      permission.effectivePermission === "no_access"
    ));

    const adminService = createWorkflowLineageService(
      fakeRuntimeWithGovernedActionDraft(),
      fakePersistence([])
    );
    const admin = await adminService.securityAnalysis?.("en-US", {
      principalId: "user-admin",
      displayName: "Admin",
      groups: [],
      permissions: ["platform.admin"],
      projectRole: null
    }, { projectId: "project-a" });
    assert.equal(
      admin?.permissions.find((permission) => permission.resourceId === "Part")?.effectivePermission,
      "platform_admin"
    );
    assert.ok(admin?.resourcePermissions.every((permission) =>
      permission.effectivePermission === "platform_admin"
    ));
  });

  it("rejects request actors when no verified user is present", () => {
    assert.throws(
      () => resolveWorkflowLineageActor("manual-editor"),
      /workflow lineage write requires verified user/
    );
  });
});

function fakeRuntime(runtimeId = "runtime-1"): PlatformRuntime {
  return {
    id: runtimeId,
    title: "Runtime 1"
  } as unknown as PlatformRuntime;
}

function fakeRuntimeWithLineageDependencies(
  dataConnectionScopes: unknown[],
  foundryConfigFilters: unknown[]
): PlatformRuntime {
  return {
    id: "runtime-1",
    title: "Runtime 1",
    metadata: async () => ({
      ok: true,
      kind: "platform_runtime",
      generatedAt: "2026-06-05T00:00:00.000Z",
      id: "runtime-1",
      title: { default: "Runtime 1" },
      dataLabel: { default: "Runtime data" },
      preset: {
        id: "runtime-1",
        title: { default: "Runtime preset" },
        description: { default: "Runtime preset for workflow lineage tests." },
        category: "test"
      },
      shell: {
        workspaceName: { default: "Runtime workspace" },
        searchPlaceholder: { default: "Search runtime" },
        assistName: { default: "Assist" }
      },
      capabilities: [],
      capabilityDescriptors: [],
      businessCapabilities: [],
      sections: [],
      navigation: [],
      applications: [],
      homeActions: []
    }),
    capabilities: {
      getService: (name: string) => {
        if (name === "dataConnection") {
          return {
            registry: async (scope: unknown) => {
              dataConnectionScopes.push(scope);
              return null;
            }
          };
        }
        if (name === "foundryConfig") {
          return {
            listDrafts: async (filters: unknown) => {
              foundryConfigFilters.push(filters);
              return [];
            }
          };
        }
        return null;
      }
    }
  } as unknown as PlatformRuntime;
}

function fakeRuntimeWithProjectDataSources(): PlatformRuntime {
  const base = fakeRuntimeWithLineageDependencies([], []);
  const source = (options: {
    id: string;
    objectRefs: string[];
    projectId?: string;
    syncId: string;
  }) => ({
    id: options.id,
    name: options.id,
    kind: "synthetic_seed",
    status: "ready",
    runtime: "local_runtime",
    system: options.id,
    description: options.id,
    owner: "test",
    authMode: "none",
    ontologyDataSources: [],
    capabilities: [],
    syncIds: [options.syncId],
    agentIds: [],
    webhookIds: [],
    objectRefs: options.objectRefs,
    ...(options.projectId ? {
      projectBindings: [{ projectId: options.projectId, origin: "ontology_dataset" }]
    } : {}),
    health: { configured: true, diagnostics: [] }
  });
  const sync = (id: string, sourceId: string, target: string) => ({
    id,
    sourceId,
    name: id,
    mode: "batch",
    status: "ready",
    target,
    description: id,
    schedule: "manual",
    tools: [],
    blockers: []
  });
  const legacyProjectSource = source({
    id: "source-project-a-legacy",
    objectRefs: [],
    projectId: "project-a",
    syncId: "sync-project-a-legacy"
  }) as Record<string, unknown>;
  delete legacyProjectSource.ontologyDataSources;
  delete legacyProjectSource.syncIds;
  return {
    ...base,
    capabilities: {
      getService: (name: string) => {
        if (name === "dataConnection") return {
          registry: async () => ({
            sources: [
              source({ id: "source-project-a", objectRefs: ["PortCall"], projectId: "project-a", syncId: "sync-project-a" }),
              legacyProjectSource,
              source({ id: "source-manufacturing-seed", objectRefs: ["ManufacturingOrder"], syncId: "sync-manufacturing-seed" })
            ],
            syncs: [
              sync("sync-project-a", "source-project-a", "port-call-source"),
              sync("sync-manufacturing-seed", "source-manufacturing-seed", "manufacturing-source")
            ]
          })
        };
        if (name === "ontology") return {
          registry: async () => ({
            objectTypes: [{
              id: "PortCall",
              label: { default: "Port call" },
              description: { default: "Port call" },
              category: "test",
              primaryKey: "id",
              displayField: "id",
              dataSources: ["port-call-source"],
              properties: [{ id: "id", label: { default: "ID" }, type: "string", required: true }],
              tools: []
            }],
            dataSources: [{ id: "port-call-source" }]
          })
        };
        return base.capabilities.getService(name as never);
      }
    }
  } as unknown as PlatformRuntime;
}

function fakeRuntimeWithAipUsage(): PlatformRuntime {
  const base = fakeRuntimeWithLineageDependencies([], []);
  const logicFunction = {
    id: "logic-quality-check",
    title: { default: "Quality check" },
    description: { default: "Checks manufacturing quality." },
    version: "1.0.0",
    status: "stable",
    inputs: [],
    outputs: [],
    blocks: [{ id: "llm", kind: "use_llm", label: { default: "Assess" }, model: "model-quality-v1" }],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: { objectTypeIds: [], readPolicy: "current_user" },
    execution: { defaultMode: "read_only", allowedModes: ["read_only"], reviewPolicy: "none", auditLevel: "full" },
    evalSuiteIds: [],
    tags: [],
    projectBinding: { projectId: "project-a", resourceId: "logic-quality-resource" },
    updatedAt: "2026-07-10T00:00:00.000Z"
  };
  const run = (options: { id: string; day: string; status: "completed" | "failed"; tokens: number; rateLimited?: boolean }) => ({
    runId: options.id,
    functionId: logicFunction.id,
    projectId: "project-a",
    resourceId: "logic-quality-resource",
    status: options.status,
    mode: "read_only",
    startedAt: `${options.day}T10:00:00.000Z`,
    completedAt: `${options.day}T10:00:01.000Z`,
    input: {},
    outputs: {},
    blocks: [{
      blockId: "llm",
      kind: "use_llm",
      status: options.status === "completed" ? "completed" : "failed",
      summary: options.status,
      tokenUsage: { model: "model-quality-v1", inputTokens: options.tokens, outputTokens: 0, totalTokens: options.tokens },
      diagnostics: options.rateLimited ? [{ id: "rate", severity: "error", code: "rate_limit", message: "429 rate limit", blockId: "llm" }] : []
    }],
    trace: [],
    problems: [],
    proposalRequired: false,
    audit: { toolCalls: 0, actionProposals: 0, llmBlocks: 1 }
  });
  return {
    ...base,
    capabilities: {
      getService: (name: string) => {
        if (name === "logic") {
          return {
            registry: async () => { throw new Error("full Logic registry must not be required for workflow lineage"); },
            listFunctions: async () => [logicFunction],
            listDrafts: async () => [],
            listRuns: async () => [
              run({ id: "run-success", day: "2026-07-09", status: "completed", tokens: 30 }),
              run({ id: "run-rate-limited", day: "2026-07-10", status: "failed", tokens: 5, rateLimited: true })
            ]
          };
        }
        if (name === "modelResources") {
          return {
            registry: async () => ({
              ok: true,
              kind: "platform_model_resource_registry",
              generatedAt: "2026-07-11T00:00:00.000Z",
              assets: [{
                assetId: "model-quality-v1",
                displayName: "Quality model",
                kind: "chat",
                provider: "openai",
                providerModel: "gpt-quality-v1",
                capabilities: ["chat"],
                status: "enabled",
                scope: { type: "project", id: "project-a" },
                source: { kind: "aip_control", id: "model-quality-v1" },
                contextWindow: 128_000,
                notes: "Model used for manufacturing quality checks.",
                updatedAt: "2026-07-10T00:00:00.000Z",
                updatedBy: "model-admin"
              }],
              endpoints: [],
              bindings: [],
              vectorIndexes: [],
              objectProjections: []
            })
          };
        }
        return base.capabilities.getService(name as never);
      }
    }
  } as unknown as PlatformRuntime;
}

function fakeRuntimeWithOntologyCatalog(count: number): PlatformRuntime {
  const base = fakeRuntimeWithLineageDependencies([], []);
  return {
    ...base,
    capabilities: {
      getService: (name: string) => {
        if (name === "ontology") {
          return {
            registry: async () => ({
              objectTypes: Array.from({ length: count }, (_, index) => ({
                id: `Object${index + 1}`,
                label: { default: `Object ${index + 1}` },
                description: { default: `Object ${index + 1} description` },
                ...(index === 0 ? { icon: "box" } : {}),
                category: "test",
                primaryKey: "id",
                displayField: "name",
                dataSources: [],
                properties: [{ id: "id", label: { default: "ID" }, type: "string", required: true }],
                tools: []
              }))
            })
          };
        }
        return base.capabilities.getService(name as never);
      }
    }
  } as unknown as PlatformRuntime;
}

function fakeRuntimeWithDuplicateOntologyCatalog(): PlatformRuntime {
  const base = fakeRuntimeWithOntologyCatalog(1);
  const baseGetService = base.capabilities.getService.bind(base.capabilities);
  return {
    ...base,
    capabilities: {
      getService: (name: string) => {
        if (name === "ontology") {
          const ontology = baseGetService("ontology") as unknown as {
            registry: () => { objectTypes: unknown[] } | Promise<{ objectTypes: unknown[] }>;
          };
          return {
            registry: async () => {
              const registry = await ontology.registry();
              return {
                ...registry,
                objectTypes: [...registry.objectTypes, registry.objectTypes[0]]
              };
            }
          };
        }
        return baseGetService(name as never);
      }
    }
  } as unknown as PlatformRuntime;
}

function fakeRuntimeWithOntologyLinkUsage(): PlatformRuntime {
  const base = fakeRuntimeWithLineageDependencies([], []);
  const objectType = (id: string) => ({
    id,
    label: { default: id },
    description: { default: `${id} description` },
    category: "test",
    primaryKey: "id",
    displayField: "name",
    dataSources: [],
    properties: [{ id: "id", label: { default: "ID" }, type: "string", required: true }],
    tools: []
  });
  const draft: FoundryConfigDraftRecord = {
    draftId: "ontology-link-draft",
    kind: "ontology",
    title: "Edit vessel port link",
    status: "draft",
    createdAt: "2026-07-10T00:00:00.000Z",
    updatedAt: "2026-07-11T00:00:00.000Z",
    createdBy: "ontology-editor",
    projectId: "project-a",
    payload: { links: [{ id: "vessel-at-port" }] },
    ontologyWorkingState: {
      baseVersion: "ontology-v1",
      affectedResources: [{ kind: "link_type", id: "vessel-at-port" }],
      baseSnapshots: []
    },
    notes: []
  };
  const snapshotOnlyDraft: FoundryConfigDraftRecord = {
    ...draft,
    draftId: "ontology-link-snapshot",
    title: "Unrelated ontology draft",
    payload: { objectTypes: [{ id: "Vessel", description: "Updated vessel" }] },
    ontologyWorkingState: {
      baseVersion: "ontology-v1",
      affectedResources: [{ kind: "object_type", id: "Vessel" }],
      baseSnapshots: [{
        resource: { kind: "link_type", id: "vessel-at-port" },
        exists: true,
        value: { id: "vessel-at-port" }
      }]
    }
  };
  return {
    ...base,
    capabilities: {
      getService: (name: string) => {
        if (name === "ontology") {
          return {
            registry: async () => ({
              objectTypes: [objectType("Vessel"), objectType("Port")],
              links: [{
                id: "vessel-at-port",
                label: { default: "Vessel at port" },
                description: { default: "Current vessel port" },
                from: "Vessel",
                to: "Port",
                joinMethod: "foreign_key",
                cardinality: "many_to_one",
                sourceProperty: "portId",
                targetProperty: "id",
                dataSources: [],
                resolverTools: [],
                implemented: true,
                projectId: "project-a"
              }]
            })
          };
        }
        if (name === "foundryConfig") return { listDrafts: async () => [draft, snapshotOnlyDraft] };
        return base.capabilities.getService(name as never);
      }
    }
  } as unknown as PlatformRuntime;
}

function fakeRuntimeWithFoundryConfigDrafts(
  drafts: FoundryConfigDraftRecord[],
  foundryConfigFilters: unknown[]
): PlatformRuntime {
  return {
    ...fakeRuntimeWithLineageDependencies([], foundryConfigFilters),
    capabilities: {
      getService: (name: string) => {
        if (name === "foundryConfig") {
          return {
            listDrafts: async (filters: unknown) => {
              foundryConfigFilters.push(filters);
              const options = filters as { limit?: number; cursor?: string };
              const cursor = decodeFoundryConfigDraftCursor(options.cursor);
              return drafts
                .slice()
                .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.draftId.localeCompare(left.draftId))
                .filter((draft) => !cursor || foundryConfigDraftAfterCursor(draft, cursor))
                .slice(0, options.limit ?? 50);
            }
          };
        }
        return null;
      }
    }
  } as unknown as PlatformRuntime;
}

function emptyWorkshopPayload(id: string, name: string, description: string) {
  return normalizeWorkshopDraftPayload({
    schemaVersion: 1,
    id,
    name,
    description,
    variables: [],
    widgets: [],
    layout: {
      pages: [{ id: "main", title: "Main", externalId: "main", root: { id: "main:root", kind: "container", direction: "columns", children: [] } }],
      overlays: []
    },
    events: [],
    settings: {
      defaultPageId: "main",
      routing: { enabled: true, preservePage: true },
      stateSaving: { enabled: false, preservePage: true },
      theme: "system"
    }
  });
}

function fakeRuntimeWithWorkshopDrafts(): PlatformRuntime {
  const base = fakeRuntimeWithLineageDependencies([], []);
  return {
    ...base,
    capabilities: {
      getService: (name: string) => {
        if (name === "workshop") {
          return {
            listDrafts: async () => [{
              draftId: "orders",
              appId: "orders-app",
              projectId: "project-a",
              resourceId: "orders-resource",
              resourceType: "runtime-workshop",
              title: "Orders",
              purpose: "Manage orders",
              payload: normalizeWorkshopDraftPayload({
                schemaVersion: 1,
                id: "orders-app",
                name: "Orders",
                description: "Manage orders",
                variables: [],
                widgets: [{
                  id: "lookup",
                  kind: "buttonGroup",
                  name: "Lookup",
                  inputs: {},
                  outputs: {},
                  configuration: {
                    functionId: "logic.orders.lookup",
                    functionVersion: "1.0.0",
                    functionInputSignature: [{ id: "query", type: "string", required: true }],
                    functionOutputSignature: [{ id: "result", type: "string", required: true }]
                  }
                }, {
                  id: "submit",
                  kind: "buttonGroup",
                  name: "Submit",
                  inputs: {},
                  outputs: {},
                  configuration: {
                    functionId: "logic.orders.submit",
                    functionVersion: "1.0.0",
                    functionInputSignature: [{ id: "order", type: "object", required: true }],
                    functionOutputSignature: [{ id: "proposal", type: "action_proposal", required: true }]
                  }
                }],
                layout: {
                  pages: [{
                    id: "main",
                    title: "Main",
                    externalId: "main",
                    root: {
                      id: "main:root",
                      kind: "container",
                      direction: "columns",
                      children: [
                        { id: "lookup:slot", kind: "widget", widgetId: "lookup" },
                        { id: "submit:slot", kind: "widget", widgetId: "submit" }
                      ]
                    }
                  }],
                  overlays: []
                },
                events: [],
                settings: {
                  defaultPageId: "main",
                  routing: { enabled: true, preservePage: true },
                  stateSaving: { enabled: false, preservePage: true },
                  theme: "system"
                }
              }),
              createdAt: "2026-07-01T00:00:00.000Z",
              updatedAt: "2026-07-10T00:00:00.000Z",
              savedBy: "builder",
              version: 3
            }, {
              draftId: "quality",
              appId: "quality-app",
              projectId: "project-a",
              resourceId: "quality-resource",
              resourceType: "runtime-workshop",
              title: "Quality",
              purpose: "Manage quality",
              payload: emptyWorkshopPayload("quality-app", "Quality", "Manage quality"),
              createdAt: "2026-07-01T00:00:00.000Z",
              updatedAt: "2026-07-10T00:00:00.000Z",
              savedBy: "builder",
              version: 2
            }],
            listPublishedApps: async () => [{
              draftId: "orders",
              appId: "orders-app",
              projectId: "project-a",
              resourceId: "orders-resource",
              resourceType: "runtime-workshop",
              title: "Orders",
              purpose: "Manage orders",
              payload: emptyWorkshopPayload("orders-app", "Orders", "Manage orders"),
              publishedAt: "2026-07-09T00:00:00.000Z",
              publishedBy: "publisher",
              draftVersion: 2,
              version: 4,
              notes: ""
            }, {
              draftId: "quality",
              appId: "quality-app",
              projectId: "project-a",
              resourceId: "quality-resource",
              resourceType: "runtime-workshop",
              title: "Quality",
              purpose: "Manage quality",
              payload: emptyWorkshopPayload("quality-app", "Quality", "Manage quality"),
              publishedAt: "2026-07-10T00:00:00.000Z",
              publishedBy: "publisher",
              draftVersion: 2,
              version: 2,
              notes: ""
            }]
          };
        }
        if (name === "logic") {
          const definition = (id: string, inputs: Array<{ id: string; type: string; required: boolean }>, outputs: Array<{ id: string; type: string; required: boolean }>) => ({
            id,
            title: { default: id === "logic.orders.lookup" ? "Order lookup" : "Order submit" },
            description: { default: "Order function" },
            version: "2.0.0",
            status: "stable",
            inputs,
            outputs,
            blocks: [],
            toolBindings: [],
            actionBindings: [],
            ontologyBinding: { objectTypeIds: [], readPolicy: "current_user" },
            execution: { defaultMode: "read_only", allowedModes: ["read_only"], reviewPolicy: "none", auditLevel: "full" },
            evalSuiteIds: [],
            tags: [],
            updatedAt: "2026-07-11T00:00:00.000Z"
          });
          return {
            registry: async () => ({
              functions: [
                definition("logic.orders.lookup", [{ id: "query", type: "string", required: true }], [{ id: "result", type: "string", required: true }]),
                definition("logic.orders.submit", [{ id: "order", type: "object", required: true }, { id: "reason", type: "string", required: true }], [{ id: "proposal", type: "action_proposal", required: true }])
              ],
              evalSuites: []
            })
          };
        }
        return null;
      }
    }
  } as unknown as PlatformRuntime;
}

function fakeRuntimeWithPublishedOnlyWorkshop(): PlatformRuntime {
  const base = fakeRuntimeWithWorkshopDrafts();
  const baseGetService = base.capabilities.getService.bind(base.capabilities);
  return {
    ...base,
    capabilities: {
      getService: (name: string) => {
        if (name !== "workshop") return baseGetService(name as never);
        const workshop = baseGetService("workshop") as {
          listDrafts: (scope?: unknown) => Promise<unknown[]>;
          listPublishedApps: (scope?: unknown) => Promise<unknown[]>;
        };
        return {
          ...workshop,
          listPublishedApps: async (scope?: unknown) => [
            ...(await workshop.listPublishedApps(scope)),
            {
              draftId: "archived",
              appId: "archived-app",
              projectId: "project-a",
              resourceId: "archived-resource",
              resourceType: "runtime-workshop",
              title: "Archived",
              purpose: "Archived application",
              payload: emptyWorkshopPayload("archived-app", "Archived", "Archived application"),
              publishedAt: "2026-07-11T00:00:00.000Z",
              publishedBy: "publisher",
              draftVersion: 1,
              version: 1,
              notes: ""
            }
          ]
        };
      }
    }
  } as unknown as PlatformRuntime;
}

function fakeRuntimeWithGovernedActionDraft(): PlatformRuntime {
  const foundryConfigFilters: unknown[] = [];
  const actionDraft: FoundryConfigDraftRecord = {
    draftId: "action-inspect-part-v1",
    kind: "action_type",
    status: "published",
    revision: 4,
    title: "Inspect Part",
    projectId: "project-a",
    resourceId: "inspect-part-resource",
    resourceType: "action-type",
    resourceName: "Inspect Part",
    payload: {
      id: "inspect-part",
      title: "Inspect Part",
      submissionCriteria: {
        scope: "organization",
        submitterMode: "everyone_in_scope",
        approvalRequired: true,
        submittingActions: "visible_to_submitters"
      },
      executor: {
        name: "logic_function",
        supported: true,
        function: {
          functionId: "logic.inspect-part",
          version: "1.0.0",
          autoUpgrade: false
        }
      }
    },
    notes: [],
    createdBy: "tester",
    createdAt: "2026-07-01T00:00:00.000Z",
    updatedAt: "2026-07-10T00:00:00.000Z",
    publishedAt: "2026-07-10T00:00:00.000Z",
    publishedBy: "tester",
    publishedVersion: "v1"
  };
  const base = fakeRuntimeWithFoundryConfigDrafts([actionDraft], foundryConfigFilters);
  const actionType = {
    id: "inspect-part",
    version: "1.0.0",
    title: "Inspect Part",
    description: "Inspect a part.",
    projectId: "project-a",
    resourceId: "inspect-part-resource",
    resourceType: "action-type",
    resourceName: "Inspect Part",
    operation: "inspect_part",
    objectTypes: ["Part"],
    ontology: { primaryObjectType: "Part", affectedObjectTypes: [], effectObjectTypes: [] },
    riskLevel: "medium",
    executionMode: "proposal_only",
    approvalRequired: true,
    realWriteEnvironmentFlag: "PLATFORM_REAL_WRITE_ENABLED",
    parameters: [],
    validationRules: [],
    effects: [],
    requiredToolboxes: [],
    guardrails: []
  };
  return {
    ...base,
    capabilities: {
      getService: (name: string) => {
        if (name === "ontology") {
          return {
            registry: () => ({
              objectTypes: [{
                id: "Part",
                label: { default: "Part" },
                description: { default: "Manufacturing part." },
                category: "manufacturing",
                primaryKey: "partNumber",
                displayField: "partName",
                dataSources: ["parts"],
                properties: [{ id: "partNumber", label: { default: "Part number" }, type: "string", required: true, sourceField: "PART_NO" },
                  { id: "partName", label: { default: "Part name" }, type: "string", sourceField: "PART_NAME" }],
                tools: []
              }]
            })
          };
        }
        if (name === "actions") {
          const registry = {
            ok: true,
            kind: "action_type_registry",
            generatedAt: "2026-07-11T00:00:00.000Z",
            version: "test",
            summary: {
              actionTypes: 1,
              executorV0Supported: 0,
              dryRunSupported: 0,
              proposalOnly: 1,
              blocked: 0,
              approvalRequired: 1,
              roleProtected: 0,
              objectTypes: 0
            },
            actionTypes: [actionType]
          };
          return { registry: () => registry, registryForScope: async () => registry };
        }
        if (name === "logic") {
          const definition = {
            id: "logic.inspect-part",
            source: {
              kind: "code_repository",
              repositoryId: "manufacturing-functions",
              filePath: "src/inspectPart.ts",
              language: "typescript",
              code: "return inspectPart(inputs);"
            },
            title: { default: "Inspect Part Logic" },
            description: { default: "Inspect part implementation." },
            version: "2.0.0",
            status: "stable",
            inputs: [],
            outputs: [],
            blocks: [{
              id: "find-part",
              kind: "use_llm",
              label: { default: "Find part" },
              model: "model-old",
              semanticSearch: { propertyId: "partNumber" }
            }],
            toolBindings: [],
            actionBindings: [],
            ontologyBinding: { objectTypeIds: ["Part"], readPolicy: "current_user" },
            execution: { defaultMode: "proposal", allowedModes: ["proposal"], reviewPolicy: "approval_required", auditLevel: "full" },
            evalSuiteIds: [],
            tags: [],
            projectBinding: { projectId: "project-a", resourceId: "logic-inspect-part-resource", resourceType: "runtime-logic" },
            updatedAt: "2026-07-11T00:00:00.000Z"
          };
          return {
            registry: async () => ({
              ok: true,
              kind: "logic_registry",
              generatedAt: "2026-07-11T00:00:00.000Z",
              version: "test",
              functions: [definition],
              evalSuites: [],
              summary: { functions: 1, evalSuites: 0, stable: 1, writeCapable: 0, blocked: 0 }
            }),
            listDrafts: async () => [{
              draftId: "logic-inspect-part-draft",
              projectId: "project-a",
              resourceId: "logic-inspect-part-resource",
              status: "validated",
              title: definition.title,
              definition,
              validationProblems: [],
              createdAt: "2026-07-01T00:00:00.000Z",
              updatedAt: "2026-07-11T00:00:00.000Z",
              publishedFunctionId: definition.id
            }]
          };
        }
        return base.capabilities.getService(name as never);
      }
    }
  } as unknown as PlatformRuntime;
}

function fakeRuntimeWithToolboxBinding(): PlatformRuntime {
  const base = fakeRuntimeWithGovernedActionDraft();
  const baseGetService = base.capabilities.getService.bind(base.capabilities);
  const toolbox = {
    id: "toolbox-platform",
    title: "Platform tools",
    summary: "Test toolbox",
    permission: "user",
    categories: [],
    toolCount: 0,
    toolNames: [],
    keywords: []
  };
  return {
    ...base,
    capabilities: {
      getService: (name: string) => {
        if (name === "tools") {
          return {
            listToolboxes: () => [toolbox],
            listByToolbox: () => ({ toolbox, tools: [] }),
            describe: () => null,
            getResult: async () => null,
            run: async () => null,
            runAndStore: async () => ({})
          };
        }
        if (name === "ontology") {
          const ontology = baseGetService("ontology") as { registry: () => { objectTypes: unknown[] } };
          return {
            registry: () => {
              const registry = ontology.registry();
              return {
                ...registry,
                objectTypes: registry.objectTypes.map((objectType) => ({
                  ...(objectType as Record<string, unknown>),
                  tools: [toolbox.id]
                }))
              };
            }
          };
        }
        return baseGetService(name as never);
      }
    }
  } as unknown as PlatformRuntime;
}

function fakeRuntimeWithFailingLineageDependency(): PlatformRuntime {
  return {
    ...fakeRuntimeWithLineageDependencies([], []),
    capabilities: {
      getService: (name: string) => {
        if (name === "dataConnection") {
          return {
            registry: async () => {
              throw new Error("data connection unavailable");
            }
          };
        }
        return null;
      }
    }
  } as unknown as PlatformRuntime;
}

function foundryConfigDraft(draftId: string): FoundryConfigDraftRecord {
  return {
    draftId,
    kind: "ontology_object_type",
    status: "draft",
    title: `Draft ${draftId}`,
    payload: {},
    notes: ["Lineage branch resource"],
    validation: { ok: true, checkedAt: "2026-06-05T00:00:00.000Z", errors: [], warnings: [] },
    createdBy: "tester",
    createdAt: "2026-06-05T00:00:00.000Z",
    updatedAt: "2026-06-05T00:00:00.000Z"
  } as FoundryConfigDraftRecord;
}

function assertWorkflowLineageReadSurface(
  storage: WorkflowLineageStorageKernelMetadata | undefined,
  expected: {
    source: WorkflowLineageStorageReadSurfaceSource;
    surfaceId: string;
    readerId: string;
  }
): void {
  assert.equal(storage?.readSurface.kind, "platform_storage_kernel_read_surface_contract");
  assert.equal(storage?.readSurface.source, expected.source);
  assert.equal(storage?.readSurface.surfaceId, expected.surfaceId);
  assert.equal(storage?.readSurface.readerId, expected.readerId);
  assert.equal(storage?.readSurface.contractVersion, PLATFORM_STORAGE_KERNEL_READ_SURFACE_CONTRACT_VERSION);
  assert.equal(storage?.readSurface.proofChainInternalsExposed, false);
}

function fakePersistence(
  writes: PlatformPersistenceWriteOperation[][],
  storedSettings: PlatformWorkflowLineageSettingsRecord | null = null
): PlatformPersistenceService {
  const datasetKernelPersistence = createMemoryPlatformPersistence();
  return {
    status() {
      return {
        enabled: true,
        backend: "postgres",
        state: "ready"
      };
    },
    async ready() {
      return undefined;
    },
    async ping() {
      throw new Error("not used");
    },
    async summary() {
      throw new Error("not used");
    },
    getRecord: datasetKernelPersistence.getRecord.bind(datasetKernelPersistence),
    listRecords: datasetKernelPersistence.listRecords.bind(datasetKernelPersistence),
    listTransactions: datasetKernelPersistence.listTransactions?.bind(datasetKernelPersistence),
    async upsertRecord() {
      throw new Error("not used");
    },
    async getValue() {
      return null;
    },
    async setValue() {
      throw new Error("not used");
    },
    async appendEvent() {
      throw new Error("not used");
    },
    workflowLineage: {
      async getSettings() {
        return storedSettings;
      },
      async getRelationshipsSnapshot() {
        return null;
      },
      async listRelationshipStates() {
        return [];
      },
      async listRemovedEdgeStates() {
        return [];
      },
      async listRelationshipStatesPage() {
        return { states: [] };
      },
      async listRemovedEdgeStatesPage() {
        return { states: [] };
      },
      async listRelationshipHistory() {
        return [];
      }
    },
    async writeBatch(operations: PlatformPersistenceWriteOperation[]) {
      writes.push(operations);
      await datasetKernelPersistence.writeBatch(operations.filter((operation) =>
        operation.kind === "transaction.append" || operation.kind === "record.upsert"
      ));
    }
  } as unknown as PlatformPersistenceService;
}

function writableUser(): PlatformAuthUser {
  return {
    userId: "user-1",
    username: "ada",
    displayName: "Ada Lovelace",
    status: "active",
    roles: [],
    groups: [],
    permissions: ["workflow-lineage.write"],
    createdAt: "2026-05-25T00:00:00.000Z",
    updatedAt: "2026-05-25T00:00:00.000Z"
  };
}

function readOnlyUser(): PlatformAuthUser {
  return {
    ...writableUser(),
    userId: "user-2",
    username: "reader",
    displayName: "Read Only",
    permissions: []
  };
}
