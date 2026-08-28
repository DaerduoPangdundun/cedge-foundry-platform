import type { I18nApi, MessageKey } from "../../../i18n";
import type { FoundryConfigDraftRecord } from "../../../shared/types";
import type { OntologyWorkingStateConflict } from "#shared/ontology";

export type ReviewTab = "all" | "warnings" | "errors" | "migrations" | "transitions" | "conflicts";

export type ReviewField = {
  labelKey: MessageKey;
  value: string;
  previous?: string;
};

export type ReviewImpactIntent = "danger" | "warning" | "success";

export type ReviewImpactRow = {
  icon: string;
  label: string;
  detail: string;
  intent?: ReviewImpactIntent;
};

export type ReviewChangeStatus = "created" | "edited" | "deleted";

export type ReviewValidationWarningProjection = {
  byDraftId: ReadonlyMap<string, string[]>;
  globalWarnings: string[];
  warningCount: number;
};

export function ontologyWorkingStateConflictMessage(
  conflict: OntologyWorkingStateConflict,
  i18n: I18nApi
): string {
  const resource = conflict.resource.label?.trim() || conflict.resource.id;
  const message = conflict.code === "base_version_unavailable"
    ? i18n.t("reviewChanges.conflict.baseVersionUnavailable")
    : conflict.code === "base_version_stale"
      ? i18n.t("reviewChanges.conflict.baseVersionStale")
      : conflict.code === "resource_created"
        ? i18n.t("reviewChanges.conflict.resourceCreated", { resource })
        : conflict.code === "resource_modified"
          ? i18n.t("reviewChanges.conflict.resourceModified", { resource })
          : i18n.t("reviewChanges.conflict.resourceDeleted", { resource });

  if (!conflict.fieldPaths.length) return message;
  return `${message} ${i18n.t("reviewChanges.conflict.affectedFields", {
    fields: conflict.fieldPaths.join(", ")
  })}`;
}

const ontologyPayloadKeys = [
  "objectTypes",
  "links",
  "dataSources",
  "queryPatterns",
  "sharedProperties",
  "groups",
  "interfaces",
  "valueTypes",
  "ontologyCodeRepositories"
] as const;

export function reviewValidationWarningProjection(
  drafts: FoundryConfigDraftRecord[],
  affectedResourceIdsByDraft: ReadonlyMap<string, readonly string[]> = new Map()
): ReviewValidationWarningProjection {
  const ontologyDrafts = drafts.filter(isOntologyReviewDraft);
  const latestOntologyValidation = ontologyDrafts
    .filter((draft) => draft.validation)
    .sort((left, right) =>
      (right.validation?.checkedAt ?? right.updatedAt).localeCompare(left.validation?.checkedAt ?? left.updatedAt)
    )[0]?.validation;
  const currentOntologyWarnings = uniqueStrings(latestOntologyValidation?.warnings ?? []);
  const resourceIdsByDraft = new Map(ontologyDrafts.map((draft) => [
    draft.draftId,
    uniqueStrings([
      ...(affectedResourceIdsByDraft.get(draft.draftId) ?? []),
      ...ontologyDraftResourceIds(draft)
    ])
  ]));
  const byDraftId = new Map<string, string[]>();
  const matchedOntologyWarnings = new Set<string>();

  for (const draft of drafts) {
    if (!isOntologyReviewDraft(draft)) {
      byDraftId.set(draft.draftId, uniqueStrings(draft.validation?.warnings ?? []));
      continue;
    }
    const resourceIds = resourceIdsByDraft.get(draft.draftId) ?? [];
    const warnings = currentOntologyWarnings.filter((warning) =>
      resourceIds.some((resourceId) => validationIssueMentionsResource(warning, resourceId))
    );
    warnings.forEach((warning) => matchedOntologyWarnings.add(warning));
    byDraftId.set(draft.draftId, warnings);
  }

  const globalWarnings = currentOntologyWarnings.filter((warning) => !matchedOntologyWarnings.has(warning));
  const warningCount = globalWarnings.length + [...byDraftId.values()].reduce((sum, warnings) => sum + warnings.length, 0);
  return { byDraftId, globalWarnings, warningCount };
}

export function reviewChangeStatus(draft: FoundryConfigDraftRecord, baseExists: boolean): ReviewChangeStatus {
  if (isDeleteDraft(draft)) return "deleted";
  return baseExists ? "edited" : "created";
}

function isOntologyReviewDraft(draft: FoundryConfigDraftRecord): boolean {
  return draft.kind === "ontology" || draft.kind === "ontology_object_type";
}

