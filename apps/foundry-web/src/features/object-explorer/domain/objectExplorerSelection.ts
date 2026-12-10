import {
  ontologyObjectTypeMatchesResourceBinding,
  ontologyResourceBinding,
  parseOntologyProjectDatasetDataSourceId,
  type OntologyProjectScope,
  type OntologyResourceBinding
} from "#shared/ontology";
import type { PlatformObjectRecord } from "#shared/objects";
import type { ObjectType } from "../../../shared/types";

export type ObjectExplorerObjectTypeTarget = OntologyResourceBinding & { objectTypeId: string };

export function objectExplorerTargetForType(objectType: ObjectType): ObjectExplorerObjectTypeTarget {
  const binding = ontologyResourceBinding(objectType);
  return { objectTypeId: objectType.id, ...(binding.resourceId ? binding : {}) };
}

export function objectExplorerReadBinding(objectType: ObjectType, projectId?: string): OntologyResourceBinding {
  const binding = ontologyResourceBinding(objectType);
  if (!projectId || !binding.resourceId) return {};
  const sources = objectType.dataSources.map(parseOntologyProjectDatasetDataSourceId);
  if (!sources.length || sources.some(source => !source)) return binding;
  const resourceIds = new Set(sources.flatMap(source => source?.projectId === projectId ? [source.resourceId] : []));
  if (resourceIds.has(binding.resourceId)) return binding;
  // A Pipeline may own a definition whose records are indexed under another resource.
  if (resourceIds.size === 1) return { resourceId: [...resourceIds][0] };
  return {};
}

export function objectExplorerTypeForTarget(
  objectTypes: readonly ObjectType[],
  target: ObjectExplorerObjectTypeTarget | null,
  projectId?: string
): ObjectType | undefined {
  if (!target) return undefined;
  const candidates = objectTypes.filter(objectType => {
    const owner = objectType.projectBinding?.projectId ?? objectType.projectId;
    return objectType.id === target.objectTypeId && (!owner || !projectId || owner === projectId);
  });
  const matches = target.resourceId
    ? candidates.filter(objectType => ontologyObjectTypeMatchesResourceBinding(objectType, target, projectId))
    : candidates;
  const owned = projectId ? matches.filter(objectType => (objectType.projectBinding?.projectId ?? objectType.projectId) === projectId) : [];
  const unique = owned.length ? owned : matches;
  return unique.length === 1 ? unique[0] : undefined;
}

export function objectExplorerTypeForRecord(
  objectTypes: readonly ObjectType[],
  record: Pick<PlatformObjectRecord, "objectTypeId" | "source">,
  projectId?: string
): ObjectType | undefined {
  const sourceId = record.source?.dataSourceId;
  const dataset = sourceId ? parseOntologyProjectDatasetDataSourceId(sourceId) : null;
  if (dataset && projectId && dataset.projectId !== projectId) return undefined;
  const objectTypeId = record.objectTypeId;
  if (dataset) {
    const matchingSources = objectTypes.filter(type => type.id === objectTypeId
      && type.dataSources.some(dataSourceId => dataSourceId.trim() === dataset.dataSourceId));
    if (matchingSources.length) return objectExplorerTypeForTarget(matchingSources, { objectTypeId }, dataset.projectId);
    const exact = objectExplorerTypeForTarget(objectTypes, { objectTypeId, resourceId: dataset.resourceId }, dataset.projectId);
    if (exact) return exact;
  }
  const logical = objectExplorerTypeForTarget(objectTypes, { objectTypeId }, projectId);
  return logical && (!dataset || !ontologyResourceBinding(logical).resourceId) ? logical : undefined;
}

export function objectExplorerSelectionKey(projectId?: string, target?: ObjectExplorerObjectTypeTarget | null): string {
  return JSON.stringify([projectId, target?.objectTypeId, target?.resourceId, target?.resourceType]);
}

export function objectExplorerActionMatchesBinding(action: OntologyProjectScope, binding?: OntologyResourceBinding): boolean {
  if (!binding) return true;
  if (!binding.resourceId) return false;
  const actionBinding = ontologyResourceBinding(action);
  return actionBinding.resourceId === binding.resourceId && (!binding.resourceType || actionBinding.resourceType === binding.resourceType);
}
