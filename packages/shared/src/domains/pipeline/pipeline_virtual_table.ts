import type {
  DataConnectionCapabilityContract,
  DataConnectionRegistryResponse,
  DataConnectionSource,
  DataConnectionSourceType
} from "../../data_connection.js";

export const PIPELINE_VIRTUAL_TABLE_OFFICIAL_SOURCE_TYPE_IDS = new Set([
  "abfs-gen2",
  "amazon-s3",
  "bigquery",
  "databricks",
  "foundry",
  "google-cloud-storage",
  "snowflake"
]);

export type PipelineVirtualTableSourceBlocker =
  | "source_type_not_supported"
  | "source_not_ready"
  | "pipeline_import_disabled"
  | "exports_disabled"
  | "agent_connection_unsupported"
  | "runtime_not_executable"
  | "direct_egress_unavailable"
  | "virtual_table_writer_unavailable";

export interface PipelineVirtualTableSourceCapability {
  sourceId: string;
  sourceName: string;
  sourceTypeId: string;
  enabled: boolean;
  blockers: PipelineVirtualTableSourceBlocker[];
}

export function pipelineVirtualTableSourceCapabilities(
  registry: Pick<DataConnectionRegistryResponse, "sources" | "sourceTypes">
): PipelineVirtualTableSourceCapability[] {
  const sourceTypes = new Map((registry.sourceTypes ?? []).map((sourceType) => [sourceType.id, sourceType]));
  return registry.sources.map((source) => {
    const sourceType = sourceTypes.get(source.kind);
    const blockers = virtualTableSourceBlockers(source, sourceType);
    return {
      sourceId: source.id,
      sourceName: source.name,
      sourceTypeId: source.kind,
      enabled: blockers.length === 0,
      blockers
    };
  });
}

export function pipelineVirtualTableEligibleSources(
  registry: Pick<DataConnectionRegistryResponse, "sources" | "sourceTypes">
): PipelineVirtualTableSourceCapability[] {
  return pipelineVirtualTableSourceCapabilities(registry).filter((source) => source.enabled);
}

function virtualTableSourceBlockers(
  source: DataConnectionSource,
  sourceType: DataConnectionSourceType | undefined
): PipelineVirtualTableSourceBlocker[] {
  const contract = executableVirtualTableContract(sourceType);
  const declaredVirtualTableContract = sourceType?.capabilityContracts?.find((candidate) =>
    candidate.kind === "virtual_table" && candidate.availability !== "planned"
  );
  const blockers: PipelineVirtualTableSourceBlocker[] = [];
  if (!PIPELINE_VIRTUAL_TABLE_OFFICIAL_SOURCE_TYPE_IDS.has(source.kind)) blockers.push("source_type_not_supported");
  if (source.status !== "ready" || source.health.configured !== true) blockers.push("source_not_ready");
  if (source.codeImport?.allowPipelineImport !== true) blockers.push("pipeline_import_disabled");
  if (source.codeImport?.enableExports !== true) blockers.push("exports_disabled");
  if (declaredVirtualTableContract
    && declaredVirtualTableContract.workerTypes.includes("agent_worker")
    && !declaredVirtualTableContract.workerTypes.includes("foundry_worker")) {
    blockers.push("agent_connection_unsupported");
  }
  if (sourceType?.runtimeAvailability !== "executable") blockers.push("runtime_not_executable");
  if (!sourceType?.egressSupport?.includes("direct_egress")) blockers.push("direct_egress_unavailable");
  if (!contract) blockers.push("virtual_table_writer_unavailable");
  return blockers;
}

function executableVirtualTableContract(
  sourceType: DataConnectionSourceType | undefined
): DataConnectionCapabilityContract | undefined {
  return sourceType?.capabilityContracts?.find((contract) =>
    contract.kind === "virtual_table"
    && contract.availability !== "planned"
    && contract.workerTypes.includes("foundry_worker")
    && contract.targetKinds.includes("virtual_table")
  );
}