function ontologyDraftResourceIds(draft: FoundryConfigDraftRecord): string[] {
  const payload = draft.payload ?? {};
  return uniqueStrings([
    stringValue(payload.id),
    ...ontologyPayloadKeys.flatMap((key) => recordArray(payload[key]).map((resource) => stringValue(resource.id))),
    ...deletedOntologyDefinitionIds(payload)
  ]);
}

function validationIssueMentionsResource(issue: string, resourceId: string): boolean {
  if (!resourceId) return false;
  let offset = issue.indexOf(resourceId);
  while (offset >= 0) {
    const before = offset > 0 ? issue[offset - 1] : "";
    const afterOffset = offset + resourceId.length;
    const after = afterOffset < issue.length ? issue[afterOffset] : "";
    if (!isResourceIdentifierCharacter(before) && !isResourceIdentifierCharacter(after)) return true;
    offset = issue.indexOf(resourceId, offset + resourceId.length);
  }
  return false;
}

function isResourceIdentifierCharacter(value: string): boolean {
  return /[A-Za-z0-9_.:-]/.test(value);
}

function uniqueStrings(values: Array<string | undefined>): string[] {
  return [...new Set(values.filter((value): value is string => Boolean(value)))];
}

export function generalFields(
  draft: FoundryConfigDraftRecord,
  formatBoolean: (value: boolean) => string = (value) => value ? "Yes" : "No",
  deleteOperationLabel = "Delete",
  basePayload?: Record<string, unknown>
): ReviewField[] {
  const payload = displayPayload(draft);
  const fields: ReviewField[] = [];
  if (isDeleteDraft(draft)) {
    pushField(fields, "reviewChanges.field.operation", deleteOperationLabel);
  }
  pushField(fields, "reviewChanges.field.displayName", stringValue(payload.name) ?? stringValue(payload.label) ?? draft.title);
  pushField(fields, "reviewChanges.field.apiName", stringValue(payload.id), draft.kind === "action_type" ? "new_action" : "NewObjectType");
  if (draft.kind === "action_type") {
    pushField(fields, "reviewChanges.field.description", stringValue(payload.description));
    pushField(fields, "reviewChanges.field.actionKind", stringValue(payload.actionKind));
    pushField(fields, "reviewChanges.field.executionMode", stringValue(payload.executionMode));
    pushField(fields, "reviewChanges.field.boundFunction", actionTypeBoundFunction(payload));
    if (typeof payload.revertButtonAfterSubmission === "boolean") {
      pushField(fields, "reviewChanges.field.revertButtonAfterSubmission", formatBoolean(payload.revertButtonAfterSubmission));
    }
    pushField(fields, "reviewChanges.field.formContentOrder", stringArray(payload.formContentOrder).join(", "));
    pushField(fields, "reviewChanges.field.submissionCriteria", actionTypeSubmissionCriteriaSummary(payload, formatBoolean));
    return fields;
  }
  if (isLinkTypeDraft(draft)) {
    return linkTypeFields(payload, basePayload);
  }
  pushField(fields, "reviewChanges.field.pluralDisplayName", stringValue(payload.pluralName));
  pushField(fields, "reviewChanges.field.primaryKey", stringValue(payload.primaryKey) ?? stringArray(payload.keyProperties)[0]);
  pushField(fields, "reviewChanges.field.titleProperty", stringValue(payload.displayField) ?? stringValue(payload.titleProperty));
  pushField(fields, "reviewChanges.field.backingDatasources", stringArray(payload.dataSources).join(", "));
  pushField(fields, "reviewChanges.field.iconLocator", stringValue(payload.icon));
  pushField(fields, "reviewChanges.field.editsEnabled", formatBoolean(true), formatBoolean(false));
  pushField(fields, "reviewChanges.field.lifecycleStates", stringArray(payload.lifecycleStates).join(", "));
  pushField(fields, "reviewChanges.field.groups", stringArray(payload.groups).join(", "));
  pushField(fields, "reviewChanges.field.interfaces", stringArray(payload.interfaces).join(", "));
  return fields;
}

