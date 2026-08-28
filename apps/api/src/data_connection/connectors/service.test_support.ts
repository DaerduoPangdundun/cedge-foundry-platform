import type {
  DataConnectionConnectorAgentRecord,
  DataConnectionConnectorManifest,
  DataConnectionConnectorRequest,
  DataConnectionSourceMirrorRunRecord,
  DataConnectionSource,
  DataConnectionSyncArtifact
} from "#shared/data-connection";
import { OFFICIAL_DEMO_PROJECT_ID } from "#shared/projects";
import type { DataConnectionConnectorAdapter, DataConnectionConnectorCatalog } from "./adapter.js";
import { createDataConnectionServiceFromConnectors } from "./service.js";

export function serviceOptions(): Parameters<typeof createDataConnectionServiceFromConnectors>[0] {
  return {
    appRoot: "unused",
    adapters: [],
    connectorAgentDispatchEgressPolicy: {
      allowedHosts: ["*.customer.lan", "agent.example", "*.invalid"],
      allowInsecureHttp: true
    },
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
      warnings: []
    }
  };
}

export function serviceManifest(): DataConnectionConnectorManifest {
  return {
    id: "test.catia",
    sourceTypeId: "test-catia",
    name: "Test CATIA",
    vendor: "Test",
    family: "CAD",
    protocol: "native",
    version: "0.1.0",
    status: "planned",
    capabilities: ["discover_sources"],
    operations: ["discoverSources"],
    auth: { mode: "none", secretRefRequired: false, fields: [] },
    runtime: {
      placement: "connector_service",
      adapterId: "test.catia",
      serviceName: "test-catia-service",
      worker: { type: "agent_worker", isolation: "service_process" }
    },
    tags: ["test"],
    governance: {
      dataClassification: ["test"],
      networkPolicy: "test",
      writebackPolicy: "read-only",
      auditEvents: []
    }
  };
}

export function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" }
  });
}

