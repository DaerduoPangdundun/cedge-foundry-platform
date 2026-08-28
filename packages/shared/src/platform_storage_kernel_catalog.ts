import { platformDatasetKernelCatalog } from "./platform_dataset_kernel_registry.js";
import { platformMirrorKernelCatalog } from "./platform_mirror_kernel_registry.js";
import type { PlatformDatasetKernelCatalog } from "./platform_dataset_kernel_core.js";
import type { PlatformKernelCatalogCoverageStatus } from "./platform_kernel_catalog.js";
import type { PlatformMirrorKernelCatalog } from "./platform_mirror_kernel_core.js";
import {
  PLATFORM_STORAGE_KERNEL_CATALOG_ID,
  PLATFORM_STORAGE_KERNEL_CATALOG_VERSION,
  PLATFORM_STORAGE_KERNEL_PRIMITIVE_TABLE_ID_PREFIX,
  type PlatformStorageKernelCatalogCapabilitySummary,
  type PlatformStorageKernelCatalogCoverage,
  type PlatformStorageKernelCatalogSummary,
  type PlatformStorageKernelPrimitiveTable
} from "./platform_storage_kernel_catalog_contract.js";
import type {
  PlatformStorageKernel
} from "./platform_storage_kernel_core.js";
import { PLATFORM_STORAGE_KERNEL } from "./platform_storage_kernel_registry.js";
import {
  platformStorageKernelCatalogCapabilities,
  platformStorageKernelCatalogCapabilityCount,
  platformStorageKernelCatalogCoverage,
  platformStorageKernelCatalogStatus,
  platformStorageKernelCatalogSummaries,
  platformStorageKernelMemberCatalogs
} from "./platform_storage_kernel_catalog_projection.js";
import {
  platformStorageKernelContractSummary,
  type PlatformStorageKernelContractSummary
} from "./platform_storage_kernel_contract_summary.js";
import {
  type PlatformStorageKernelDatabase,
} from "./platform_storage_kernel_database_assembly.js";
import type {
  PlatformStorageKernelDatabaseSchemaBaseline,
  PlatformStorageKernelDatabaseSchemaDriftAudit,
  PlatformStorageKernelDatabaseSchemaExpectation
} from "./platform_storage_kernel_database_schema.js";
import {
  platformStorageKernelDatabase
} from "./platform_storage_kernel_database_assembly.js";
import {
  platformStorageKernelDatabaseSchemaBaselineFromDatabase,
  platformStorageKernelDatabaseSchemaDriftAuditFromDatabase
} from "./platform_storage_kernel_database_schema.js";
import {
  platformStorageKernelPrimitiveProjectionAuditFromTables
} from "./platform_storage_kernel_projection.js";
import type {
  PlatformStorageKernelPrimitiveProjectionAudit,
  PlatformStorageKernelPrimitiveProjectionRecordMap
} from "./platform_storage_kernel_projection.js";
import {
  platformStorageKernelPrimitiveTables
} from "./platform_storage_kernel_primitive_tables.js";
import {
  platformStorageKernelCatalogRelationIntegrity,
  platformStorageKernelSystemTableRecords,
  platformStorageKernelSystemTables
} from "./platform_storage_kernel_system_tables.js";
import type {
  PlatformStorageKernelCatalogRelationIntegrity,
  PlatformStorageKernelSystemTable,
  PlatformStorageKernelSystemTableRecordMap
} from "./platform_storage_kernel_system_tables.js";

export interface PlatformStorageKernelCatalog {
  id: typeof PLATFORM_STORAGE_KERNEL_CATALOG_ID;
  kind: "platform_storage_kernel_catalog";
  version: typeof PLATFORM_STORAGE_KERNEL_CATALOG_VERSION;
  status: PlatformKernelCatalogCoverageStatus;
  catalogCount: number;
  providerCount: number;
  capabilityCount: number;
  partialCatalogCount: number;
  gapCount: number;
  systemTableCount: number;
  primitiveTableCount: number;
  readyCapabilityCount: number;
  partialCapabilityCount: number;
  contract: PlatformStorageKernelContractSummary;
  coverage: PlatformStorageKernelCatalogCoverage;
  relationIntegrity: PlatformStorageKernelCatalogRelationIntegrity;
  projectionIntegrity: PlatformStorageKernelPrimitiveProjectionAudit;
  database: PlatformStorageKernelDatabase;
  schemaBaseline: PlatformStorageKernelDatabaseSchemaBaseline;
  schemaDrift: PlatformStorageKernelDatabaseSchemaDriftAudit;
  systemTables: PlatformStorageKernelSystemTable[];
  systemTableRecords: PlatformStorageKernelSystemTableRecordMap;
  primitiveTables: PlatformStorageKernelPrimitiveTable[];
  catalogs: PlatformStorageKernelCatalogSummary[];
  capabilities: PlatformStorageKernelCatalogCapabilitySummary[];
  kernel: PlatformStorageKernel;
  dataset: PlatformDatasetKernelCatalog;
  mirror: PlatformMirrorKernelCatalog;
}

export type PlatformStorageKernelCatalogReadModel = Omit<PlatformStorageKernelCatalog, "kernel" | "dataset" | "mirror">;