function linkTypeFields(
  payload: Record<string, unknown>,
  basePayload?: Record<string, unknown>
): ReviewField[] {
  const fields: ReviewField[] = [];
  const currentFromSide = isRecord(payload.fromSide) ? payload.fromSide : {};
  const currentToSide = isRecord(payload.toSide) ? payload.toSide : {};
  const baseFromSide = basePayload && isRecord(basePayload.fromSide) ? basePayload.fromSide : {};
  const baseToSide = basePayload && isRecord(basePayload.toSide) ? basePayload.toSide : {};

  pushChangedField(fields, "reviewChanges.field.displayName", payload.label, basePayload?.label, basePayload);
  pushChangedField(fields, "reviewChanges.field.description", payload.description, basePayload?.description, basePayload);
  pushChangedField(fields, "reviewChanges.field.relationshipFrom", payload.from, basePayload?.from, basePayload);
  pushChangedField(fields, "reviewChanges.field.relationshipTo", payload.to, basePayload?.to, basePayload);
  pushChangedField(fields, "reviewChanges.field.cardinality", payload.cardinality, basePayload?.cardinality, basePayload);
  pushChangedField(fields, "reviewChanges.field.joinMethod", payload.joinMethod, basePayload?.joinMethod, basePayload);
  pushChangedField(fields, "reviewChanges.field.sourceProperty", payload.sourceProperty, basePayload?.sourceProperty, basePayload);
  pushChangedField(fields, "reviewChanges.field.targetProperty", payload.targetProperty, basePayload?.targetProperty, basePayload);
  pushChangedField(fields, "reviewChanges.field.unresolvedTargetPolicy", payload.unresolvedTargetPolicy, basePayload?.unresolvedTargetPolicy, basePayload);
  pushChangedField(fields, "reviewChanges.field.sourceDisplayName", currentFromSide.displayName, baseFromSide.displayName, basePayload);
  pushChangedField(fields, "reviewChanges.field.sourcePluralDisplayName", currentFromSide.pluralDisplayName, baseFromSide.pluralDisplayName, basePayload);
  pushChangedField(fields, "reviewChanges.field.sourceApiName", currentFromSide.apiName, baseFromSide.apiName, basePayload);
  pushChangedField(fields, "reviewChanges.field.sourceVisibility", currentFromSide.visibility, baseFromSide.visibility, basePayload);
  pushChangedField(fields, "reviewChanges.field.targetDisplayName", currentToSide.displayName, baseToSide.displayName, basePayload);
  pushChangedField(fields, "reviewChanges.field.targetPluralDisplayName", currentToSide.pluralDisplayName, baseToSide.pluralDisplayName, basePayload);
  pushChangedField(fields, "reviewChanges.field.targetApiName", currentToSide.apiName, baseToSide.apiName, basePayload);
  pushChangedField(fields, "reviewChanges.field.targetVisibility", currentToSide.visibility, baseToSide.visibility, basePayload);
  pushChangedField(
    fields,
    "reviewChanges.field.backingDatasources",
    stringArray(payload.dataSources).join(", "),
    stringArray(basePayload?.dataSources).join(", "),
    basePayload
  );
  return fields;
}

function pushChangedField(
  fields: ReviewField[],
  labelKey: MessageKey,
  value: unknown,
  previous: unknown,
  basePayload?: Record<string, unknown>
): void {
  const nextValue = stringValue(value);
  if (!nextValue) return;
  const previousValue = stringValue(previous);
  if (basePayload && nextValue === previousValue) return;
  fields.push({
    labelKey,
    value: nextValue,
    ...(previousValue ? { previous: previousValue } : {})
  });
}

function isLinkTypeDraft(draft: FoundryConfigDraftRecord): boolean {
  return draft.kind === "ontology" && recordArray(draft.payload?.links).length > 0;
}

function pushField(fields: ReviewField[], labelKey: MessageKey, value?: string, previous?: string): void {
  if (!value) return;
  fields.push({ labelKey, value, previous });
}

function actionTypeBoundFunction(payload: Record<string, unknown>): string | undefined {
  const executor = isRecord(payload.executor) ? payload.executor : {};
  const binding = isRecord(executor.function) ? executor.function : {};
  return stringValue(binding.title) ?? stringValue(binding.functionId);
}

function actionTypeSubmissionCriteriaSummary(
  payload: Record<string, unknown>,
  formatBoolean: (value: boolean) => string
): string | undefined {
  const criteria = isRecord(payload.submissionCriteria) ? payload.submissionCriteria : {};
  const parts = [
    formatIdentifier(stringValue(criteria.scope)),
    formatIdentifier(stringValue(criteria.submitterMode)),
    formatIdentifier(stringValue(criteria.submittingActions))
  ].filter(Boolean);
  const approvalRequired = typeof criteria.approvalRequired === "boolean"
    ? criteria.approvalRequired
    : typeof payload.approvalRequired === "boolean"
      ? payload.approvalRequired
      : undefined;
  if (approvalRequired !== undefined) {
    parts.push(formatBoolean(approvalRequired));
  }
  return parts.length ? parts.join(" - ") : undefined;
}

