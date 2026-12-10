import type { I18nApi, MessageKey } from "../../../i18n";
import type { FoundryConfigDraftRecord } from "../../../shared/types";
import type { OntologyWorkingStateConflict, OntologyWorkingStateResourceKind, OntologyWorkingStateResourceRef, OntologyWorkingStateResourceSnapshot } from "#shared/ontology";
import {
  isLegacyOntologyConfigurationNotice,
  legacyValidationMessageMentionsResource,
  ontologyValidationResourceKey
} from "../ontology-validation-warnings";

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
  const label = conflict.resource.label?.trim() || conflict.resource.id;
  const resource = [label, conflict.resource.resourceId].filter(Boolean).join(" · ");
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

const ontologyResourceKinds = {
  objectTypes: "object_type",
  links: "link_type",
  dataSources: "data_source",
  queryPatterns: "query_pattern",
  sharedProperties: "shared_property",
  groups: "group",
  interfaces: "interface",
  valueTypes: "value_type",
  ontologyCodeRepositories: "ontology_code_repository",
  sourceMappings: "source_mapping",
  actionTypes: "action_type"
} as const satisfies Record<string, OntologyWorkingStateResourceKind>;
const ontologyPayloadKeys = Object.keys(ontologyResourceKinds) as Array<keyof typeof ontologyResourceKinds>;