export function windchillArtifactAdapter(
  calls: DataConnectionConnectorRequest[] = [],
  artifacts: DataConnectionSyncArtifact[] = [windchillPartArtifact()],
  sourceSecurity: DataConnectionSource["security"] = {
    policyId: "policy:windchill-test-reviewed",
    markings: ["windchill:source-acl-parity-reviewed"],
    read: { actors: ["system:test"], groups: ["windchill-test-readers"] }
  }
): DataConnectionConnectorAdapter {
  const manifest: DataConnectionConnectorManifest = {
    id: "platform.windchill",
    sourceTypeId: "windchill-wrs",
    name: "PTC Windchill WRS/OData",
    vendor: "PTC",
    family: "PLM and manufacturing",
    protocol: "REST/OData",
    version: "test",
    status: "beta",
    capabilities: ["run_sync"],
    operations: ["planSync", "runSync"],
    auth: { mode: "platform_secret", secretRefRequired: true, fields: [] },
    runtime: {
      placement: "api_adapter",
      adapterId: "platform.windchill",
      serviceName: "windchill-connector-service"
    },
    tags: ["windchill"],
    governance: {
      dataClassification: ["engineering"],
      networkPolicy: "test",
      writebackPolicy: "read-only",
      auditEvents: ["connector.runSync"]
    }
  };
  return {
    manifest,
    catalog: (): DataConnectionConnectorCatalog => ({
      sourceTypes: [{
        id: "windchill-wrs",
        name: "PTC Windchill WRS/OData",
        family: "PLM and manufacturing",
        protocol: "REST/OData",
        status: "beta",
        description: "Windchill",
        icon: "windchill",
        capabilities: [],
        workerSupport: ["local_runtime"],
        setupRequirements: []
      }],
      sources: [{
        id: "source-windchill-wrs-core",
        name: "Windchill WRS/OData",
        kind: "windchill-wrs",
        status: "ready",
        runtime: "external_http",
        system: "windchill",
        description: "Windchill",
        owner: "engineering",
        authMode: "basic",
        ontologyDataSources: ["ontology/windchill"],
        capabilities: [],
        syncIds: ["sync-windchill-parts-bom"],
        agentIds: [],
        webhookIds: [],
        security: sourceSecurity,
        health: { configured: true, diagnostics: [] }
      }],
      syncs: [{
        id: "sync-windchill-parts-bom",
        sourceId: "source-windchill-wrs-core",
        name: "Windchill parts and BOM",
        mode: "manual",
        status: "ready",
        target: "Windchill parts",
        description: "Parts",
        schedule: "manual",
        tools: ["windchill.parts"],
        blockers: []
      }],
      agents: [],
      webhooks: [],
      governance: {
        credentialStorage: "test",
        writebackPolicy: "read-only",
        audit: []
      }
    }),
    sync: {
      plan: (request) => ({
      ok: true,
      kind: "data_connection_connector_response",
      generatedAt: "2026-06-13T00:00:00.000Z",
      connectorId: request.connectorId,
      sourceTypeId: request.sourceTypeId,
      operation: "planSync",
      diagnostics: [],
      plans: [{
        syncId: "sync-windchill-parts-bom",
        sourceId: "source-windchill-wrs-core",
        name: "Windchill parts and BOM",
        mode: request.mode ?? "manual",
        transactionType: request.transactionType ?? "snapshot",
        target: request.targetFolder ?? "Windchill parts",
        objectRefs: request.objectRefs,
        blockers: []
      }]
      }),
      run: async (request, executionOptions) => {
      calls.push(request);
      const publishedArtifacts = request.dryRun === false
        ? await Promise.all(artifacts.map(async (artifact) => {
            if (!executionOptions?.artifactStore) {
              throw new Error("Reference-backed Windchill test artifacts require an artifact store.");
            }
            const { rows = [], rowKeys, changeOperations, ...descriptor } = artifact;
            const rowDataReference = await executionOptions.artifactStore.writeRows({
              artifactId: artifact.artifactId,
              expectedRowCount: rows.length,
              rows: rows.map((row, index) => ({
                row,
                ...(rowKeys?.[index] ? { rowKey: rowKeys[index] } : {}),
                ...(changeOperations?.[index] ? { changeOperation: changeOperations[index] } : {})
              }))
            });
            return {
              ...descriptor,
              rowCount: rowDataReference.rowCount,
              rowDataReference,
              metadata: {
                ...descriptor.metadata,
                storage: "platform_blob_ndjson_rows"
              }
            };
          }))
        : artifacts;
      return {
        ok: true,
        kind: "data_connection_connector_response",
        generatedAt: "2026-06-13T00:00:00.000Z",
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "runSync",
        diagnostics: [{
          severity: "warning",
          code: "windchill.wrs_endpoint_not_found",
          message: "Windchill WRS returned HTTP 404 for ProdMgmt/PartUses/$count.",
          target: "ProdMgmt/PartUses"
        }],
        runs: [{
          runId: "windchill-run-live-shape",
          syncId: "sync-windchill-parts-bom",
          syncName: "Windchill parts and BOM",
          sourceId: "source-windchill-wrs-core",
          sourceName: "Windchill WRS/OData",
          status: "completed",
          mode: "manual",
          target: "Windchill parts",
          dryRun: request.dryRun ?? true,
          rows: request.dryRun === false
            ? publishedArtifacts.reduce((total, artifact) => total + (artifact.rowDataReference?.rowCount ?? 0), 0)
            : 13,
          startedAt: "2026-06-13T00:00:00.000Z",
          finishedAt: "2026-06-13T00:00:01.000Z",
          detail: "Completed with PartUses unavailable.",
          blockers: [],
          toolNames: ["windchill.parts"],
          artifacts: publishedArtifacts
        }]
      };
      }
    }
  };
}

export function windchillHealthEvidenceAdapter(): DataConnectionConnectorAdapter {
  const adapter = windchillArtifactAdapter();
  return {
    ...adapter,
    manifest: {
      ...adapter.manifest,
      capabilities: [...adapter.manifest.capabilities, "test_connection"],
      operations: [...adapter.manifest.operations, "testConnection"]
    },
    catalog: (generatedAt) => {
      const catalog = adapter.catalog(generatedAt);
      return Promise.resolve(catalog).then((resolved) => ({
        ...resolved,
        sources: resolved.sources.map((source) => ({
          ...source,
          status: "partial" as const,
          health: { configured: true, summary: "Not tested", diagnostics: [] }
        })),
        syncs: resolved.syncs.map((sync) => ({
          ...sync,
          status: "blocked" as const,
          objectRefs: [],
          blockers: ["Connectivity has not been tested"]
        }))
      }));
    },
    testConnection: (request) => ({
      ok: true,
      kind: "data_connection_connector_response",
      generatedAt: "2026-07-13T00:00:00.000Z",
      connectorId: request.connectorId,
      sourceTypeId: request.sourceTypeId,
      operation: "testConnection",
      status: "ready",
      summary: "Connected",
      diagnostics: [],
      healthEvidence: {
        checkedAt: "2026-07-13T00:00:00.000Z",
        sourceTypeId: "windchill-wrs",
        connectorSourceId: "source-windchill-wrs-core",
        source: { status: "ready", configured: true, summary: "Connected", diagnostics: [] },
        syncs: [{
          syncId: "sync-windchill-parts-bom",
          status: "partial",
          objectRefs: ["entityset:ProdMgmt/Parts"],
          blockers: [],
          readiness: {
            requiredObjectRefs: ["entityset:ProdMgmt/Parts", "entityset:ProdMgmt/PartUses"],
            availableObjectRefs: ["entityset:ProdMgmt/Parts"],
            missingObjectRefs: ["entityset:ProdMgmt/PartUses"],
            unknownDomains: []
          }
        }],
        agents: []
      }
    })
  };
}

