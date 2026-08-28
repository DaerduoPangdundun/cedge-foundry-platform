import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionOperationRecord,
  DataConnectionRegistryResponse,
  DataConnectionSyncRunRecord
} from "#shared/data-connection";
import {
  dataConnectionScopeFromRecord,
  dataConnectionSourceVisibleInScope,
  scopeDataConnectionOperations,
  scopeDataConnectionRegistry,
  scopeDataConnectionSyncRuns
} from "./scope.js";
import {
  dataConnectionProjectScopeTargetsApplicationResource
} from "./project_scope.js";
import { dataConnectionProjectScopePayloadTextFilters } from "./project_scope_persistence.js";

describe("data connection project resource scope", () => {
  it("enforces source read, operate, and manage principals before exposing sync contracts", () => {
    const secured = source("secured-source", ["secured"], [{
      projectId: "project-one",
      resourceId: "secured-resource",
      resourceType: "data-connection-source",
      origin: "configured_source"
    }], ["secured-sync"]);
    secured.security = {
      policyId: "policy:secured",
      markings: ["engineering", "export-controlled"],
      read: { actors: [], groups: ["data-readers"] },
      operate: { actors: ["sync-operator"], groups: [] },
      manage: { actors: ["source-owner"], groups: [] }
    };
    const securedRegistry = {
      ...registry(),
      sources: [...registry().sources, secured],
      syncs: [...registry().syncs, sync("secured-sync", "secured-source")]
    };

    assert.equal(scopeDataConnectionRegistry(securedRegistry, {
      projectId: "project-one",
      actor: "viewer",
      actorGroups: ["data-readers"],
      sourceAccessMode: "read"
    }).sources.some((item) => item.id === secured.id), true);
    assert.equal(scopeDataConnectionRegistry(securedRegistry, {
      projectId: "project-one",
      actor: "viewer",
      actorGroups: ["data-readers"],
      sourceAccessMode: "operate"
    }).sources.some((item) => item.id === secured.id), false);
    assert.equal(scopeDataConnectionRegistry(securedRegistry, {
      projectId: "project-one",
      actor: "sync-operator",
      sourceAccessMode: "operate"
    }).syncs.some((item) => item.id === "secured-sync"), true);
    assert.equal(scopeDataConnectionRegistry(securedRegistry, {
      projectId: "project-one",
      actor: "sync-operator",
      sourceAccessMode: "manage"
    }).sources.some((item) => item.id === secured.id), false);
    assert.equal(scopeDataConnectionRegistry(securedRegistry, {
      projectId: "project-one",
      actor: "source-owner",
      sourceAccessMode: "manage"
    }).sources.some((item) => item.id === secured.id), true);
  });

  it("keeps project-bound and global data sources visible for app resources", () => {
    const scoped = scopeDataConnectionRegistry(registry(), {
      projectId: "project-one",
      resourceId: "pipeline-one",
      resourceType: "data-pipeline"
    });

    assert.deepEqual(scoped.sources.map((source) => source.id), ["sales-source", "global-source", "configured-source"]);
    assert.deepEqual(scoped.syncs.map((sync) => sync.id), ["sales-sync", "global-sync", "configured-sync"]);
    assert.deepEqual(scoped.sources.find((source) => source.id === "sales-source")?.projectBindings?.[0], {
      projectId: "project-one",
      resourceId: "resource-sales",
      dataSourceId: "dataset:project-one:resource-sales",
      origin: "ontology_dataset"
    });
    assert.deepEqual(scoped.sourceInstances.find((instance) => instance.sourceId === "sales-source")?.projectBindings?.[0], {
      projectId: "project-one",
      resourceId: "resource-sales",
      dataSourceId: "dataset:project-one:resource-sales",
      origin: "ontology_dataset"
    });
    assert.equal(scoped.summary.sources, 3);
    assert.equal(dataConnectionSourceVisibleInScope(scoped, "other-source", { projectId: "project-one" }), false);
    assert.equal(dataConnectionSourceVisibleInScope(scoped, "global-source", { projectId: "project-one" }), true);
  });

  it("honors explicit configured source bindings while exposing global runtime sources", () => {
    const scoped = scopeDataConnectionRegistry(registry(), {
      projectId: "project-one",
      resourceId: "pipeline-one",
      resourceType: "data-pipeline"
    });

    assert.equal(dataConnectionSourceVisibleInScope(scoped, "configured-source", { projectId: "project-one" }), true);
    assert.equal(dataConnectionSourceVisibleInScope(scoped, "global-source", { projectId: "project-one" }), true);
    assert.deepEqual(scoped.sources.find((source) => source.id === "configured-source")?.projectBindings?.[0], {
      projectId: "project-one",
      resourceId: "pipeline-one",
      resourceType: "data-pipeline",
      origin: "configured_source"
    });
    assert.deepEqual(scoped.sources.find((source) => source.id === "configured-source")?.projectBindings, [{
      projectId: "project-one",
      resourceId: "pipeline-one",
      resourceType: "data-pipeline",
      origin: "configured_source"
    }]);
  });

  it("keeps syncs referenced by visible configured sources even when the sync belongs to the base connector source", () => {
    const scoped = scopeDataConnectionRegistry({
      ...registry(),
      sources: [
        ...registry().sources,
        source("configured-saved-source", ["configured"], [{
          projectId: "project-one",
          resourceId: "saved-source",
          resourceType: "data-connection-source",
          origin: "configured_source"
        }], ["configured-saved-source:base-sync"])
      ],
      syncs: [
        ...registry().syncs,
        sync("configured-saved-source:base-sync", "base-connector-source")
      ]
    }, {
      projectId: "project-one"
    });

    assert.equal(scoped.sources.some((source) => source.id === "configured-saved-source"), true);
    assert.equal(scoped.syncs.some((sync) => sync.id === "configured-saved-source:base-sync"), true);
    assert.equal(scoped.syncs.find((sync) => sync.id === "configured-saved-source:base-sync")?.sourceId, "base-connector-source");
  });

  it("keeps app resource classification inside the data connection project scope contract", () => {
    assert.equal(dataConnectionProjectScopeTargetsApplicationResource({
      resourceType: "runtime-analysis"
    }), true);
    assert.equal(dataConnectionProjectScopeTargetsApplicationResource({
      resourceType: "upload-files"
    }), false);

    const scoped = scopeDataConnectionRegistry(registry(), {
      projectId: "project-one",
      resourceId: "analysis-one",
      resourceType: "runtime-analysis"
    });

    assert.deepEqual(scoped.sources.map((source) => source.id), ["sales-source", "global-source", "configured-source"]);
  });

  it("filters to a concrete dataset resource when the scope is not an app resource", () => {
    const scoped = scopeDataConnectionRegistry(registry(), {
      projectId: "project-one",
      resourceId: "resource-sales",
      resourceType: "upload-files"
    });

    assert.deepEqual(scoped.sources.map((source) => source.id), ["sales-source"]);
    assert.deepEqual(scoped.syncs.map((sync) => sync.id), ["sales-sync"]);
  });

  it("filters persisted runs and operations by explicit project resource fields", () => {
    const runs: DataConnectionSyncRunRecord[] = [
      syncRun("run-one", "project-one", "pipeline-one"),
      syncRun("run-two", "project-one", "pipeline-two"),
      syncRun("run-global")
    ];
    const operations: DataConnectionOperationRecord[] = [
      operation("operation-one", "project-one", "pipeline-one"),
      operation("operation-two", "project-two", "pipeline-one"),
      operation("operation-global")
    ];
    const scope = {
      projectId: "project-one",
      resourceId: "pipeline-one",
      resourceType: "data-pipeline"
    };

    assert.deepEqual(scopeDataConnectionSyncRuns(runs, scope).map((run) => run.runId), ["run-one"]);
    assert.deepEqual(scopeDataConnectionOperations(operations, scope).map((item) => item.operationId), ["operation-one"]);
  });

  it("normalizes project resource scope inside the data connection boundary", () => {
    assert.deepEqual(dataConnectionScopeFromRecord({
      projectId: " project-one ",
      resourceId: "",
      resourceType: " data-pipeline "
    }), {
      projectId: "project-one",
      resourceType: "data-pipeline"
    });
    assert.deepEqual(dataConnectionProjectScopePayloadTextFilters({
      projectId: " project-one ",
      resourceId: " pipeline-one ",
      resourceType: " data-pipeline "
    }), [
      { path: ["projectId"], equals: "project-one" },
      { path: ["resourceId"], equals: "pipeline-one" },
      { path: ["resourceType"], equals: "data-pipeline" }
    ]);
  });
});