export function reviewValidationWarningProjection(
  drafts: FoundryConfigDraftRecord[],
  affectedResourcesByDraft: ReadonlyMap<string, readonly OntologyWorkingStateResourceRef[]> = new Map(),
  validationDrafts: readonly FoundryConfigDraftRecord[] = drafts
): ReviewValidationWarningProjection {
  const byDraftId = new Map<string, string[]>();
  const ontologyDraftsByScope = new Map<string, FoundryConfigDraftRecord[]>();
  const validationByScope = new Map<string, {
    checkedAt: string;
    validation: NonNullable<FoundryConfigDraftRecord["validation"]>;
  }>();
  for (const draft of validationDrafts) {
    if (!draft.validation || !isOntologyReviewDraft(draft)) continue;
    const scope = reviewValidationScope(draft);
    const checkedAt = draft.validation.checkedAt ?? draft.updatedAt;
    const latest = validationByScope.get(scope);
    if (!latest || checkedAt > latest.checkedAt) validationByScope.set(scope, { checkedAt, validation: draft.validation });
  }

  for (const draft of drafts) {
    if (!isOntologyReviewDraft(draft)) {
      byDraftId.set(draft.draftId, uniqueStrings(draft.validation?.warnings ?? []));
      continue;
    }
    const scope = reviewValidationScope(draft);
    const scopeDrafts = ontologyDraftsByScope.get(scope) ?? [];
    scopeDrafts.push(draft);
    ontologyDraftsByScope.set(scope, scopeDrafts);
  }

  const globalWarnings = uniqueStrings([...ontologyDraftsByScope].flatMap(([scope, scopeDrafts]) => {
    const latestValidation = validationByScope.get(scope)?.validation;
    const latestPromotion = latestValidation?.promotion;
    const scopedWarnings = latestPromotion
      ? latestPromotion.issues.filter((issue) => issue.severity === "warning")
      : (latestValidation?.warnings ?? []).map((message) => ({ message, resource: undefined, field: undefined }));
    const draftResources = scopeDrafts.map((draft) => {
      const affected = affectedResourcesByDraft.get(draft.draftId);
      const entries = reviewResourceEntries(draft);
      const keys = new Set(affected?.map(ontologyValidationResourceKey)
        ?? entries.map((entry) => reviewResourceIdentity(draft, entry)));
      const resourceIds = uniqueStrings([
        ...(affected ?? []).map((resource) => resource.id),
        ...entries.map((entry) => stringValue(entry.payload.id))
      ]);
      const promotion = draft.validation?.promotion;
      const promotionMessages = promotion && new Set(promotion.issues.map((issue) => issue.message));
      const draftWarnings = promotionMessages
        ? (draft.validation?.warnings ?? []).filter((message) =>
            !promotionMessages.has(message) && !isLegacyOntologyConfigurationNotice(message))
        : [];
      const warnings = uniqueStrings(draftWarnings);
      byDraftId.set(draft.draftId, warnings);
      return { keys, resourceIds, warnings };
    });

    const unmatched: string[] = [];
    for (const { message, resource, field } of scopedWarnings) {
      if (isLegacyOntologyConfigurationNotice(message)) continue;
      const key = resource ? ontologyValidationResourceKey(resource) : undefined;
      const matches = draftResources.filter((draft) => key
        ? draft.keys.has(key)
        : field !== "draft" && field !== "governance"
          && draft.resourceIds.some((id) => legacyValidationMessageMentionsResource(message, id)));
      const destination = matches.length === 1 ? matches[0]!.warnings : unmatched;
      if (!destination.includes(message)) destination.push(message);
    }
    return unmatched;
  }));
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

function reviewValidationScope(draft: FoundryConfigDraftRecord): string {
  return JSON.stringify([draft.projectBinding?.projectId ?? draft.projectId, draft.branchId || "main"]);
}

function uniqueStrings(values: Array<string | undefined>): string[] {
  return [...new Set(values.filter((value): value is string => Boolean(value)))];
}

export function generalFields(
  draft: FoundryConfigDraftRecord,
  formatBoolean: (value: boolean) => string = (value) => value ? "Yes" : "No",
  deleteOperationLabel = "Delete",
  basePayload?: Record<string, unknown>,
  unsetLabel = "Not configured",
  resource?: ReviewResourceEntry
): ReviewField[] {
  const { payload, kind } = resource ?? displayResource(draft);
  const deleted = resource ? isDeletePayload(payload) : isDeleteDraft(draft);
  if (kind === "object_type" && basePayload && !deleted) {
    return editedObjectTypeFields(payload, basePayload, unsetLabel, formatBoolean);
  }
  const fields: ReviewField[] = [];
  if (deleted) {
    pushField(fields, "reviewChanges.field.operation", deleteOperationLabel);
  }
  pushField(fields, "reviewChanges.field.displayName", stringValue(payload.name) ?? stringValue(payload.label)
    ?? (resource ? stringValue(basePayload?.label) ?? stringValue(payload.id) : undefined) ?? draft.title);
  pushField(fields, "reviewChanges.field.apiName", stringValue(payload.id));
  if (kind === "action_type") {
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
  if (kind === "link_type" && !deleted) {
    return linkTypeFields(payload, basePayload);
  }
  pushField(fields, "reviewChanges.field.pluralDisplayName", stringValue(payload.pluralName));
  pushField(fields, "reviewChanges.field.primaryKey", stringValue(payload.primaryKey) ?? stringArray(payload.keyProperties)[0]);
  pushField(fields, "reviewChanges.field.titleProperty", stringValue(payload.displayField) ?? stringValue(payload.titleProperty));
  pushField(fields, "reviewChanges.field.backingDatasources", stringArray(payload.dataSources).join(", "));
  pushField(fields, "reviewChanges.field.iconLocator", stringValue(payload.icon));
  pushField(fields, "objectWizard.iconColor", stringValue(payload.iconColor));
  if (kind === "object_type") pushField(fields, "reviewChanges.field.editsEnabled", formatBoolean(true), formatBoolean(false));
  pushField(fields, "reviewChanges.field.lifecycleStates", stringArray(payload.lifecycleStates).join(", "));
  pushField(fields, "reviewChanges.field.groups", stringArray(payload.groups).join(", "));
  pushField(fields, "reviewChanges.field.interfaces", stringArray(payload.interfaces).join(", "));
  if (kind === "object_type" && !deleted) {
    for (const [labelKey, value] of objectTypeConfigurationValues(payload, formatBoolean)) {
      pushField(fields, labelKey, value);
    }
  }
  return fields;
}

function objectTypeConfigurationValues(
  payload: Record<string, unknown>,
  formatBoolean: (value: boolean) => string
): Array<[MessageKey, string | undefined]> {
  const searchAround = isRecord(payload.searchAround) ? payload.searchAround : {};
  const spatial = isRecord(payload.spatial) ? payload.spatial : {};
  const deprecation = isRecord(payload.deprecation) ? payload.deprecation : {};
  const h3Bindings = recordArray(spatial.h3Bindings).flatMap((binding) => {
    const id = stringValue(binding.bindingId);
    const property = stringValue(binding.propertyId);
    return id && property ? [`${id} → ${property}`] : [];
  });
  return [
    ["detail.developmentStatus", stringValue(payload.developmentStatus)],
    ["detail.visibility", stringValue(payload.displayVisibility)],
    ["detail.defaultSelectionPanel", stringValue(payload.defaultSelectionPanel)],
    ["detail.deprecationReason", stringValue(deprecation.reason)],
    ["detail.deprecationDeadline", stringValue(deprecation.deadline)],
    ["detail.deprecationReplacement", stringValue(deprecation.replacementObjectTypeId)],
    ["detail.mappedTools", uniqueStrings([...stringArray(payload.tools), ...stringArray(payload.mappedTools)]).sort().join(", ") || undefined],
    ["detail.linkMergeAlways", searchAround.linkMergeAlways === true ? formatBoolean(true) : undefined],
    ["detail.incomingLinksToMerge", stringArray(searchAround.incomingLinkTypeIdsToMerge).sort().join(", ") || undefined],
    ["detail.outgoingLinksToMerge", stringArray(searchAround.outgoingLinkTypeIdsToMerge).sort().join(", ") || undefined],
    ["detail.h3Capability", h3Bindings.sort().join(", ") || undefined],
    ["detail.radiusProperty", stringValue(spatial.radiusPropertyId)]
  ];
}

function editableObjectTypeFieldValues(
  payload: Record<string, unknown>,
  formatBoolean: (value: boolean) => string
): Record<string, string | undefined> {
  return {
    "reviewChanges.field.displayName": stringValue(payload.label) ?? stringValue(payload.name),
    "reviewChanges.field.apiName": stringValue(payload.apiName) ?? stringValue(payload.id),
    "reviewChanges.field.description": stringValue(payload.description),
    "reviewChanges.field.pluralDisplayName": stringValue(payload.pluralName) ?? stringValue(payload.label),
    "reviewChanges.field.primaryKey": stringValue(payload.primaryKey) ?? stringArray(payload.keyProperties)[0],
    "reviewChanges.field.titleProperty": stringValue(payload.displayField) ?? stringValue(payload.titleProperty),
    "reviewChanges.field.backingDatasources": stringArray(payload.dataSources).sort().join(", "),
    "reviewChanges.field.iconLocator": stringValue(payload.icon) ?? "cube",
    "objectWizard.iconColor": stringValue(payload.iconColor)?.toLowerCase() ?? "#2d72d2",
    "reviewChanges.field.lifecycleStates": stringArray(payload.lifecycleStates).join(", "),
    "reviewChanges.field.groups": stringArray(payload.groups).sort().join(", "),
    "reviewChanges.field.interfaces": stringArray(payload.interfaces).sort().join(", "),
    ...Object.fromEntries(objectTypeConfigurationValues(payload, formatBoolean)),
    "detail.defaultSelectionPanel": stringValue(payload.defaultSelectionPanel) ?? "properties",
    "detail.linkMergeAlways": formatBoolean(isRecord(payload.searchAround) && payload.searchAround.linkMergeAlways === true)
  } satisfies Partial<Record<MessageKey, string | undefined>>;
}

function editedObjectTypeFields(
  payload: Record<string, unknown>,
  basePayload: Record<string, unknown>,
  unsetLabel: string,
  formatBoolean: (value: boolean) => string
): ReviewField[] {
  const before = editableObjectTypeFieldValues(basePayload, formatBoolean);
  return Object.entries(editableObjectTypeFieldValues(payload, formatBoolean)).flatMap(([labelKey, value]) => {
    const previous = before[labelKey];
    return value === previous ? [] : [{ labelKey: labelKey as MessageKey, value: value || unsetLabel, previous: previous || unsetLabel }];
  });
}

export function reviewObjectPropertyChanges(
  payload: Record<string, unknown>,
  basePayload?: Record<string, unknown>
): Array<{ property: Record<string, unknown>; deleted?: true }> {
  const properties = recordArray(payload.properties);
  if (!basePayload) return properties.map((property) => ({ property }));
  const baseline = recordArray(basePayload.properties);
  const previousById = new Map(baseline.map((property) => [stringValue(property.id), property]));
  const currentIds = new Set(properties.map((property) => stringValue(property.id)));
  const edited = properties.filter((property) => {
    const previous = previousById.get(stringValue(property.id));
    return JSON.stringify(orderedReviewValue(property)) !== JSON.stringify(orderedReviewValue(previous));
  });
  return [
    ...edited.map((property) => ({ property })),
    ...baseline.filter((property) => !currentIds.has(stringValue(property.id)))
      .map((property) => ({ property, deleted: true as const }))
  ];
}

function orderedReviewValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(orderedReviewValue);
  if (!isRecord(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, orderedReviewValue(value[key])]));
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
    || ontologyPayloadKeys.some((key) => {
      const singular = payload[ontologyCollectionSingular(key)];
      return (isRecord(singular) && isDeletePayload(singular)) || recordArray(payload[key]).some(isDeletePayload);
    });
}

