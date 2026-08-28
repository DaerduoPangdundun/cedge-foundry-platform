import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionSyncArtifact,
  DataConnectionSyncSnapshot
} from "#shared/data-connection";
import type {
  PlatformObjectProviderRegistryResponse,
  PlatformObjectRecord
} from "#shared/objects";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import type {
  DataConnectionConnectorAdapter,
  DataConnectionConnectorCatalog
} from "../../data_connection/connectors/adapter.js";
import type { PlatformRuntime } from "../../core/runtime/platform_runtime_core.js";
import { createDataConnectionServiceFromConnectors } from "../../data_connection/connectors/service.js";
import { createDataConnectionConnectorRegistry } from "../../data_connection/connectors/registry.js";
import { withMemoryDataConnectionMirrorGenerations } from "../../data_connection/storage/data_connection_mirror_generation_memory.test_support.js";
import { createStaticObjectService } from "../../platform/objects/platform_object_service.js";
import { createEmptyFoundryOntologyRegistry } from "../platform/foundry_platform_ontology.js";
import { platformCoreDataConnectionConnectorAdapters } from "./platform_core_runtime_data_connections.js";
import { DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS } from "./platform_core_runtime_model.js";
import { matlabConnectorPlugin } from "../../plugins/matlab_connector.js";
import {
  createPlatformCoreObjectProviderRegistrySource,
  createPlatformCoreObjectRecordSource
} from "./platform_core_runtime_objects.js";

describe("platform core runtime data connection adapters", () => {
  it("keeps source-specific Windchill out of the source-neutral baseline", () => {
    const adapters = platformCoreDataConnectionConnectorAdapters(process.cwd(), {
      ...DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      runtimeId: "foundry-platform-test"
    });
    const registry = createDataConnectionConnectorRegistry({ adapters });
    const manifestIds = registry.manifests.map((manifest) => manifest.id);

    assert.equal(manifestIds.includes("platform.windchill"), false);
    assert.equal(manifestIds.includes("platform.codebeamer"), false);
    assert.equal(manifestIds.includes("platform.postgresql"), true);
    assert.equal(manifestIds.includes("platform.source-type-catalog"), true);
  });

  it("loads an installed Windchill plugin adapter without duplicate registry gaps", () => {
    const adapters = platformCoreDataConnectionConnectorAdapters(process.cwd(), {
      ...DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      runtimeId: "foundry-platform-test",
      dataConnectionConnectorAdapters: [windchillRuntimeAdapter()]
    });
    const registry = createDataConnectionConnectorRegistry({ adapters });
    const windchillManifests = registry.manifests.filter((manifest) =>
      manifest.id === "platform.windchill" || manifest.sourceTypeId === "windchill-wrs"
    );

    assert.equal(windchillManifests.length, 1);
    assert.equal(registry.gaps.some((gap) => gap.includes("windchill-wrs has multiple runtime adapters")), false);
  });

  it("lets the MATLAB plugin replace the built-in MATLAB scaffold without duplicate registry gaps", () => {
    const pluginAdapters = matlabConnectorPlugin.dataConnectionConnectorAdapters?.({} as PlatformRuntime) ?? [];
    const adapters = platformCoreDataConnectionConnectorAdapters(process.cwd(), {
      ...DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      runtimeId: "foundry-platform-test",
      dataConnectionConnectorAdapters: pluginAdapters
    });
    const registry = createDataConnectionConnectorRegistry({ adapters });
    const matlabManifests = registry.manifests.filter((manifest) =>
      manifest.id === "platform.matlab" || manifest.sourceTypeId === "matlab-engine"
    );

    assert.equal(matlabManifests.length, 1);
    assert.equal(registry.gaps.some((gap) => gap.includes("matlab-engine has multiple runtime adapters")), false);
  });

  it("projects persisted Windchill connector sync snapshots into core object queries through the plugin", async () => {
    const adapter = windchillRuntimeAdapter();
    const adapters = platformCoreDataConnectionConnectorAdapters(process.cwd(), {
      ...DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      runtimeId: "foundry-platform-test",
      dataConnectionConnectorAdapters: [adapter]
    });
    const dataConnection = createDataConnectionServiceFromConnectors({
      appRoot: "unused",
      persistence: withMemoryDataConnectionMirrorGenerations(createMemoryPlatformPersistence()),
      adapters,
      loadedConfig: loadedDataConnectionConfig()
    });
    const ontology = createEmptyFoundryOntologyRegistry("foundry-platform-test");
    const objectRecords = createPlatformCoreObjectRecordSource(
      { registry: () => ontology },
      {
        ...DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
        runtimeId: "foundry-platform-test",
        dataConnectionObjectRecordExtensions: [async ({ dataConnection, access }) => {
          if (!dataConnection?.listSyncSnapshots) return [];
          const response = await dataConnection.listSyncSnapshots(50, {
            ...(access?.projectId ? { projectId: access.projectId } : {}),
            ...(access?.resourceId ? { resourceId: access.resourceId } : {}),
            ...(access?.resourceType ? { resourceType: access.resourceType } : {}),
            ...(access?.organizationId ? { organizationId: access.organizationId } : {}),
            ...(access?.spaceId ? { spaceId: access.spaceId } : {}),
            ...(access?.principal?.id ? { actor: access.principal.id } : {}),
            ...(access?.principal?.groups ? { actorGroups: access.principal.groups } : {}),
            sourceAccessMode: "read"
          });
          return materializeTestWindchillParts(response.items);
        }],
        objectProviderRegistryExtensions: [() => testWindchillProviderRegistry()]
      },
      undefined,
      undefined,
      dataConnection
    );
    const objectProviders = createPlatformCoreObjectProviderRegistrySource({ registry: () => ontology }, {
      ...DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      runtimeId: "foundry-platform-test",
      objectProviderRegistryExtensions: [() => testWindchillProviderRegistry()]
    });
    const objects = createStaticObjectService(objectRecords, objectProviders);

    const run = await dataConnection.runSyncs?.({
      syncIds: ["sync-windchill-parts-bom"],
      projectId: "project-one",
      dryRun: true
    });
    const projectOneAccess = {
      organizationId: "platform",
      spaceId: "platform-default",
      projectId: "project-one",
      principal: { id: "runtime-test", source: "verified_session" as const }
    };
    const query = await objects.query({
      objectTypeId: "WindchillPart",
      projectId: "project-one",
      query: "OpenTorque",
      limit: 5
    }, projectOneAccess);
    const hiddenFromOtherProject = await objects.query({
      objectTypeId: "WindchillPart",
      projectId: "project-two",
      query: "OpenTorque",
      limit: 5
    }, { ...projectOneAccess, projectId: "project-two" });
    const providers = await objects.providers?.({ projectId: "project-one" }, projectOneAccess);

    assert.equal(run?.summary.completed, 1, JSON.stringify(run));
    assert.equal(run?.snapshots?.[0]?.projectId, "project-one");
    assert.deepEqual(
      query.items.map((record) => record.objectId),
      ["WCAI-ROB-OT-ACTUATOR"],
      JSON.stringify(await dataConnection.listSyncSnapshots?.(50, { projectId: "project-one" }))
    );
    assert.equal(query.items[0]?.source?.latestSyncSnapshotId, run?.snapshots?.[0]?.snapshotId);
    assert.equal(hiddenFromOtherProject.total, 0);
    assert.equal(
      providers?.providers.some((provider) => provider.id === "data-connection.windchill.artifact.WindchillPart"),
      true
    );
  });
});