export function windchillPartArtifact(): DataConnectionSyncArtifact {
  return {
    artifactId: "windchill:sync-windchill-parts-bom:ProdMgmt/Parts:sample",
    kind: "sample_table",
    name: "Windchill parts and BOM Parts sample",
    entityRef: "entityset:ProdMgmt/Parts",
    fields: ["Object ID", "Number", "Name", "State"].map((name) => ({
      name,
      type: "CHAR",
      origin: "Windchill WRS/OData",
      linked: 4
    })),
    rows: [["OR:wt.part.WTPart:116713", "WCAI-ROB-OT-ACTUATOR", "WCAI OpenTorque Actuator BOM Root", "In Work"]],
    rowCount: 13,
    truncated: true,
    generatedAt: "2026-06-13T00:00:01.000Z",
    metadata: {
      syncId: "sync-windchill-parts-bom"
    }
  };
}

export function codebeamerWritebackAdapter(
  calls: DataConnectionConnectorRequest[] = [],
  options: { blockLiveAttempts?: number; branchWriteback?: boolean } = {}
): DataConnectionConnectorAdapter {
  let liveAttempts = 0;
  const manifest: DataConnectionConnectorManifest = {
    id: "platform.codebeamer",
    sourceTypeId: "codebeamer-rest",
    name: "PTC Codebeamer",
    vendor: "PTC",
    family: "ALM",
    protocol: "REST",
    version: "test",
    status: "beta",
    capabilities: [
      "governed_writeback",
      ...(options.branchWriteback ? ["governed_branch_writeback" as const] : [])
    ],
    operations: ["writeBackRecords"],
    auth: { mode: "platform_secret", secretRefRequired: true, fields: [] },
    runtime: {
      placement: "api_adapter",
      adapterId: "platform.codebeamer",
      serviceName: "codebeamer-connector-service"
    },
    tags: ["codebeamer"],
    governance: {
      dataClassification: ["engineering"],
      networkPolicy: "test",
      writebackPolicy: "governed writeback",
      auditEvents: ["connector.writeBackRecords"]
    }
  };
  return {
    manifest,
    catalog: (): DataConnectionConnectorCatalog => ({
      sourceTypes: [{
        id: "codebeamer-rest",
        name: "PTC Codebeamer",
        family: "ALM",
        protocol: "REST",
        status: "beta",
        description: "Codebeamer",
        icon: "codebeamer",
        capabilities: [
          "governed_writeback",
          ...(options.branchWriteback ? ["governed_branch_writeback" as const] : [])
        ],
        workerSupport: ["local_runtime"],
        setupRequirements: []
      }],
      sources: [{
        id: "data-connection-codebeamer-rest-tracker:4322",
        name: "Requirements",
        kind: "codebeamer-rest",
        status: "ready",
        runtime: "external_http",
        system: "Codebeamer",
        description: "Saved tracker",
        owner: "engineering",
        authMode: "basic",
        ontologyDataSources: [],
        capabilities: [
          "governed_writeback",
          ...(options.branchWriteback ? ["governed_branch_writeback" as const] : [])
        ],
        syncIds: [],
        agentIds: [],
        webhookIds: [],
        objectRefs: ["tracker:4322"],
        projectBindings: [{
          projectId: OFFICIAL_DEMO_PROJECT_ID,
          resourceId: "codebeamer-tracker-4322",
          resourceType: "data-connection-source",
          origin: "configured_source"
        }],
        health: { configured: true, diagnostics: [] }
      }],
      syncs: [],
      agents: [],
      webhooks: [],
      governance: {
        credentialStorage: "test",
        writebackPolicy: "governed writeback",
        audit: []
      }
    }),
    writeback: {
      execute: (request) => {
        calls.push(request);
        const dryRun = request.dryRun ?? true;
        const shouldBlock = !dryRun && liveAttempts++ < (options.blockLiveAttempts ?? 0);
        return {
        ok: !shouldBlock,
        kind: "data_connection_connector_response",
        generatedAt: "2026-06-14T00:00:00.000Z",
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "writeBackRecords",
        diagnostics: [],
        action: request.action,
        dryRun,
        writes: [{
          recordId: request.records[0]?.recordId,
          objectRef: request.objectRef,
          ...(request.records[0]?.expectedRevision !== undefined ? { expectedRevision: request.records[0].expectedRevision } : {}),
          ...(shouldBlock ? {
            currentRevision: "8",
            fieldConflicts: Object.entries(request.records[0]?.fields ?? {}).map(([field, proposedValue]) => ({
              field,
              proposedValue,
              currentValue: field === "Name" ? "Current Codebeamer title" : undefined,
              baselineValue: request.records[0]?.currentFields?.[field]
            }))
          } : {}),
          status: shouldBlock ? "blocked" : "completed",
          dryRun,
          detail: shouldBlock
            ? "Simulated conflict: Codebeamer item changed before live write."
            : "Codebeamer writeback prepared for item 1518.",
          blockers: shouldBlock ? ["Simulated conflict: Codebeamer item changed before live write."] : []
        }]
        };
      }
    }
  };
}

