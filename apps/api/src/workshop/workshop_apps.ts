import type {
  WorkshopDraftPayload,
  WorkshopVariable,
  WorkshopWidgetInstance,
  WorkshopPublishedAppCounts,
  WorkshopPublishedAppDetail,
  WorkshopPublishedAppReference,
  WorkshopPublishedAppResponse,
  WorkshopPublishedAppsResponse,
  WorkshopPublishedAppStatus,
  WorkshopPublishedAppSummary,
  WorkshopPublishedAppVersion,
  WorkshopSharePolicy,
} from "#shared/workshop";
import type {
  PlatformApplicationAuditEvent,
  PlatformApplicationAuditSummary,
  PlatformApplicationOperationalRole,
  PlatformApplicationVersionRef,
} from "#shared/applications";
import { normalizeWorkshopDraftPayload } from "#shared";
import type { WorkshopPublishedAppRecord } from "./workshop.js";

function nowIso(): string {
  return new Date().toISOString();
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function unique(values: Array<string | undefined>): string[] {
  return [
    ...new Set(values.filter((value): value is string => Boolean(value))),
  ];
}

function widgetKindCounts(
  widgets: WorkshopWidgetInstance[],
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const widget of widgets) {
    const kind = widget.kind || "unknown";
    counts[kind] = (counts[kind] ?? 0) + 1;
  }
  return counts;
}

function statusFor(
  record: WorkshopPublishedAppRecord,
): WorkshopPublishedAppStatus {
  if (!record.validation) return "published";
  if (!record.validation.ok) return "invalid";
  return record.validation.summary.warnings > 0
    ? "validation_warning"
    : "published";
}

function countsFor(
  variables: WorkshopVariable[],
  widgets: WorkshopWidgetInstance[],
  objectTypeIds: string[],
  actionTypeIds: string[],
  savedObjectSetIds: string[],
  record: WorkshopPublishedAppRecord,
): WorkshopPublishedAppCounts {
  if (record.validation) {
    return {
      variables: record.validation.summary.variables,
      savedObjectSets: record.validation.summary.savedObjectSets,
      widgets: record.validation.summary.widgets,
      objectTypes: record.validation.summary.objectTypes,
      actions: record.validation.summary.actions,
      toolboxes: record.validation.summary.toolboxes,
      tools: record.validation.summary.tools,
    };
  }
  return {
    variables: variables.length,
    savedObjectSets: savedObjectSetIds.length,
    widgets: widgets.length,
    objectTypes: objectTypeIds.length,
    actions: actionTypeIds.length,
    toolboxes: 0,
    tools: 0,
  };
}

