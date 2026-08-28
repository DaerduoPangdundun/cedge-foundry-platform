import type {
  DataConnectionProjectResourceBinding,
  DataConnectionSource
} from "#shared/data-connection";
import { parseOntologyProjectDatasetDataSourceId } from "../../ontology/registry/platform_ontology_dataset_sources.js";

export function dataConnectionSourceProjectBindings(
  source: Pick<DataConnectionSource, "ontologyDataSources" | "projectBindings">
): DataConnectionProjectResourceBinding[] {
  const explicitBindings = source.projectBindings ?? [];
  const datasetBindings: DataConnectionProjectResourceBinding[] = source.ontologyDataSources.flatMap((dataSourceId) => {
    const binding = parseOntologyProjectDatasetDataSourceId(dataSourceId);
    return binding
      ? [{
          projectId: binding.projectId,
          resourceId: binding.resourceId,
          dataSourceId: binding.dataSourceId,
          origin: "ontology_dataset" as const
        }]
      : [];
  });
  const byKey = new Map<string, DataConnectionProjectResourceBinding>();
  for (const binding of [...explicitBindings, ...datasetBindings]) {
    byKey.set([
      binding.projectId,
      binding.resourceId ?? "",
      binding.resourceType ?? "",
      binding.dataSourceId ?? "",
      binding.origin
    ].join("::"), binding);
  }
  return Array.from(byKey.values());
}

export function dataConnectionSourceWithProjectBindings(source: DataConnectionSource): DataConnectionSource {
  const projectBindings = dataConnectionSourceProjectBindings(source);
  return projectBindings.length ? { ...source, projectBindings } : source;
}
