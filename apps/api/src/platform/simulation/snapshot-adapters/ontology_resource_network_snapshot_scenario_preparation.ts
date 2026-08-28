import type { OntologyResourceNetworkSnapshotMaterializerOptions } from "./ontology_resource_network_snapshot_adapter.js";
import {
  prepareOntologyResourceNetworkSnapshot,
  type OntologyResourceNetworkSnapshotPreparation
} from "./ontology_resource_network_snapshot_preparation.js";
import {
  buildOntologyResourceNetworkSnapshotPreparationInputFromScenario,
  type OntologyResourceNetworkSnapshotScenarioInputDiagnostic,
  type OntologyResourceNetworkSnapshotScenarioInputOptions,
  type OntologyResourceNetworkSnapshotScenarioInputSource
} from "./ontology_resource_network_snapshot_scenario_input.js";

export type OntologyResourceNetworkSnapshotScenarioPreparationStatus =
  | "configuration_blocked"
  | OntologyResourceNetworkSnapshotPreparation["status"];

export interface OntologyResourceNetworkSnapshotScenarioPreparationOptions
  extends OntologyResourceNetworkSnapshotScenarioInputOptions {
  materializer: OntologyResourceNetworkSnapshotMaterializerOptions;
}

export interface OntologyResourceNetworkSnapshotScenarioPreparationResult {
  configurationDiagnostics: OntologyResourceNetworkSnapshotScenarioInputDiagnostic[];
  kind: "ontology_resource_network_snapshot_scenario_preparation";
  preparation?: OntologyResourceNetworkSnapshotPreparation;
  scenarioId: string;
  status: OntologyResourceNetworkSnapshotScenarioPreparationStatus;
}

export async function prepareOntologyResourceNetworkSnapshotForScenario(
  scenario: OntologyResourceNetworkSnapshotScenarioInputSource,
  options: OntologyResourceNetworkSnapshotScenarioPreparationOptions
): Promise<OntologyResourceNetworkSnapshotScenarioPreparationResult> {
  const { materializer, ...inputOptions } = options;
  const inputRead = buildOntologyResourceNetworkSnapshotPreparationInputFromScenario(scenario, inputOptions);
  if (!inputRead.input) {
    return {
      configurationDiagnostics: inputRead.diagnostics,
      kind: "ontology_resource_network_snapshot_scenario_preparation",
      scenarioId: scenario.scenarioId,
      status: "configuration_blocked"
    };
  }

  const preparation = await prepareOntologyResourceNetworkSnapshot(inputRead.input, materializer);
  return {
    configurationDiagnostics: inputRead.diagnostics,
    kind: "ontology_resource_network_snapshot_scenario_preparation",
    preparation,
    scenarioId: scenario.scenarioId,
    status: preparation.status
  };
}
