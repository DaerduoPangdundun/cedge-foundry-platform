import type { PlatformDatasetKernelCatalog } from "./platform_dataset_kernel_core.js";
import type { PlatformKernelCatalogCoverageStatus } from "./platform_kernel_catalog.js";
import type { PlatformMirrorKernelCatalog } from "./platform_mirror_kernel_core.js";
import type {
  PlatformStorageKernel,
  PlatformStorageKernelMemberOwnership
} from "./platform_storage_kernel_core.js";
import type {
  PlatformStorageKernelCatalogCapabilityId,
  PlatformStorageKernelCatalogCapabilitySummary,
  PlatformStorageKernelCatalogCoverage,
  PlatformStorageKernelCatalogCoverageGap,
  PlatformStorageKernelCatalogMember,
  PlatformStorageKernelCatalogSummary,
  PlatformStorageKernelPrimitiveTable
} from "./platform_storage_kernel_catalog_contract.js";
import type { PlatformStorageKernelPrimitiveProjectionAudit } from "./platform_storage_kernel_projection.js";
import type { PlatformStorageKernelCatalogRelationIntegrity } from "./platform_storage_kernel_system_tables.js";

export type PlatformStorageKernelMemberCatalog = PlatformDatasetKernelCatalog | PlatformMirrorKernelCatalog;
export type PlatformStorageKernelMemberCatalogMap = Record<
  PlatformStorageKernelCatalogMember,
  PlatformStorageKernelMemberCatalog
>;

export function platformStorageKernelMemberCatalogs(input: {
  dataset: PlatformDatasetKernelCatalog;
  mirror: PlatformMirrorKernelCatalog;
}): PlatformStorageKernelMemberCatalogMap {
  return {
    dataset: input.dataset,
    mirror: input.mirror
  };
}

export function platformStorageKernelCatalogCoverage(input: {
  dataset: PlatformDatasetKernelCatalog;
  mirror: PlatformMirrorKernelCatalog;
}): PlatformStorageKernelCatalogCoverage {
  const partialCatalogs: PlatformStorageKernelCatalogMember[] = [];
  const gaps: PlatformStorageKernelCatalogCoverageGap[] = [];
  if (input.dataset.coverage.status === "partial") {
    partialCatalogs.push("dataset");
    gaps.push(platformStorageKernelCatalogCoverageGap("dataset", input.dataset.coverage));
  }
  if (input.mirror.coverage.status === "partial") {
    partialCatalogs.push("mirror");
    gaps.push(platformStorageKernelCatalogCoverageGap("mirror", input.mirror.coverage));
  }
  return {
    status: partialCatalogs.length ? "partial" : "ready",
    partialCatalogs,
    gaps
  };
}

export function platformStorageKernelCatalogStatus(
  coverage: PlatformStorageKernelCatalogCoverage,
  relationIntegrity: PlatformStorageKernelCatalogRelationIntegrity,
  projectionIntegrity: PlatformStorageKernelPrimitiveProjectionAudit
): PlatformKernelCatalogCoverageStatus {
  return coverage.status === "ready" && relationIntegrity.status === "ready" &&
    projectionIntegrity.status === "ready" ? "ready" : "partial";
}

export function platformStorageKernelCatalogCapabilityCount(kernel: PlatformStorageKernel): number {
  return 1 + kernel.members.length + Object.keys(kernel.primitiveIndex).length;
}

export function platformStorageKernelCatalogSummaries(input: {
  catalogId: string;
  kernel: PlatformStorageKernel;
  memberCatalogs: PlatformStorageKernelMemberCatalogMap;
}): PlatformStorageKernelCatalogSummary[] {
  return input.kernel.members.map((member) =>
    platformStorageKernelCatalogSummary(input.catalogId, member, input.kernel.memberIndex[member], input.memberCatalogs[member])
  );
}

export function platformStorageKernelCatalogCapabilities(input: {
  catalogId: string;
  kernel: PlatformStorageKernel;
  status: PlatformKernelCatalogCoverageStatus;
  providerCount: number;
  capabilityCount: number;
  catalogs: PlatformStorageKernelCatalogSummary[];
  primitiveTables: PlatformStorageKernelPrimitiveTable[];
}): PlatformStorageKernelCatalogCapabilitySummary[] {
  const primitiveTableIndex = new Map(input.primitiveTables.map((table) => [table.primitive, table]));
  return [{
    id: input.catalogId as PlatformStorageKernelCatalogCapabilityId,
    scope: "platform",
    status: input.status,
    providerCount: input.providerCount,
    capabilityCount: input.capabilityCount
  }, ...input.catalogs.map((catalog) => ({
    id: catalog.id,
    scope: "catalog" as const,
    catalog: catalog.catalog,
    status: catalog.status,
    providerCount: catalog.providerCount,
    capabilityCount: catalog.capabilityCount
  })), ...input.kernel.contract.owns.map((capability) => {
    const ownership = input.kernel.primitiveIndex[capability];
    const primitiveTable = primitiveTableIndex.get(capability);
    return {
      id: `${input.catalogId}.primitive.${capability}` as PlatformStorageKernelCatalogCapabilityId,
      scope: "primitive" as const,
      capability: ownership.capability,
      memberCount: ownership.memberCount,
      members: ownership.members,
      status: primitiveTable?.status ?? "partial",
      providerCount: ownership.providerCount,
      capabilityCount: 1,
      providers: primitiveTable?.providers ?? ownership.providers,
      missingProviders: primitiveTable?.missingProviders ?? ownership.providers
    };
  })];
}

function platformStorageKernelCatalogCoverageGap(
  catalog: PlatformStorageKernelCatalogMember,
  coverage: PlatformDatasetKernelCatalog["coverage"] | PlatformMirrorKernelCatalog["coverage"]
): PlatformStorageKernelCatalogCoverageGap {
  return {
    catalog,
    missingProviders: coverage.missingProviders,
    extraProviders: coverage.extraProviders,
    uncoveredContractPrimitives: coverage.uncoveredContractPrimitives
  };
}

function platformStorageKernelCatalogSummary(
  catalogId: string,
  member: PlatformStorageKernelCatalogMember,
  ownership: PlatformStorageKernelMemberOwnership,
  catalog: PlatformStorageKernelMemberCatalog
): PlatformStorageKernelCatalogSummary {
  return {
    id: `${catalogId}.${member}` as PlatformStorageKernelCatalogCapabilityId,
    catalog: member,
    kind: catalog.kind,
    version: catalog.version,
    status: catalog.coverage.status,
    providerCount: ownership.providerCount,
    capabilityCount: catalog.capabilityCount
  };
}