function uniqueReferences(
  references: WorkshopPublishedAppReference[],
): WorkshopPublishedAppReference[] {
  const seen = new Set<string>();
  return references.filter((reference) => {
    const bindingKey = reference.variableId
      ? `variable:${reference.variableId}`
      : reference.widgetId
        ? `widget:${reference.widgetId}`
        : `role:${reference.operationalRole ?? ""}`;
    const key = `${reference.kind}:${reference.id}:${bindingKey}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function variableOperationalRole(
  variable: WorkshopVariable,
): PlatformApplicationOperationalRole {
  if (variable.settings?.operationalRole) return variable.settings.operationalRole;
  if (variable.definition.kind === "widget_output") return "evidence";
  return "context";
}

function sharePolicyFor(
  record: WorkshopPublishedAppRecord,
): WorkshopSharePolicy {
  return (
    record.sharePolicy ?? {
      mode: "project_members",
      inheritedProjectAccess: true,
      members: [],
      updatedAt: record.publishedAt,
      updatedBy: record.publishedBy,
    }
  );
}

function auditTrailFor(
  record: WorkshopPublishedAppRecord,
): PlatformApplicationAuditEvent[] {
  return record.auditTrail?.length
    ? record.auditTrail
    : [
        {
          eventId: `${record.draftId}:${record.version}:published`,
          eventType: "published",
          at: record.publishedAt,
          actor: record.publishedBy,
          version: record.version,
          draftVersion: record.draftVersion,
          message: "Workshop app was published.",
        },
      ];
}

function auditSummaryFor(
  record: WorkshopPublishedAppRecord,
): PlatformApplicationAuditSummary {
  const auditTrail = auditTrailFor(record);
  const last = auditTrail[auditTrail.length - 1];
  return {
    events: auditTrail.length,
    ...(last
      ? {
          lastEventType: last.eventType,
          lastEventAt: last.at,
          lastActor: last.actor,
        }
      : {}),
  };
}

function versionHistoryFor(
  record: WorkshopPublishedAppRecord,
): PlatformApplicationVersionRef[] {
  const history = record.versionHistory?.length
    ? record.versionHistory
    : [
        {
          version: record.version,
          draftVersion: record.draftVersion,
          title: record.title,
          purpose: record.purpose,
          payload: record.payload,
          publishedAt: record.publishedAt,
          publishedBy: record.publishedBy,
          notes: record.notes,
          ...(record.validation ? { validation: record.validation } : {}),
        },
      ];
  return history
    .map((entry) => ({
      version: entry.version,
      publishedAt: entry.publishedAt,
      publishedBy: entry.publishedBy,
      producerVersion: entry.version,
      ...(entry.restoredFromVersion
        ? { restoredFromVersion: entry.restoredFromVersion }
        : {}),
    }))
    .sort((left, right) => right.version - left.version);
}

function versionHistorySnapshot(
  record: WorkshopPublishedAppRecord,
): WorkshopPublishedAppVersion {
  return {
    version: record.version,
    draftVersion: record.draftVersion,
    title: record.title,
    purpose: record.purpose,
    payload: record.payload,
    publishedAt: record.publishedAt,
    publishedBy: record.publishedBy,
    notes: record.notes,
    ...(record.validation ? { validation: record.validation } : {}),
  };
}

function appAssetReferences(
  objectVariables: WorkshopVariable[],
  placedWidgets: WorkshopWidgetInstance[],
): WorkshopPublishedAppReference[] {
  return uniqueReferences([
    ...objectVariables.flatMap((variable) => {
      const variableId = variable.id;
      const label = variable.name;
      const objectTypeIds = variable.type.kind === "object_set" || variable.type.kind === "object_set_filter"
        ? variable.type.objectTypeIds
        : [];
      const savedObjectSetId = variable.definition.kind === "ontology_object_set"
        ? variable.definition.savedObjectSetId
        : undefined;
      const operationalRole = variableOperationalRole(variable);
      const references: WorkshopPublishedAppReference[] = [];
      for (const objectTypeId of objectTypeIds) {
        references.push({
          kind: "ontology_object_type",
          id: objectTypeId,
          ...(label ? { label } : {}),
          ...(variableId ? { variableId } : {}),
          operationalRole,
        });
      }
      if (savedObjectSetId) {
        references.push({
          kind: "saved_object_set",
          id: savedObjectSetId,
          ...(label ? { label } : {}),
          ...(variableId ? { variableId } : {}),
          operationalRole,
        });
      }
      return references;
    }),
    ...placedWidgets.flatMap((widget) => {
      const actionTypeId = stringValue(widget.configuration.actionTypeId);
      if (!actionTypeId) return [];
      const widgetId = widget.id;
      return [
        {
          kind: "action_type" as const,
          id: actionTypeId,
          ...(widgetId ? { widgetId } : {}),
          operationalRole: "decision" as const,
        },
      ];
    }),
  ]);
}

export function workshopPublishedAppSummary(
  record: WorkshopPublishedAppRecord,
): WorkshopPublishedAppSummary {
  const payload = normalizeWorkshopDraftPayload(record.payload, {
    fallbackTitle: record.title,
    fallbackProjectId: record.projectId,
    fallbackPurpose: record.purpose,
  });
  const objectVariables = payload.variables.filter((variable) =>
    variable.type.kind === "object_set" || variable.type.kind === "object_set_filter"
  );
  const placedWidgets = payload.widgets;
  const objectTypeIds = unique(
    objectVariables.flatMap((variable) =>
      variable.type.kind === "object_set" || variable.type.kind === "object_set_filter"
        ? variable.type.objectTypeIds
        : []
    ),
  );
  const savedObjectSetIds = unique(
    objectVariables.map((variable) =>
      variable.definition.kind === "ontology_object_set"
        ? stringValue(variable.definition.savedObjectSetId)
        : undefined
    ),
  );
  const actionTypeIds = unique(
    [
      ...placedWidgets.map((widget) => stringValue(widget.configuration.actionTypeId)),
      ...payload.events.flatMap((event) => event.effects.map((effect) =>
        effect.kind === "execute_action" ? effect.actionTypeId : undefined
      )),
    ],
  );
  const counts = countsFor(
    objectVariables,
    placedWidgets,
    objectTypeIds,
    actionTypeIds,
    savedObjectSetIds,
    record,
  );
  const assetReferences = appAssetReferences(objectVariables, placedWidgets);
  const scopeQuery = new URLSearchParams({
    projectId: record.projectId,
    ...(record.resourceId ? { resourceId: record.resourceId } : {}),
    resourceType: record.resourceType ?? "runtime-workshop",
  }).toString();
  return {
    appId: record.appId,
    draftId: record.draftId,
    projectId: record.projectId,
    ...(record.resourceId
      ? {
          resourceId: record.resourceId,
          ...(record.resourceType ? { resourceType: record.resourceType } : {}),
          ...(record.projectBinding
            ? { projectBinding: record.projectBinding }
            : {}),
        }
      : {}),
    title: record.title,
    purpose: record.purpose,
    status: statusFor(record),
    publishedAt: record.publishedAt,
    publishedBy: record.publishedBy,
    draftVersion: record.draftVersion,
    version: record.version,
    notes: record.notes,
    objectTypeIds,
    actionTypeIds,
    savedObjectSetIds,
    references: {
      ontologyObjectTypes: objectTypeIds,
      savedObjectSets: savedObjectSetIds,
      actionTypes: actionTypeIds,
    },
    assetReferences,
    widgetKinds: widgetKindCounts(placedWidgets),
    counts,
    sharePolicy: sharePolicyFor(record),
    audit: auditSummaryFor(record),
    versionHistory: versionHistoryFor(record),
    ...(record.validation
      ? {
          validation: {
            ok: record.validation.ok,
            generatedAt: record.validation.generatedAt,
            errors: record.validation.summary.errors,
            warnings: record.validation.summary.warnings,
          },
        }
      : {}),
    links: {
      detail: `/api/workshop/apps/${encodeURIComponent(record.draftId)}?${scopeQuery}`,
      publishedRecord: `/api/workshop/drafts/${encodeURIComponent(record.draftId)}/published?${scopeQuery}`,
    },
  };
}

function workshopPublishedAppDetail(
  record: WorkshopPublishedAppRecord,
): WorkshopPublishedAppDetail {
  const payload: WorkshopDraftPayload = normalizeWorkshopDraftPayload(
    record.payload,
    {
      fallbackTitle: record.title,
      fallbackProjectId: record.projectId,
      fallbackPurpose: record.purpose,
    },
  );
  return {
    ...workshopPublishedAppSummary(record),
    payload,
    auditTrail: auditTrailFor(record),
    publishedVersions: record.versionHistory?.length
      ? record.versionHistory
      : [versionHistorySnapshot(record)],
    ...(record.validation ? { publishValidation: record.validation } : {}),
  };
}

export function buildWorkshopPublishedAppsResponse(
  records: WorkshopPublishedAppRecord[],
): WorkshopPublishedAppsResponse {
  const apps = records.map(workshopPublishedAppSummary);
  const diagnostics = records
    .filter((record) => !record.validation)
    .map(
      (record) =>
        `Published Workshop app '${record.draftId}' has no publish validation snapshot.`,
    );
  return {
    ok: true,
    kind: "workshop_published_apps",
    generatedAt: nowIso(),
    apps,
    summary: {
      apps: apps.length,
      published: apps.filter((app) => app.status === "published").length,
      validationWarnings: apps.filter(
        (app) => app.status === "validation_warning",
      ).length,
      invalid: apps.filter((app) => app.status === "invalid").length,
      variables: apps.reduce(
        (total, app) => total + app.counts.variables,
        0,
      ),
      savedObjectSets: apps.reduce(
        (total, app) => total + app.counts.savedObjectSets,
        0,
      ),
      widgets: apps.reduce((total, app) => total + app.counts.widgets, 0),
      objectTypes: unique(apps.flatMap((app) => app.objectTypeIds)).length,
      actions: unique(apps.flatMap((app) => app.actionTypeIds)).length,
      toolboxes: apps.reduce((total, app) => total + app.counts.toolboxes, 0),
      tools: apps.reduce((total, app) => total + app.counts.tools, 0),
    },
    provenance: {
      source: "workshop.published",
      diagnostics,
    },
  };
}

export function buildWorkshopPublishedAppResponse(
  record: WorkshopPublishedAppRecord | null,
): WorkshopPublishedAppResponse {
  return {
    ok: true,
    kind: "workshop_published_app",
    generatedAt: nowIso(),
    app: record ? workshopPublishedAppDetail(record) : null,
  };
}