export function sourceMirrorRunRecord(
  overrides: Partial<DataConnectionSourceMirrorRunRecord> = {}
): DataConnectionSourceMirrorRunRecord {
  return {
    runId: "mirror-run-demo",
    mirrorId: "source-mirror-demo",
    projectId: OFFICIAL_DEMO_PROJECT_ID,
    resourceId: "postgres-source-resource",
    resourceType: "data-connection-source",
    sourceId: "source-postgres-demo",
    sourceName: "PostgreSQL demo",
    sourceInstanceId: "source-postgres-demo:instance",
    mode: "incremental",
    status: "completed",
    targetDatasetId: "dataset:postgres-demo",
    targetObjectTypeId: "objectType:SupportRequest",
    checkpointBefore: "cursor-1",
    checkpointAfter: "cursor-2",
    watermark: "2026-06-20T00:03:00.000Z",
    schemaVersion: "v1",
    schemaDigest: "sha256:schema",
    startedAt: "2026-06-20T00:00:00.000Z",
    finishedAt: "2026-06-20T00:04:00.000Z",
    rowsMirrored: 1200,
    bytesMirrored: 2048,
    changesInserted: 900,
    changesUpdated: 250,
    changesDeleted: 50,
    diagnostics: [],
    provenance: {
      provider: "source_mirror",
      registryVersion: "test",
      sourceSystem: "postgres"
    },
    ...overrides
  };
}

export function agentRecord(
  overrides: Partial<Omit<DataConnectionConnectorAgentRecord, "lease">> & {
    lease?: Partial<NonNullable<DataConnectionConnectorAgentRecord["lease"]>>;
  } = {}
): DataConnectionConnectorAgentRecord {
  const agentId = overrides.agentId ?? "agent";
  const topologyMode = overrides.topologyMode ?? "lan_service";
  return {
    agentId,
    displayName: agentId,
    topologyMode,
    reachability: "platform_calls_agent",
    endpoint: "http://agent.example:62100",
    connectorIds: ["test.catia"],
    status: "ready",
    registeredAt: "2026-06-13T00:00:00.000Z",
    diagnostics: [],
    ...overrides,
    lease: {
      kind: "data_connection_connector_agent_lease",
      agentId,
      leaseId: `${agentId}-lease`,
      topologyMode: overrides.topologyMode ?? "lan_service",
      expiresAt: overrides.lease?.expiresAt ?? "2999-01-01T00:00:00.000Z",
      heartbeatIntervalSeconds: 30,
      dispatchMode: overrides.topologyMode === "reverse_tunnel" ? "reverse_tunnel" : "direct_http",
      ...overrides.lease
    }
  };
}
