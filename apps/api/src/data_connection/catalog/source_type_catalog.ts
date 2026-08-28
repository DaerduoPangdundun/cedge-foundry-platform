import type { DataConnectionSourceType } from "#shared/data-connection";
import { PLATFORM_DATA_CONNECTION_SOURCE_TYPE_DEFINITIONS } from "./source_type_definitions.js";
import { sourceTypeConfiguration, sourceTypeEgressSupport } from "./source_type_configuration.js";

const PLATFORM_SOURCE_TYPE_DISPLAY_PRIORITY = [
  "abfs-gen2",
  "postgresql",
  "redis",
  "codebeamer-rest",
  "windchill-wrs",
  "oceans-x-weather",
  "oceans-x-vessel",
  "rest-api"
];

export function platformDataConnectionSourceTypes(): DataConnectionSourceType[] {
  return PLATFORM_DATA_CONNECTION_SOURCE_TYPE_DEFINITIONS
    .map((sourceType) => cloneSourceTypeWithDisplayOrder(sourceType))
    .sort((left, right) => sourceTypeDisplayRank(left) - sourceTypeDisplayRank(right));
}

function sourceTypeDisplayRank(sourceType: DataConnectionSourceType): number {
  const priority = PLATFORM_SOURCE_TYPE_DISPLAY_PRIORITY.indexOf(sourceType.id);
  return priority === -1 ? PLATFORM_SOURCE_TYPE_DISPLAY_PRIORITY.length : priority;
}

function cloneSourceTypeWithDisplayOrder(sourceType: DataConnectionSourceType): DataConnectionSourceType {
  return {
    ...sourceType,
    configuration: sourceTypeConfiguration(sourceType),
    capabilities: [...sourceType.capabilities],
    semanticCapabilities: sourceType.semanticCapabilities ? [...sourceType.semanticCapabilities] : undefined,
    workerSupport: [...sourceType.workerSupport],
    egressSupport: sourceTypeEgressSupport(sourceType),
    setupRequirements: [...sourceType.setupRequirements]
  };
}