export function displayPayload(draft: FoundryConfigDraftRecord): Record<string, unknown> {
  return displayResource(draft).payload;
}

export type ReviewResourceEntry = {
  payload: Record<string, unknown>;
  kind?: OntologyWorkingStateResourceKind;
};

export function reviewResourceEntries(draft: FoundryConfigDraftRecord): ReviewResourceEntry[] {
  const payload = draft.payload ?? {};
  if (draft.kind === "ontology_object_type") return [{ payload, kind: "object_type" }];
  if (draft.kind === "action_type") return [{ payload, kind: "action_type" }];
  if (draft.kind !== "ontology") return [{ payload }];
  const entries = new Map<string, ReviewResourceEntry>();
  for (const key of ontologyPayloadKeys) {
    const kind = ontologyResourceKinds[key];
    const singular = payload[ontologyCollectionSingular(key)];
    const candidates = [...recordArray(payload[key]), ...(isRecord(singular) ? [singular] : [])];
    const exactDeletes = new Set(candidates.filter((item) => isExactReviewDeletion(kind, item))
      .map((item) => stringValue(item.id)));
    for (const item of candidates) {
      if (!stringValue(item.id)) continue;
      const entry = { payload: item, kind };
      entries.set(reviewResourceIdentity(draft, entry), entry);
    }
    for (const id of deletedOntologyDefinitionIdsForKey(payload, key)) {
      if (exactDeletes.has(id)) continue;
      const entry = { payload: { id, operation: "delete" }, kind };
      const identity = reviewResourceIdentity(draft, entry);
      if (!entries.has(identity)) entries.set(identity, entry);
    }
  }
  if (!entries.size) return [{ payload, kind: "ontology" }];
  const all = [...entries.values()];
  return [...all.filter((entry) => isDeletePayload(entry.payload)), ...all.filter((entry) => !isDeletePayload(entry.payload))];
}

