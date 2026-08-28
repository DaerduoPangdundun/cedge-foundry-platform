import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionConnectorRequest,
  DataConnectionRegistryResponse,
  DataConnectionSyncSnapshot,
  DataConnectionWriteBackProposalRecord
} from "#shared/data-connection";
import { OFFICIAL_DEMO_PROJECT_ID } from "#shared/projects";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { withMemoryDataConnectionMirrorGenerations } from "../storage/data_connection_mirror_generation_memory.test_support.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import { createCodebeamerConnectorAdapter } from "./codebeamer/adapter.js";
import { createConnectorServiceClientAdapter } from "./service_client_adapter.js";
import { createDataConnectionServiceFromConnectors, dataConnectionSyncRequestForRegistry } from "./service.js";
import { agentRecord, codebeamerWritebackAdapter, jsonResponse, serviceManifest, serviceOptions, sourceMirrorRunRecord, windchillArtifactAdapter, windchillHealthEvidenceAdapter, windchillPartArtifact } from "./service.test_support.js";

function syncSnapshotUpsertOperation(snapshot: DataConnectionSyncSnapshot): PlatformPersistenceWriteOperation {
  return {
    kind: "data-connection.sync-snapshot.upsert",
    namespace: "default",
    snapshot
  };
}

type ConnectorBackedService = ReturnType<typeof createDataConnectionServiceFromConnectors>;

const TEST_TENANT = {
  organizationId: "platform",
  spaceId: "platform-default"
} as const;

const TEST_PROJECT_SCOPE = {
  ...TEST_TENANT,
  projectId: "demo-manufacturing-ops"
} as const;

interface MirrorOutputQueryScope {
  organizationId: string;
  spaceId: string;
  projectId: string;
  resourceId: string;
  resourceType: "dataset";
  targetDatasetId: string;
  actor: string;
  sourceAccessMode: "read";
}

async function firstMirrorOutputQueryScope(
  service: ConnectorBackedService,
  filters: { projectId?: string; sourceId?: string; targetObjectTypeId?: string } = {}
): Promise<MirrorOutputQueryScope> {
  const projectId = filters.projectId ?? "demo-manufacturing-ops";
  const checkpoints = await service.listSourceMirrorCheckpoints?.(50, {
    ...TEST_TENANT,
    projectId,
    resourceType: "dataset",
    actor: "system:test",
    sourceAccessMode: "read",
    ...(filters.sourceId ? { sourceId: filters.sourceId } : {}),
    ...(filters.targetObjectTypeId ? { targetObjectTypeId: filters.targetObjectTypeId } : {})
  });
  const checkpoint = checkpoints?.items[0];
  assert.ok(checkpoint?.resourceId);
  assert.ok(checkpoint.targetDatasetId);
  return {
    ...TEST_TENANT,
    projectId,
    resourceId: checkpoint.resourceId,
    resourceType: "dataset",
    targetDatasetId: checkpoint.targetDatasetId,
    actor: "system:test",
    sourceAccessMode: "read"
  };
}

function mirrorOutputResourceFilters(
  output: MirrorOutputQueryScope
): Omit<MirrorOutputQueryScope, "targetDatasetId"> {
  return {
    organizationId: output.organizationId,
    spaceId: output.spaceId,
    projectId: output.projectId,
    resourceId: output.resourceId,
    resourceType: output.resourceType,
    actor: output.actor,
    sourceAccessMode: output.sourceAccessMode
  };
}

function mirrorOutputDatasetFilters(output: MirrorOutputQueryScope): MirrorOutputQueryScope {
  return output;
}

function windchillPersistedSyncSnapshot(): DataConnectionSyncSnapshot {
  return {
    snapshotId: "windchill-target-snapshot",
    runId: "windchill-target-run",
    syncId: "sync-windchill-parts-bom",
    syncName: "Windchill parts and BOM",
    sourceId: "source-windchill-wrs-core",
    sourceInstanceId: "source-windchill-wrs-core",
    status: "completed",
    mode: "manual",
    transactionType: "snapshot",
    target: "Windchill parts",
    dryRun: true,
    rows: 13,
    startedAt: "2026-06-13T00:00:00.000Z",
    finishedAt: "2026-06-13T00:00:01.000Z",
    ontologyDataSources: ["ontology/windchill"],
    toolNames: ["windchill.parts"],
    blockers: [],
    artifacts: [windchillPartArtifact()],
    schemaDigest: "windchill-target-schema",
    contentDigest: "windchill-target-content",
    providerVersion: "test",
    diagnostics: [],
    provenance: {
      provider: "sync_run",
      registryVersion: "test",
      sourceInstanceId: "source-windchill-wrs-core"
    }
  };
}

function foreignPersistedSyncSnapshot(
  base: DataConnectionSyncSnapshot,
  index: number
): DataConnectionSyncSnapshot {
  const offsetMs = (index + 1) * 1000;
  const finishedAt = new Date(Date.parse(base.finishedAt) + offsetMs).toISOString();
  const startedAt = new Date(Date.parse(base.startedAt) + offsetMs).toISOString();
  return {
    ...base,
    snapshotId: `foreign-snapshot-${String(index).padStart(2, "0")}`,
    runId: `foreign-run-${String(index).padStart(2, "0")}`,
    syncId: "sync-foreign-parts",
    syncName: "Foreign parts",
    sourceId: "source-foreign-plm",
    sourceInstanceId: "source-foreign-plm",
    target: "Foreign parts",
    rows: 0,
    startedAt,
    finishedAt,
    ontologyDataSources: ["ontology/foreign"],
    toolNames: ["foreign.parts"],
    artifacts: [],
    schemaDigest: `foreign-schema-${index}`,
    contentDigest: `foreign-content-${index}`,
    provenance: {
      ...base.provenance,
      sourceInstanceId: "source-foreign-plm"
    }
  };
}

function newerSameSyncAppendSnapshot(
  base: DataConnectionSyncSnapshot,
  index: number
): DataConnectionSyncSnapshot {
  const offsetMs = (index + 1) * 1000;
  return {
    ...base,
    snapshotId: `same-sync-append-snapshot-${String(index).padStart(3, "0")}`,
    runId: `same-sync-append-run-${String(index).padStart(3, "0")}`,
    transactionType: "append",
    startedAt: new Date(Date.parse(base.startedAt) + offsetMs).toISOString(),
    finishedAt: new Date(Date.parse(base.finishedAt) + offsetMs).toISOString(),
    schemaDigest: `same-sync-append-schema-${index}`,
    contentDigest: `same-sync-append-content-${index}`
  };
}

