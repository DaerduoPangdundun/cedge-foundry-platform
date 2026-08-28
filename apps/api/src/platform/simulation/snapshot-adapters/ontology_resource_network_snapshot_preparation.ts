import type { SimulationSnapshotReference } from "#shared/simulation";
import {
  evaluateOntologyResourceNetworkSnapshotReadiness,
  materializeOntologyResourceNetworkSnapshotDraft,
  ontologyResourceNetworkSnapshotReferenceFromDraft,
  type OntologyResourceNetworkSnapshotDraft,
  type OntologyResourceNetworkSnapshotMaterializeInput,
  type OntologyResourceNetworkSnapshotMaterializerOptions,
  type OntologyResourceNetworkSnapshotReadiness
} from "./ontology_resource_network_snapshot_adapter.js";

export interface OntologyResourceNetworkSnapshotPreparationInput
  extends OntologyResourceNetworkSnapshotMaterializeInput {
  actor?: string;
  frozenAt?: string;
  runId?: string;
  scenarioId?: string;
  snapshotId?: string;
}

export interface OntologyResourceNetworkSnapshotPreparation {
  draft: OntologyResourceNetworkSnapshotDraft;
  kind: "ontology_resource_network_snapshot_preparation";
  readiness: OntologyResourceNetworkSnapshotReadiness;
  snapshot: SimulationSnapshotReference;
  status: OntologyResourceNetworkSnapshotReadiness["status"];
}

export async function prepareOntologyResourceNetworkSnapshot(
  input: OntologyResourceNetworkSnapshotPreparationInput,
  options: OntologyResourceNetworkSnapshotMaterializerOptions
): Promise<OntologyResourceNetworkSnapshotPreparation> {
  const draft = await materializeOntologyResourceNetworkSnapshotDraft(input, options);
  const readiness = evaluateOntologyResourceNetworkSnapshotReadiness(draft);
  return {
    draft,
    kind: "ontology_resource_network_snapshot_preparation",
    readiness,
    snapshot: ontologyResourceNetworkSnapshotReferenceFromDraft({
      actor: input.actor,
      draft,
      frozenAt: input.frozenAt,
      runId: input.runId,
      scenarioId: input.scenarioId,
      scope: input.scope,
      snapshotId: input.snapshotId
    }),
    status: readiness.status
  };
}
