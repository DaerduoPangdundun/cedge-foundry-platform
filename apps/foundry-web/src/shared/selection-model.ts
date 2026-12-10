import { ontologyLinkTypeCandidates } from "#shared/ontology";
import type {
  ActionType,
  LinkType,
  LogicFunctionDefinition,
  ObjectType,
  OntologyResourceCategory,
  Selection
} from "./types";

const ontologyResourceSelectionTypes = new Set([
  "actionType",
  "foundryConfigDraft",
  "function",
  "link",
  "objectType",
  "ontologyActionTypeCreateRequest",
  "ontologyCodeRepository",
  "ontologyCreateRequest",
  "ontologyGroup",
  "ontologyInterface",
  "ontologyProperty",
  "ontologyResourceCategory",
  "ontologyResourcePriority",
  "ontologySharedProperty",
  "ontologyValueType",
  "sourceMapping"
]);

export function isOntologyResourceSelectionType(type: string): boolean {
  return ontologyResourceSelectionTypes.has(type);
}

export function isOntologyResourceSelection(selection: Selection): boolean {
  return Boolean(selection && isOntologyResourceSelectionType(selection.type));
}

export function selectedObjectTypeForSelection(objectTypes: ObjectType[], selection: Selection): ObjectType | null {
  return selectedScopedResourceForSelection(objectTypes, selection, "objectType")
    ?? pipelineObjectTypeFromSelection(selection);
}

export function selectedActionTypeForSelection(actionTypes: ActionType[], selection: Selection): ActionType | null {
  return selectedScopedResourceForSelection(actionTypes, selection, "actionType");
}

export function selectedFunctionForSelection(functions: LogicFunctionDefinition[], selection: Selection): LogicFunctionDefinition | null {
  return selectedScopedResourceForSelection(functions, selection, "function")
    ?? functionDefinitionFromSelection(selection);
}

export function selectedLinkForSelection(links: LinkType[], selection: Selection): LinkType | null {
  if (selection?.type !== "link") return null;
  const candidates = ontologyLinkTypeCandidates(links, selection.id, resourceScopeFromUnknown(selection.payload));
  return candidates.length === 1 ? candidates[0] ?? null : null;
}

export function isOntologyResourceCategory(value: string): value is OntologyResourceCategory {
  return [
    "objectTypes",
    "sourceMappings",
    "health",
    "properties",
    "sharedProperties",
    "linkTypes",
    "actionTypes",
    "groups",
    "interfaces",
    "functions",
    "valueTypes",
    "ontologyCode"
  ].includes(value);
}

export function ontologyResourceCategoryForSelection(selection: Selection): OntologyResourceCategory | null {
  if (!selection) return null;
  if (selection.type === "ontologyResourceCategory" && isOntologyResourceCategory(selection.id)) return selection.id;
  if (selection.type === "ontologyCreateRequest" && isRecord(selection.payload)) {
    const category = stringField(selection.payload, "category");
    if (isOntologyResourceCategory(category)) return category;
  }
  if (selection.type === "objectType") return "objectTypes";
  if (selection.type === "sourceMapping") return "sourceMappings";
  if (selection.type === "ontologyProperty") return "properties";
  if (selection.type === "ontologySharedProperty") return "sharedProperties";
  if (selection.type === "link") return "linkTypes";
  if (selection.type === "actionType") return "actionTypes";
  if (selection.type === "ontologyGroup") return "groups";
  if (selection.type === "ontologyInterface") return "interfaces";
  if (selection.type === "function") return "functions";
  if (selection.type === "ontologyValueType") return "valueTypes";
  if (selection.type === "ontologyCodeRepository") return "ontologyCode";
  return null;
}

function selectedScopedResourceForSelection<T extends { id: string; localDraft?: boolean }>(
  items: T[],
  selection: Selection,
  selectionType: "actionType" | "function" | "objectType"
): T | null {
  if (selection?.type !== selectionType) return null;
  const selectedScope = resourceScopeFromUnknown(selection.payload);
  const matchingId = items.filter((item) => item.id === selection.id);
  if (selectionType === "objectType") {
    const sameProject = matchingId.filter((item) => {
      const candidateScope = resourceScopeFromUnknown(item);
      return !selectedScope.projectId || candidateScope.projectId === selectedScope.projectId;
    });
    if (selectedScope.resourceId || selectedScope.resourceType) {
      const exact = sameProject.find(item => resourceScopesMatch(resourceScopeFromUnknown(item), selectedScope));
      if (exact) return exact;
      const draft = sameProject.length === 1 ? sameProject[0] : undefined;
      return isRecord(draft) && draft.localDraft === true && !resourceScopeFromUnknown(draft).resourceId ? draft : null;
    }
    const unbound = sameProject.find(item => {
      const scope = resourceScopeFromUnknown(item);
      return !scope.resourceId && (selectedScope.projectId || !scope.projectId);
    });
    return unbound ?? (sameProject.length === 1 ? sameProject[0] ?? null : null);
  }
  if (!hasResourceScope(selectedScope)) return matchingId[0] ?? null;
  return matchingId.find((item) => resourceScopesMatch(resourceScopeFromUnknown(item), selectedScope)) ?? null;
}

function pipelineObjectTypeFromSelection(selection: Selection): ObjectType | null {
  if (selection?.type !== "objectType" || !isRecord(selection.payload)) return null;
  if (stringField(selection.payload, "source") !== "pipeline-output") return null;
  const objectType = selection.payload.objectType;
  if (!isRecord(objectType)) return null;
  if (stringField(objectType, "id") !== selection.id) return null;
  if (!stringField(objectType, "primaryKey")) return null;
  if (!stringField(objectType, "displayField")) return null;
  if (!Array.isArray(objectType.properties)) return null;
  return objectType as unknown as ObjectType;
}

type ResourceScope = {
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
};

function resourceScopeFromUnknown(value: unknown): ResourceScope {
  if (!isRecord(value)) return {};
  const binding = isRecord(value.projectBinding) ? value.projectBinding : {};
  const projectId = stringField(value, "projectId") || stringField(binding, "projectId");
  const resourceId = stringField(value, "resourceId") || stringField(binding, "resourceId");
  const resourceType = stringField(value, "resourceType") || stringField(binding, "resourceType");
  return {
    ...(projectId ? { projectId } : {}),
    ...(resourceId ? { resourceId } : {}),
    ...(resourceType ? { resourceType } : {})
  };
}

function resourceScopesMatch(candidate: ResourceScope, selected: ResourceScope): boolean {
  return (!selected.projectId || candidate.projectId === selected.projectId)
    && (!selected.resourceId || candidate.resourceId === selected.resourceId)
    && (!selected.resourceType || candidate.resourceType === selected.resourceType);
}

function hasResourceScope(scope: ResourceScope): boolean {
  return Boolean(scope.projectId || scope.resourceId || scope.resourceType);
}

function functionDefinitionFromSelection(selection: Selection): LogicFunctionDefinition | null {
  if (selection?.type !== "function" || !isRecord(selection.payload)) return null;
  if (stringField(selection.payload, "id") !== selection.id) return null;
  if (!isRecord(selection.payload.title)) return null;
  if (!isRecord(selection.payload.description)) return null;
  if (!Array.isArray(selection.payload.inputs)) return null;
  if (!Array.isArray(selection.payload.outputs)) return null;
  return selection.payload as unknown as LogicFunctionDefinition;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stringField(record: Record<string, unknown>, field: string): string {
  const value = record[field];
  return typeof value === "string" ? value.trim() : "";
}
