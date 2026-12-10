import { parseOntologyProjectDatasetDataSourceId, type OntologyDataSourceDefinition } from "#shared/ontology";

export {
  ONTOLOGY_PROJECT_DATASET_SOURCE_PREFIX,
  ontologyProjectDatasetDataSourceId,
  parseOntologyProjectDatasetDataSourceId,
  type PlatformOntologyDatasetDataSourceBinding
} from "#shared/ontology";

export function isOntologyProjectDatasetDataSourceId(dataSourceId: string): boolean {
  return parseOntologyProjectDatasetDataSourceId(dataSourceId) !== null;
}

export function ontologyProjectDatasetDataSourceDefinition(
  dataSourceId: string
): OntologyDataSourceDefinition | null {
  const binding = parseOntologyProjectDatasetDataSourceId(dataSourceId);
  if (!binding) return null;
  return {
    id: dataSourceId,
    label: `Project file dataset ${binding.resourceId}`,
    kind: "uploaded-dataset",
    status: "ready",
    objectBackingMode: "dataset",
    objectStorageVersion: "osv2",
    description: "Uploaded project file dataset used as an ontology object type backing datasource.",
    evidence: [
      "Foundry project Files",
      `Project ${binding.projectId}`,
      `Resource ${binding.resourceId}`
    ]
  };
}