describe("Data Connection connector-backed service", () => {
  it("resolves discovered connector sync ids to the current project registry identity", () => {
    const registry = {
      syncs: [{ id: "project-sync", connectorSyncId: "connector-sync" }]
    } as unknown as DataConnectionRegistryResponse;

    const resolved = dataConnectionSyncRequestForRegistry({
      syncIds: ["connector-sync", "unknown-sync"],
      objectRefs: ["entityset:DataAdmin/Containers"],
      projectId: "project-one"
    }, registry);

    assert.deepEqual(resolved.syncIds, ["project-sync", "unknown-sync"]);
    assert.deepEqual(resolved.objectRefs, ["entityset:DataAdmin/Containers"]);
    assert.equal(resolved.projectId, "project-one");
  });

  it("prefers a project source sync over the platform source when both share a connector sync id", () => {
    const registry = {
      sources: [
        { id: "platform-source", projectBindings: [] },
        {
          id: "runtime-discovered-source",
          projectBindings: [{ projectId: "project-one", configurationOwner: "runtime" }]
        },
        {
          id: "project-source",
          projectBindings: [{ projectId: "project-one", configurationOwner: "project" }]
        }
      ],
      syncs: [
        { id: "connector-sync", sourceId: "platform-source" },
        {
          id: "runtime-discovered-source:connector-sync",
          connectorSyncId: "connector-sync",
          sourceId: "runtime-discovered-source"
        },
        { id: "project-source:connector-sync", connectorSyncId: "connector-sync", sourceId: "project-source" }
      ]
    } as unknown as DataConnectionRegistryResponse;

    const resolved = dataConnectionSyncRequestForRegistry({
      syncIds: ["connector-sync"],
      objectRefs: ["drawing:sample:table:drawings"],
      projectId: "project-one"
    }, registry);

    assert.deepEqual(resolved.syncIds, ["project-source:connector-sync"]);
  });

  it("restores connector health evidence from audit after the service process is recreated", async () => {
    const persistence = createMemoryPlatformPersistence();
    const first = createDataConnectionServiceFromConnectors({
      ...serviceOptions(),
      adapters: [windchillHealthEvidenceAdapter()],
      persistence
    });

    const tested = await first.runOperation?.({
      operationType: "test_source",
      targetId: "source-windchill-wrs-core"
    });
    assert.equal(tested?.operation.status, "completed");

    const second = createDataConnectionServiceFromConnectors({
      ...serviceOptions(),
      adapters: [windchillHealthEvidenceAdapter()],
      persistence
    });
    const restored = await second.registry();

    assert.equal(restored.sources[0]?.status, "ready");
    assert.equal(restored.sources[0]?.health.lastCheckedAt, "2026-07-13T00:00:00.000Z");
    assert.equal(restored.syncs[0]?.status, "partial");
    assert.deepEqual(restored.syncs[0]?.objectRefs, ["entityset:ProdMgmt/Parts"]);
    assert.deepEqual(restored.syncs[0]?.readiness?.missingObjectRefs, ["entityset:ProdMgmt/PartUses"]);
  });

  it("refreshes connector health evidence written by another service instance after the registry TTL", async () => {
    const persistence = createMemoryPlatformPersistence();
    let now = 1_000;
    const sharedOptions = {
      ...serviceOptions(),
      adapters: [windchillHealthEvidenceAdapter()],
      persistence,
      now: () => now,
      registryCacheTtlMs: 10
    };
    const writer = createDataConnectionServiceFromConnectors(sharedOptions);
    const reader = createDataConnectionServiceFromConnectors(sharedOptions);

    const before = await reader.registry();
    assert.notEqual(before.sources[0]?.status, "ready");
    assert.equal((await writer.runOperation?.({
      operationType: "test_source",
      targetId: "source-windchill-wrs-core"
    }))?.operation.status, "completed");
    assert.notEqual((await reader.registry()).sources[0]?.status, "ready");

    now += 11;
    const refreshed = await reader.registry();
    assert.equal(refreshed.sources[0]?.status, "ready");
    assert.equal(refreshed.sources[0]?.health.lastCheckedAt, "2026-07-13T00:00:00.000Z");
  });

  it("fails closed when connector health evidence pagination stops advancing", async () => {
    const base = createMemoryPlatformPersistence();
    const stalledCursor = { finishedAt: "2026-07-13T00:00:00.000Z", operationId: "operation-stalled" };
    const persistence = {
      ...base,
      dataConnectionAudit: {
        ...base.dataConnectionAudit!,
        listOperationsPage: async () => ({ operations: [], nextCursor: stalledCursor })
      }
    } as PlatformPersistenceService;
    const service = createDataConnectionServiceFromConnectors({
      ...serviceOptions(),
      adapters: [windchillHealthEvidenceAdapter()],
      persistence
    });

    await assert.rejects(service.registry(), /connector health evidence pagination cursor did not advance/);
  });

  it("exposes connector agent registration, heartbeat, and listing through the real service", async () => {
    const service = createDataConnectionServiceFromConnectors({
      appRoot: "unused",
      adapters: [],
      loadedConfig: {
        root: "test",
        path: "test",
        configured: true,
        config: {
          mode: "configured_overlay",
          governance: {
            credentialStorage: "test",
            writebackPolicy: "read-only",
            audit: []
          }
        },
        errors: [],
        warnings: [],
      }
    });

    const registration = await service.registerConnectorAgent?.({
      kind: "data_connection_connector_agent_registration_request",
      agentId: "agent-1",
      displayName: "CATIA workstation",
      topologyMode: "local_agent",
      reachability: "platform_calls_agent",
      endpoint: "http://127.0.0.1:62100",
      connectorManifests: [serviceManifest()],
      capabilities: [],
      generatedAt: "2026-06-13T00:00:00.000Z"
    }, TEST_TENANT);
    assert.equal(registration?.ok, true);
    assert.equal(registration?.lease?.dispatchMode, "direct_http");

    const heartbeat = await service.recordConnectorAgentHeartbeat?.({
      kind: "data_connection_connector_agent_heartbeat_request",
      agentId: "agent-1",
      leaseId: registration?.lease?.leaseId ?? "",
      generatedAt: "2026-06-13T00:01:00.000Z",
      status: "ready",
      connectorIds: [serviceManifest().id],
      diagnostics: []
    }, TEST_TENANT);
    const listed = await service.listConnectorAgents?.(TEST_TENANT);

    assert.equal(heartbeat?.accepted, true);
    assert.equal(listed?.kind, "data_connection_connector_agents");
    assert.equal(listed?.items[0]?.agentId, "agent-1");
    assert.equal(listed?.items[0]?.connectorIds[0], serviceManifest().id);
  });

  it("persists connector agent registrations when platform persistence is configured", async () => {
    const persistence = createMemoryPlatformPersistence();
    const first = createDataConnectionServiceFromConnectors({
      ...serviceOptions(),
      persistence
    });

    const registration = await first.registerConnectorAgent?.({
      kind: "data_connection_connector_agent_registration_request",
      agentId: "agent-persisted",
      displayName: "Customer LAN CATIA agent",
      topologyMode: "lan_service",
      reachability: "platform_calls_agent",
      endpoint: "https://catia-agent.customer.lan:62100",
      connectorManifests: [serviceManifest()],
      capabilities: [],
      generatedAt: "2026-06-13T00:00:00.000Z"
    }, TEST_TENANT);
    assert.equal(registration?.ok, true);

    const second = createDataConnectionServiceFromConnectors({
      ...serviceOptions(),
      persistence
    });
    const listed = await second.listConnectorAgents?.(TEST_TENANT);

    assert.equal(listed?.items.length, 1);
    assert.equal(listed?.items[0]?.agentId, "agent-persisted");
    assert.equal(listed?.items[0]?.topologyMode, "lan_service");
  });

  it("keeps persisted connector agent registrations scoped by tenant", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createDataConnectionServiceFromConnectors({
      ...serviceOptions(),
      persistence
    });
    const tenantA = { organizationId: "org-a", spaceId: "space-a" };
    const tenantB = { organizationId: "org-b", spaceId: "space-b" };
    const request = {
      kind: "data_connection_connector_agent_registration_request" as const,
      agentId: "shared-agent",
      topologyMode: "lan_service" as const,
      reachability: "platform_calls_agent" as const,
      endpoint: "https://catia-agent.customer.lan:62100",
      connectorManifests: [serviceManifest()],
      capabilities: [],
      generatedAt: "2026-06-13T00:00:00.000Z"
    };

    await service.registerConnectorAgent?.({ ...request, displayName: "Tenant A agent" }, tenantA);
    await service.registerConnectorAgent?.({ ...request, displayName: "Tenant B agent" }, tenantB);

    assert.deepEqual((await service.listConnectorAgents?.(tenantA))?.items.map((agent) => agent.displayName), ["Tenant A agent"]);
    assert.deepEqual((await service.listConnectorAgents?.(tenantB))?.items.map((agent) => agent.displayName), ["Tenant B agent"]);
  });

  it("pages persisted connector agents without rebuilding the full registry", async () => {
    const persistence = createMemoryPlatformPersistence();
    const first = createDataConnectionServiceFromConnectors({
      ...serviceOptions(),
      persistence
    });
    await Promise.all(Array.from({ length: 620 }, (_, index) => first.registerConnectorAgent?.({
      kind: "data_connection_connector_agent_registration_request",
      agentId: `agent-paged-${String(index).padStart(3, "0")}`,
      displayName: `Paged agent ${index}`,
      topologyMode: "lan_service",
      reachability: "platform_calls_agent",
      endpoint: `https://agent-${index}.customer.lan:62100`,
      connectorManifests: [serviceManifest()],
      capabilities: [],
      generatedAt: "2026-06-13T00:00:00.000Z"
    }, TEST_TENANT)));

    const second = createDataConnectionServiceFromConnectors({
      ...serviceOptions(),
      persistence
    });
    const firstPage = await second.listConnectorAgents?.({ ...TEST_TENANT, limit: 200 });
    const secondPage = await second.listConnectorAgents?.({
      ...TEST_TENANT,
      limit: 200,
      cursor: firstPage?.page.nextCursor ?? undefined
    });

    assert.equal(firstPage?.items.length, 200);
    assert.equal(firstPage?.items[0]?.agentId, "agent-paged-000");
    assert.deepEqual(firstPage?.page.nextCursor, { agentId: "agent-paged-199" });
    assert.equal(secondPage?.items[0]?.agentId, "agent-paged-200");
  });

  it("dispatches service-hosted connector operations through registered direct agents", async () => {
    const calls: string[] = [];
    const manifest = serviceManifest();
    const service = createDataConnectionServiceFromConnectors({
      ...serviceOptions(),
      adapters: [
        createConnectorServiceClientAdapter({
          manifest,
          dispatch: (request) => ({
            ok: false,
            kind: "data_connection_connector_response",
            generatedAt: "2026-06-13T00:00:00.000Z",
            connectorId: request.connectorId,
            sourceTypeId: request.sourceTypeId,
            operation: "discoverSources",
            diagnostics: [{
              severity: "warning",
              code: "connector.agent.not_used",
              message: "Registered agent dispatch was not used."
            }],
            sources: []
          })
        })
      ],
      connectorServiceFetch: async (input, init) => {
        const url = String(input);
        calls.push(`${init?.method ?? "GET"} ${url}`);
        if (url.endsWith("/manifest")) {
          return jsonResponse({
            ok: true,
            kind: "connector_service_manifest",
            generatedAt: "2026-06-13T00:00:00.000Z",
            manifest
          });
        }
        const request = JSON.parse(String(init?.body ?? "{}")) as DataConnectionConnectorRequest;
        return jsonResponse({
          ok: true,
          kind: "data_connection_connector_response",
          generatedAt: "2026-06-13T00:00:01.000Z",
          connectorId: request.connectorId,
          sourceTypeId: request.sourceTypeId,
          operation: "discoverSources",
          diagnostics: [],
          sources: [{
            objectRef: "catia:part:123",
            name: "CATIA Part 123",
            type: "catia_part"
          }]
        });
      }
    });

    await service.registerConnectorAgent?.({
      kind: "data_connection_connector_agent_registration_request",
      agentId: "catia-lan-agent",
      displayName: "CATIA LAN agent",
      topologyMode: "lan_service",
      reachability: "platform_calls_agent",
      endpoint: "https://catia-agent.customer.lan:62100",
      connectorManifests: [manifest],
      capabilities: ["discover_sources"],
      generatedAt: "2026-06-13T00:00:00.000Z"
    }, TEST_TENANT);

    const discovered = await service.discoverSources?.({
      ...TEST_TENANT,
      sourceTypeId: manifest.sourceTypeId
    });

    assert.equal(discovered?.ok, true);
    assert.equal(discovered?.sources[0]?.objectRef, "catia:part:123");
    assert.deepEqual(calls, [
      "GET https://catia-agent.customer.lan:62100/manifest",
      "POST https://catia-agent.customer.lan:62100/dispatch"
    ]);
  });

  it("rejects connector-service execution when no dispatchable agent is registered", async () => {
    const manifest = serviceManifest();
    const service = createDataConnectionServiceFromConnectors({
      ...serviceOptions(),
      adapters: [
        createConnectorServiceClientAdapter({
          manifest,
          dispatch: (request) => ({
            ok: false,
            kind: "data_connection_connector_response",
            generatedAt: "2026-06-13T00:00:00.000Z",
            connectorId: request.connectorId,
            sourceTypeId: request.sourceTypeId,
            operation: "discoverSources",
            diagnostics: [{
              severity: "warning",
              code: "connector.agent.static_fallback",
              message: "Static fallback was used."
            }],
            sources: []
          })
        })
      ],
      connectorAgentRegistry: {
        findDispatchableAgent: async () => agentRecord({ agentId: "invalid-url", endpoint: "file:///tmp/connector" }),
        listAgents: async () => ({
    ok: true,
    kind: "data_connection_connector_agents",
    generatedAt: "2026-06-13T00:00:00.000Z",
    items: [
        agentRecord({ agentId: "reverse", topologyMode: "reverse_tunnel", endpoint: "http://reverse.invalid" }),
        agentRecord({ agentId: "expired", endpoint: "http://expired.invalid", lease: { expiresAt: "2026-06-12T00:00:00.000Z" } }),
        agentRecord({ agentId: "invalid-url", endpoint: "file:///tmp/connector" })
    ],
    page: { limit: 100, nextCursor: null }
}),
        registerAgent: async () => ({
          ok: false,
          kind: "data_connection_connector_agent_registration_response",
          generatedAt: "2026-06-13T00:00:00.000Z",
          diagnostics: []
        }),
        recordHeartbeat: async () => ({
          ok: false,
          kind: "data_connection_connector_agent_heartbeat_response",
          generatedAt: "2026-06-13T00:00:00.000Z",
          accepted: false,
          nextHeartbeatIntervalSeconds: 30,
          diagnostics: []
        })
      },
      connectorServiceFetch: async () => {
        throw new Error("non-dispatchable agents must not be called");
      }
    });

    await assert.rejects(
      () => service.discoverSources!({ sourceTypeId: manifest.sourceTypeId }),
      /must be an HTTP\(S\) URL/
    );
  });

  it("blocks registered agent dispatch when the endpoint manifest does not match", async () => {
    const manifest = serviceManifest();
    const service = createDataConnectionServiceFromConnectors({
      ...serviceOptions(),
      adapters: [
        createConnectorServiceClientAdapter({
          manifest,
          dispatch: () => {
            throw new Error("manifest mismatch must not fall back to static dispatch");
          }
        })
      ],
      connectorAgentRegistry: {
        findDispatchableAgent: async () => agentRecord({ agentId: "wrong-runtime" }),
        listAgents: async () => ({
    ok: true,
    kind: "data_connection_connector_agents",
    generatedAt: "2026-06-13T00:00:00.000Z",
    items: [agentRecord({ agentId: "wrong-runtime" })],
    page: { limit: 100, nextCursor: null }
}),
        registerAgent: async () => ({
          ok: false,
          kind: "data_connection_connector_agent_registration_response",
          generatedAt: "2026-06-13T00:00:00.000Z",
          diagnostics: []
        }),
        recordHeartbeat: async () => ({
          ok: false,
          kind: "data_connection_connector_agent_heartbeat_response",
          generatedAt: "2026-06-13T00:00:00.000Z",
          accepted: false,
          nextHeartbeatIntervalSeconds: 30,
          diagnostics: []
        })
      },
      connectorServiceFetch: async (input) => {
        assert.equal(String(input), "https://agent.example:62100/manifest");
        return jsonResponse({
          ok: true,
          kind: "connector_service_manifest",
          generatedAt: "2026-06-13T00:00:00.000Z",
          manifest: {
            ...manifest,
            id: "wrong.connector",
            sourceTypeId: "wrong-source"
          }
        });
      }
    });

    const discovered = await service.discoverSources?.({ sourceTypeId: manifest.sourceTypeId });

    assert.equal(discovered?.ok, false);
    assert.equal(discovered?.diagnostics[0]?.code, "connector.service.manifest_mismatch");
  });

  it("keeps persisted sync artifacts behind the explicit sync preview surface", async () => {
    const service = createDataConnectionServiceFromConnectors({
      ...serviceOptions(),
      persistence: withMemoryDataConnectionMirrorGenerations(createMemoryPlatformPersistence()),
      adapters: [windchillArtifactAdapter()]
    });

    const plan = await service.planSyncs?.({
      syncIds: ["sync-windchill-parts-bom"],
      objectRefs: ["entityset:ProdMgmt/Parts"],
      dryRun: true
    });
    const run = await service.runSyncs?.({
      ...TEST_TENANT,
      syncIds: ["sync-windchill-parts-bom"],
      dryRun: true
    });
    const preview = await service.sourcePreview?.("source-windchill-wrs-core", {
      fieldNames: ["Number", "Name"],
      limit: 1
    });
    const syncPreview = await service.syncPreview?.("sync-windchill-parts-bom", {
      fieldNames: ["Number", "Name"],
      limit: 1,
      transactionType: "snapshot"
    });
    const appendRun = await service.runSyncs?.({
      ...TEST_TENANT,
      syncIds: ["sync-windchill-parts-bom"],
      transactionType: "append",
      dryRun: true
    });
    const appendSyncPreview = await service.syncPreview?.("sync-windchill-parts-bom", {
      fieldNames: ["Number", "Name"],
      limit: 1,
      transactionType: "append"
    });

    assert.equal(plan?.ok, true);
    assert.deepEqual(plan?.plans[0]?.objectRefs, ["entityset:ProdMgmt/Parts"]);
    assert.deepEqual(plan?.plans[0]?.blockers, []);
    assert.equal(run?.ok, true);
    assert.equal(appendRun?.ok, false);
    assert.equal(run?.summary.completed, 1);
    assert.equal(appendRun?.summary.blocked, 1);
    assert.match(appendRun?.runs[0]?.blockers[0] ?? "", /does not support APPEND/u);
    assert.deepEqual(run?.runs[0]?.blockers, []);
    assert.equal(run?.snapshots?.[0]?.artifacts?.[0]?.entityRef, "entityset:ProdMgmt/Parts");
    assert.equal(preview, null);
    assert.equal(syncPreview?.provenance.provider, "connector_snapshot");
    assert.equal(syncPreview?.provenance.snapshotId, run?.snapshots?.[0]?.snapshotId);
    assert.deepEqual(syncPreview?.rows, [["WCAI-ROB-OT-ACTUATOR", "WCAI OpenTorque Actuator BOM Root"]]);
    assert.equal(appendSyncPreview, null);
  });

  it("resolves sync artifacts from the current branch before ordered fallback branches", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createDataConnectionServiceFromConnectors({
      ...serviceOptions(),
      persistence,
      adapters: [windchillArtifactAdapter()]
    });
    const base = windchillPersistedSyncSnapshot();
    const branchSnapshot = (
      branchName: string,
      suffix: string,
      rowName: string,
      finishedAt: string
    ): DataConnectionSyncSnapshot => ({
      ...base,
      branchName,
      snapshotId: `${base.snapshotId}-${suffix}`,
      runId: `${base.runId}-${suffix}`,
      finishedAt,
      artifacts: base.artifacts?.map((artifact) => ({
        ...artifact,
        rows: artifact.rows?.map((row) => row.map((cell, index) => index === 2 ? rowName : cell))
      }))
    });
    const release = branchSnapshot("release/stable", "release", "Release branch", "2026-06-13T00:00:02.000Z");
    const main = branchSnapshot("main", "main", "Main branch", "2026-06-13T00:00:03.000Z");

    await persistence.writeBatch([
      syncSnapshotUpsertOperation(main),
      syncSnapshotUpsertOperation(release)
    ]);

    const fallbackPreview = await service.syncPreview?.("sync-windchill-parts-bom", {
      fieldNames: ["Number", "Name"],
      limit: 1
    }, {
      branchName: "feature/orders",
      fallbackBranchNames: ["release/stable", "main"]
    });

    assert.deepEqual(fallbackPreview?.rows, [["WCAI-ROB-OT-ACTUATOR", "Release branch"]]);
    assert.match(
      fallbackPreview?.provenance.diagnostics?.at(-1) ?? "",
      /fallback branch release\/stable/
    );

    const feature = branchSnapshot("feature/orders", "feature", "Feature branch", "2026-06-13T00:00:01.000Z");
    await persistence.writeBatch([syncSnapshotUpsertOperation(feature)]);
    const currentPreview = await service.syncPreview?.("sync-windchill-parts-bom", {
      fieldNames: ["Number", "Name"],
      limit: 1
    }, {
      branchName: "feature/orders",
      fallbackBranchNames: ["release/stable", "main"]
    });

    assert.deepEqual(currentPreview?.rows, [["WCAI-ROB-OT-ACTUATOR", "Feature branch"]]);
    assert.match(currentPreview?.provenance.diagnostics?.at(-1) ?? "", /branch feature\/orders/);
  });

  it("routes a source schema request only to the adapter that owns the source type", async () => {
    const windchill = windchillArtifactAdapter();
    const targetAdapter = {
      ...windchill,
      manifest: {
        ...windchill.manifest,
        operations: [...windchill.manifest.operations, "inspectSchema" as const]
      },
      inspectSchema: async () => ({
        ok: true,
        kind: "data_connection_connector_response" as const,
        generatedAt: "2026-07-22T00:00:00.000Z",
        connectorId: windchill.manifest.id,
        sourceTypeId: windchill.manifest.sourceTypeId,
        operation: "inspectSchema" as const,
        diagnostics: [],
        schema: [{ name: "Number", type: "CHAR", origin: "Windchill", linked: 1 }],
        rowCount: 10
      })
    };
    const unrelatedManifest = {
      ...serviceManifest(),
      operations: ["inspectSchema" as const]
    };
    const unrelated = createConnectorServiceClientAdapter({
      manifest: unrelatedManifest,
      dispatch: () => {
        throw new Error("unrelated connector adapter must not receive Windchill source schema requests");
      }
    });
    const service = createDataConnectionServiceFromConnectors({
      ...serviceOptions(),
      adapters: [unrelated, targetAdapter]
    });

    const schema = await service.sourceSchema?.("source-windchill-wrs-core");

    assert.equal(schema?.sourceId, "source-windchill-wrs-core");
    assert.equal(schema?.rowCount, 10);
    assert.deepEqual(schema?.fields.map((field) => field.name), ["Number"]);
  });

  it("keeps explicit persisted sync previews scoped when newer snapshots fill the global window", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createDataConnectionServiceFromConnectors({
      ...serviceOptions(),
      persistence,
      adapters: [windchillArtifactAdapter()]
    });
    const targetSnapshot = windchillPersistedSyncSnapshot();

    await persistence.writeBatch([
      syncSnapshotUpsertOperation(targetSnapshot),
      ...Array.from({ length: 60 }, (_value, index) =>
        syncSnapshotUpsertOperation(foreignPersistedSyncSnapshot(targetSnapshot, index))
      )
    ]);

    const schema = await service.sourceSchema?.("source-windchill-wrs-core");
    const preview = await service.sourcePreview?.("source-windchill-wrs-core", {
      fieldNames: ["Number", "Name"],
      limit: 1
    });
    const syncPreview = await service.syncPreview?.("sync-windchill-parts-bom", {
      fieldNames: ["Number", "Name"],
      limit: 1,
      transactionType: "snapshot"
    });

    assert.equal(schema, null);
    assert.equal(preview, null);
    assert.equal(syncPreview?.provenance.snapshotId, targetSnapshot.snapshotId);
    assert.deepEqual(syncPreview?.rows, [["WCAI-ROB-OT-ACTUATOR", "WCAI OpenTorque Actuator BOM Root"]]);
  });

  it("pages through same-sync history to find an older matching transaction preview", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createDataConnectionServiceFromConnectors({
      ...serviceOptions(),
      persistence,
      adapters: [windchillArtifactAdapter()]
    });
    const targetSnapshot = windchillPersistedSyncSnapshot();

    await persistence.writeBatch([
      syncSnapshotUpsertOperation(targetSnapshot),
      ...Array.from({ length: 120 }, (_value, index) =>
        syncSnapshotUpsertOperation(newerSameSyncAppendSnapshot(targetSnapshot, index))
      )
    ]);

    const preview = await service.syncPreview?.("sync-windchill-parts-bom", {
      fieldNames: ["Number", "Name"],
      limit: 1,
      transactionType: "snapshot"
    });

    assert.equal(preview?.provenance.snapshotId, targetSnapshot.snapshotId);
    assert.deepEqual(preview?.rows, [["WCAI-ROB-OT-ACTUATOR", "WCAI OpenTorque Actuator BOM Root"]]);
  });

  it("reports sync snapshot totals beyond the display page", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createDataConnectionServiceFromConnectors({
      ...serviceOptions(),
      persistence,
      adapters: [windchillArtifactAdapter()]
    });
    const targetSnapshot = windchillPersistedSyncSnapshot();

    await persistence.writeBatch([
      syncSnapshotUpsertOperation(targetSnapshot),
      ...Array.from({ length: 619 }, (_value, index) =>
        syncSnapshotUpsertOperation(foreignPersistedSyncSnapshot(targetSnapshot, index))
      )
    ]);

    const snapshots = await service.listSyncSnapshots?.(5);

    assert.equal(snapshots?.total, 620);
    assert.equal(snapshots?.items.length, 5);
    assert.equal(snapshots?.items[0]?.snapshotId, "foreign-snapshot-618");
  });

  it("dispatches project-scoped connector syncs through the full connector registry", async () => {
    const calls: DataConnectionConnectorRequest[] = [];
    const service = createDataConnectionServiceFromConnectors({
      ...serviceOptions(),
      persistence: withMemoryDataConnectionMirrorGenerations(createMemoryPlatformPersistence()),
      adapters: [windchillArtifactAdapter(calls)]
    });

    const run = await service.runSyncs?.({
      ...TEST_TENANT,
      syncIds: ["sync-windchill-parts-bom"],
      objectRefs: ["entityset:ProdMgmt/Parts"],
      projectId: "demo-manufacturing-ops",
      dryRun: true
    });

    assert.equal(calls[0]?.operation, "runSync");
    assert.deepEqual((calls[0] as { objectRefs?: string[] } | undefined)?.objectRefs, ["entityset:ProdMgmt/Parts"]);
    assert.equal(run?.ok, true);
    assert.equal(run?.summary.completed, 1);
    assert.equal(run?.runs[0]?.projectId, "demo-manufacturing-ops");
    assert.equal(run?.snapshots?.[0]?.projectId, "demo-manufacturing-ops");
  });

  it("projects non-dry-run connector sync artifacts into source mirrors and mirrored dataset rows", async () => {
    const calls: DataConnectionConnectorRequest[] = [];
    const service = createDataConnectionServiceFromConnectors({
      ...serviceOptions(),
      persistence: withMemoryDataConnectionMirrorGenerations(createMemoryPlatformPersistence()),
      adapters: [windchillArtifactAdapter(calls)]
    });

    const run = await service.runSyncs?.({
      ...TEST_TENANT,
      syncIds: ["sync-windchill-parts-bom"],
      objectRefs: ["entityset:ProdMgmt/Parts"],
      projectId: "demo-manufacturing-ops",
      resourceId: "windchill-source",
      resourceType: "data-connection-source",
      dryRun: false
    });
    const output = await firstMirrorOutputQueryScope(service, {
      sourceId: "source-windchill-wrs-core",
      targetObjectTypeId: "entityset:ProdMgmt/Parts"
    });
    const mirrors = await service.listSourceMirrors?.(10, {
      ...mirrorOutputResourceFilters(output)
    });
    const rows = await service.listMirroredDatasetRows?.(10, {
      ...mirrorOutputResourceFilters(output)
    });
    const checkpoints = await service.listSourceMirrorCheckpoints?.(10, {
      ...mirrorOutputResourceFilters(output)
    });
    const schemaSnapshots = await service.listMirrorSchemaSnapshots?.(10, {
      ...mirrorOutputResourceFilters(output)
    });
    const health = await service.sourceMirrorHealth?.({
      ...mirrorOutputResourceFilters(output),
      staleAfterSeconds: 90 * 24 * 60 * 60
    });
    const governance = await service.sourceMirrorGovernance?.({
      ...mirrorOutputResourceFilters(output),
      staleAfterSeconds: 90 * 24 * 60 * 60
    });
    const governedDataset = await service.queryGovernedDataset?.(10, {
      ...mirrorOutputDatasetFilters(output),
      staleAfterSeconds: 90 * 24 * 60 * 60
    });
    const rowEvents = await service.listMirroredDatasetRowEvents?.(10, {
      ...mirrorOutputResourceFilters(output)
    });

    assert.equal(run?.ok, true);
    assert.equal(run?.runs[0]?.dryRun, false);
    assert.equal(mirrors?.summary.healthy, 1);
    assert.equal(mirrors?.items[0]?.lastSuccessfulRunId, "windchill-run-live-shape");
    assert.equal(mirrors?.items[0]?.targetDatasetId, output.targetDatasetId);
    assert.equal(checkpoints?.summary.ready, 1);
    assert.equal(checkpoints?.items[0]?.lastSuccessfulRunId, "windchill-run-live-shape");
    assert.equal(checkpoints?.items[0]?.checkpoint, mirrors?.items[0]?.checkpoint);
    assert.equal(health?.summary.totalMirrors, 1);
    assert.equal(health?.summary.checkpoints.ready, 1);
    assert.equal(health?.summary.schemaReviews.pending, 0);
    assert.equal(health?.health.status, "attention");
    assert.equal(health?.health.reasons.includes("due_checkpoints"), true);
    assert.equal(governance?.kind, "data_connection_source_mirror_governance");
    assert.equal(governance?.summary.mirrors.totalMirrors, 1);
    assert.equal(governance?.summary.schemaReviews.total, 0);
    assert.equal(governance?.summary.schemaSnapshots.total, 1);
    assert.equal(governance?.summary.schemaSnapshots.firstSeen, 1);
    assert.equal(governedDataset?.kind, "data_connection_governed_dataset_query");
    assert.equal(governedDataset?.page.limit, 10);
    assert.equal(governedDataset?.summary.active, 1);
    assert.equal(governedDataset?.summary.deleted, 0);
    assert.equal(governedDataset?.summary.mirrors, 1);
    assert.equal(governedDataset?.summary.pendingSchemaReviews, 0);
    assert.equal(governedDataset?.summary.artifactCount, 1);
    assert.equal(governedDataset?.storage.activeView?.dataset.datasetId, output.targetDatasetId);
    assert.equal(governedDataset?.storage.activeView?.transactionId, "windchill-run-live-shape");
    const governedDatasetKernelRead = governedDataset?.storage.kernelRead;
    assert.ok(governedDatasetKernelRead);
    assert.equal(governedDatasetKernelRead.kind, "data_connection_dataset_kernel_read_diagnostics");
    assert.equal(governedDatasetKernelRead.datasetId, output.targetDatasetId);
    assert.equal(governedDatasetKernelRead.status, "ready");
    assert.equal(governedDatasetKernelRead.recommendedAction, "serve_current_view");
    assert.equal(governedDatasetKernelRead.activeViewTransactionId, "windchill-run-live-shape");
    assert.equal(governedDatasetKernelRead.ledgerTransactionId, "dataset-kernel:data_connection_mirror:windchill-run-live-shape");
    assert.equal(schemaSnapshots?.summary.total, 1);
    assert.equal(schemaSnapshots?.summary.firstSeen, 1);
    assert.equal(schemaSnapshots?.items[0]?.runId, "windchill-run-live-shape");
    assert.equal(schemaSnapshots?.items[0]?.artifactCount, 1);
    assert.equal(schemaSnapshots?.items[0]?.fieldFingerprint, mirrors?.items[0]?.provenance.schemaGovernance?.fieldFingerprint);
    assert.equal(rows?.summary.active, 1);
    assert.equal(rows?.storage.activeView?.dataset.datasetId, output.targetDatasetId);
    assert.equal(rows?.storage.activeView?.transactionId, "windchill-run-live-shape");
    assert.equal(rows?.items[0]?.sourcePrimaryKey, "windchill:sync-windchill-parts-bom:ProdMgmt/Parts:sample:OR:wt.part.WTPart:116713");
    assert.equal(rows?.items[0]?.payload["Number"], "WCAI-ROB-OT-ACTUATOR");
    assert.equal(rowEvents?.summary.upserted, 1);
    assert.equal(rowEvents?.events[0]?.runId, "windchill-run-live-shape");

    const filteredRows = await service.listMirroredDatasetRows?.(10, {
      ...mirrorOutputResourceFilters(output),
      mirrorId: rows?.items[0]?.mirrorId,
      rowId: rows?.items[0]?.rowId,
      sourceId: rows?.items[0]?.sourceId,
      sourceInstanceId: rows?.items[0]?.sourceInstanceId,
      sourcePrimaryKey: rows?.items[0]?.sourcePrimaryKey,
      targetDatasetId: rows?.items[0]?.targetDatasetId,
      targetObjectTypeId: rows?.items[0]?.targetObjectTypeId,
      schemaDigest: rows?.items[0]?.schemaDigest,
      active: true
    });
    const filteredGovernedDataset = await service.queryGovernedDataset?.(10, {
      ...mirrorOutputResourceFilters(output),
      mirrorId: rows?.items[0]?.mirrorId,
      rowId: rows?.items[0]?.rowId,
      sourceId: rows?.items[0]?.sourceId,
      sourceInstanceId: rows?.items[0]?.sourceInstanceId,
      sourcePrimaryKey: rows?.items[0]?.sourcePrimaryKey,
      targetDatasetId: rows?.items[0]?.targetDatasetId,
      targetObjectTypeId: rows?.items[0]?.targetObjectTypeId,
      schemaDigest: rows?.items[0]?.schemaDigest,
      staleAfterSeconds: 90 * 24 * 60 * 60
    });
    const filteredRowEvents = await service.listMirroredDatasetRowEvents?.(10, {
      ...mirrorOutputResourceFilters(output),
      mirrorId: rowEvents?.events[0]?.mirrorId,
      rowId: rowEvents?.events[0]?.rowId,
      sourceId: rowEvents?.events[0]?.sourceId,
      sourceInstanceId: rowEvents?.events[0]?.sourceInstanceId,
      sourcePrimaryKey: rowEvents?.events[0]?.sourcePrimaryKey,
      targetDatasetId: rowEvents?.events[0]?.targetDatasetId,
      targetObjectTypeId: rowEvents?.events[0]?.targetObjectTypeId,
      schemaDigest: rowEvents?.events[0]?.schemaDigest,
      runId: "windchill-run-live-shape",
      operation: "upsert",
      active: true
    });
    const inactiveRows = await service.listMirroredDatasetRows?.(10, {
      ...mirrorOutputResourceFilters(output),
      active: false
    });
    const filteredCheckpoints = await service.listSourceMirrorCheckpoints?.(10, {
      ...mirrorOutputResourceFilters(output),
      checkpointId: checkpoints?.items[0]?.checkpointId,
      mirrorId: checkpoints?.items[0]?.mirrorId,
      sourceId: checkpoints?.items[0]?.sourceId,
      sourceInstanceId: checkpoints?.items[0]?.sourceInstanceId,
      status: "ready",
      mode: checkpoints?.items[0]?.mode,
      targetDatasetId: checkpoints?.items[0]?.targetDatasetId,
      targetObjectTypeId: checkpoints?.items[0]?.targetObjectTypeId,
      schemaDigest: checkpoints?.items[0]?.schemaDigest
    });
    const filteredSchemaSnapshots = await service.listMirrorSchemaSnapshots?.(10, {
      ...mirrorOutputResourceFilters(output),
      snapshotId: schemaSnapshots?.items[0]?.snapshotId,
      runId: "windchill-run-live-shape",
      mirrorId: schemaSnapshots?.items[0]?.mirrorId,
      sourceId: schemaSnapshots?.items[0]?.sourceId,
      sourceInstanceId: schemaSnapshots?.items[0]?.sourceInstanceId,
      mode: schemaSnapshots?.items[0]?.mode,
      targetDatasetId: schemaSnapshots?.items[0]?.targetDatasetId,
      targetObjectTypeId: schemaSnapshots?.items[0]?.targetObjectTypeId,
      schemaDigest: schemaSnapshots?.items[0]?.schemaDigest,
      fieldFingerprint: schemaSnapshots?.items[0]?.fieldFingerprint,
      changeStatus: "first_seen"
    });
    assert.equal(filteredRows?.summary.active, 1);
    assert.equal(filteredRows?.items[0]?.sourcePrimaryKey, rows?.items[0]?.sourcePrimaryKey);
    assert.equal(filteredGovernedDataset?.summary.active, 1);
    assert.equal(filteredGovernedDataset?.items[0]?.sourcePrimaryKey, rows?.items[0]?.sourcePrimaryKey);
    assert.equal(filteredGovernedDataset?.page.limit, 10);
    assert.equal(filteredRowEvents?.summary.upserted, 1);
    assert.equal(filteredRowEvents?.events[0]?.eventId, rowEvents?.events[0]?.eventId);
    assert.equal(filteredCheckpoints?.summary.ready, 1);
    assert.equal(filteredSchemaSnapshots?.summary.firstSeen, 1);
    assert.equal(inactiveRows?.summary.total, 0);

    const mirrorDrain = await service.drainSourceMirrorCheckpoints?.({
      limit: 1,
      now: "2026-06-21T00:00:00.000Z",
      requestedBy: "mirror-worker"
    }, mirrorOutputResourceFilters(output));
    assert.equal(mirrorDrain?.kind, "data_connection_source_mirror_checkpoint_drain");
    assert.equal(mirrorDrain?.summary.completed, 0);
    assert.equal(mirrorDrain?.summary.drained, 0);
    assert.equal(calls.length, 1);
  });

  it("replays failed source mirror checkpoints through non-dry-run connector syncs", async () => {
    const calls: DataConnectionConnectorRequest[] = [];
    const service = createDataConnectionServiceFromConnectors({
      ...serviceOptions(),
      persistence: withMemoryDataConnectionMirrorGenerations(createMemoryPlatformPersistence()),
      adapters: [windchillArtifactAdapter(calls)]
    });
    const mirrorId = [
      "source-mirror",
      "demo-manufacturing-ops",
      "data-connection-source",
      "windchill-source",
      "source-windchill-wrs-core",
      "sync-windchill-parts-bom"
    ].join(":");

    await service.recordSourceMirrorRun?.(sourceMirrorRunRecord({
      runId: "windchill-run-failed-replay",
      mirrorId,
      projectId: "demo-manufacturing-ops",
      resourceId: "windchill-source",
      resourceType: "data-connection-source",
      sourceId: "source-windchill-wrs-core",
      sourceName: "Windchill WRS/OData",
      sourceInstanceId: "source-windchill-wrs-core:instance",
      mode: "snapshot",
      status: "failed",
      targetDatasetId: "ontology/windchill",
      targetObjectTypeId: "entityset:ProdMgmt/Parts",
      checkpointBefore: "cursor-replay",
      checkpointAfter: undefined,
      rowsMirrored: 0,
      bytesMirrored: 0,
      changesInserted: 0,
      changesUpdated: 0,
      changesDeleted: 0,
      errorCode: "windchill.timeout",
      errorMessage: "Windchill replay source timed out.",
      diagnostics: ["Windchill replay source timed out."],
      finishedAt: "2026-06-20T00:05:00.000Z",
      provenance: {
        provider: "source_mirror",
        registryVersion: "test",
        sourceSystem: "windchill"
      }
    }), {
      ...TEST_TENANT,
      projectId: "demo-manufacturing-ops",
      resourceId: "windchill-source",
      resourceType: "data-connection-source"
    });

    const replayRequired = await service.listSourceMirrorCheckpoints?.(10, {
      ...TEST_TENANT,
      projectId: "demo-manufacturing-ops",
      resourceId: "windchill-source",
      resourceType: "data-connection-source",
      status: "replay_required"
    });
    assert.equal(replayRequired?.summary.replayRequired, 1);
    assert.equal(replayRequired?.items[0]?.replayFromCheckpoint, "cursor-replay");
    assert.equal(replayRequired?.items[0]?.replayReason, "Windchill replay source timed out.");

    const replayDrain = await service.drainSourceMirrorCheckpoints?.({
      limit: 1,
      now: "2026-06-21T00:00:00.000Z",
      requestedBy: "mirror-replay-worker"
    }, {
      ...TEST_TENANT,
      projectId: "demo-manufacturing-ops",
      resourceId: "windchill-source",
      resourceType: "data-connection-source"
    });
    assert.equal(replayDrain?.summary.completed, 1, JSON.stringify(replayDrain));
    const ready = await service.listSourceMirrorCheckpoints?.(10, {
      ...TEST_TENANT,
      projectId: "demo-manufacturing-ops",
      resourceId: "windchill-source",
      resourceType: "data-connection-source"
    });
    const output = await firstMirrorOutputQueryScope(service, {
      sourceId: "source-windchill-wrs-core",
      targetObjectTypeId: "entityset:ProdMgmt/Parts"
    });
    const rows = await service.listMirroredDatasetRows?.(10, {
      ...mirrorOutputResourceFilters(output)
    });
    const governedDataset = await service.queryGovernedDataset?.(10, {
      ...mirrorOutputDatasetFilters(output),
      staleAfterSeconds: 90 * 24 * 60 * 60
    });

    assert.equal(replayDrain?.kind, "data_connection_source_mirror_checkpoint_drain");
    assert.equal(replayDrain?.summary.blocked, 0);
    assert.equal(replayDrain?.results[0]?.checkpointId, "source-mirror-checkpoint:source-mirror:demo-manufacturing-ops:data-connection-source:windchill-source:source-windchill-wrs-core:sync-windchill-parts-bom");
    assert.equal(replayDrain?.results[0]?.runId, "windchill-run-live-shape");
    assert.equal((calls[0] as { dryRun?: boolean } | undefined)?.dryRun, false);
    assert.deepEqual((calls[0] as { objectRefs?: string[] } | undefined)?.objectRefs, ["entityset:ProdMgmt/Parts"]);
    assert.equal(ready?.summary.ready, 1);
    assert.equal(ready?.summary.replayRequired, 0);
    assert.equal(ready?.items[0]?.lastSuccessfulRunId, "windchill-run-live-shape");
    assert.equal(ready?.items[0]?.replayFromCheckpoint, undefined);
    assert.equal(rows?.summary.active, 1);
    assert.equal(rows?.storage.activeView?.transactionId, "windchill-run-live-shape");
    const governedDatasetKernelRead = governedDataset?.storage.kernelRead;
    assert.ok(governedDatasetKernelRead);
    assert.equal(governedDatasetKernelRead.status, "ready");
  });

  it("projects one connector run with multiple Windchill object types into separate kernel batches", async () => {
    const service = createDataConnectionServiceFromConnectors({
      ...serviceOptions(),
      persistence: withMemoryDataConnectionMirrorGenerations(createMemoryPlatformPersistence()),
      adapters: [windchillArtifactAdapter([], [
        windchillPartArtifact(),
        {
          ...windchillPartArtifact(),
          artifactId: "windchill:sync-windchill-principal-directory:PrincipalMgmt/Users:sample",
          name: "Windchill users sample",
          entityRef: "entityset:PrincipalMgmt/Users",
          fields: ["User Name", "Full Name", "Email"].map((name) => ({
            name,
            type: "CHAR",
            origin: "Windchill WRS/OData",
            linked: 1
          })),
          rows: [["wcadmin", "Windchill Administrator", "wcadmin@example.com"]],
          rowCount: 1,
          truncated: false
        }
      ])]
    });

    const run = await service.runSyncs?.({
      ...TEST_TENANT,
      syncIds: ["sync-windchill-parts-bom"],
      objectRefs: ["entityset:ProdMgmt/Parts", "entityset:PrincipalMgmt/Users"],
      projectId: "demo-manufacturing-ops",
      resourceId: "windchill-source",
      resourceType: "data-connection-source",
      dryRun: false
    });
    const partOutput = await firstMirrorOutputQueryScope(service, {
      sourceId: "source-windchill-wrs-core",
      targetObjectTypeId: "entityset:ProdMgmt/Parts"
    });
    const userOutput = await firstMirrorOutputQueryScope(service, {
      sourceId: "source-windchill-wrs-core",
      targetObjectTypeId: "entityset:PrincipalMgmt/Users"
    });
    const partRows = await service.listMirroredDatasetRows?.(10, {
      ...mirrorOutputDatasetFilters(partOutput),
      targetObjectTypeId: "entityset:ProdMgmt/Parts"
    });
    const userRows = await service.listMirroredDatasetRows?.(10, {
      ...mirrorOutputDatasetFilters(userOutput),
      targetObjectTypeId: "entityset:PrincipalMgmt/Users"
    });
    const partDataset = await service.queryGovernedDataset?.(10, {
      ...mirrorOutputDatasetFilters(partOutput),
      targetObjectTypeId: "entityset:ProdMgmt/Parts",
      staleAfterSeconds: 90 * 24 * 60 * 60
    });
    const userDataset = await service.queryGovernedDataset?.(10, {
      ...mirrorOutputDatasetFilters(userOutput),
      targetObjectTypeId: "entityset:PrincipalMgmt/Users",
      staleAfterSeconds: 90 * 24 * 60 * 60
    });

    assert.equal(run?.ok, true);
    assert.equal(run?.summary.completed, 1);
    assert.equal(run?.summary.rows, 2);
    assert.notEqual(partOutput.resourceId, userOutput.resourceId);
    assert.notEqual(partOutput.targetDatasetId, userOutput.targetDatasetId);
    assert.equal(partRows?.summary.active, 1);
    assert.equal(partRows?.items[0]?.targetObjectTypeId, "entityset:ProdMgmt/Parts");
    assert.equal(userRows?.summary.active, 1);
    assert.equal(userRows?.items[0]?.targetObjectTypeId, "entityset:PrincipalMgmt/Users");
    const partDatasetKernelRead = partDataset?.storage.kernelRead;
    assert.ok(partDatasetKernelRead);
    assert.equal(partDatasetKernelRead.status, "ready");
    assert.equal(partDataset?.storage.activeView?.dataset.objectTypeId, "entityset:ProdMgmt/Parts");
    assert.equal(partDataset?.summary.active, 1);
    const userDatasetKernelRead = userDataset?.storage.kernelRead;
    assert.ok(userDatasetKernelRead);
    assert.equal(userDatasetKernelRead.status, "ready");
    assert.equal(userDataset?.storage.activeView?.dataset.objectTypeId, "entityset:PrincipalMgmt/Users");
    assert.equal(userDataset?.summary.active, 1);
  });

  it("does not materialize Codebeamer fixture rows without a connector service", async () => {
    const service = createDataConnectionServiceFromConnectors({
      ...serviceOptions(),
      persistence: createMemoryPlatformPersistence(),
      adapters: [createCodebeamerConnectorAdapter({ appRoot: process.cwd() })]
    });
    const registry = await service.registry();
    assert.equal(registry.sourceTypes?.some((sourceType) => sourceType.id === "codebeamer-rest"), true);
    assert.equal(registry.sources.some((source) => source.kind === "codebeamer-rest"), false);
    assert.equal(registry.syncs.some((sync) => sync.id === "sync-codebeamer-tracker-items"), false);
  });

  it("persists and drains project-scoped sync schedules through the connector service", async () => {
    const calls: DataConnectionConnectorRequest[] = [];
    const drainLockKeys: string[] = [];
    const persistence = withMemoryDataConnectionMirrorGenerations(createMemoryPlatformPersistence());
    persistence.withAdvisoryLock = async (key, task) => {
      drainLockKeys.push(key);
      return task();
    };
    const service = createDataConnectionServiceFromConnectors({
      ...serviceOptions(),
      persistence,
      adapters: [windchillArtifactAdapter(calls)]
    });

    const upserted = await service.upsertSyncSchedule?.({
      syncId: "sync-windchill-parts-bom",
      intervalMs: 60_000,
      nextRunAt: "2999-01-01T00:00:00.000Z",
      dryRun: false,
      objectRefs: ["entityset:ProdMgmt/Parts"],
      requestedBy: "scheduler",
      projectId: "demo-manufacturing-ops"
    }, {
      projectId: "demo-manufacturing-ops",
      organizationId: "platform",
      spaceId: "platform-default"
    });
    const listed = await service.listSyncSchedules?.(10, {
      ...TEST_TENANT,
      projectId: "demo-manufacturing-ops"
    });
    const registry = await service.registry({
      ...TEST_TENANT,
      projectId: "demo-manufacturing-ops"
    });
    await assert.rejects(
      () => service.drainSyncSchedules!({
        now: "2999-01-01T00:00:00.000Z",
        limit: 5,
        requestedBy: "tenantless-operator"
      }, {
        projectId: "demo-manufacturing-ops"
      }),
      /requires explicit organizationId and spaceId/
    );
    const drained = await service.drainSyncSchedules?.({
      now: "2999-01-01T00:00:00.000Z",
      limit: 5,
      requestedBy: "operator"
    }, {
      projectId: "demo-manufacturing-ops",
      organizationId: "platform",
      spaceId: "platform-default"
    });
    const afterDrain = await service.listSyncSchedules?.(10, {
      ...TEST_TENANT,
      projectId: "demo-manufacturing-ops"
    });

    assert.equal(upserted?.kind, "data_connection_sync_schedule");
    assert.equal(upserted?.schedule.status, "active");
    assert.equal(upserted?.schedule.schedule, "Every 1 minute");
    assert.equal(upserted?.schedule.projectId, "demo-manufacturing-ops");
    assert.equal(listed?.summary.active, 1);
    assert.equal(registry.gaps.includes("No scheduler exists for recurring syncs; current syncs run on demand through tools or scripts."), false);
    assert.equal(drained?.kind, "data_connection_sync_schedule_drain");
    assert.equal(drained?.summary.completed, 1, JSON.stringify(drained));
    assert.equal(drained?.summary.blocked, 0);
    assert.deepEqual(drainLockKeys, [
      "data-connection-sync-schedule-drain:platform:platform-default:demo-manufacturing-ops",
      "default:data-connection-sync-run:platform:platform-default:demo-manufacturing-ops:sync-windchill-parts-bom"
    ]);
    assert.equal(drained?.runs[0]?.projectId, "demo-manufacturing-ops");
    const drainedKernelRead = drained?.results[0]?.kernelRead;
    assert.ok(drainedKernelRead);
    assert.equal(drainedKernelRead.status, "ready");
    assert.equal(drainedKernelRead.recommendedAction, "serve_current_view");
    assert.equal(calls[0]?.operation, "runSync");
    assert.equal((calls[0] as { dryRun?: boolean } | undefined)?.dryRun, false);
    assert.deepEqual((calls[0] as { objectRefs?: string[] } | undefined)?.objectRefs, ["entityset:ProdMgmt/Parts"]);
    assert.equal((calls[0] as { requestedBy?: string } | undefined)?.requestedBy, "operator");
    assert.equal(afterDrain?.items[0]?.lastRunId, drained?.runs[0]?.runId);
    assert.equal(afterDrain?.items[0]?.lastStatus, "completed");
    assert.equal(afterDrain?.items[0]?.nextRunAt, "2999-01-01T00:01:00.000Z");
    const scheduleKernelRead = afterDrain?.items[0]?.kernelRead;
    assert.ok(scheduleKernelRead);
    assert.equal(scheduleKernelRead.status, "ready");
    assert.equal(scheduleKernelRead.recommendedAction, "serve_current_view");
  });

  it("records worker-owned source mirror runs and scopes current mirror state", async () => {
    const service = createDataConnectionServiceFromConnectors({
      ...serviceOptions(),
      persistence: createMemoryPlatformPersistence()
    });

    const recorded = await service.recordSourceMirrorRun?.(sourceMirrorRunRecord({
      projectId: "body-project-should-not-win",
      resourceId: "body-resource-should-not-win",
      resourceType: "body-resource-type"
    }), {
      projectId: "demo-manufacturing-ops",
      resourceId: "postgres-source-resource",
      resourceType: "data-connection-source"
    });
    const mirrors = await service.listSourceMirrors?.(10, {
      projectId: "demo-manufacturing-ops",
      resourceId: "postgres-source-resource",
      resourceType: "data-connection-source"
    });
    const runs = await service.listSourceMirrorRuns?.(10, {
      projectId: "demo-manufacturing-ops"
    });
    const filteredMirrors = await service.listSourceMirrors?.(10, {
      projectId: "demo-manufacturing-ops",
      resourceId: "postgres-source-resource",
      resourceType: "data-connection-source",
      mirrorId: "source-mirror-demo",
      sourceId: "source-postgres-demo",
      sourceInstanceId: "source-postgres-demo:instance",
      status: "healthy",
      mode: "incremental",
      targetDatasetId: "dataset:postgres-demo",
      targetObjectTypeId: "objectType:SupportRequest",
      schemaDigest: "sha256:schema"
    });
    const filteredRuns = await service.listSourceMirrorRuns?.(10, {
      projectId: "demo-manufacturing-ops",
      resourceId: "postgres-source-resource",
      resourceType: "data-connection-source",
      runId: "mirror-run-demo",
      mirrorId: "source-mirror-demo",
      sourceId: "source-postgres-demo",
      sourceInstanceId: "source-postgres-demo:instance",
      status: "completed",
      mode: "incremental",
      targetDatasetId: "dataset:postgres-demo",
      targetObjectTypeId: "objectType:SupportRequest",
      schemaDigest: "sha256:schema"
    });

    assert.equal(recorded?.kind, "data_connection_source_mirror_run");
    assert.equal(recorded?.mirror.status, "healthy");
    assert.equal(recorded?.mirror.projectId, "demo-manufacturing-ops");
    assert.equal(recorded?.mirror.resourceId, "postgres-source-resource");
    assert.equal(recorded?.mirror.lastSuccessfulRunId, "mirror-run-demo");
    assert.equal(mirrors?.summary.healthy, 1);
    assert.deepEqual(mirrors?.items.map((mirror) => mirror.mirrorId), ["source-mirror-demo"]);
    assert.equal(runs?.summary.completed, 1);
    assert.equal(runs?.items[0]?.projectId, "demo-manufacturing-ops");
    assert.equal(runs?.items[0]?.resourceId, "postgres-source-resource");
    assert.deepEqual(filteredMirrors?.items.map((mirror) => mirror.mirrorId), ["source-mirror-demo"]);
    assert.deepEqual(filteredRuns?.items.map((run) => run.runId), ["mirror-run-demo"]);
  });

  it("lists and decides mirror schema reviews created from worker-owned mirror runs", async () => {
    const service = createDataConnectionServiceFromConnectors({
      ...serviceOptions(),
      persistence: createMemoryPlatformPersistence()
    });

    await service.recordSourceMirrorRun?.(sourceMirrorRunRecord({
      provenance: {
        provider: "source_mirror",
        registryVersion: "registry-v1",
        sourceSystem: "postgres",
        schemaGovernance: {
          schemaDigest: "sha256:schema-two",
          fieldFingerprint: "fingerprint-two",
          artifacts: [{
            artifactId: "artifact:support_requests",
            name: "Support requests",
            fieldCount: 2,
            fields: [
              { name: "id", type: "TEXT" },
              { name: "priority", type: "TEXT" }
            ]
          }],
          publication: {
            mode: "auto_published_projection",
            reviewState: "schema_changed_review_recommended",
            reason: "Schema fingerprint changed."
          },
          change: {
            status: "changed",
            changedAt: "2026-06-20T00:01:00.000Z",
            previousFieldFingerprint: "fingerprint-one",
            previousSchemaDigest: "sha256:schema-one",
            addedFields: ["artifact:support_requests.priority"],
            removedFields: [],
            changedFields: []
          },
          evidence: ["Mirror source-mirror-demo"]
        }
      }
    }), {
      projectId: "demo-manufacturing-ops",
      resourceId: "postgres-source-resource",
      resourceType: "data-connection-source"
    });

    const listed = await service.listMirrorSchemaReviews?.(10, {
      projectId: "demo-manufacturing-ops",
      resourceId: "postgres-source-resource"
    });
    const healthBeforeDecision = await service.sourceMirrorHealth?.({
      projectId: "demo-manufacturing-ops",
      resourceId: "postgres-source-resource",
      staleAfterSeconds: 90 * 24 * 60 * 60
    });
    const reviewId = listed?.items[0]?.reviewId;
    assert.ok(reviewId);
    const decided = await service.decideMirrorSchemaReview?.(
      reviewId,
      { decision: "approved", reason: "Expected source rollout." },
      {
        projectId: "demo-manufacturing-ops",
        resourceId: "postgres-source-resource",
        actor: "platform-admin"
      }
    );
    const approved = await service.listMirrorSchemaReviews?.(10, {
      projectId: "demo-manufacturing-ops",
      resourceId: "postgres-source-resource",
      status: "approved",
      mirrorId: "source-mirror-demo",
      fieldFingerprint: "fingerprint-two"
    });
    const pending = await service.listMirrorSchemaReviews?.(10, {
      projectId: "demo-manufacturing-ops",
      resourceId: "postgres-source-resource",
      status: "pending"
    });

    assert.deepEqual(listed?.page, { limit: 10, nextCursor: null });
    assert.equal(listed?.summary.pending, 1);
    assert.equal(healthBeforeDecision?.summary.schemaReviews.pending, 1);
    assert.equal(healthBeforeDecision?.summary.schemaReviews.changed, 1);
    assert.equal(healthBeforeDecision?.health.reasons.includes("pending_schema_reviews"), true);
    assert.equal(decided?.review.status, "approved");
    assert.equal(decided?.review.decidedBy, "platform-admin");
    assert.equal(decided?.review.decisionReason, "Expected source rollout.");
    assert.deepEqual(approved?.items.map((review) => review.reviewId), [reviewId]);
    assert.equal(approved?.summary.approved, 1);
    assert.deepEqual(pending?.items, []);
  });

  it("dispatches governed writeback through connectors and records operation audit", async () => {
    const calls: DataConnectionConnectorRequest[] = [];
    const service = createDataConnectionServiceFromConnectors({
      ...serviceOptions(),
      persistence: createMemoryPlatformPersistence(),
      adapters: [codebeamerWritebackAdapter(calls)]
    });

    const response = await service.writeBackRecords?.({
      ...TEST_TENANT,
      sourceTypeId: "codebeamer-rest",
      objectRef: "tracker:4322",
      action: "update",
      dryRun: true,
      requestedBy: "admin",
      projectId: OFFICIAL_DEMO_PROJECT_ID,
      resourceId: "codebeamer-tracker-4322",
      resourceType: "data-connection-source",
      records: [{
        recordId: "1518",
        currentFields: { Name: "Recovered requirement title" },
        fields: { Name: "Updated requirement title" }
      }]
    });
    const operations = await service.listOperations?.(10);
    const proposals = await service.listWriteBackProposals?.(10, {
      projectId: OFFICIAL_DEMO_PROJECT_ID,
      resourceId: "codebeamer-tracker-4322",
      resourceType: "data-connection-source"
    });
    const hiddenProposals = await service.listWriteBackProposals?.(10, {
      projectId: "other-project"
    });
    await assert.rejects(
      () => service.executeWriteBackProposal?.(
        response?.proposal.proposalId ?? "",
        { actor: "early-executor" },
        { projectId: OFFICIAL_DEMO_PROJECT_ID }
      ) ?? Promise.resolve(),
      (error: unknown) =>
        error instanceof Error &&
        (error as { status?: number }).status === 409 &&
        error.message.includes("must be approved or retryable before execution")
    );
    const approved = await service.decideWriteBackProposal?.(
      response?.proposal.proposalId ?? "",
      "approved",
      {
        actor: "approver",
        reason: "Dry-run reviewed",
        changeTicket: "CHG-1001"
      },
      {
        projectId: OFFICIAL_DEMO_PROJECT_ID,
        resourceId: "codebeamer-tracker-4322",
        resourceType: "data-connection-source"
      }
    );
    const hiddenDecision = await service.decideWriteBackProposal?.(
      response?.proposal.proposalId ?? "",
      "rejected",
      { actor: "other-approver" },
      { projectId: "other-project" }
    );
    const decidedProposals = await service.listWriteBackProposals?.(10, {
      projectId: OFFICIAL_DEMO_PROJECT_ID
    });
    const executed = await service.executeWriteBackProposal?.(
      response?.proposal.proposalId ?? "",
      {
        actor: "executor",
        reason: "Approval complete"
      },
      {
        projectId: OFFICIAL_DEMO_PROJECT_ID,
        resourceId: "codebeamer-tracker-4322",
        resourceType: "data-connection-source"
      }
    );
    const finalProposals = await service.listWriteBackProposals?.(10, {
      projectId: OFFICIAL_DEMO_PROJECT_ID
    });

    assert.equal(response?.kind, "data_connection_writeback");
    assert.equal(response?.ok, true);
    assert.equal(response?.summary.completed, 1);
    assert.equal(response?.summary.dryRun, true);
    assert.equal(response?.proposal.status, "dry_run_ready");
    assert.equal(response?.proposal.approvalRequired, true);
    assert.equal(response?.proposal.target, "tracker:4322");
    assert.equal(response?.operation.operationType, "writeback_records");
    assert.equal(response?.operation.targetKind, "connector_object");
    assert.equal(response?.operation.targetId, "tracker:4322");
    assert.equal(response?.operation.sourceId, "data-connection-codebeamer-rest-tracker:4322");
    assert.equal(response?.operation.writeBackProposal?.proposalId, response?.proposal.proposalId);
    assert.equal(response?.operation.writeBackProposal?.status, "dry_run_ready");
    assert.equal(response?.operation.writeBackProposal?.executionMode, "dry_run");
    assert.equal(response?.operation.writeBackProposal?.approvalRequired, true);
    assert.match(response?.operation.detail ?? "", /Proposal dcwb-/);
    assert.equal(operations?.items[0]?.operationId, response?.operation.operationId);
    assert.equal(operations?.items[0]?.writeBackProposal?.proposalId, response?.proposal.proposalId);
    assert.equal(proposals?.kind, "data_connection_writeback_proposals");
    assert.equal(proposals?.summary.total, 1);
    assert.equal(proposals?.summary.review, 1);
    assert.equal(proposals?.summary.runnable, 0);
    assert.equal(proposals?.summary.fieldConflicts, 0);
    assert.equal(proposals?.summary.editedResolutions, 0);
    assert.ok(proposals?.summary.oldestReviewAt);
    assert.deepEqual(proposals?.summary.activity?.map((bucket) => ({
      date: bucket.date,
      created: bucket.created
    })), [{
      date: proposals?.summary.oldestReviewAt?.slice(0, 10),
      created: 1
    }]);
    assert.equal(proposals?.proposals[0]?.proposalId, response?.proposal.proposalId);
    assert.equal(proposals?.proposals[0]?.operationId, response?.operation.operationId);
    assert.equal(proposals?.proposals[0]?.projectId, OFFICIAL_DEMO_PROJECT_ID);
    assert.equal(proposals?.proposals[0]?.resourceId, "codebeamer-tracker-4322");
    assert.equal(proposals?.proposals[0]?.sourceId, "data-connection-codebeamer-rest-tracker:4322");
    assert.equal(proposals?.proposals[0]?.recordCount, 1);
    assert.deepEqual(proposals?.proposals[0]?.records[0]?.currentFields, { Name: "Recovered requirement title" });
    assert.equal(proposals?.proposals[0]?.completedCount, 1);
    assert.equal(proposals?.proposals[0]?.blockedCount, 0);
    assert.deepEqual(hiddenProposals?.proposals, []);
    assert.equal(hiddenProposals?.summary.total, 0);
    assert.equal(approved?.kind, "data_connection_writeback_proposal");
    assert.equal(approved?.proposal.status, "approved");
    assert.equal(approved?.proposal.approvedBy, "approver");
    assert.equal(approved?.proposal.decisionReason, "Dry-run reviewed");
    assert.equal(approved?.proposal.changeTicket, "CHG-1001");
    assert.equal(hiddenDecision, null);
    assert.equal(decidedProposals?.proposals[0]?.status, "approved");
    assert.equal(calls[0]?.operation, "writeBackRecords");
    assert.equal(executed?.kind, "data_connection_writeback_proposal_execution");
    assert.equal(executed?.proposal.status, "execution_recorded");
    assert.equal(executed?.proposal.executionOperationId, executed?.operation.operationId);
    assert.equal(executed?.proposal.executedBy, "executor");
    assert.equal(executed?.proposal.executionAttempts?.[0]?.status, "completed");
    assert.equal(executed?.proposal.executionAttempts?.[0]?.writes?.[0]?.status, "completed");
    assert.equal(executed?.proposal.executionAttempts?.[0]?.writes?.[0]?.objectRef, "tracker:4322");
    assert.equal(executed?.summary.dryRun, false);
    assert.equal(finalProposals?.proposals[0]?.status, "execution_recorded");
    assert.equal(finalProposals?.proposals[0]?.executionAttempts?.[0]?.writes?.[0]?.status, "completed");
    assert.deepEqual(new Set(finalProposals?.auditTrail.map((entry) => entry.event)), new Set([
      "execution_attempted",
      "execution_recorded",
      "approved",
      "created"
    ]));
    const attemptedAuditEntry = finalProposals?.auditTrail.find((entry) => entry.event === "execution_attempted");
    const recordedAuditEntry = finalProposals?.auditTrail.find((entry) => entry.event === "execution_recorded");
    assert.equal(attemptedAuditEntry?.proposalId, response?.proposal.proposalId);
    assert.equal(attemptedAuditEntry?.actor, "executor");
    assert.equal(attemptedAuditEntry?.projectId, OFFICIAL_DEMO_PROJECT_ID);
    assert.equal(recordedAuditEntry?.operationId, executed?.operation.operationId);
    assert.equal(calls[1]?.operation, "writeBackRecords");
    assert.equal((calls[1] as { dryRun?: boolean } | undefined)?.dryRun, false);
    assert.deepEqual((calls[0] as { records?: unknown[] } | undefined)?.records, [{
      recordId: "1518",
      currentFields: { Name: "Recovered requirement title" },
      fields: { Name: "Updated requirement title" }
    }]);
    assert.deepEqual((calls[1] as { records?: unknown[] } | undefined)?.records, [{
      recordId: "1518",
      currentFields: { Name: "Recovered requirement title" },
      fields: { Name: "Updated requirement title" }
    }]);
  });

  it("requires connector branch isolation and preserves branch identity through writeback audit", async () => {
    const request = {
      sourceTypeId: "codebeamer-rest",
      objectRef: "tracker:4322",
      action: "update" as const,
      dryRun: false,
      branchName: "feature/action-test",
      requestedBy: "admin",
      projectId: OFFICIAL_DEMO_PROJECT_ID,
      resourceId: "codebeamer-tracker-4322",
      resourceType: "data-connection-source",
      organizationId: "org-one",
      spaceId: "space-one",
      records: [{
        recordId: "1518",
        fields: { Name: "Branch-only title" }
      }]
    };
    const blockedCalls: DataConnectionConnectorRequest[] = [];
    const blockedService = createDataConnectionServiceFromConnectors({
      ...serviceOptions(),
      persistence: createMemoryPlatformPersistence(),
      adapters: [codebeamerWritebackAdapter(blockedCalls)]
    });
    const blocked = await blockedService.writeBackRecords?.(request);
    assert.equal(blocked?.ok, false);
    assert.equal(blockedCalls.length, 0);
    assert.match(
      blocked?.connector.writes[0]?.blockers.join(" ") ?? "",
      /governed_branch_writeback/
    );

    const branchCalls: DataConnectionConnectorRequest[] = [];
    const branchService = createDataConnectionServiceFromConnectors({
      ...serviceOptions(),
      persistence: createMemoryPlatformPersistence(),
      adapters: [codebeamerWritebackAdapter(branchCalls, { branchWriteback: true })]
    });
    const executed = await branchService.writeBackRecords?.(request);
    const proposals = await branchService.listWriteBackProposals?.(10, {
      projectId: OFFICIAL_DEMO_PROJECT_ID,
      organizationId: "org-one",
      spaceId: "space-one"
    });
    assert.equal(executed?.ok, true);
    assert.equal(branchCalls.length, 1);
    assert.equal(branchCalls[0]?.branchName, "feature/action-test");
    assert.equal(proposals?.proposals[0]?.branchName, "feature/action-test");
  });

  it("keeps blocked approved writeback executions retryable with attempt history", async () => {
    const calls: DataConnectionConnectorRequest[] = [];
    const service = createDataConnectionServiceFromConnectors({
      ...serviceOptions(),
      persistence: createMemoryPlatformPersistence(),
      adapters: [codebeamerWritebackAdapter(calls, { blockLiveAttempts: 1 })]
    });

    const planned = await service.writeBackRecords?.({
      ...TEST_TENANT,
      sourceTypeId: "codebeamer-rest",
      objectRef: "tracker:4322",
      action: "update",
      dryRun: true,
      projectId: "demo-manufacturing-ops",
      records: [{
        recordId: "1518",
        fields: { Name: "Retryable update" }
      }]
    });
    await service.decideWriteBackProposal?.(
      planned?.proposal.proposalId ?? "",
      "approved",
      { actor: "approver" },
      { ...TEST_TENANT, projectId: "demo-manufacturing-ops" }
    );

    const failed = await service.executeWriteBackProposal?.(
      planned?.proposal.proposalId ?? "",
      { actor: "executor", reason: "first attempt" },
      { ...TEST_TENANT, projectId: "demo-manufacturing-ops" }
    );
    const retried = await service.executeWriteBackProposal?.(
      planned?.proposal.proposalId ?? "",
      { actor: "executor", reason: "retry after conflict" },
      { ...TEST_TENANT, projectId: "demo-manufacturing-ops" }
    );

    assert.equal(failed?.proposal.status, "execution_failed");
    assert.equal(failed?.proposal.blockedCount, 1);
    assert.equal(failed?.proposal.executionAttempts?.length, 1);
    assert.equal(failed?.proposal.executionAttempts?.[0]?.status, "blocked");
    assert.match(failed?.proposal.executionAttempts?.[0]?.blockers.join("\n") ?? "", /simulated conflict/i);
    assert.equal(retried?.proposal.status, "execution_recorded");
    assert.equal(retried?.proposal.executionAttempts?.length, 2);
    assert.equal(retried?.proposal.executionAttempts?.[0]?.status, "blocked");
    assert.equal(retried?.proposal.executionAttempts?.[1]?.status, "completed");
    assert.equal(calls.filter((call) => (call as { dryRun?: boolean }).dryRun === false).length, 2);
  });

  it("reconciles stale writeback proposal revisions from blocked execution attempts", async () => {
    const calls: DataConnectionConnectorRequest[] = [];
    const service = createDataConnectionServiceFromConnectors({
      ...serviceOptions(),
      persistence: createMemoryPlatformPersistence(),
      adapters: [codebeamerWritebackAdapter(calls, { blockLiveAttempts: 1 })]
    });

    const planned = await service.writeBackRecords?.({
      ...TEST_TENANT,
      sourceTypeId: "codebeamer-rest",
      objectRef: "tracker:4322",
      action: "update",
      dryRun: true,
      projectId: "demo-manufacturing-ops",
      records: [{
        recordId: "1518",
        expectedRevision: "7",
        currentFields: { Name: "Recovered requirement title" },
        fields: { Name: "Retryable update" }
      }]
    });
    await service.decideWriteBackProposal?.(
      planned?.proposal.proposalId ?? "",
      "approved",
      { actor: "approver" },
      { ...TEST_TENANT, projectId: "demo-manufacturing-ops" }
    );
    const failed = await service.executeWriteBackProposal?.(
      planned?.proposal.proposalId ?? "",
      { actor: "executor", reason: "first attempt" },
      { projectId: "demo-manufacturing-ops" }
    );
    const reconciled = await service.reconcileWriteBackProposalRevision?.(
      planned?.proposal.proposalId ?? "",
      {
        actor: "reconciler",
        reason: "accept current Codebeamer revision",
        fieldResolutions: [{
          recordId: "1518",
          field: "Name",
          action: "accept_current",
          currentValue: "Current Codebeamer title",
          proposedValue: "Retryable update",
          baselineValue: "Recovered requirement title"
        }]
      },
      { projectId: "demo-manufacturing-ops" }
    );
    const retried = await service.executeWriteBackProposal?.(
      planned?.proposal.proposalId ?? "",
      { actor: "executor", reason: "retry after revision reconcile" },
      { projectId: "demo-manufacturing-ops" }
    );

    assert.equal(failed?.proposal.status, "execution_failed");
    assert.equal(failed?.proposal.executionAttempts?.[0]?.writes?.[0]?.expectedRevision, "7");
    assert.equal(failed?.proposal.executionAttempts?.[0]?.writes?.[0]?.currentRevision, "8");
    assert.deepEqual(failed?.proposal.executionAttempts?.[0]?.writes?.[0]?.fieldConflicts, [{
      field: "Name",
      proposedValue: "Retryable update",
      currentValue: "Current Codebeamer title",
      baselineValue: "Recovered requirement title"
    }]);
    assert.equal(reconciled?.proposal.status, "approved");
    assert.equal(reconciled?.proposal.records[0]?.expectedRevision, "8");
    assert.deepEqual(reconciled?.proposal.records[0]?.fields, {});
    assert.deepEqual(reconciled?.proposal.records[0]?.currentFields, { Name: "Current Codebeamer title" });
    assert.deepEqual(reconciled?.proposal.fieldReconciliations, [{
      recordId: "1518",
      field: "Name",
      action: "accept_current",
      proposedValue: "Retryable update",
      currentValue: "Current Codebeamer title",
      baselineValue: "Recovered requirement title"
    }]);
    assert.equal(reconciled?.proposal.reconciledBy, "reconciler");
    assert.equal(reconciled?.proposal.reconciliationReason, "accept current Codebeamer revision");
    assert.equal(retried?.proposal.status, "execution_recorded");
    assert.equal((calls[2] as { records?: Array<{ expectedRevision?: string | number }> } | undefined)?.records?.[0]?.expectedRevision, "8");
    assert.deepEqual((calls[2] as { records?: Array<{ fields?: Record<string, unknown> }> } | undefined)?.records?.[0]?.fields, {});
  });

  it("drains approved writeback proposals and skips non-runnable proposals", async () => {
    const calls: DataConnectionConnectorRequest[] = [];
    const service = createDataConnectionServiceFromConnectors({
      ...serviceOptions(),
      persistence: createMemoryPlatformPersistence(),
      adapters: [codebeamerWritebackAdapter(calls)]
    });

    const approvedPlan = await service.writeBackRecords?.({
      ...TEST_TENANT,
      sourceTypeId: "codebeamer-rest",
      objectRef: "tracker:4322",
      action: "update",
      dryRun: true,
      projectId: "demo-manufacturing-ops",
      records: [{ recordId: "1518", fields: { Name: "Drain me" } }]
    });
    const rejectedPlan = await service.writeBackRecords?.({
      ...TEST_TENANT,
      sourceTypeId: "codebeamer-rest",
      objectRef: "tracker:4322",
      action: "update",
      dryRun: true,
      projectId: "demo-manufacturing-ops",
      records: [{ recordId: "1519", fields: { Name: "Do not drain" } }]
    });
    await service.decideWriteBackProposal?.(
      approvedPlan?.proposal.proposalId ?? "",
      "approved",
      { actor: "approver" },
      { projectId: "demo-manufacturing-ops" }
    );
    await service.decideWriteBackProposal?.(
      rejectedPlan?.proposal.proposalId ?? "",
      "rejected",
      { actor: "approver" },
      { projectId: "demo-manufacturing-ops" }
    );

    const drained = await service.drainWriteBackProposals?.(
      { actor: "drainer", reason: "scheduled outbox drain", limit: 5 },
      { ...TEST_TENANT, projectId: "demo-manufacturing-ops" }
    );

    assert.equal(drained?.kind, "data_connection_writeback_proposal_drain");
    assert.equal(drained?.summary.requested, 1);
    assert.equal(drained?.summary.executed, 1);
    assert.equal(drained?.summary.completed, 1);
    assert.equal(drained?.summary.blocked, 0);
    assert.equal(drained?.summary.reconciled, 0);
    assert.equal(drained?.summary.skipped, 1);
    assert.equal(drained?.executions[0]?.proposal.proposalId, approvedPlan?.proposal.proposalId);
    assert.equal(drained?.skipped[0]?.proposalId, rejectedPlan?.proposal.proposalId);
    assert.equal(calls.filter((call) => (call as { dryRun?: boolean }).dryRun === false).length, 1);
  });

  it("drains runnable writeback proposals beyond the returned proposal page", async () => {
    const calls: DataConnectionConnectorRequest[] = [];
    const persistence = createMemoryPlatformPersistence();
    const service = createDataConnectionServiceFromConnectors({
      ...serviceOptions(),
      persistence,
      adapters: [codebeamerWritebackAdapter(calls)]
    });

    const approvedPlan = await service.writeBackRecords?.({
      ...TEST_TENANT,
      sourceTypeId: "codebeamer-rest",
      objectRef: "tracker:4322",
      action: "update",
      dryRun: true,
      projectId: "demo-manufacturing-ops",
      records: [{ recordId: "1518", fields: { Name: "Hidden approved drain" } }]
    });
    const approved = await service.decideWriteBackProposal?.(
      approvedPlan?.proposal.proposalId ?? "",
      "approved",
      { actor: "approver" },
      { projectId: "demo-manufacturing-ops" }
    );
    assert.ok(approved);
    const { approvedBy: _approvedBy, ...approvedProposalTemplate } = approved.proposal;
    const rejectedProposals: DataConnectionWriteBackProposalRecord[] = Array.from({ length: 12 }, (_, index) => ({
      ...approvedProposalTemplate,
      proposalId: `dcwb-hidden-rejected-${String(index).padStart(2, "0")}`,
      status: "rejected",
      createdAt: `2999-01-01T00:00:${String(index).padStart(2, "0")}.000Z`,
      decidedAt: `2999-01-01T00:00:${String(index).padStart(2, "0")}.000Z`,
      rejectedBy: "approver",
      decisionReason: "newer non-runnable proposal"
    }));
    await persistence.writeBatch(rejectedProposals.map((proposal): PlatformPersistenceWriteOperation => ({
      kind: "data-connection.writeback-proposal.upsert",
      namespace: "default",
      proposal
    })));

    const listed = await service.listWriteBackProposals?.(5, {
      projectId: "demo-manufacturing-ops"
    });
    const drained = await service.drainWriteBackProposals?.(
      { actor: "drainer", reason: "scheduled outbox drain", limit: 1 },
      { ...TEST_TENANT, projectId: "demo-manufacturing-ops" }
    );

    assert.equal(listed?.proposals.some((proposal) => proposal.proposalId === approved.proposal.proposalId), false);
    assert.equal(listed?.summary.total, 13);
    assert.equal(listed?.summary.approved, 1);
    assert.equal(listed?.summary.rejected, 12);
    assert.equal(drained?.summary.requested, 1);
    assert.equal(drained?.summary.executed, 1);
    assert.equal(drained?.executions[0]?.proposal.proposalId, approved.proposal.proposalId);
    assert.equal(calls.filter((call) => (call as { dryRun?: boolean }).dryRun === false).length, 1);
  });

  it("does not drain failed writeback proposals before their retry window", async () => {
    const calls: DataConnectionConnectorRequest[] = [];
    const service = createDataConnectionServiceFromConnectors({
      ...serviceOptions(),
      persistence: createMemoryPlatformPersistence(),
      adapters: [codebeamerWritebackAdapter(calls, { blockLiveAttempts: 1 })]
    });

    const planned = await service.writeBackRecords?.({
      ...TEST_TENANT,
      sourceTypeId: "codebeamer-rest",
      objectRef: "tracker:4322",
      action: "update",
      dryRun: true,
      projectId: "demo-manufacturing-ops",
      records: [{ recordId: "1518", fields: { Name: "Retry later" } }]
    });
    await service.decideWriteBackProposal?.(
      planned?.proposal.proposalId ?? "",
      "approved",
      { actor: "approver" },
      { projectId: "demo-manufacturing-ops" }
    );
    const failed = await service.executeWriteBackProposal?.(
      planned?.proposal.proposalId ?? "",
      { actor: "executor", reason: "first attempt" },
      { projectId: "demo-manufacturing-ops" }
    );

    const drained = await service.drainWriteBackProposals?.(
      { actor: "drainer", reason: "scheduled outbox drain", limit: 5 },
      { ...TEST_TENANT, projectId: "demo-manufacturing-ops" }
    );

    assert.equal(failed?.proposal.status, "execution_failed");
    assert.equal(failed?.proposal.retryAfterSeconds, 300);
    assert.ok(failed?.proposal.nextRetryAt);
    assert.equal(drained?.summary.requested, 0);
    assert.equal(drained?.summary.executed, 0);
    assert.equal(drained?.summary.skipped, 1);
    assert.equal(drained?.skipped[0]?.proposalId, planned?.proposal.proposalId);
    assert.equal(calls.filter((call) => (call as { dryRun?: boolean }).dryRun === false).length, 1);
  });

  it("can auto-reconcile revision conflicts during an explicit proposal drain", async () => {
    const calls: DataConnectionConnectorRequest[] = [];
    const service = createDataConnectionServiceFromConnectors({
      ...serviceOptions(),
      persistence: createMemoryPlatformPersistence(),
      adapters: [codebeamerWritebackAdapter(calls, { blockLiveAttempts: 1 })]
    });

    const planned = await service.writeBackRecords?.({
      ...TEST_TENANT,
      sourceTypeId: "codebeamer-rest",
      objectRef: "tracker:4322",
      action: "update",
      dryRun: true,
      projectId: "demo-manufacturing-ops",
      records: [{
        recordId: "1518",
        expectedRevision: "7",
        fields: { Name: "Drain and reconcile me" }
      }]
    });
    await service.decideWriteBackProposal?.(
      planned?.proposal.proposalId ?? "",
      "approved",
      { actor: "approver" },
      { projectId: "demo-manufacturing-ops" }
    );

    const drained = await service.drainWriteBackProposals?.(
      {
        actor: "drainer",
        reason: "operator drain with auto reconcile",
        limit: 5,
        autoReconcileRevisionConflicts: true
      },
      { ...TEST_TENANT, projectId: "demo-manufacturing-ops" }
    );
    const finalProposals = await service.listWriteBackProposals?.(10, {
      projectId: "demo-manufacturing-ops"
    });

    assert.equal(drained?.summary.requested, 1);
    assert.equal(drained?.summary.executed, 2);
    assert.equal(drained?.summary.completed, 1);
    assert.equal(drained?.summary.blocked, 1);
    assert.equal(drained?.summary.reconciled, 1);
    assert.equal(drained?.executions[0]?.proposal.status, "execution_failed");
    assert.equal(drained?.executions[0]?.proposal.executionAttempts?.[0]?.writes?.[0]?.currentRevision, "8");
    assert.equal(drained?.executions[1]?.proposal.status, "execution_recorded");
    assert.equal(drained?.executions[1]?.proposal.executionAttempts?.length, 2);
    assert.equal(finalProposals?.proposals[0]?.status, "execution_recorded");
    assert.equal(finalProposals?.proposals[0]?.records[0]?.expectedRevision, "8");
    assert.equal(finalProposals?.proposals[0]?.reconciledBy, "drainer");
    assert.equal(finalProposals?.proposals[0]?.reconciliationReason, "operator drain with auto reconcile");
    assert.equal(calls.filter((call) => (call as { dryRun?: boolean }).dryRun === false).length, 2);
    assert.equal((calls[2] as { records?: Array<{ expectedRevision?: string | number }> } | undefined)?.records?.[0]?.expectedRevision, "8");
  });
});
