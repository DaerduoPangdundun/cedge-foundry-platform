import {
  ontologyObjectTypeReference, ontologyScopedResourceKey,
  type OntologyCleanupObjectTypes, type OntologyObjectTypeReference, type OntologyRegistryResponse
} from "#shared/ontology";
import { HttpRouteError } from "../../http/route_helpers.js";
import { cleanupObjectTypeIndex, cleanupUsageTargets } from "../../ontology/manager/ontology_cleanup_identity.js";
import type { OntologyRouteScope } from "./ontology_route_scope.js";

type RegistryFrame = { registry: OntologyRegistryResponse; projectRegistry: OntologyRegistryResponse };

export function requireCleanupTargets(frame: RegistryFrame, selection: OntologyCleanupObjectTypes): OntologyObjectTypeReference[] {
  const visible = cleanupObjectTypeIndex(frame.registry.objectTypes);
  const project = cleanupObjectTypeIndex(frame.projectRegistry.objectTypes);
  if (selection.objectTypes) {
    return selection.objectTypes.map(ref => {
      const target = visible.byKey.get(ontologyScopedResourceKey(ref));
      if (!target) throw new HttpRouteError("ontology object type is not visible", 404);
      return ontologyObjectTypeReference(target);
    });
  }
  return [...new Set(selection.objectTypeIds.map(id => id.trim()))].map(id => {
    const candidates = visible.byId.get(id);
    if (!candidates?.length) throw new HttpRouteError("ontology object type is not visible", 404);
    if (candidates.length > 1) throw new HttpRouteError("select an exact resource binding for this ontology object type", 409);
    if (project.byId.get(id)?.length !== 1) throw new HttpRouteError("ontology object type is not visible with this selection", 404);
    return ontologyObjectTypeReference(candidates[0]!);
  });
}

export function requireUsageTarget(
  frame: RegistryFrame, scope: OntologyRouteScope & { projectId: string }, url: URL, id: string
): OntologyObjectTypeReference {
  if (url.searchParams.has("objectTypeProjectId")) {
    const projectId = url.searchParams.get("objectTypeProjectId")?.trim() || undefined;
    if (projectId && projectId !== scope.projectId) throw new HttpRouteError("unknown ontology object type", 404);
    return requireCleanupTargets(frame, { objectTypes: [{ id, projectId, resourceId: scope.resourceId, resourceType: scope.resourceType }] })[0]!;
  }
  if (!scope.resourceId && !scope.resourceType) return requireCleanupTargets(frame, { objectTypeIds: [id] })[0]!;
  const visible = cleanupUsageTargets(cleanupObjectTypeIndex(frame.registry.objectTypes), scope.projectId, id, scope);
  const project = cleanupUsageTargets(cleanupObjectTypeIndex(frame.projectRegistry.objectTypes), scope.projectId, id, scope);
  if (visible.length > 1) throw new HttpRouteError("select an exact resource binding for this ontology object type", 409);
  if (visible.length !== 1 || project.length !== 1) throw new HttpRouteError("unknown ontology object type", 404);
  return ontologyObjectTypeReference(visible[0]!);
}
