import type {
  PlatformStorageKernel,
  PlatformStorageKernelCapability,
  PlatformStorageKernelProvider
} from "./platform_storage_kernel_core.js";
import type {
  PlatformStorageKernelCatalogCoverage,
  PlatformStorageKernelCatalogMember,
  PlatformStorageKernelPrimitiveTable,
  PlatformStorageKernelPrimitiveTableColumn,
  PlatformStorageKernelPrimitiveTableId,
  PlatformStorageKernelPrimitiveTableMaterialization
} from "./platform_storage_kernel_catalog_contract.js";

export function platformStorageKernelPrimitiveTables(input: {
  kernel: PlatformStorageKernel;
  coverage: PlatformStorageKernelCatalogCoverage;
  tableIdPrefix: string;
}): PlatformStorageKernelPrimitiveTable[] {
  return input.kernel.contract.owns.map((primitive) => {
    const ownership = input.kernel.primitiveIndex[primitive];
    const columns = platformStorageKernelPrimitiveTableColumns(ownership.members, ownership.providers);
    const missingProviders = platformStorageKernelPrimitiveMissingProviders(ownership.providers, input.coverage);
    const providerMembers = platformStorageKernelPrimitiveProviderMembers(input.kernel, ownership.providers);
    return {
      id: `${input.tableIdPrefix}.${primitive}` as PlatformStorageKernelPrimitiveTableId,
      kind: "platform_storage_kernel_primitive_table",
      primitive,
      primaryKey: "recordId",
      columnCount: columns.length,
      columns,
      materialization: platformStorageKernelPrimitiveTableMaterialization(primitive, ownership.members),
      memberCount: ownership.memberCount,
      members: ownership.members,
      providerCount: ownership.providerCount,
      providers: ownership.providers,
      missingProviders,
      providerMemberCount: Object.keys(providerMembers).length,
      providerMembers,
      status: platformStorageKernelPrimitiveCapabilityStatus(
        primitive,
        ownership.providers,
        missingProviders,
        input.coverage
      )
    };
  });
}

function platformStorageKernelPrimitiveProviderMembers(
  kernel: PlatformStorageKernel,
  providers: readonly PlatformStorageKernelProvider[]
): Partial<Record<PlatformStorageKernelProvider, PlatformStorageKernelCatalogMember>> {
  return providers.reduce((accumulator, provider) => {
    accumulator[provider] = kernel.providerIndex[provider].member;
    return accumulator;
  }, {} as Partial<Record<PlatformStorageKernelProvider, PlatformStorageKernelCatalogMember>>);
}

function platformStorageKernelPrimitiveTableMaterialization(
  primitive: PlatformStorageKernelCapability,
  members: readonly PlatformStorageKernelCatalogMember[]
): PlatformStorageKernelPrimitiveTableMaterialization {
  const memberRecordPaths = members.reduce((accumulator, member) => {
    accumulator[member] = platformStorageKernelPrimitiveMemberRecordPath(primitive, member);
    return accumulator;
  }, {} as Partial<Record<PlatformStorageKernelCatalogMember, string>>);
  return {
    mode: "read_model_projection",
    recordPath: platformStorageKernelPrimitiveRecordPath(primitive),
    memberRecordPaths
  };
}

function platformStorageKernelPrimitiveRecordPath(
  primitive: PlatformStorageKernelCapability
): string {
  if (primitive === "dataset_transaction") return "transactions[]";
  if (primitive === "row_event") return "rowEvents[]";
  if (primitive === "active_view") return "activeView";
  if (primitive === "schema_governance") return "schemaGovernance";
  if (primitive === "lineage_contract") return "lineage";
  if (primitive === "source_mirror") return "mirror.mirrors";
  if (primitive === "checkpoint") return "mirror.checkpoints";
  return "mirror";
}

function platformStorageKernelPrimitiveMemberRecordPath(
  primitive: PlatformStorageKernelCapability,
  member: PlatformStorageKernelCatalogMember
): string {
  if (member === "dataset") return platformStorageKernelPrimitiveRecordPath(primitive);
  if (primitive === "schema_governance") return "schemaGovernance";
  if (primitive === "source_mirror") return "mirrors";
  if (primitive === "checkpoint") return "checkpoints";
  return "governanceSnapshot";
}

function platformStorageKernelPrimitiveTableColumns(
  members: readonly PlatformStorageKernelCatalogMember[],
  providers: readonly PlatformStorageKernelProvider[]
): PlatformStorageKernelPrimitiveTableColumn[] {
  return [{
    id: "recordId",
    type: "string",
    required: true
  }, {
    id: "member",
    type: "enum",
    required: true,
    allowedValues: [...members]
  }, {
    id: "provider",
    type: "enum",
    required: true,
    allowedValues: [...providers]
  }, {
    id: "payload",
    type: "json",
    required: true
  }];
}

function platformStorageKernelPrimitiveCapabilityStatus(
  capability: PlatformStorageKernelCapability,
  providers: PlatformStorageKernelProvider[],
  missingProviders: PlatformStorageKernelProvider[],
  coverage: PlatformStorageKernelCatalogCoverage
): "ready" | "partial" {
  if (!providers.length) return "partial";
  return coverage.gaps.some((gap) =>
    gap.uncoveredContractPrimitives.includes(capability)
  ) || missingProviders.length ? "partial" : "ready";
}

function platformStorageKernelPrimitiveMissingProviders(
  providers: PlatformStorageKernelProvider[],
  coverage: PlatformStorageKernelCatalogCoverage
): PlatformStorageKernelProvider[] {
  return coverage.gaps.flatMap((gap) =>
    gap.missingProviders.filter((provider): provider is PlatformStorageKernelProvider =>
      providers.includes(provider as PlatformStorageKernelProvider)
    )
  );
}
