import { normalizedOntologyPhysicalType, type OntologyInterfaceContract } from "#shared/ontology";
import type { ActionParameter, OntologyActionTypeCreateRequest, Selection } from "./types";

/** Normalize action-type create requests before the application shell routes the selection. */
export function actionTypeCreateRequestFromSelection(selection: Selection): OntologyActionTypeCreateRequest | null {
  if (selection?.type === "ontologyActionTypeCreateRequest" && isActionTypeCreateRequest(selection.payload)) {
    return selection.payload;
  }
  if (selection?.type === "ontologyCreateRequest" && isRecord(selection.payload) && selection.payload.kind === "actionType") {
    return {
      kind: "actionType",
      source: "createMenu",
      title: textValue(selection.payload.title)
    };
  }
  return null;
}

export function interfaceActionPropertyMetadata(
  contract: OntologyInterfaceContract | undefined,
  fallbackTypes: Record<string, string> = {}
) {
  const requirements = contract?.propertyRequirements ?? [];
  return {
    propertyTypes: {
      ...fallbackTypes,
      ...Object.fromEntries(requirements.flatMap((property) => property.type ? [[property.propertyId, property.type]] : []))
    },
    requiredPropertyIds: requirements
      .filter((property) => property.required || property.primaryKeyConstraint === "required")
      .map((property) => property.propertyId)
  };
}

export function interfaceActionPropertyParameterType(type?: string): ActionParameter["type"] {
  const physical = normalizedOntologyPhysicalType(type ?? "string");
  switch (physical) {
    case "byte":
    case "short":
    case "integer":
    case "long":
    case "float":
    case "double":
    case "decimal":
    case "number":
      return "number";
    case "array":
    case "boolean":
    case "enum":
    case "file":
    case "object_ref":
      return physical;
    case "object":
      return "object_ref";
    default:
      return "string";
  }
}

function isActionTypeCreateRequest(value: unknown): value is OntologyActionTypeCreateRequest {
  return isRecord(value) && value.kind === "actionType";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function textValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
