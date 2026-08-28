import {
  normalizeWorkshopDraftPayload,
  type WorkshopDraftPayload,
  type WorkshopLayoutNode,
} from "#shared/workshop";

export const WORKSHOP_DRAFT_IMPORT_MAX_BYTES = 2 * 1024 * 1024;

export type WorkshopDraftImportPreview = {
  payload: WorkshopDraftPayload;
  summary: {
    pages: number;
    sections: number;
    variables: number;
    dataSources: number;
    widgets: number;
  };
  warnings: string[];
};

export function parseWorkshopDraftImport(
  text: string,
  options: { projectId: string; availableObjectTypeIds?: string[] },
): WorkshopDraftImportPreview {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("Workshop draft is not valid JSON.");
  }

  const source = isRecord(parsed) ? parsed : {};
  const embeddedProjectId = stringValue(source.projectId);
  if (embeddedProjectId && embeddedProjectId !== options.projectId) {
    throw new Error(`Workshop draft belongs to project ${embeddedProjectId}, not ${options.projectId}.`);
  }

  // The import boundary accepts only the same canonical module persisted by
  // Workshop. It intentionally does not rebuild the retired flat projection.
  const payload = normalizeWorkshopDraftPayload(parsed, {
    strict: true,
    fallbackProjectId: options.projectId,
  });

  const availableObjectTypeIds = new Set(options.availableObjectTypeIds ?? []);
  if (availableObjectTypeIds.size) {
    const missingObjectTypes = canonicalObjectTypeIds(payload)
      .filter((objectTypeId) => !availableObjectTypeIds.has(objectTypeId));
    if (missingObjectTypes.length) {
      throw new Error(`Workshop draft references unavailable object types: ${[...new Set(missingObjectTypes)].join(", ")}.`);
    }
  }

  const warnings: string[] = [];
  for (const page of payload.layout.pages) {
    if (sectionCount(page.root) === 0) warnings.push(`Page ${page.title} has no sections.`);
  }
  const unboundActionWidgets = payload.widgets.filter((widget) =>
    (widget.kind === "actionForm" || widget.kind === "buttonGroup")
      && !stringValue(widget.configuration.actionTypeId),
  );
  if (unboundActionWidgets.length) {
    warnings.push(`${unboundActionWidgets.length} action widget(s) must be bound before publish.`);
  }

  return {
    payload,
    summary: {
      pages: payload.layout.pages.length,
      sections: payload.layout.pages.reduce((count, page) => count + sectionCount(page.root), 0),
      variables: payload.variables.length,
      dataSources: 0,
      widgets: payload.widgets.length,
    },
    warnings,
  };
}

function canonicalObjectTypeIds(payload: WorkshopDraftPayload): string[] {
  return payload.variables.flatMap((variable) => {
    if (variable.type.kind === "object_set" || variable.type.kind === "object_set_filter") {
      return variable.type.objectTypeIds;
    }
    if (variable.type.kind === "time_series_set") return [variable.type.objectTypeId];
    return [];
  }).filter(Boolean);
}

function sectionCount(node: WorkshopLayoutNode): number {
  if (node.kind === "section") return 1 + sectionCount(node.content);
  if (node.kind === "container") return node.children.reduce((count, child) => count + sectionCount(child), 0);
  if (node.kind === "tabs") return node.tabs.reduce((count, tab) => count + sectionCount(tab.content), 0);
  if (node.kind === "loop") return sectionCount(node.content) + (node.emptyContent ? sectionCount(node.emptyContent) : 0);
  return 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
