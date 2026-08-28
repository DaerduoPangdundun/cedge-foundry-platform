import type { PlatformObjectSetAccessRequest } from "#shared/objects";
import type { SimulationProjectScope, SimulationScenario } from "#shared/simulation";
import type { PlatformObjectProviderRegistryScope } from "../../../core/runtime/platform_runtime_object_services.js";
import type { OntologyResourceNetworkSnapshotPreparationInput } from "./ontology_resource_network_snapshot_preparation.js";
import {
  readOntologyResourceNetworkSnapshotMappingFromScenario,
  type OntologyResourceNetworkSnapshotMappingParameterDiagnostic
} from "./ontology_resource_network_snapshot_parameters.js";

export interface OntologyResourceNetworkSnapshotScenarioInputOptions {
  actor?: string;
  frozenAt?: string;
  objectSetAccess?: PlatformObjectSetAccessRequest;
  registryScope?: PlatformObjectProviderRegistryScope;
  runId?: string;
  snapshotId?: string;
}

export interface OntologyResourceNetworkSnapshotScenarioInputDiagnostic {
  code: string;
  message: string;
  path: string;
  severity: "error" | "warning";
}

export interface OntologyResourceNetworkSnapshotScenarioInputRead {
  diagnostics: OntologyResourceNetworkSnapshotScenarioInputDiagnostic[];
  input?: OntologyResourceNetworkSnapshotPreparationInput;
}

export type OntologyResourceNetworkSnapshotScenarioInputSource = Pick<
  SimulationScenario,
  | "organizationId"
  | "parameters"
  | "projectId"
  | "resourceId"
  | "resourceType"
  | "savedObjectSetId"
  | "scenarioId"
  | "spaceId"
>;

export function buildOntologyResourceNetworkSnapshotPreparationInputFromScenario(
  scenario: OntologyResourceNetworkSnapshotScenarioInputSource,
  options: OntologyResourceNetworkSnapshotScenarioInputOptions = {}
): OntologyResourceNetworkSnapshotScenarioInputRead {
  const mappingRead = readOntologyResourceNetworkSnapshotMappingFromScenario(scenario);
  const diagnostics: OntologyResourceNetworkSnapshotScenarioInputDiagnostic[] = [
    ...mappingRead.diagnostics.map(parameterDiagnostic)
  ];
  const savedObjectSetId = scenario.savedObjectSetId?.trim();
  if (!savedObjectSetId) {
    diagnostics.push({
      code: "missing_saved_object_set_id",
      message: "Simulation scenario must reference savedObjectSetId before preparing a resource-network snapshot.",
      path: "savedObjectSetId",
      severity: "error"
    });
  }

  if (!mappingRead.mapping || !savedObjectSetId || diagnostics.some((diagnostic) => diagnostic.severity === "error")) {
    return { diagnostics };
  }

  return {
    diagnostics,
    input: {
      ...(options.actor ? { actor: options.actor } : {}),
      ...(options.frozenAt ? { frozenAt: options.frozenAt } : {}),
      mapping: mappingRead.mapping,
      ...(options.objectSetAccess ? { objectSetAccess: options.objectSetAccess } : {}),
      ...(options.registryScope ? { registryScope: options.registryScope } : {}),
      ...(options.runId ? { runId: options.runId } : {}),
      savedObjectSetId,
      scenarioId: scenario.scenarioId,
      scope: scenarioScope(scenario),
      ...(options.snapshotId ? { snapshotId: options.snapshotId } : {})
    }
  };
}

function parameterDiagnostic(
  diagnostic: OntologyResourceNetworkSnapshotMappingParameterDiagnostic
): OntologyResourceNetworkSnapshotScenarioInputDiagnostic {
  return {
    code: diagnostic.code,
    message: diagnostic.message,
    path: `parameters.${diagnostic.path}`,
    severity: diagnostic.severity
  };
}

function scenarioScope(scenario: OntologyResourceNetworkSnapshotScenarioInputSource): SimulationProjectScope {
  return {
    ...(scenario.projectId ? { projectId: scenario.projectId } : {}),
    ...(scenario.resourceId ? { resourceId: scenario.resourceId } : {}),
    ...(scenario.resourceType ? { resourceType: scenario.resourceType } : {}),
    ...(scenario.organizationId ? { organizationId: scenario.organizationId } : {}),
    ...(scenario.spaceId ? { spaceId: scenario.spaceId } : {})
  };
}