function displayResource(draft: FoundryConfigDraftRecord): ReviewResourceEntry {
  return reviewResourceEntries(draft)[0]!;
}

export function reviewBaseSnapshot(
  draft: FoundryConfigDraftRecord,
  snapshots: readonly OntologyWorkingStateResourceSnapshot[] | undefined,
  entry = displayResource(draft)
): OntologyWorkingStateResourceSnapshot | undefined {
  if (!snapshots?.length) return undefined;
  const identity = reviewResourceIdentity(draft, entry);
  return snapshots.find(({ resource }) => ontologyValidationResourceKey(resource) === identity);
}

export function reviewResourceIdentity(draft: FoundryConfigDraftRecord, entry: ReviewResourceEntry): string {
  const { kind, payload } = entry;
  const id = kind === "ontology" ? "ontology" : stringValue(payload.id);
  return ontologyValidationResourceKey({ kind, id, ...reviewResourceScope(draft, entry) });
}

export function reviewResourceScope(draft: FoundryConfigDraftRecord, { payload, kind }: ReviewResourceEntry) {
  const binding = isRecord(payload.projectBinding) ? payload.projectBinding : {};
  const fallback = isExactReviewDeletion(kind, payload) ? {} : draft.payload;
  const fallbackBinding = isRecord(fallback.projectBinding) ? fallback.projectBinding : {};
  return {
    projectId: stringValue(payload.projectId) ?? stringValue(binding.projectId)
      ?? stringValue(fallback.projectId) ?? stringValue(fallbackBinding.projectId),
    resourceId: stringValue(payload.resourceId) ?? stringValue(binding.resourceId)
      ?? stringValue(fallback.resourceId) ?? stringValue(fallbackBinding.resourceId),
    resourceType: stringValue(payload.resourceType) ?? stringValue(binding.resourceType)
      ?? stringValue(fallback.resourceType) ?? stringValue(fallbackBinding.resourceType)
  };
}

function isExactReviewDeletion(kind: ReviewResourceEntry["kind"], payload: Record<string, unknown>): boolean {
  return (kind === "object_type" || kind === "link_type") && payload.exactScope === true && isDeletePayload(payload);
}

export function isDeletePayload(payload: Record<string, unknown>): boolean {
  const operation = stringValue(payload.operation) ?? stringValue(payload.action) ?? stringValue(payload.change);
  return payload.deleted === true || payload.delete === true || payload.remove === true || operation === "delete" || operation === "remove" || operation === "deleted";
}

function deletedOntologyDefinitionIds(payload: Record<string, unknown>): string[] {
  return [...new Set(ontologyPayloadKeys.flatMap((key) => deletedOntologyDefinitionIdsForKey(payload, key)))];
}

function ontologyCollectionSingular(key: string): string {
  return key.endsWith("ies") ? `${key.slice(0, -3)}y` : key.endsWith("s") ? key.slice(0, -1) : key;
}

function deletedOntologyDefinitionIdsForKey(payload: Record<string, unknown>, key: string): string[] {
  const deletions = isRecord(payload.deletions) ? payload.deletions : {};
  const singular = ontologyCollectionSingular(key);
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
    ...[...recordArray(deletions[key]), ...recordArray(deletions[singular])].map((item) => stringValue(item.id) ?? "")
  ].filter(Boolean);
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
