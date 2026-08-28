import type { OntologyDataSourceDefinition } from "#shared/ontology";

export interface PlatformOntologyDatasetDataSourceBinding {
  dataSourceId: string;
  projectId: string;
  resourceId: string;
}

export const ONTOLOGY_PROJECT_DATASET_SOURCE_PREFIX = "dataset:";

export function ontologyProjectDatasetDataSourceId(projectId: string, resourceId: string): string {
  return `${ONTOLOGY_PROJECT_DATASET_SOURCE_PREFIX}${encodeURIComponent(projectId)}:${encodeURIComponent(resourceId)}`;
}

export function parseOntologyProjectDatasetDataSourceId(
  dataSourceId: string
): PlatformOntologyDatasetDataSourceBinding | null {
  const trimmedDataSourceId = dataSourceId.trim();
  const parts = trimmedDataSourceId.split(":");
  if (parts.length !== 3 || parts[0] !== "dataset") return null;
  const projectId = safeDecodeComponent(parts[1]);
  const resourceId = safeDecodeComponent(parts[2]);
  if (!projectId || !resourceId) return null;
  return { dataSourceId: trimmedDataSourceId, projectId, resourceId };
}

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

function safeDecodeComponent(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}
