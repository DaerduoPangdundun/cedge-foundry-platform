import {
  actionInlineEditEligibility,
  type ActionTypeDefinition,
  type WriteProposalRequest
} from "#shared/actions";
import type { PlatformObjectRecord } from "#shared/objects";
import { ontologyResourceBinding } from "#shared/ontology";
import type { ActionType, ObjectType, OntologyProperty } from "../../../shared/types";

export type ObjectExplorerInlineEditBinding = {
  action: ActionType;
  propertyId: string;
  parameterId: string;
};

export type ObjectExplorerPendingInlineEdit = {
  actionTypeId: string;
  objectId: string;
  parameterId: string;
  propertyId: string;
  value: unknown;
};

export function objectExplorerInlineEditBindings(
  objectType: ObjectType,
  actions: ActionType[]
): Map<string, ObjectExplorerInlineEditBinding> {
  const bindings = new Map<string, ObjectExplorerInlineEditBinding>();
  for (const property of objectType.properties ?? []) {
    const actionTypeId = property.inlineEditActionTypeId?.trim();
    if (!actionTypeId) continue;
    const action = actions.find((candidate) => candidate.id === actionTypeId);
    if (!action) continue;
    const definition = actionDefinition(action);
    const eligibility = actionInlineEditEligibility(definition);
    if (
      !eligibility.eligible
      || eligibility.objectTypeId !== objectType.id
      || !eligibility.effectId
      || !eligibility.editablePropertyIds.includes(property.id)
    ) {
      continue;
    }
    const effect = definition.effects.find((candidate) => candidate.id === eligibility.effectId);
    const mapping = effect?.propertyMappings?.find((candidate) =>
      candidate.propertyId === property.id
      && candidate.value.source === "parameter"
      && candidate.value.parameterId
    );
    if (!mapping?.value.parameterId) continue;
    bindings.set(property.id, {
      action,
      propertyId: property.id,
      parameterId: mapping.value.parameterId
    });
  }
  return bindings;
}

export function objectExplorerInlineEditValue(
  property: OntologyProperty | undefined,
  rawValue: string
): unknown {
  const value = rawValue.trim();
  if (!property) return rawValue;
  if (property.type === "boolean") {
    if (value === "true") return true;
    if (value === "false") return false;
  }
  if (["byte", "short", "integer", "long", "float", "double", "decimal", "number"].includes(property.type)) {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : rawValue;
  }
  return rawValue;
}

export function objectExplorerInlineEditProposalRequest(input: {
  action: ActionType;
  edits: ObjectExplorerPendingInlineEdit[];
  objectType: ObjectType;
  projectId: string;
  records: PlatformObjectRecord[];
}): WriteProposalRequest {
  const { action, edits, objectType, projectId, records } = input;
  if (!edits.length) throw new Error("At least one inline edit is required.");
  if (edits.some((edit) => edit.actionTypeId !== action.id)) {
    throw new Error("One inline edit submission cannot combine different Action types.");
  }
  const recordsById = new Map(records.map((record) => [record.objectId, record]));
  const rows = new Map<string, Record<string, unknown>>();
  for (const edit of edits) {
    if (!recordsById.has(edit.objectId)) {
      throw new Error(`Inline edit object '${edit.objectId}' is not present in the current governed result set.`);
    }
    rows.set(edit.objectId, {
      ...(rows.get(edit.objectId) ?? {}),
      [edit.parameterId]: edit.value
    });
  }
  return {
    question: `${action.title || action.id}: inline edit ${rows.size} ${objectType.id} object${rows.size === 1 ? "" : "s"}`,
    actionTypeId: action.id,
    projectId,
    ...ontologyResourceBinding(action),
    target: `${objectType.id}/inline-edit-batch`,
    rationale: `Apply ${action.title || action.id} from Object Explorer inline editing`,
    persist: true,
    inlineEditBatch: {
      mode: "inline_edit",
      rows: [...rows].map(([objectId, parameters]) => ({
        rowId: `${objectType.id}:${objectId}`,
        objectId,
        parameters
      }))
    }
  };
}

function actionDefinition(action: ActionType): ActionTypeDefinition {
  return {
    ...action,
    parameters: (action.parameters ?? []).map((parameter) => ({
      ...parameter,
      label: parameter.label || parameter.id
    }))
  } as ActionTypeDefinition;
}