export interface PlatformStorageKernelCatalogInput {
  kernel?: PlatformStorageKernel;
  dataset?: PlatformDatasetKernelCatalog;
  mirror?: PlatformMirrorKernelCatalog;
  projectionRecords?: PlatformStorageKernelPrimitiveProjectionRecordMap;
  expectedDatabaseSchemaBaseline?: PlatformStorageKernelDatabaseSchemaBaseline;
  expectedDatabaseSchemas?: readonly PlatformStorageKernelDatabaseSchemaExpectation[];
}

export function platformStorageKernelCatalog(input: PlatformStorageKernelCatalogInput = {}): PlatformStorageKernelCatalog {
  const kernel = input.kernel ?? PLATFORM_STORAGE_KERNEL;
  const dataset = input.dataset ?? platformDatasetKernelCatalog(kernel.dataset);
  const mirror = input.mirror ?? platformMirrorKernelCatalog(kernel.mirror);
  const memberCatalogs = platformStorageKernelMemberCatalogs({ dataset, mirror });
  const coverage = platformStorageKernelCatalogCoverage({ dataset, mirror });
  const relationIntegrity = platformStorageKernelCatalogRelationIntegrity(kernel);
  const primitiveTables = platformStorageKernelPrimitiveTables({
    kernel,
    coverage,
    tableIdPrefix: PLATFORM_STORAGE_KERNEL_PRIMITIVE_TABLE_ID_PREFIX
  });
  const projectionIntegrity = platformStorageKernelPrimitiveProjectionAuditFromTables(
    primitiveTables,
    input.projectionRecords
  );
  const baseStatus = platformStorageKernelCatalogStatus(coverage, relationIntegrity, projectionIntegrity);
  const systemTables = platformStorageKernelSystemTables(kernel, relationIntegrity, projectionIntegrity);
  const systemTableRecords = platformStorageKernelSystemTableRecords(kernel, projectionIntegrity);
  const databaseReadModel = platformStorageKernelDatabase({
    version: PLATFORM_STORAGE_KERNEL_CATALOG_VERSION,
    status: baseStatus,
    systemTables,
    primitiveTables,
    projectionIntegrity
  });
  const schemaBaseline = platformStorageKernelDatabaseSchemaBaselineFromDatabase({
    database: databaseReadModel
  });
  const schemaDrift = platformStorageKernelDatabaseSchemaDriftAuditFromDatabase({
    database: databaseReadModel,
    expectedSchemaBaseline: input.expectedDatabaseSchemaBaseline,
    expectedSchemas: input.expectedDatabaseSchemas
  });
  const status: PlatformKernelCatalogCoverageStatus =
    baseStatus === "ready" && schemaDrift.status === "ready" ? "ready" : "partial";
  const database = databaseReadModel.status === status ? databaseReadModel : {
    ...databaseReadModel,
    status
  };
  const providerCount = Object.keys(kernel.providerIndex).length;
  const capabilityCount = platformStorageKernelCatalogCapabilityCount(kernel);
  const catalogs = platformStorageKernelCatalogSummaries({
    catalogId: PLATFORM_STORAGE_KERNEL_CATALOG_ID,
    kernel,
    memberCatalogs
  });
  const contract = platformStorageKernelContractSummary(kernel);
  const capabilities = platformStorageKernelCatalogCapabilities({
    catalogId: PLATFORM_STORAGE_KERNEL_CATALOG_ID,
    kernel,
    status,
    providerCount,
    capabilityCount,
    catalogs,
    primitiveTables
  });
  return {
    id: PLATFORM_STORAGE_KERNEL_CATALOG_ID,
    kind: "platform_storage_kernel_catalog",
    version: PLATFORM_STORAGE_KERNEL_CATALOG_VERSION,
    status,
    catalogCount: kernel.members.length,
    providerCount,
    capabilityCount,
    partialCatalogCount: coverage.partialCatalogs.length,
    gapCount: coverage.gaps.length,
    systemTableCount: systemTables.length,
    primitiveTableCount: primitiveTables.length,
    readyCapabilityCount: capabilities.filter((capability) => capability.status === "ready").length,
    partialCapabilityCount: capabilities.filter((capability) => capability.status === "partial").length,
    contract,
    coverage,
    relationIntegrity,
    projectionIntegrity,
    database,
    schemaBaseline,
    schemaDrift,
    systemTables,
    systemTableRecords,
    primitiveTables,
    catalogs,
    capabilities,
    kernel,
    dataset,
    mirror
  };
}

export function platformStorageKernelCatalogReadModel(
  input: PlatformStorageKernelCatalogInput = {}
): PlatformStorageKernelCatalogReadModel {
  const { kernel: _kernel, dataset: _dataset, mirror: _mirror, ...catalog } = platformStorageKernelCatalog(input);
  return catalog;
}

export function platformStorageKernelPrimitiveProjectionAudit(input: {
  catalog?: Pick<PlatformStorageKernelCatalogReadModel, "primitiveTables">;
  records?: PlatformStorageKernelPrimitiveProjectionRecordMap;
} = {}): PlatformStorageKernelPrimitiveProjectionAudit {
  const catalog = input.catalog ?? platformStorageKernelCatalogReadModel();
  return platformStorageKernelPrimitiveProjectionAuditFromTables(catalog.primitiveTables, input.records);
}
