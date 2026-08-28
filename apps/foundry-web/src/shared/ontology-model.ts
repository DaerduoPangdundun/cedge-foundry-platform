import type { I18nApi } from "../i18n";
import type { ActionParameter, ActionType, FoundryConfigWorkspaceResponse, GeneratedActionKind, ObjectType } from "./types";
import { objectTypeDisplayName } from "./foundry-model";

export type ObjectActionRow = {
  id: string;
  title: string;
  description: string;
  riskLevel?: string;
  approvalRequired?: boolean;
  toolboxes: string[];
  generated?: boolean;
  payload?: ActionType;
};

export type ObjectActionProperty = {
  id: string;
  name: string;
  required: boolean;
  type?: string;
};

export function sortObjectTypesForDiscover(
  objectTypes: ObjectType[],
  foundryConfig: FoundryConfigWorkspaceResponse | null
): ObjectType[] {
  const objectPublishedAtById = objectPublishedTimes(foundryConfig);
  return objectTypes
    .map((objectType, index) => ({ objectType, index }))
    .sort((left, right) => {
      const leftEditedAt = objectEditedAt(left.objectType, objectPublishedAtById);
      const rightEditedAt = objectEditedAt(right.objectType, objectPublishedAtById);
      if (leftEditedAt !== rightEditedAt) return rightEditedAt - leftEditedAt;
      if (left.objectType.localDraft !== right.objectType.localDraft) return left.objectType.localDraft ? -1 : 1;
      return right.index - left.index;
    })
    .map((item) => item.objectType);
}

export function generatedActionRowsForObject(
  objectType: ObjectType,
  properties: ObjectActionProperty[],
  i18n: I18nApi
): ObjectActionRow[] {
  const kinds = objectType.generatedActionKinds ?? [];
  if (!kinds.length) return [];

  const objectLabel = formatActionObjectName(objectTypeDisplayName(objectType, i18n));
  const allFields = properties.map((property) => property.name).filter(Boolean);
  const mutableFields = properties.filter((property) => !property.required).map((property) => property.name).filter(Boolean);
  const submitterScope = objectType.actionSubmission?.scope;

  return kinds.map((kind) => {
    const fields = formatPropertyList(kind === "modify" && mutableFields.length ? mutableFields : allFields, i18n);
    const id = `${objectType.id}.${kind}`;
    const title = generatedActionTitle(kind, objectLabel, i18n);
    return {
      id,
      title,
      description: generatedActionDescription(kind, fields, i18n),
      riskLevel: kind === "delete" ? "warning" : "ready",
      approvalRequired: kind !== "create",
      toolboxes: submitterScope ? [submitterScope] : [],
      generated: true,
      payload: generatedActionPayload({
        id,
        kind,
        objectType,
        objectTypeName: objectLabel,
        parameters: properties,
        title
      })
    };
  });
}

export function pluralizeObjectName(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (Array.from(trimmed).some((character) => (character.codePointAt(0) ?? 0) > 0x7f)) return trimmed;
  const match = /^(.*?)([A-Za-z]+)$/.exec(trimmed);
  if (!match) return trimmed;
  const [, prefix, word] = match;
  if (/[sxz]$/i.test(word) || /(sh|ch)$/i.test(word)) return `${prefix}${word}es`;
  if (/[^aeiou]y$/i.test(word)) return `${prefix}${word.slice(0, -1)}ies`;
  return `${prefix}${word}s`;
}

function objectEditedAt(objectType: ObjectType, objectPublishedAtById: Map<string, number>): number {
  const editedAt = objectType.editedAt ? Date.parse(objectType.editedAt) || 0 : 0;
  return Math.max(editedAt, objectPublishedAtById.get(objectType.id) ?? 0);
}