function formatIdentifier(value: string | undefined): string | undefined {
  if (!value) return undefined;
  return value
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^./, (letter) => letter.toUpperCase());
}

export function isDeleteDraft(draft: FoundryConfigDraftRecord): boolean {
  const payload = draft.payload ?? {};
  const operation = stringValue(payload.operation) ?? stringValue(payload.action) ?? stringValue(payload.change);
  return operation === "delete"
    || deletedOntologyDefinitionIds(payload).length > 0
    || ontologyPayloadKeys.some((key) => recordArray(payload[key]).some(isDeletePayload));
}

export function displayPayload(draft: FoundryConfigDraftRecord): Record<string, unknown> {
  const payload = draft.payload ?? {};
  if (draft.kind !== "ontology") return payload;
  for (const key of ontologyPayloadKeys) {
    const deletePayload = recordArray(payload[key]).find(isDeletePayload);
    if (deletePayload) return deletePayload;
  }
  for (const key of ontologyPayloadKeys) {
    const item = recordArray(payload[key])[0];
    if (item) return item;
  }
  const deletedDefinitionId = deletedOntologyDefinitionIds(payload)[0];
  return deletedDefinitionId ? { id: deletedDefinitionId, operation: "delete" } : payload;
}

function isDeletePayload(payload: Record<string, unknown>): boolean {
  const operation = stringValue(payload.operation) ?? stringValue(payload.action) ?? stringValue(payload.change);
  return payload.deleted === true || payload.delete === true || payload.remove === true || operation === "delete" || operation === "remove" || operation === "deleted";
}

function deletedOntologyDefinitionIds(payload: Record<string, unknown>): string[] {
  const deletions = isRecord(payload.deletions) ? payload.deletions : {};
  return Array.from(new Set(ontologyPayloadKeys.flatMap((key) => {
    const singular = key.endsWith("ies") ? `${key.slice(0, -3)}y` : key.endsWith("s") ? key.slice(0, -1) : key;
    const idKey = `${singular}Ids`;
    const deletedCollectionKey = `deleted${upperFirst(key)}`;
    const deletedIdCollectionKey = `deleted${upperFirst(idKey)}`;
    const removeCollectionKey = `remove${upperFirst(key)}`;
    return [
      ...stringArray(payload[deletedCollectionKey]),
      ...stringArray(payload[deletedIdCollectionKey]),
      ...stringArray(payload[removeCollectionKey]),
      ...stringArray(deletions[key]),
      ...stringArray(deletions[idKey]),
      ...recordArray(deletions[key]).map((item) => stringValue(item.id) ?? "")
    ];
  }).filter(Boolean)));
}