function registry(): DataConnectionRegistryResponse {
  const generatedAt = "2026-06-01T00:00:00.000Z";
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt,
    version: "test",
    summary: {
      sources: 4,
      syncs: 4,
      agents: 0,
      webhooks: 0,
      ready: 8,
      partial: 0,
      blocked: 0,
      planned: 0
    },
    sources: [
      source("sales-source", ["dataset:project-one:resource-sales"]),
      source("other-source", ["dataset:project-two:resource-sales"]),
      source("global-source", ["local-platform"]),
      source("configured-source", ["configured"], [{
        projectId: "project-one",
        resourceId: "pipeline-one",
        resourceType: "data-pipeline",
        origin: "configured_source"
      }, {
        projectId: "legacy-project",
        origin: "configured_source"
      }])
    ],
    sourceInstances: [],
    syncs: [
      sync("sales-sync", "sales-source"),
      sync("other-sync", "other-source"),
      sync("global-sync", "global-source"),
      sync("configured-sync", "configured-source")
    ],
    agents: [],
    webhooks: [],
    configuration: {
      configured: true,
      root: "test",
      mode: "configured_overlay",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: {
      credentialStorage: "test",
      writebackPolicy: "read-only",
      audit: []
    },
    gaps: [],
    nextActions: []
  };
}

