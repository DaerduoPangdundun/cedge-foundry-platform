import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import { createPlatformCoreSystemService } from "../platform_core_runtime_system.js";
import type { PlatformCoreRuntimeServiceOptions } from "../platform_core_runtime_model.js";
import type { DataConnectionMirroredDatasetRowRecord } from "#shared/data-connection";

type PlatformCoreRuntimeTestServices = Parameters<typeof createPlatformCoreSystemService>[4];

export function createCoreRuntimeSystemForTest(
  persistence?: PlatformPersistenceService,
  services?: PlatformCoreRuntimeTestServices,
  options: Partial<PlatformCoreRuntimeServiceOptions> = {}
) {
  return createPlatformCoreSystemService(
    "unused",
    {
      runtimeId: "foundry-platform",
      sourceConnector: "none",
      sourceSystem: "local-platform",
      presetEnvHint: "PLATFORM_PRESET_ID=foundry-platform",
      logicVersion: "test",
      ...options
    },
    { namespace: "foundry-platform" },
    persistence,
    services
  );
}

export function mirroredDatasetRow(
  overrides: Partial<DataConnectionMirroredDatasetRowRecord> = {}
): DataConnectionMirroredDatasetRowRecord {
  return {
    rowId: "row-sr-100",
    mirrorId: "source-mirror-demo",
    projectId: "project-one",
    resourceId: "source-resource",
    resourceType: "data-connection-source",
    sourceId: "source-postgres-demo",
    sourceInstanceId: "source-postgres-demo:instance",
    sourcePrimaryKey: "support_requests/SR-100",
    targetDatasetId: "dataset:support-requests",
    targetObjectTypeId: "objectType:SupportRequest",
    schemaVersion: "v1",
    schemaDigest: "sha256:schema",
    contentDigest: "sha256:row",
    payload: { requestId: "SR-100", title: "Pump vibration" },
    searchText: "SR-100 Pump vibration maintenance request",
    latestEventId: "event-upsert",
    lastRunId: "mirror-run-demo",
    active: true,
    firstSeenAt: "2026-06-21T00:00:00.000Z",
    updatedAt: "2026-06-21T00:00:01.000Z",
    diagnostics: [],
    provenance: {
      provider: "source_mirror",
      registryVersion: "test",
      sourceSystem: "postgres"
    },
    ...overrides
  };
}