function loadedDataConnectionConfig() {
  return {
    root: "test",
    path: "test",
    configured: true,
    config: {
      mode: "configured_overlay" as const,
      governance: {
        credentialStorage: "test",
        writebackPolicy: "read-only",
        audit: []
      }
    },
    errors: [],
    warnings: []
  };
}

function windchillRuntimeAdapter(): DataConnectionConnectorAdapter {
  return {
    manifest: {
      id: "platform.windchill",
      sourceTypeId: "windchill-wrs",
      name: "PTC Windchill WRS/OData",
      vendor: "PTC",
      family: "PLM and manufacturing",
      protocol: "REST/OData",
      version: "test",
      status: "beta",
      capabilities: ["run_sync"],
      operations: ["runSync"],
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
    },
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
        security: {
          policyId: "policy:windchill-engineering",
          markings: ["engineering", "windchill:source-acl-parity-reviewed"],
          read: { actors: ["runtime-test"], groups: ["windchill-engineers"] }
        },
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
      run: (request) => ({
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
        rows: 13,
        startedAt: "2026-06-13T00:00:00.000Z",
        finishedAt: "2026-06-13T00:00:01.000Z",
        detail: "Completed with PartUses unavailable.",
        blockers: [],
        toolNames: ["windchill.parts"],
        artifacts: [windchillPartArtifact()]
      }]
      })
    }
  };
}

function windchillPartArtifact(): DataConnectionSyncArtifact {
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
    generatedAt: "2026-06-13T00:00:01.000Z"
  };
}

function materializeTestWindchillParts(snapshots: DataConnectionSyncSnapshot[]): PlatformObjectRecord[] {
  return snapshots.flatMap((snapshot) =>
    (snapshot.artifacts ?? []).flatMap((artifact) => {
      if (artifact.entityRef !== "entityset:ProdMgmt/Parts" || artifact.kind !== "sample_table") return [];
      const fields = artifact.fields?.map((field) => field.name) ?? [];
      return (artifact.rows ?? []).map((row, index) => {
        const values = Object.fromEntries(fields.map((field, fieldIndex) => [field, row[fieldIndex]]));
        const number = values.Number ?? values["Object ID"];
        return {
          objectTypeId: "WindchillPart",
          objectId: number,
          displayName: values.Name ?? number,
          properties: {
            number,
            name: values.Name,
            state: values.State,
            artifactId: artifact.artifactId
          },
          source: {
            sourceSystem: "windchill",
            dataSourceId: snapshot.projectId
              ? `dataset:${encodeURIComponent(snapshot.projectId)}:${encodeURIComponent(snapshot.resourceId ?? snapshot.syncId)}`
              : artifact.entityRef,
            recordId: `${artifact.artifactId}:${index}`,
            providerId: "data-connection.windchill.artifact.WindchillPart",
            dataConnectionSourceId: snapshot.sourceId,
            sourceInstanceId: snapshot.sourceInstanceId,
            syncIds: [snapshot.syncId],
            latestSyncSnapshotId: snapshot.snapshotId,
            providerVersion: snapshot.providerVersion
          },
          updatedAt: artifact.generatedAt
        } satisfies PlatformObjectRecord;
      });
    }));
}

function testWindchillProviderRegistry(): PlatformObjectProviderRegistryResponse {
  return {
    ok: true,
    kind: "object_provider_registry",
    generatedAt: "2026-06-13T00:00:00.000Z",
    summary: {
      providers: 1,
      objectTypes: 1,
      dataSources: 1,
      links: 0,
      modes: { derived: 1 }
    },
    providers: [{
      id: "data-connection.windchill.artifact.WindchillPart",
      objectTypeId: "WindchillPart",
      dataSourceId: "entityset:ProdMgmt/Parts",
      mode: "derived",
      primaryKey: "number",
      displayField: "name",
      links: []
    }]
  };
}