function source(
  id: string,
  ontologyDataSources: string[],
  projectBindings?: DataConnectionRegistryResponse["sources"][number]["projectBindings"],
  syncIds: string[] = [`${id}-sync`]
): DataConnectionRegistryResponse["sources"][number] {
  return {
    id,
    name: id,
    kind: "local_store",
    status: "ready",
    runtime: "local_store",
    system: "test",
    description: id,
    owner: "test",
    authMode: "none",
    ontologyDataSources,
    ...(projectBindings ? { projectBindings } : {}),
    capabilities: [],
    syncIds,
    agentIds: [],
    webhookIds: [],
    health: {
      configured: true,
      diagnostics: []
    }
  };
}

function sync(id: string, sourceId: string): DataConnectionRegistryResponse["syncs"][number] {
  return {
    id,
    sourceId,
    name: id,
    mode: "manual",
    status: "ready",
    target: "object-store",
    description: id,
    schedule: "manual",
    tools: [],
    blockers: []
  };
}

function syncRun(runId: string, projectId?: string, resourceId?: string): DataConnectionSyncRunRecord {
  return {
    runId,
    ...(projectId ? { projectId } : {}),
    ...(resourceId ? { resourceId, resourceType: "data-pipeline" } : {}),
    syncId: "sync",
    syncName: "sync",
    sourceId: "source",
    sourceName: "source",
    status: "completed",
    mode: "manual",
    target: "object-store",
    dryRun: true,
    startedAt: "2026-06-01T00:00:00.000Z",
    finishedAt: "2026-06-01T00:00:01.000Z",
    detail: "done",
    blockers: [],
    toolNames: []
  };
}

function operation(operationId: string, projectId?: string, resourceId?: string): DataConnectionOperationRecord {
  return {
    operationId,
    ...(projectId ? { projectId } : {}),
    ...(resourceId ? { resourceId, resourceType: "data-pipeline" } : {}),
    operationType: "validate_config",
    targetKind: "configuration",
    targetId: "configuration",
    targetName: "configuration",
    status: "completed",
    detail: "done",
    diagnostics: [],
    icon: "tick-circle",
    createdAt: "2026-06-01T00:00:00.000Z",
    finishedAt: "2026-06-01T00:00:01.000Z",
    provenance: {
      provider: "data_connection_operation",
      registryVersion: "test",
      configurationMode: "configured_overlay"
    }
  };
}
