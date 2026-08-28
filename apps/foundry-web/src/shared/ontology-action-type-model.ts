import type { OntologyActionTypeCreateRequest, Selection } from "./types";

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

function isActionTypeCreateRequest(value: unknown): value is OntologyActionTypeCreateRequest {
  return isRecord(value) && value.kind === "actionType";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function textValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
