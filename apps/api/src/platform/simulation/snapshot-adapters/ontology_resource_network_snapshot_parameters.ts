import type { SimulationScenario } from "#shared/simulation";
import type {
  OntologyResourceNetworkDemandMapping,
  OntologyResourceNetworkRegionMapping,
  OntologyResourceNetworkRouteMapping,
  OntologyResourceNetworkSnapshotMapping
} from "./ontology_resource_network_snapshot_adapter.js";

export const ONTOLOGY_RESOURCE_NETWORK_SNAPSHOT_MAPPING_PARAMETER = "resourceNetworkSnapshotMapping";

export type OntologyResourceNetworkSnapshotMappingParameterSeverity = "error" | "warning";

export interface OntologyResourceNetworkSnapshotMappingParameterDiagnostic {
  code: string;
  message: string;
  path: string;
  severity: OntologyResourceNetworkSnapshotMappingParameterSeverity;
}

export interface OntologyResourceNetworkSnapshotMappingParameterRead {
  diagnostics: OntologyResourceNetworkSnapshotMappingParameterDiagnostic[];
  mapping?: OntologyResourceNetworkSnapshotMapping;
  parameterId: typeof ONTOLOGY_RESOURCE_NETWORK_SNAPSHOT_MAPPING_PARAMETER;
}

const REGION_PROPERTIES = ["activitiesProperty", "idProperty", "inventoryProperty", "labelProperty"] as const;
const ROUTE_PROPERTIES = [
  "capacityProperty",
  "capacityScheduleProperty",
  "fromRegionIdProperty",
  "idProperty",
  "lossRateProperty",
  "resourceIdProperty",
  "toRegionIdProperty"
] as const;
const DEMAND_PROPERTIES = [
  "amountProperty",
  "amountScheduleProperty",
  "idProperty",
  "priorityProperty",
  "regionIdProperty",
  "resourceIdProperty"
] as const;

export function readOntologyResourceNetworkSnapshotMappingFromScenario(
  scenario: Pick<SimulationScenario, "parameters">
): OntologyResourceNetworkSnapshotMappingParameterRead {
  return readOntologyResourceNetworkSnapshotMappingParameter(scenario.parameters);
}

export function readOntologyResourceNetworkSnapshotMappingParameter(
  parameters: Record<string, unknown>
): OntologyResourceNetworkSnapshotMappingParameterRead {
  const diagnostics: OntologyResourceNetworkSnapshotMappingParameterDiagnostic[] = [];
  const value = parameters[ONTOLOGY_RESOURCE_NETWORK_SNAPSHOT_MAPPING_PARAMETER];
  const path = ONTOLOGY_RESOURCE_NETWORK_SNAPSHOT_MAPPING_PARAMETER;
  if (!isPlainObject(value)) {
    return {
      diagnostics: [diagnostic("missing_mapping_parameter", path, "resourceNetworkSnapshotMapping parameter must be an object.")],
      parameterId: ONTOLOGY_RESOURCE_NETWORK_SNAPSHOT_MAPPING_PARAMETER
    };
  }

  const regions = readRecordMapping<OntologyResourceNetworkRegionMapping>(value.regions, `${path}.regions`, REGION_PROPERTIES, diagnostics);
  const routes = readRecordMapping<OntologyResourceNetworkRouteMapping>(value.routes, `${path}.routes`, ROUTE_PROPERTIES, diagnostics);
  const demands = readRecordMapping<OntologyResourceNetworkDemandMapping>(value.demands, `${path}.demands`, DEMAND_PROPERTIES, diagnostics);

  return {
    diagnostics,
    ...(regions && routes && demands ? { mapping: { demands, regions, routes } } : {}),
    parameterId: ONTOLOGY_RESOURCE_NETWORK_SNAPSHOT_MAPPING_PARAMETER
  };
}

function readRecordMapping<T extends { objectTypeIds: string[] }>(
  value: unknown,
  path: string,
  propertyKeys: readonly string[],
  diagnostics: OntologyResourceNetworkSnapshotMappingParameterDiagnostic[]
): T | undefined {
  if (!isPlainObject(value)) {
    diagnostics.push(diagnostic("invalid_mapping_section", path, `${path} must be an object.`));
    return undefined;
  }
  const objectTypeIds = stringArray(value.objectTypeIds);
  if (!objectTypeIds.length) {
    diagnostics.push(diagnostic("invalid_object_type_ids", `${path}.objectTypeIds`, `${path}.objectTypeIds must contain at least one string.`));
    return undefined;
  }
  const mapping: Record<string, unknown> = { objectTypeIds };
  for (const propertyKey of propertyKeys) {
    if (value[propertyKey] === undefined) continue;
    if (typeof value[propertyKey] !== "string" || value[propertyKey].trim().length === 0) {
      diagnostics.push(diagnostic("invalid_property_name", `${path}.${propertyKey}`, `${path}.${propertyKey} must be a non-empty string.`));
      continue;
    }
    mapping[propertyKey] = value[propertyKey];
  }
  return mapping as T;
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}

function diagnostic(
  code: string,
  path: string,
  message: string
): OntologyResourceNetworkSnapshotMappingParameterDiagnostic {
  return {
    code,
    message,
    path,
    severity: "error"
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