function upperFirst(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export function deletionImpactRows(draft: FoundryConfigDraftRecord, i18n: Pick<I18nApi, "number" | "t">): ReviewImpactRow[] {
  const payload = draft.payload ?? {};
  const impact = isRecord(payload.deletionImpact) ? payload.deletionImpact : {};
  const rows: ReviewImpactRow[] = [];
  const objectCount = numberValue(impact.objectCount);
  if (objectCount && objectCount > 0) {
    rows.push({
      icon: "database",
      label: i18n.t("reviewChanges.impactedObjects", { count: i18n.number(objectCount) }),
      detail: i18n.t("reviewChanges.impactedObjectsDescription")
    });
  }
  pushImpactArray(rows, "exchange", i18n.t("reviewChanges.impactedLinks", { count: i18n.number(recordArray(impact.links).length) }), recordArray(impact.links), i18n);
  pushImpactArray(rows, "diagram-tree", i18n.t("reviewChanges.impactedQueryPatterns", { count: i18n.number(recordArray(impact.queryPatterns).length) }), recordArray(impact.queryPatterns), i18n);
  pushImpactArray(rows, "endorsed", i18n.t("reviewChanges.impactedActions", { count: i18n.number(recordArray(impact.actions).length) }), recordArray(impact.actions), i18n);
  pushImpactArray(rows, "applications", i18n.t("reviewChanges.impactedApplications", { count: i18n.number(recordArray(impact.applications).length) }), recordArray(impact.applications), i18n);
  pushImpactArray(rows, "projects", i18n.t("reviewChanges.impactedCapabilities", { count: i18n.number(recordArray(impact.businessCapabilities).length) }), recordArray(impact.businessCapabilities), i18n);
  return rows;
}

export function deletionPolicyRows(draft: FoundryConfigDraftRecord, i18n: Pick<I18nApi, "number" | "t">): ReviewImpactRow[] {
  const payload = draft.payload ?? {};
  const impact = isRecord(payload.deletionImpact) ? payload.deletionImpact : {};
  const existingPolicy = isRecord(impact.deletionPolicy) ? impact.deletionPolicy : null;
  const localizedPolicy = deletionPolicyFromImpact(impact, i18n);
  const policy = policyHasItems(localizedPolicy) || !existingPolicy ? localizedPolicy : existingPolicy;
  const blockingDependencies = recordArray(policy.blockingDependencies);
  const transitionTasks = recordArray(policy.transitionTasks);
  const rows: ReviewImpactRow[] = [];
  if (blockingDependencies.length) {
    rows.push({
      icon: "error",
      label: i18n.t("reviewChanges.blockingDependencies", { count: i18n.number(blockingDependencies.length) }),
      detail: impactSummary(blockingDependencies, i18n),
      intent: "danger"
    });
  }
  if (transitionTasks.length) {
    rows.push({
      icon: "warning-sign",
      label: i18n.t("reviewChanges.transitionTasks", { count: i18n.number(transitionTasks.length) }),
      detail: impactSummary(transitionTasks, i18n),
      intent: "warning"
    });
  }
  return rows;
}

function policyHasItems(policy: Record<string, unknown>): boolean {
  return recordArray(policy.blockingDependencies).length > 0 || recordArray(policy.transitionTasks).length > 0;
}

function policyLabel(i18n: Pick<I18nApi, "number" | "t"> | undefined, key: MessageKey, fallback: string, count: number): string {
  return i18n ? i18n.t(key, { count: i18n.number(count) }) : fallback;
}

export function deletionPolicyFromImpact(impact: Record<string, unknown>, i18n?: Pick<I18nApi, "number" | "t">): Record<string, unknown> {
  const blockers = [
    ...recordArray(impact.actions),
    ...recordArray(impact.applications),
    ...recordArray(impact.businessCapabilities)
  ];
  const objectCount = numberValue(impact.objectCount) ?? 0;
  const dataSources = stringArray(impact.dataSources);
  const links = recordArray(impact.links);
  const queryPatterns = recordArray(impact.queryPatterns);
  const transitionTasks = [
    ...(objectCount ? [{ id: "object_records", label: policyLabel(i18n, "reviewChanges.policy.label.objectRecords", "Object records", objectCount) }] : []),
    ...(dataSources.length ? [{ id: "data_sources", label: policyLabel(i18n, "reviewChanges.policy.label.dataSources", "Backing datasources", dataSources.length) }] : []),
    ...(links.length ? [{ id: "links", label: policyLabel(i18n, "reviewChanges.policy.label.links", "Related links", links.length) }] : []),
    ...(queryPatterns.length ? [{ id: "query_patterns", label: policyLabel(i18n, "reviewChanges.policy.label.queryPatterns", "Query patterns", queryPatterns.length) }] : [])
  ];
  return {
    canPublish: blockers.length === 0,
    blockingDependencies: blockers,
    transitionTasks
  };
}

function pushImpactArray(
  rows: ReviewImpactRow[],
  icon: string,
  label: string,
  items: Record<string, unknown>[],
  i18n: Pick<I18nApi, "number" | "t">
): void {
  if (!items.length) return;
  rows.push({
    icon,
    label,
    detail: impactSummary(items, i18n)
  });
}

function impactSummary(items: Record<string, unknown>[], i18n: Pick<I18nApi, "number" | "t">): string {
  const names = items.map((item) => stringValue(item.label) ?? stringValue(item.name) ?? stringValue(item.title) ?? stringValue(item.id) ?? "item");
  const preview = names.slice(0, 3).join(", ");
  const remaining = names.length - 3;
  return remaining > 0
    ? i18n.t("reviewChanges.impactSummaryMore", { preview, count: i18n.number(remaining) })
    : preview;
}

export function recordArray(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object" && !Array.isArray(item))
    : [];
}

export function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.map((item) => typeof item === "string" ? item.trim() : "").filter(Boolean)
    : [];
}

export function stringValue(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (isRecord(value)) {
    const translations = isRecord(value.translations) ? value.translations : undefined;
    return stringValue(value.default)
      ?? stringValue(translations?.["en-US"])
      ?? stringValue(translations?.["zh-CN"])
      ?? stringValue(value["en-US"])
      ?? stringValue(value["zh-CN"])
      ?? Object.values(translations ?? {}).map(stringValue).find(Boolean)
      ?? Object.values(value).map(stringValue).find(Boolean);
  }
  return undefined;
}

function numberValue(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