function objectPublishedTimes(foundryConfig: FoundryConfigWorkspaceResponse | null): Map<string, number> {
  const byId = new Map<string, number>();
  for (const draft of foundryConfig?.drafts ?? []) {
    if (draft.kind !== "ontology_object_type") continue;
    const objectTypeId = typeof draft.payload.id === "string" ? draft.payload.id.trim() : "";
    if (!objectTypeId) continue;
    const time = Date.parse(draft.publishedAt ?? draft.updatedAt ?? "");
    if (!time) continue;
    byId.set(objectTypeId, Math.max(byId.get(objectTypeId) ?? 0, time));
  }
  return byId;
}

function generatedActionTitle(kind: GeneratedActionKind, objectLabel: string, i18n: I18nApi): string {
  if (kind === "create") return i18n.t("objectWizard.generatedAction.createTitle", { object: objectLabel });
  if (kind === "modify") return i18n.t("objectWizard.generatedAction.modifyTitle", { object: objectLabel });
  return i18n.t("objectWizard.generatedAction.deleteTitle", { object: objectLabel });
}

function generatedActionDescription(kind: GeneratedActionKind, fields: string, i18n: I18nApi): string {
  if (kind === "create") return i18n.t("objectWizard.generatedAction.createDescription", { fields });
  if (kind === "modify") return i18n.t("objectWizard.generatedAction.modifyDescription", { fields });
  return i18n.t("objectWizard.generatedAction.deleteDescription");
}

function generatedActionPayload({
  id,
  kind,
  objectType,
  objectTypeName,
  parameters,
  title
}: {
  id: string;
  kind: GeneratedActionKind;
  objectType: ObjectType;
  objectTypeName: string;
  parameters: ObjectActionProperty[];
  title: string;
}): ActionType {
  const actionParameters: ActionParameter[] = parameters.map((property) => ({
    id: property.id,
    label: property.name,
    objectType: objectType.id,
    required: property.required,
    type: generatedActionParameterType(property)
  }));
  return {
    id,
    name: title,
    title,
    description: `${title} from ontology object type ${objectTypeName}.`,
    actionKind: kind,
    approvalRequired: kind !== "create",
    executionMode: "executor_v0",
    effects: [{
      id: `${id}.effect`,
      description: title,
      kind: generatedActionEffectKind(kind),
      target: objectType.id
    }],
    guardrails: [],
    localDraft: objectType.localDraft,
    objectTypes: [objectType.id],
    ontology: {
      affectedObjectTypes: [objectType.id],
      effectObjectTypes: [objectType.id],
      primaryObjectType: objectType.id
    },
    operation: `${kind}_${objectType.id.toLowerCase()}`,
    parameters: actionParameters,
    realWriteEnvironmentFlag: "FOUNDRY_GENERATED_ACTION_WRITE_ENABLED",
    requiredContext: [objectType.id],
    requiredToolboxes: objectType.actionSubmission?.scope ? [objectType.actionSubmission.scope] : [],
    riskLevel: kind === "delete" ? "medium" : "low",
    toolboxes: objectType.actionSubmission?.scope ? [objectType.actionSubmission.scope] : [],
    validationRules: [],
    version: "local-draft",
    writeCapable: true
  };
}

function generatedActionParameterType(property: ObjectActionProperty): ActionParameter["type"] {
  const type = "type" in property && typeof property.type === "string" ? property.type.toLowerCase() : "";
  if (type === "number" || type === "boolean" || type === "array") return type;
  if (type === "vector") return "array";
  if (type === "object") return "object_ref";
  return "string";
}

function generatedActionEffectKind(kind: GeneratedActionKind): "create" | "delete" | "update" {
  return kind === "modify" ? "update" : kind;
}

export function formatActionObjectName(value: string): string {
  return value.trim() || "ObjectType";
}

function formatPropertyList(values: string[], i18n: I18nApi): string {
  const fields = values.slice(0, 3);
  if (!fields.length) return i18n.t("objectWizard.generatedAction.objectProperties");
  try {
    return new Intl.ListFormat(i18n.locale, { style: "short", type: "conjunction" }).format(fields);
  } catch {
    return fields.join(", ");
  }
}
