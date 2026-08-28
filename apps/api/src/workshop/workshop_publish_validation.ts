import type { ActionTypeDefinition } from "#shared/actions";
import type { LogicFunctionDefinition } from "#shared/logic";
import type { OntologyObjectTypeDefinition } from "#shared/ontology";
import {
  MAP_LAYER_RESOURCE_TYPE,
  MAP_TEMPLATE_RESOURCE_TYPE,
  type PlatformProjectResourceRecord,
} from "#shared/projects";
import {
  normalizeWorkshopDraftPayload,
  normalizeWorkshopMapChoroplethValue,
  workshopMapDisplayObjectLoadingReasons,
  validateAndCompileWorkshopModule,
  WORKSHOP_WIDGET_MANIFESTS,
  WorkshopCompilationError,
  type WorkshopDraftPayload,
  type WorkshopMapGeometryDisplay,
  type WorkshopPublishValidationField,
  type WorkshopPublishValidationIssue,
  type WorkshopPublishValidationResult,
  type WorkshopPublishValidationSeverity,
  type WorkshopVariable,
} from "#shared/workshop";
import type {
  PlatformActionService,
  PlatformLogicService,
  PlatformObjectSetAccessDecision,
  PlatformObjectSetAccessRequest,
  PlatformObjectService,
  PlatformOntologyService,
  PlatformSavedObjectSetRecord,
  PlatformToolService,
} from "../core/runtime/platform_runtime_services.js";
import {
  validateWorkshopMapFunctionSource,
  type WorkshopMapFunctionUsage
} from "./workshop_map_function_validation.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectService,
} from "../platform/projects/platform_project_contract.js";

interface WorkshopPublishValidationOptions {
  requireAuthoritativeServices?: boolean;
  projectId?: string;
  objects?: PlatformObjectService;
  objectSetAccess?: PlatformObjectSetAccessRequest;
  ontology?: PlatformOntologyService;
  candidateObjectTypes?: OntologyObjectTypeDefinition[];
  actions?: PlatformActionService;
  logic?: PlatformLogicService;
  tools?: PlatformToolService;
  projects?: PlatformProjectService;
  projectAccess?: PlatformProjectAccessOptions;
}

function unavailableServiceSeverity(
  options: Pick<WorkshopPublishValidationOptions, "requireAuthoritativeServices">
): WorkshopPublishValidationSeverity {
  return options.requireAuthoritativeServices ? "error" : "warning";
}

type WorkshopSavedObjectSetLoadResult =
  | { state: "loaded"; objectSet: PlatformSavedObjectSetRecord }
  | { state: "missing" }
  | { state: "unavailable" }
  | { state: "denied"; access: PlatformObjectSetAccessDecision };

function pushIssue(
  issues: WorkshopPublishValidationIssue[],
  severity: WorkshopPublishValidationSeverity,
  field: WorkshopPublishValidationField,
  message: string,
  id?: string,
): void {
  issues.push({ severity, field, message, ...(id ? { id } : {}) });
}

function unique(values: Array<string | undefined>): string[] {
  return [...new Set(values.filter((value): value is string => Boolean(value)))];
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.map(stringValue).filter((entry): entry is string => Boolean(entry))
    : [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isValidMapStyleValueSource(
  value: unknown,
  legacyPropertyId: unknown,
  variablesById?: ReadonlyMap<string, WorkshopVariable>
): boolean {
  if (value === undefined) return Boolean(stringValue(legacyPropertyId));
  if (!isRecord(value)) return false;
  if (value.type === "property") return Boolean(stringValue(value.propertyId));
  if (value.type === "time-series") return Boolean(stringValue(value.propertyId));
  return value.type === "function"
    && Boolean(stringValue(value.functionId))
    && Boolean(stringValue(value.version))
    && Boolean(stringValue(value.objectInputId))
    && Boolean(stringValue(value.outputId))
    && Boolean(stringValue(value.identityPath))
    && isValidMapFunctionArgumentBindings(value.argumentBindings, variablesById);
}

function isValidMapFunctionArgumentBindings(
  value: unknown,
  variablesById?: ReadonlyMap<string, WorkshopVariable>
): boolean {
  if (value === undefined) return true;
  if (!isRecord(value)) return false;
  return Object.entries(value).every(([inputId, candidate]) => {
    const variableId = stringValue(candidate);
    if (!inputId.trim() || !variableId) return false;
    if (!variablesById) return true;
    const variable = variablesById.get(variableId);
    return Boolean(variable && ["numeric", "string", "boolean", "date", "timestamp"].includes(
      variable.type.kind
    ));
  });
}

function isValidMapRotationValueSource(
  value: unknown,
  variablesById?: ReadonlyMap<string, WorkshopVariable>
): boolean {
  return isRecord(value)
    && value.type !== "time-series"
    && isValidMapStyleValueSource(value, undefined, variablesById);
}

function safeLoad<T>(load: (() => T) | undefined): T | null {
  try {
    return load ? load() : null;
  } catch {
    return null;
  }
}

async function loadSavedObjectSet(
  objects: PlatformObjectService | undefined,
  objectSetId: string,
  access?: PlatformObjectSetAccessRequest,
): Promise<WorkshopSavedObjectSetLoadResult> {
  if (!objects?.getSavedObjectSet) return { state: "unavailable" };
  const response = await objects.getSavedObjectSet(objectSetId, access);
  if (!response) return { state: "missing" };
  if (response.access && !response.access.ok) {
    return { state: "denied", access: response.access };
  }
  return { state: "loaded", objectSet: response.objectSet };
}

function objectTypeIds(variable: WorkshopVariable): string[] {
  return variable.type.kind === "object_set" || variable.type.kind === "object_set_filter"
    ? variable.type.objectTypeIds
    : [];
}

function savedObjectSetId(variable: WorkshopVariable): string | undefined {
  return variable.definition.kind === "ontology_object_set"
    ? variable.definition.savedObjectSetId
    : undefined;
}

function actionReferences(payload: WorkshopDraftPayload): Array<{ id: string; widgetId?: string }> {
  const widgetActions = payload.widgets.flatMap((widget) => {
    const configured = [
      stringValue(widget.configuration.actionTypeId),
      ...stringArray(widget.configuration.mapAvailableActionIds),
      ...stringArray(widget.configuration.vertexAvailableActionIds),
    ];
    return configured.flatMap((id) => id ? [{ id, widgetId: widget.id }] : []);
  });
  const eventActions: Array<{ id: string; widgetId?: string }> = payload.events.flatMap((event) => event.effects.flatMap((effect) =>
    effect.kind === "execute_action" ? [{ id: effect.actionTypeId }] : []
  ));
  const seen = new Set<string>();
  return [...widgetActions, ...eventActions].filter((reference) => {
    const key = `${reference.id}:${reference.widgetId ?? "event"}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function actionProjectReference(action: ActionTypeDefinition): string | undefined {
  return stringValue(action.projectId) ?? stringValue(action.projectBinding?.projectId);
}

function canonicalPublishField(path: string): WorkshopPublishValidationField {
  if (path.startsWith("variables")) return "variables";
  if (path.startsWith("widgets")) return "widgets";
  if (path.startsWith("layout")) return "layout";
  if (path.startsWith("events")) return "events";
  if (path.startsWith("settings")) return "moduleSettings";
  return "payload";
}

function result(
  issues: WorkshopPublishValidationIssue[],
  counts: Omit<WorkshopPublishValidationResult["summary"], "errors" | "warnings">,
): WorkshopPublishValidationResult {
  return {
    ok: !issues.some((issue) => issue.severity === "error"),
    generatedAt: new Date().toISOString(),
    summary: {
      ...counts,
      errors: issues.filter((issue) => issue.severity === "error").length,
      warnings: issues.filter((issue) => issue.severity === "warning").length,
    },
    issues,
  };
}

export async function validateWorkshopPublishPayload(
  input: WorkshopDraftPayload | Record<string, unknown>,
  options: WorkshopPublishValidationOptions = {},
): Promise<WorkshopPublishValidationResult> {
  const issues: WorkshopPublishValidationIssue[] = [];
  let payload: WorkshopDraftPayload;
  try {
    payload = normalizeWorkshopDraftPayload(input, { strict: true });
  } catch (error) {
    if (error instanceof WorkshopCompilationError) {
      for (const issue of error.issues) {
        pushIssue(
          issues,
          issue.severity,
          canonicalPublishField(issue.path),
          issue.message,
          issue.path
        );
      }
    } else {
      pushIssue(
        issues,
        "error",
        "payload",
        error instanceof Error ? error.message : "Workshop payload is invalid.",
      );
    }
    return result(issues, {
      variables: 0,
      savedObjectSets: 0,
      widgets: 0,
      objectTypes: 0,
      actions: 0,
      toolboxes: 0,
      tools: 0,
    });
  }

  const compilation = validateAndCompileWorkshopModule(payload, WORKSHOP_WIDGET_MANIFESTS);
  for (const issue of compilation.issues) {
    pushIssue(issues, issue.severity, canonicalPublishField(issue.path), issue.message, issue.path);
  }
  await validateMapWidgetConfiguration(payload, issues, options);

  const objectVariables = payload.variables.filter((variable) => objectTypeIds(variable).length > 0);
  const referencedObjectTypeIds = unique(objectVariables.flatMap(objectTypeIds));
  const ontologyRegistry = safeLoad(options.ontology ? () => options.ontology!.registry() : undefined);
  const objectTypesById = new Map([
    ...((ontologyRegistry as { objectTypes?: OntologyObjectTypeDefinition[] } | null)?.objectTypes ?? []),
    ...(options.candidateObjectTypes ?? []),
  ].map((objectType) => [objectType.id, objectType]));

  if (!objectVariables.length) {
    pushIssue(issues, "warning", "variables", "Workshop module has no ObjectSet variables.");
  }
  if (!ontologyRegistry && !options.candidateObjectTypes?.length && referencedObjectTypeIds.length) {
    pushIssue(issues, unavailableServiceSeverity(options), "objectTypes", "Ontology registry is unavailable; object type references were not verified.");
  } else {
    for (const objectTypeId of referencedObjectTypeIds) {
      if (!objectTypesById.has(objectTypeId)) {
        pushIssue(issues, "error", "objectTypes", "ObjectSet variable references an unknown ontology object type.", objectTypeId);
      }
    }
  }

  const savedIds = unique(objectVariables.map(savedObjectSetId));
  let warnedObjectService = false;
  for (const objectSetId of savedIds) {
    const loaded = await loadSavedObjectSet(options.objects, objectSetId, options.objectSetAccess);
    if (loaded.state === "unavailable") {
      if (!warnedObjectService) {
        warnedObjectService = true;
        pushIssue(issues, unavailableServiceSeverity(options), "savedObjectSet", "Saved ObjectSet service is unavailable; bindings were not verified.");
      }
      continue;
    }
    if (loaded.state === "missing") {
      pushIssue(issues, "error", "savedObjectSet", "ObjectSet variable references a missing saved ObjectSet.", objectSetId);
      continue;
    }
    if (loaded.state === "denied") {
      pushIssue(issues, "error", "savedObjectSet", "Saved ObjectSet access was denied for this Workshop publication.", objectSetId);
      continue;
    }
    const expectedTypes = objectVariables
      .filter((variable) => savedObjectSetId(variable) === objectSetId)
      .flatMap(objectTypeIds);
    if (loaded.objectSet.objectTypeId && expectedTypes.length && !expectedTypes.includes(loaded.objectSet.objectTypeId)) {
      pushIssue(issues, "error", "savedObjectSet", "Saved ObjectSet object type does not match the variable type.", objectSetId);
    }
    const required = objectVariables.some((variable) =>
      savedObjectSetId(variable) === objectSetId && variable.settings?.requiredForPublish
    );
    if (required && loaded.objectSet.total === 0) {
      pushIssue(issues, "error", "savedObjectSet", "Required production ObjectSet is empty.", objectSetId);
    }
  }

  const actionRefs = actionReferences(payload);
  const actionIds = unique(actionRefs.map((reference) => reference.id));
  const actionRegistry = safeLoad(options.actions ? () => options.actions!.registry() : undefined);
  const actionsById = new Map((actionRegistry?.actionTypes ?? []).map((action) => [action.id, action]));
  if (!actionRegistry && actionIds.length) {
    pushIssue(issues, unavailableServiceSeverity(options), "actions", "Action registry is unavailable; Action references were not verified.");
  } else {
    for (const actionId of actionIds) {
      const action = actionsById.get(actionId);
      if (!action) {
        pushIssue(issues, "error", "actions", "Workshop module references an unknown Action type.", actionId);
        continue;
      }
      const actionProjectId = actionProjectReference(action);
      if (options.projectId && actionProjectId && actionProjectId !== options.projectId) {
        pushIssue(issues, "error", "actions", "Workshop Action must belong to the Workshop project.", actionId);
      }
    }
  }

  const toolboxes = unique(payload.widgets.flatMap((widget) => [
    ...stringArray(widget.configuration.requiredToolboxIds),
    stringValue(widget.configuration.toolboxId),
  ]));
  const tools = unique(payload.widgets.flatMap((widget) => [
    ...stringArray(widget.configuration.requiredToolNames),
    stringValue(widget.configuration.toolName),
  ]));
  if ((toolboxes.length || tools.length) && !options.tools) {
    pushIssue(issues, unavailableServiceSeverity(options), "tools", "Tool registry is unavailable; tool references were not verified.");
  } else if (options.tools) {
    const registryToolboxes = options.tools.listToolboxes();
    const toolboxIds = new Set(registryToolboxes.map((toolbox) => toolbox.id));
    for (const toolboxId of toolboxes) {
      if (!toolboxIds.has(toolboxId)) pushIssue(issues, "error", "toolboxes", "Workshop module references an unknown toolbox.", toolboxId);
    }
    const registeredTools = registryToolboxes.flatMap((toolbox) => options.tools!.listByToolbox(toolbox.id)?.tools ?? []);
    const toolNames = new Set(registeredTools.flatMap((tool) => [tool.name, `${tool.toolboxId}.${tool.name}`]));
    for (const toolName of tools) {
      if (!toolNames.has(toolName)) pushIssue(issues, "error", "tools", "Workshop module references an unknown tool.", toolName);
    }
  }

  return result(issues, {
    variables: objectVariables.length,
    savedObjectSets: savedIds.length,
    widgets: payload.widgets.length,
    objectTypes: referencedObjectTypeIds.length,
    actions: actionIds.length,
    toolboxes: toolboxes.length,
    tools: tools.length,
  });
}

async function validateMapWidgetConfiguration(
  payload: WorkshopDraftPayload,
  issues: WorkshopPublishValidationIssue[],
  options: Pick<
    WorkshopPublishValidationOptions,
    "projectId" | "projects" | "projectAccess" | "logic" | "requireAuthoritativeServices"
  >,
): Promise<void> {
  const textWidgetIds = new Set(
    payload.widgets.filter((widget) => widget.kind === "textInput").map((widget) => widget.id),
  );
  const variablesById = new Map(payload.variables.map((variable) => [variable.id, variable]));
  const functionCache = new Map<string, Promise<LogicFunctionDefinition | null>>();
  const validateFunctionSource = async (
    value: unknown,
    usage: WorkshopMapFunctionUsage,
    layerObjectTypeIds: readonly string[],
    entityId: string
  ) => {
    if (!isRecord(value) || value.type !== "function") return;
    if (!options.logic) {
      pushIssue(issues, unavailableServiceSeverity(options), "widgets", "Map Function registry is unavailable; Function contracts were not verified.", entityId);
      return;
    }
    const message = await validateWorkshopMapFunctionSource({
      source: value,
      usage,
      layerObjectTypeIds,
      variablesById,
      projectId: options.projectId
    }, options.logic, functionCache);
    if (message) pushIssue(issues, "error", "widgets", message, entityId);
  };
  for (const widget of payload.widgets) {
    if (widget.kind !== "map") continue;
    const layerMode = widget.configuration.mapLayerConfigurationMode ?? "local";
    if (!["local", "template"].includes(String(layerMode))) {
      pushIssue(issues, "error", "widgets", "Map layer configuration mode must be local or template.", widget.id);
    }
    if (layerMode === "template") {
      const templateResourceId = stringValue(widget.configuration.mapTemplateResourceId);
      if (!templateResourceId) {
        pushIssue(issues, "error", "widgets", "Imported Map Template configuration requires a resource.", widget.id);
      }
      const configuredProjectId = stringValue(widget.configuration.mapTemplateProjectId);
      if (configuredProjectId && options.projectId && configuredProjectId !== options.projectId) {
        pushIssue(issues, "error", "widgets", "Map Template resource must belong to the Workshop project.", widget.id);
      }
      const parameterBindingsValue = widget.configuration.mapTemplateParameterBindings;
      const parameterBindings = isRecord(parameterBindingsValue) ? parameterBindingsValue : undefined;
      if (parameterBindingsValue !== undefined && !parameterBindings) {
        pushIssue(issues, "error", "widgets", "Map Template parameter bindings must be an object.", widget.id);
      } else if (parameterBindings) {
        for (const [parameterId, variableIdValue] of Object.entries(parameterBindings)) {
          const variableId = stringValue(variableIdValue);
          if (!parameterId.trim() || !variableId || !variablesById.has(variableId)) {
            pushIssue(issues, "error", "widgets", "Map Template parameters must bind to existing Workshop variables.", widget.id);
          }
        }
      }
      for (const [setting, value] of [
        ["template layers panel visibility", widget.configuration.mapShowTemplateLayersPanel],
        ["histogram visibility", widget.configuration.mapShowHistogram],
        ["timeline visibility", widget.configuration.mapShowTimelinePanel],
        ["legacy series panel visibility", widget.configuration.mapShowSeriesPanel],
        ["clipboard image export", widget.configuration.mapEnableClipboardExport],
        ["saving", widget.configuration.mapSavingEnabled],
        ["save resource dialog", widget.configuration.mapShowResourceDialog],
      ] as const) {
        if (value !== undefined && typeof value !== "boolean") {
          pushIssue(issues, "error", "widgets", `Map Template ${setting} setting must be a boolean.`, widget.id);
        }
      }
      for (const [setting, variableIdValue, expectedKind] of [
        ["Override Map RID", widget.configuration.mapOverrideResourceVariableId, "string"],
        ["Refresh key", widget.configuration.mapTemplateRefreshVariableId, undefined],
      ] as const) {
        if (variableIdValue === undefined) continue;
        const variableId = stringValue(variableIdValue);
        const variable = variableId ? variablesById.get(variableId) : undefined;
        if (!variable || (expectedKind && variable.type.kind !== expectedKind)) {
          pushIssue(issues, "error", "widgets", `Map Template ${setting} must reference a compatible Workshop variable.`, widget.id);
        }
      }
      if (
        widget.configuration.mapSavingEnabled === true
        && widget.configuration.mapShowResourceDialog === false
        && !stringValue(widget.configuration.mapDefaultResourceName)
      ) {
        pushIssue(issues, "error", "widgets", "Map Template saving without a resource dialog requires a default resource name.", widget.id);
      }
      if (templateResourceId) {
        if (!options.projectId || !options.projects?.getResource) {
          pushIssue(
            issues,
            unavailableServiceSeverity(options),
            "widgets",
            "Map Template resource service is unavailable; the imported template was not verified.",
            widget.id,
          );
        } else {
          try {
            const resource: PlatformProjectResourceRecord = (await options.projects.getResource(
              options.projectId,
              templateResourceId,
              options.projectAccess,
            )).resource;
            if (
              resource.projectId !== options.projectId
              || resource.resourceType !== MAP_TEMPLATE_RESOURCE_TYPE
              || resource.status !== "active"
            ) {
              pushIssue(issues, "error", "widgets", "Map Template must reference an active template in the Workshop project.", templateResourceId);
            }
          } catch {
            pushIssue(issues, "error", "widgets", "Map Template references a missing or inaccessible resource.", templateResourceId);
          }
        }
      }
    }
    for (const [setting, value] of [
      ["layers panel visibility", widget.configuration.mapShowLayersPanel],
      ["legend default collapse", widget.configuration.mapLegendCollapsed],
      ["base layer picker visibility", widget.configuration.mapShowBaseLayerPicker],
      ["experimental label placement", widget.configuration.mapExperimentalLabels],
    ] as const) {
      if (value !== undefined && typeof value !== "boolean") {
        pushIssue(issues, "error", "widgets", `Map ${setting} setting must be a boolean.`, widget.id);
      }
    }
    if (
      widget.configuration.mapLegendPanelSize !== undefined
      && !["compact", "full"].includes(String(widget.configuration.mapLegendPanelSize))
    ) {
      pushIssue(issues, "error", "widgets", "Map legend panel size must be compact or full.", widget.id);
    }
    if (
      widget.configuration.mapBasemap !== undefined
      && !["osm_default", "custom_raster", "custom_vector", "none"].includes(String(widget.configuration.mapBasemap))
    ) {
      pushIssue(issues, "error", "widgets", "Map base map is unsupported.", widget.id);
    }
    if (
      widget.configuration.mapBasemap === "custom_raster"
      && !stringValue(widget.configuration.mapTileUrlTemplate)
    ) {
      pushIssue(issues, "error", "widgets", "Custom raster Map base maps require a tile URL template.", widget.id);
    }
    if (
      widget.configuration.mapViewportAutoZoom !== undefined
      && !["disabled", "allObjects"].includes(String(widget.configuration.mapViewportAutoZoom))
    ) {
      pushIssue(issues, "error", "widgets", "Map viewport auto zoom mode is unsupported.", widget.id);
    }
    if (
      widget.configuration.mapViewportAutoZoomOnlyWhenOutside !== undefined
      && typeof widget.configuration.mapViewportAutoZoomOnlyWhenOutside !== "boolean"
    ) {
      pushIssue(issues, "error", "widgets", "Map outside-viewport auto zoom setting must be a boolean.", widget.id);
    }
    for (const [setting, value, min, max] of [
      ["initial longitude", widget.configuration.mapInitialLongitude, -180, 180],
      ["initial latitude", widget.configuration.mapInitialLatitude, -90, 90],
      ["initial zoom", widget.configuration.mapInitialZoom, 0, 24],
    ] as const) {
      if (value !== undefined && (
        typeof value !== "number" || !Number.isFinite(value) || value < min || value > max
      )) {
        pushIssue(issues, "error", "widgets", `Map ${setting} is outside its supported range.`, widget.id);
      }
    }
    const objectLayerValue = widget.configuration.mapObjectLayers;
    if (objectLayerValue !== undefined && !Array.isArray(objectLayerValue)) {
      pushIssue(issues, "error", "widgets", "Map object layers configuration must be an array.", widget.id);
    }
    const objectLayerIds = new Set<string>();
    for (const [layerIndex, candidate] of (Array.isArray(objectLayerValue) ? objectLayerValue : []).entries()) {
      const layer = isRecord(candidate) ? candidate : undefined;
      const layerId = stringValue(layer?.id);
      const layerVariableId = stringValue(layer?.inputObjectSetVariableId);
      if (!layer || !layerId || !layerVariableId) {
        pushIssue(issues, "error", "widgets", `Map object layer ${layerIndex + 1} must have an id and input ObjectSet variable.`, widget.id);
        continue;
      }
      if (objectLayerIds.has(layerId)) {
        pushIssue(issues, "error", "widgets", "Map object layer ids must be unique.", widget.id);
      }
      objectLayerIds.add(layerId);
      const layerVariable = variablesById.get(layerVariableId);
      const layerObjectTypeIds = layerVariable ? objectTypeIds(layerVariable) : [];
      if (
        layer.opacity !== undefined
        && (
          typeof layer.opacity !== "number"
          || !Number.isFinite(layer.opacity)
          || layer.opacity < 0
          || layer.opacity > 1
        )
      ) {
        pushIssue(issues, "error", "widgets", "Map object layer opacity must be between 0 and 1.", layerId);
      }
      const opacityStyle = isRecord(layer.opacityStyle) ? layer.opacityStyle : undefined;
      const timeOpacityEnabled = opacityStyle?.mode === "time";
      if (layer.opacityStyle !== undefined && !opacityStyle) {
        pushIssue(issues, "error", "widgets", "Map opacity style must be an object.", layerId);
      } else if (opacityStyle && !["fixed", "time"].includes(String(opacityStyle.mode))) {
        pushIssue(issues, "error", "widgets", "Map opacity style mode is unsupported.", layerId);
      } else if (timeOpacityEnabled) {
        for (const [setting, value] of [
          ["active opacity", opacityStyle.activeOpacity],
          ["inactive opacity", opacityStyle.inactiveOpacity]
        ] as const) {
          if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1) {
            pushIssue(issues, "error", "widgets", `Map ${setting} must be between 0 and 1.`, layerId);
          }
        }
        for (const [setting, value] of [
          ["active time buffer", opacityStyle.activeBufferSeconds],
          ["fade duration", opacityStyle.fadeDurationSeconds]
        ] as const) {
          if (
            typeof value !== "number"
            || !Number.isFinite(value)
            || value < 0
            || value > 31_536_000
          ) {
            pushIssue(issues, "error", "widgets", `Map ${setting} must be between 0 and 31536000 seconds.`, layerId);
          }
        }
        if (typeof opacityStyle.hideUntilOccurred !== "boolean") {
          pushIssue(issues, "error", "widgets", "Map hide-until-occurred setting must be a boolean.", layerId);
        }
      }
      const colorStyleValue = layer.colorStyle;
      const colorStyle = isRecord(colorStyleValue) ? colorStyleValue : undefined;
      if (colorStyleValue !== undefined && !colorStyle) {
        pushIssue(issues, "error", "widgets", "Map layer color style must be an object.", layerId);
      } else if (colorStyle) {
        const mode = colorStyle.mode;
        if (!['fixed', 'categorical', 'continuous'].includes(String(mode))) {
          pushIssue(issues, "error", "widgets", "Map layer color mode is unsupported.", layerId);
        }
        if (
          (mode === "categorical" || mode === "continuous")
          && !isValidMapStyleValueSource(colorStyle.valueSource, colorStyle.propertyId, variablesById)
        ) {
          pushIssue(issues, "error", "widgets", "Value-driven Map color requires a valid Property, Function, or time-series source.", layerId);
        }
        if (colorStyle.valueSource !== undefined && stringValue(colorStyle.propertyId)) {
          pushIssue(issues, "error", "widgets", "Map color must not configure both a legacy property and a value source.", layerId);
        }
        if (mode === "categorical" || mode === "continuous") {
          await validateFunctionSource(
            colorStyle.valueSource,
            mode === "continuous" ? "numeric" : "categorical",
            layerObjectTypeIds,
            layerId
          );
        }
        if (
          mode === "categorical"
          && isRecord(colorStyle.valueSource)
          && colorStyle.valueSource.type === "time-series"
        ) {
          pushIssue(issues, "error", "widgets", "Time-series Map color requires continuous mode.", layerId);
        }
        if (
          mode === "categorical"
          && colorStyle.mapping !== undefined
          && !["automatic", "manual", "none"].includes(String(colorStyle.mapping))
        ) {
          pushIssue(issues, "error", "widgets", "Categorical Map color mapping is unsupported.", layerId);
        }
        if (mode === "categorical" && colorStyle.palette !== undefined) {
          const palette = Array.isArray(colorStyle.palette) ? colorStyle.palette : [];
          if (
            !palette.length
            || palette.some((candidate) => typeof candidate !== "string" || !/^#[0-9a-f]{6}$/i.test(candidate))
            || new Set(palette.map((candidate) => String(candidate).toLowerCase())).size !== palette.length
          ) {
            pushIssue(issues, "error", "widgets", "Automatic Map color palettes require unique six-digit hex colors.", layerId);
          }
        }
        if (mode === "categorical" && colorStyle.mapping === "manual") {
          const manualColors = isRecord(colorStyle.manualColors) ? colorStyle.manualColors : undefined;
          if (
            !manualColors
            || !Object.keys(manualColors).length
            || Object.entries(manualColors).some(([value, candidate]) => (
              !value.trim() || typeof candidate !== "string" || !/^#[0-9a-f]{6}$/i.test(candidate)
            ))
          ) {
            pushIssue(issues, "error", "widgets", "Manual Map colors must map values to six-digit hex colors.", layerId);
          }
        }
        if (mode === "continuous") {
          if (
            colorStyle.domainMode !== undefined
            && !["automatic", "manual"].includes(String(colorStyle.domainMode))
          ) {
            pushIssue(issues, "error", "widgets", "Continuous Map color range mode is unsupported.", layerId);
          }
          if (
            typeof colorStyle.startColor !== "string"
            || !/^#[0-9a-f]{6}$/i.test(colorStyle.startColor)
            || typeof colorStyle.endColor !== "string"
            || !/^#[0-9a-f]{6}$/i.test(colorStyle.endColor)
          ) {
            pushIssue(issues, "error", "widgets", "Continuous Map colors require valid start and end colors.", layerId);
          }
          if (
            colorStyle.domainMode === "manual"
            && (
              typeof colorStyle.min !== "number"
              || !Number.isFinite(colorStyle.min)
              || typeof colorStyle.max !== "number"
              || !Number.isFinite(colorStyle.max)
              || colorStyle.min >= colorStyle.max
            )
          ) {
            pushIssue(issues, "error", "widgets", "Manual Map color range requires a finite minimum below its maximum.", layerId);
          }
        }
      }
      const rawTooltipPropertyIds = Array.isArray(layer.tooltipPropertyIds)
        ? layer.tooltipPropertyIds
        : [];
      const tooltipPropertyIds = rawTooltipPropertyIds.flatMap((value) => {
        const parsed = stringValue(value);
        return parsed ? [parsed] : [];
      });
      const tooltipValue = layer.tooltip;
      const tooltip = isRecord(tooltipValue) ? tooltipValue : undefined;
      const tooltipRows = tooltip && Array.isArray(tooltip.rows) ? tooltip.rows : [];
      const customTooltipEnabled = tooltipPropertyIds.length > 0 || tooltipRows.length > 0;
      if (layer.tooltipPropertyIds !== undefined) {
        if (
          !Array.isArray(layer.tooltipPropertyIds)
          || tooltipPropertyIds.length !== rawTooltipPropertyIds.length
          || new Set(tooltipPropertyIds).size !== tooltipPropertyIds.length
        ) {
          pushIssue(issues, "error", "widgets", "Map tooltip property ids must be non-empty and unique.", layerId);
        }
      }
      if (tooltipValue !== undefined && !tooltip) {
        pushIssue(issues, "error", "widgets", "Map tooltip configuration must be an object.", layerId);
      } else if (tooltip) {
        if (tooltip.visibility !== "hover") {
          pushIssue(issues, "error", "widgets", "Map tooltips must use hover visibility.", layerId);
        }
        if (![
          "card",
          "minimal"
        ].includes(String(tooltip.presentation))) {
          pushIssue(issues, "error", "widgets", "Map tooltip presentation is unsupported.", layerId);
        }
        if (
          !Array.isArray(tooltip.rows)
          || tooltip.rows.length < 1
          || tooltip.rows.length > 8
          || tooltip.rows.some((row) => !isRecord(row))
        ) {
          pushIssue(issues, "error", "widgets", "Map tooltips require between one and eight valid rows.", layerId);
        }
        if (typeof tooltip.enableHeader !== "boolean" || typeof tooltip.showMissingData !== "boolean") {
          pushIssue(issues, "error", "widgets", "Map tooltip header and missing-data settings must be booleans.", layerId);
        }
        for (const rowValue of tooltipRows) {
          if (!isRecord(rowValue)) continue;
          if (!["display-name", "property", "series", "time-series-property", "function", "linked-object-count"].includes(String(rowValue.type))) {
            pushIssue(issues, "error", "widgets", "Map tooltip row type is unsupported.", layerId);
            continue;
          }
          if (
            (rowValue.type === "property" || rowValue.type === "series" || rowValue.type === "time-series-property")
            && !stringValue(rowValue.propertyId)
          ) {
            pushIssue(issues, "error", "widgets", "Map tooltip property rows require a property id.", layerId);
          }
          if (rowValue.type === "function") {
            if (!isValidMapStyleValueSource(rowValue.valueSource, undefined, variablesById)
              || !isRecord(rowValue.valueSource)
              || rowValue.valueSource.type !== "function") {
              pushIssue(issues, "error", "widgets", "Map tooltip Function rows require a valid Function source.", layerId);
            }
            await validateFunctionSource(rowValue.valueSource, "label", layerObjectTypeIds, layerId);
          }
          if (rowValue.type === "linked-object-count" && (
            !stringValue(rowValue.linkTypeId)
            || !stringValue(rowValue.linkedObjectTypeId)
            || !["incoming", "outgoing"].includes(String(rowValue.direction))
          )) {
            pushIssue(issues, "error", "widgets", "Map tooltip linked-object count rows require a link type, linked object type, and direction.", layerId);
          }
          if (rowValue.displayName !== undefined && !stringValue(rowValue.displayName)) {
            pushIssue(issues, "error", "widgets", "Map tooltip row display names must be non-empty.", layerId);
          }
          if (rowValue.showTitle !== undefined && typeof rowValue.showTitle !== "boolean") {
            pushIssue(issues, "error", "widgets", "Map tooltip row title settings must be booleans.", layerId);
          }
        }
        const tooltipZoom = isRecord(tooltip.zoom) ? tooltip.zoom : undefined;
        if (tooltip.zoom !== undefined && (
          !tooltipZoom
          || typeof tooltipZoom.min !== "number"
          || !Number.isFinite(tooltipZoom.min)
          || typeof tooltipZoom.max !== "number"
          || !Number.isFinite(tooltipZoom.max)
          || tooltipZoom.min < 0
          || tooltipZoom.max > 24
          || tooltipZoom.min >= tooltipZoom.max
        )) {
          pushIssue(issues, "error", "widgets", "Map tooltip zoom requires an ordered range from 0 to 24.", layerId);
        }
      }
      if (layer.displays !== undefined && !Array.isArray(layer.displays)) {
        pushIssue(issues, "error", "widgets", "Map geometry displays configuration must be an array.", layerId);
        continue;
      }
      const displayIds = new Set<string>();
      for (const [displayIndex, displayCandidate] of (
        Array.isArray(layer.displays) ? layer.displays : []
      ).entries()) {
        const display = isRecord(displayCandidate) ? displayCandidate : undefined;
        const displayId = stringValue(display?.id);
        if (!display || !displayId) {
          pushIssue(issues, "error", "widgets", `Map geometry display ${displayIndex + 1} must have an id.`, layerId);
          continue;
        }
        if (displayIds.has(displayId)) {
          pushIssue(issues, "error", "widgets", "Map geometry display ids must be unique within a layer.", layerId);
        }
        displayIds.add(displayId);
        if (![
          "point",
          "heatmap",
          "line-segment",
          "geoshape",
          "h3-hexagon",
          "choropleth",
          "track-line",
          "track-breadcrumb"
        ].includes(String(display.kind))) {
          pushIssue(issues, "error", "widgets", "Map geometry display kind is unsupported.", displayId);
        }
        for (const [setting, value] of [
          ["visibility", display.visible],
          ["legend visibility", display.legendVisible],
        ] as const) {
          if (value !== undefined && typeof value !== "boolean") {
            pushIssue(issues, "error", "widgets", `Map geometry ${setting} setting must be a boolean.`, displayId);
          }
        }
        const trackInterpolationConfigured = display.interpolationMode !== undefined
          || display.maxTimeGapSeconds !== undefined;
        const pointUsesTrack = (
          display.kind === "point" || display.kind === "heatmap"
        ) && isRecord(display.geometrySource) && display.geometrySource.type === "track";
        if (
          trackInterpolationConfigured
          && display.kind !== "track-line"
          && display.kind !== "track-breadcrumb"
          && !pointUsesTrack
        ) {
          pushIssue(
            issues,
            "error",
            "widgets",
            "Map track interpolation settings are supported only by track displays.",
            displayId
          );
        }
        if (
          display.interpolationMode !== undefined
          && !["linear", "last-known"].includes(String(display.interpolationMode))
        ) {
          pushIssue(issues, "error", "widgets", "Map track interpolation mode is unsupported.", displayId);
        }
        if (
          display.maxTimeGapSeconds !== undefined
          && (
            typeof display.maxTimeGapSeconds !== "number"
            || !Number.isFinite(display.maxTimeGapSeconds)
            || display.maxTimeGapSeconds < 1
            || display.maxTimeGapSeconds > 31_536_000
          )
        ) {
          pushIssue(
            issues,
            "error",
            "widgets",
            "Map track maximum time gap must be between 1 and 31536000 seconds.",
            displayId
          );
        }
        if (
          display.loadingMethod !== undefined
          && !["auto", "tile", "object"].includes(String(display.loadingMethod))
        ) {
          pushIssue(issues, "error", "widgets", "Map loading method is unsupported.", displayId);
        }
        if (display.loadingMethod === "tile") {
          const objectLoadingReasons = workshopMapDisplayObjectLoadingReasons(
            display as unknown as WorkshopMapGeometryDisplay,
            customTooltipEnabled,
            timeOpacityEnabled
          );
          if (objectLoadingReasons.includes("unsupported_geometry_kind")) {
            pushIssue(
              issues,
              "error",
              "widgets",
              "Tile loading is supported only for point and geoshape displays.",
              displayId
            );
          }
          if (
            objectLoadingReasons.includes("label")
            || objectLoadingReasons.includes("custom_tooltip")
          ) {
            pushIssue(
              issues,
              "error",
              "widgets",
              "Map labels and custom tooltips require Object or Auto loading; Tile loading is unsupported.",
              displayId
            );
          }
          if (objectLoadingReasons.includes("time_opacity")) {
            pushIssue(
              issues,
              "error",
              "widgets",
              "Map opacity by time requires Object or Auto loading; Tile loading is unsupported.",
              displayId
            );
          }
        }
        const sizeStyleValue = display.sizeStyle;
        const sizeStyle = isRecord(sizeStyleValue) ? sizeStyleValue : undefined;
        if (sizeStyleValue !== undefined && !sizeStyle) {
          pushIssue(issues, "error", "widgets", "Map point size style must be an object.", displayId);
        } else if (sizeStyle) {
          if (display.kind !== "point") {
            pushIssue(issues, "error", "widgets", "Property-driven Map size is supported only for point geometry.", displayId);
          }
          if (!["fixed", "property"].includes(String(sizeStyle.mode))) {
            pushIssue(issues, "error", "widgets", "Map point size mode is unsupported.", displayId);
          }
          if (sizeStyle.mode === "property") {
            if (!isValidMapStyleValueSource(sizeStyle.valueSource, sizeStyle.propertyId, variablesById)) {
              pushIssue(issues, "error", "widgets", "Value-driven Map size requires a valid Property, Function, or time-series source.", displayId);
            }
            if (sizeStyle.valueSource !== undefined && stringValue(sizeStyle.propertyId)) {
              pushIssue(issues, "error", "widgets", "Map size must not configure both a legacy property and a value source.", displayId);
            }
            await validateFunctionSource(
              sizeStyle.valueSource,
              "numeric",
              layerObjectTypeIds,
              displayId
            );
            if (sizeStyle.mapping !== undefined && !["scaled", "none"].includes(String(sizeStyle.mapping))) {
              pushIssue(issues, "error", "widgets", "Map point size mapping is unsupported.", displayId);
            }
            if (sizeStyle.domainMode !== undefined && !["automatic", "manual"].includes(String(sizeStyle.domainMode))) {
              pushIssue(issues, "error", "widgets", "Map point size range mode is unsupported.", displayId);
            }
            if (
              sizeStyle.domainMode === "manual"
              && (
                typeof sizeStyle.inputMin !== "number"
                || !Number.isFinite(sizeStyle.inputMin)
                || typeof sizeStyle.inputMax !== "number"
                || !Number.isFinite(sizeStyle.inputMax)
                || sizeStyle.inputMin >= sizeStyle.inputMax
              )
            ) {
              pushIssue(issues, "error", "widgets", "Manual Map point size range requires a finite minimum below its maximum.", displayId);
            }
            if (
              (sizeStyle.outputMin !== undefined || sizeStyle.outputMax !== undefined)
              && (
                typeof sizeStyle.outputMin !== "number"
                || !Number.isFinite(sizeStyle.outputMin)
                || typeof sizeStyle.outputMax !== "number"
                || !Number.isFinite(sizeStyle.outputMax)
                || sizeStyle.outputMin < 3
                || sizeStyle.outputMax > 48
                || sizeStyle.outputMin >= sizeStyle.outputMax
              )
            ) {
              pushIssue(issues, "error", "widgets", "Map point output sizes require an ordered range between 3 and 48 pixels.", displayId);
            }
          }
        }
        const widthStyleValue = display.widthStyle;
        const widthStyle = isRecord(widthStyleValue) ? widthStyleValue : undefined;
        if (widthStyleValue !== undefined && (
          !widthStyle
          || !["line-segment", "geoshape", "h3-hexagon"].includes(String(display.kind))
        )) {
          pushIssue(issues, "error", "widgets", "Value-driven Map stroke width is supported only for line and polygon displays.", displayId);
        } else if (widthStyle) {
          if (!["fixed", "value"].includes(String(widthStyle.mode))) {
            pushIssue(issues, "error", "widgets", "Map stroke width mode is unsupported.", displayId);
          }
          if (widthStyle.mode === "value") {
            if (!isValidMapStyleValueSource(widthStyle.valueSource, undefined, variablesById)) {
              pushIssue(issues, "error", "widgets", "Value-driven Map stroke width requires a valid Property, Function, or Measure source.", displayId);
            }
            await validateFunctionSource(
              widthStyle.valueSource, "numeric", layerObjectTypeIds, displayId
            );
            if (!["scaled", "none"].includes(String(widthStyle.mapping))) {
              pushIssue(issues, "error", "widgets", "Map stroke width numeric mapping is unsupported.", displayId);
            }
            if (widthStyle.domainMode !== undefined && !["automatic", "manual"].includes(String(widthStyle.domainMode))) {
              pushIssue(issues, "error", "widgets", "Map stroke width range mode is unsupported.", displayId);
            }
            if (widthStyle.domainMode === "manual" && (
              typeof widthStyle.inputMin !== "number"
              || !Number.isFinite(widthStyle.inputMin)
              || typeof widthStyle.inputMax !== "number"
              || !Number.isFinite(widthStyle.inputMax)
              || widthStyle.inputMin >= widthStyle.inputMax
            )) {
              pushIssue(issues, "error", "widgets", "Manual Map stroke width range requires a finite minimum below its maximum.", displayId);
            }
            if (widthStyle.mapping !== "none" && (
              typeof widthStyle.outputMin !== "number"
              || !Number.isFinite(widthStyle.outputMin)
              || typeof widthStyle.outputMax !== "number"
              || !Number.isFinite(widthStyle.outputMax)
              || widthStyle.outputMin < 1
              || widthStyle.outputMax > 20
              || widthStyle.outputMin >= widthStyle.outputMax
            )) {
              pushIssue(issues, "error", "widgets", "Map stroke widths require an ordered output range between 1 and 20 pixels.", displayId);
            }
          }
        }
        const labelValue = display.label;
        const label = isRecord(labelValue) ? labelValue : undefined;
        if (labelValue !== undefined && (
          display.kind !== "point" || !label
        )) {
          pushIssue(issues, "error", "widgets", "Map label configuration is supported only by point displays.", displayId);
        } else if (label) {
          if (!["always", "hover", "hidden"].includes(String(label.visibility))) {
            pushIssue(issues, "error", "widgets", "Map label visibility is unsupported.", displayId);
          }
          if (!["card", "minimal"].includes(String(label.presentation))) {
            pushIssue(issues, "error", "widgets", "Map label presentation is unsupported.", displayId);
          }
          for (const [setting, value] of [
            ["header", label.enableHeader],
            ["missing data", label.showMissingData]
          ] as const) {
            if (typeof value !== "boolean") {
              pushIssue(issues, "error", "widgets", `Map label ${setting} setting must be a boolean.`, displayId);
            }
          }
          const rows = Array.isArray(label.rows) ? label.rows : [];
          if (!rows.length || rows.length > 8 || rows.some((row) => !isRecord(row))) {
            pushIssue(issues, "error", "widgets", "Map labels require between one and eight valid rows.", displayId);
          }
          for (const rowValue of rows) {
            if (!isRecord(rowValue)) continue;
            if (!["display-name", "property", "series", "time-series-property", "function", "linked-object-count"].includes(String(rowValue.type))) {
              pushIssue(issues, "error", "widgets", "Map label row type is unsupported.", displayId);
              continue;
            }
            if (
              (rowValue.type === "property" || rowValue.type === "series" || rowValue.type === "time-series-property")
              && !stringValue(rowValue.propertyId)
            ) {
              pushIssue(issues, "error", "widgets", "Map label property rows require a property id.", displayId);
            }
            if (rowValue.type === "function") {
              if (!isValidMapStyleValueSource(rowValue.valueSource, undefined, variablesById)
                || !isRecord(rowValue.valueSource)
                || rowValue.valueSource.type !== "function") {
                pushIssue(issues, "error", "widgets", "Map label Function row requires a valid Function source.", displayId);
              }
              await validateFunctionSource(
                rowValue.valueSource,
                "label",
                layerObjectTypeIds,
                displayId
              );
            }
            if (rowValue.type === "linked-object-count" && (
              !stringValue(rowValue.linkTypeId)
              || !stringValue(rowValue.linkedObjectTypeId)
              || !["incoming", "outgoing"].includes(String(rowValue.direction))
            )) {
              pushIssue(issues, "error", "widgets", "Map linked-object count rows require a link type, linked object type, and direction.", displayId);
            }
            if (rowValue.displayName !== undefined && !stringValue(rowValue.displayName)) {
              pushIssue(issues, "error", "widgets", "Map label row display names must be non-empty.", displayId);
            }
            if (rowValue.showTitle !== undefined && typeof rowValue.showTitle !== "boolean") {
              pushIssue(issues, "error", "widgets", "Map label row title setting must be a boolean.", displayId);
            }
          }
          const labelZoom = isRecord(label.zoom) ? label.zoom : undefined;
          if (label.zoom !== undefined && (
            !labelZoom
            || typeof labelZoom.min !== "number"
            || !Number.isFinite(labelZoom.min)
            || typeof labelZoom.max !== "number"
            || !Number.isFinite(labelZoom.max)
            || labelZoom.min < 0
            || labelZoom.max > 24
            || labelZoom.min >= labelZoom.max
          )) {
            pushIssue(issues, "error", "widgets", "Map label zoom requires an ordered range from 0 to 24.", displayId);
          }
          if (stringValue(display.labelPropertyId)) {
            pushIssue(issues, "error", "widgets", "Map labels must not configure both canonical rows and a legacy label property.", displayId);
          }
        }
        const markerShape = display.markerShape;
        if (markerShape !== undefined && (
          display.kind !== "point" || !["circle", "pin", "icon"].includes(String(markerShape))
        )) {
          pushIssue(issues, "error", "widgets", "Map marker shape is supported only by point displays.", displayId);
        }
        const iconSource = isRecord(display.iconSource) ? display.iconSource : undefined;
        if (display.iconSource !== undefined && (
          display.kind !== "point"
          || markerShape !== "icon"
          || !iconSource
          || !["object-default", "fixed", "property"].includes(String(iconSource.type))
          || (iconSource.type === "fixed" && ![
            "arrow-up", "circle", "diamond", "map-marker", "ship", "star"
          ].includes(String(iconSource.icon)))
          || (iconSource.type === "property" && !stringValue(iconSource.propertyId))
        )) {
          pushIssue(issues, "error", "widgets", "Map point icon source is invalid.", displayId);
        }
        const rotation = isRecord(display.rotation) ? display.rotation : undefined;
        if (display.rotation !== undefined && (
          display.kind !== "point"
          || markerShape !== "icon"
          || !rotation
          || !["automatic", "fixed", "value"].includes(String(rotation.mode))
        )) {
          pushIssue(issues, "error", "widgets", "Map icon rotation is invalid.", displayId);
        } else if (rotation?.mode === "fixed" && (
          typeof rotation.degrees !== "number" || !Number.isFinite(rotation.degrees)
        )) {
          pushIssue(issues, "error", "widgets", "Fixed Map icon rotation requires finite degrees.", displayId);
        } else if (rotation?.mode === "value") {
          if (!isValidMapRotationValueSource(rotation.valueSource, variablesById)) {
            pushIssue(issues, "error", "widgets", "Value-driven Map icon rotation requires a valid Property or Function source.", displayId);
          }
          await validateFunctionSource(
            rotation.valueSource,
            "numeric",
            layerObjectTypeIds,
            displayId
          );
          if (!["none", "scaled"].includes(String(rotation.mapping))) {
            pushIssue(issues, "error", "widgets", "Map icon rotation mapping is unsupported.", displayId);
          }
          if (rotation.mapping === "scaled" && (
            typeof rotation.inputMin !== "number"
            || !Number.isFinite(rotation.inputMin)
            || typeof rotation.inputMax !== "number"
            || !Number.isFinite(rotation.inputMax)
            || rotation.inputMin >= rotation.inputMax
            || typeof rotation.outputMin !== "number"
            || !Number.isFinite(rotation.outputMin)
            || typeof rotation.outputMax !== "number"
            || !Number.isFinite(rotation.outputMax)
            || rotation.outputMin >= rotation.outputMax
          )) {
            pushIssue(issues, "error", "widgets", "Scaled Map icon rotation requires ordered finite input and output ranges.", displayId);
          }
        }
        const cluster = isRecord(display.cluster) ? display.cluster : undefined;
        if (display.cluster !== undefined && (
          display.kind !== "point" || markerShape === "icon" || !cluster || typeof cluster.enabled !== "boolean"
        )) {
          pushIssue(issues, "error", "widgets", "Map point clustering is invalid or incompatible with icon markers.", displayId);
        } else if (cluster) {
          const aggregation = cluster.aggregation ?? "count";
          if (!["count", "sum", "average"].includes(String(aggregation))) {
            pushIssue(issues, "error", "widgets", "Map cluster aggregation is unsupported.", displayId);
          }
          if (aggregation !== "count" && !stringValue(cluster.propertyId)) {
            pushIssue(issues, "error", "widgets", "Map cluster sum and average require a numeric property.", displayId);
          }
          if (cluster.radius !== undefined && (
            typeof cluster.radius !== "number" || !Number.isFinite(cluster.radius) || cluster.radius < 10 || cluster.radius > 100
          )) {
            pushIssue(issues, "error", "widgets", "Map cluster radius must be between 10 and 100 pixels.", displayId);
          }
          if (cluster.maxZoom !== undefined && (
            typeof cluster.maxZoom !== "number" || !Number.isFinite(cluster.maxZoom) || cluster.maxZoom < 0 || cluster.maxZoom > 24
          )) {
            pushIssue(issues, "error", "widgets", "Map cluster zoom must be between 0 and 24.", displayId);
          }
        }
        const heatmap = isRecord(display.heatmap) ? display.heatmap : undefined;
        if (display.kind === "heatmap" && !heatmap) {
          pushIssue(issues, "error", "widgets", "Map heatmap display requires a heatmap style.", displayId);
        } else if (display.heatmap !== undefined && (display.kind !== "heatmap" || !heatmap)) {
          pushIssue(issues, "error", "widgets", "Map heatmap style is supported only by heatmap displays.", displayId);
        } else if (heatmap) {
          if (heatmap.weightPropertyId !== undefined && !stringValue(heatmap.weightPropertyId)) {
            pushIssue(issues, "error", "widgets", "Map heatmap weight property must be non-empty.", displayId);
          }
          if (heatmap.intensity !== undefined && (
            typeof heatmap.intensity !== "number" || !Number.isFinite(heatmap.intensity) || heatmap.intensity < 0.1 || heatmap.intensity > 5
          )) {
            pushIssue(issues, "error", "widgets", "Map heatmap intensity must be between 0.1 and 5.", displayId);
          }
          if (heatmap.radius !== undefined && (
            typeof heatmap.radius !== "number" || !Number.isFinite(heatmap.radius) || heatmap.radius < 1 || heatmap.radius > 100
          )) {
            pushIssue(issues, "error", "widgets", "Map heatmap radius must be between 1 and 100 pixels.", displayId);
          }
        }
        const lineSegmentFieldsConfigured = display.sourceBindingId !== undefined
          || display.targetBindingId !== undefined
          || display.arrows !== undefined;
        if (display.kind === "line-segment") {
          const sourceBindingId = stringValue(display.sourceBindingId);
          const targetBindingId = stringValue(display.targetBindingId);
          if (!sourceBindingId || !targetBindingId || sourceBindingId === targetBindingId) {
            pushIssue(
              issues,
              "error",
              "widgets",
              "Map line segment display requires distinct source and target point bindings.",
              displayId
            );
          }
          if (display.arrows !== undefined && typeof display.arrows !== "boolean") {
            pushIssue(issues, "error", "widgets", "Map line segment arrows setting must be a boolean.", displayId);
          }
        } else if (lineSegmentFieldsConfigured) {
          pushIssue(issues, "error", "widgets", "Map line segment settings are supported only by line segment displays.", displayId);
        }
        if (display.kind === "h3-hexagon") {
          if (!stringValue(display.h3BindingId)) {
            pushIssue(issues, "error", "widgets", "Map H3 display requires a published H3 binding.", displayId);
          }
          if (display.fill !== undefined && typeof display.fill !== "boolean") {
            pushIssue(issues, "error", "widgets", "Map H3 fill setting must be a boolean.", displayId);
          }
        } else if (display.h3BindingId !== undefined || display.fill !== undefined) {
          pushIssue(issues, "error", "widgets", "Map H3 settings are supported only by H3 displays.", displayId);
        }
        const choroplethFieldsConfigured = display.regionPropertyId !== undefined
          || display.regionObjectTypeId !== undefined
          || display.regionIdentityPropertyId !== undefined
          || display.regionShapeBindingId !== undefined
          || display.value !== undefined
          || display.startColor !== undefined
          || display.endColor !== undefined
          || display.noDataColor !== undefined
          || display.strokeColor !== undefined;
        if (display.kind === "choropleth") {
          for (const [field, value] of [
            ["fact grouping property", display.regionPropertyId],
            ["region object type", display.regionObjectTypeId],
            ["region identity property", display.regionIdentityPropertyId],
            ["region shape binding", display.regionShapeBindingId]
          ] as const) {
            if (!stringValue(value)) {
              pushIssue(issues, "error", "widgets", `Map Choropleth ${field} is required.`, displayId);
            }
          }
          if (!normalizeWorkshopMapChoroplethValue(display.value)) {
            pushIssue(issues, "error", "widgets", "Map Choropleth value definition is invalid.", displayId);
          }
          for (const [field, value] of [
            ["start color", display.startColor],
            ["end color", display.endColor],
            ["no-data color", display.noDataColor],
            ["stroke color", display.strokeColor]
          ] as const) {
            if (typeof value !== "string" || !/^#[0-9a-f]{6}$/i.test(value)) {
              pushIssue(issues, "error", "widgets", `Map Choropleth ${field} must be a hex color.`, displayId);
            }
          }
        } else if (choroplethFieldsConfigured) {
          pushIssue(issues, "error", "widgets", "Map Choropleth settings are supported only by Choropleth displays.", displayId);
        }
        if (display.kind === "line-segment" || display.kind === "h3-hexagon" || display.kind === "choropleth") {
          if (display.width !== undefined && (
            typeof display.width !== "number"
            || !Number.isFinite(display.width)
            || display.width < 1
            || display.width > 20
          )) {
            pushIssue(issues, "error", "widgets", "Map line width must be between 1 and 20 pixels.", displayId);
          }
          if (display.strokeStyle !== undefined && ![
            "solid",
            "dashed",
            "dotted"
          ].includes(String(display.strokeStyle))) {
            pushIssue(issues, "error", "widgets", "Map stroke style is unsupported.", displayId);
          }
        } else if (display.width !== undefined || display.strokeStyle !== undefined) {
          pushIssue(issues, "error", "widgets", "Map line styling is supported only by line segment, H3, and Choropleth displays.", displayId);
        }
      }
    }
    const overlayValue = widget.configuration.mapOverlayLayers;
    if (overlayValue !== undefined && !Array.isArray(overlayValue)) {
      pushIssue(issues, "error", "widgets", "Map overlay layers configuration must be an array.", widget.id);
    }
    const overlayResourceIds = new Set<string>();
    for (const [index, candidate] of (Array.isArray(overlayValue) ? overlayValue : []).entries()) {
      const overlay = isRecord(candidate) ? candidate : undefined;
      const resourceId = stringValue(overlay?.resourceId);
      if (!overlay || !resourceId) {
        pushIssue(issues, "error", "widgets", `Map overlay layer ${index + 1} must reference a resourceId.`, widget.id);
        continue;
      }
      if (overlayResourceIds.has(resourceId)) {
        pushIssue(issues, "error", "widgets", "Map overlay layer resource references must be unique.", widget.id);
      }
      overlayResourceIds.add(resourceId);
      for (const [setting, value] of [
        ["visibility", overlay.visible],
        ["legend visibility", overlay.legendVisible],
      ] as const) {
        if (value !== undefined && typeof value !== "boolean") {
          pushIssue(issues, "error", "widgets", `Map overlay ${setting} setting must be a boolean.`, widget.id);
        }
      }
      if (
        overlay.opacity !== undefined
        && (
          typeof overlay.opacity !== "number"
          || !Number.isFinite(overlay.opacity)
          || overlay.opacity < 0
          || overlay.opacity > 1
        )
      ) {
        pushIssue(issues, "error", "widgets", "Map overlay opacity must be between 0 and 1.", widget.id);
      }
    }
    if (overlayResourceIds.size) {
      if (!options.projectId || !options.projects?.getResource) {
        pushIssue(
          issues,
          unavailableServiceSeverity(options),
          "widgets",
          "Map Layer resource service is unavailable; overlay references were not verified.",
          widget.id,
        );
      } else {
        for (const resourceId of overlayResourceIds) {
          try {
            const resource: PlatformProjectResourceRecord = (await options.projects.getResource(
              options.projectId,
              resourceId,
              options.projectAccess,
            )).resource;
            if (
              resource.projectId !== options.projectId
              || resource.resourceType !== MAP_LAYER_RESOURCE_TYPE
              || resource.status !== "active"
            ) {
              pushIssue(
                issues,
                "error",
                "widgets",
                "Map overlay must reference an active Map Layer in the Workshop project.",
                resourceId,
              );
            }
          } catch {
            pushIssue(
              issues,
              "error",
              "widgets",
              "Map overlay references a missing or inaccessible Map Layer.",
              resourceId,
            );
          }
        }
      }
    }
    const drawingValue = widget.configuration.mapDrawing;
    const drawing = isRecord(drawingValue) ? drawingValue : undefined;
    if (drawingValue !== undefined && !drawing) {
      pushIssue(issues, "error", "widgets", "Local Map drawing configuration must be an object.", widget.id);
      continue;
    }
    for (const [setting, value] of [
      ["drawing enablement", drawing?.enabled],
      ["single draw mode", drawing?.singleDrawMode],
      ["clear-after-operation", drawing?.clearShapesAfterOperation],
      ["antimeridian splitting", drawing?.splitOnAntimeridian],
      ["shape-based selection", drawing?.shapeBasedSelectionEnabled],
      ["Shape editing", drawing?.shapeEditingEnabled],
      ["geospatial object search", drawing?.geospatialObjectSearchEnabled],
      ["track search", drawing?.trackSearchEnabled],
      ["track breadcrumb filtering", drawing?.trackBreadcrumbFilterEnabled],
    ] as const) {
      if (value !== undefined && typeof value !== "boolean") {
        pushIssue(issues, "error", "widgets", `Local Map ${setting} setting must be a boolean.`, widget.id);
      }
    }
    if (drawing?.shapes !== undefined && (
      !Array.isArray(drawing.shapes)
      || drawing.shapes.some((shape) => !["point", "line", "polygon", "rectangle", "circle"].includes(String(shape)))
    )) {
      pushIssue(issues, "error", "widgets", "Local Map draw tools contain an unsupported shape.", widget.id);
    }
    if (drawing?.color !== undefined && !/^#[0-9a-f]{6}$/i.test(String(drawing.color))) {
      pushIssue(issues, "error", "widgets", "Local Map drawn Shape color must be a hexadecimal color.", widget.id);
    }
    if (drawing?.opacity !== undefined && (
      typeof drawing.opacity !== "number"
      || !Number.isFinite(drawing.opacity)
      || drawing.opacity < 0
      || drawing.opacity > 1
    )) {
      pushIssue(issues, "error", "widgets", "Local Map drawn Shape opacity must be between 0 and 1.", widget.id);
    }
    if (drawing?.outputType !== undefined && ![
      "geojson_feature",
      "geojson_geometry_collection",
      "geojson",
      "wkt",
    ].includes(String(drawing.outputType))) {
      pushIssue(issues, "error", "widgets", "Local Map Shape output type is unsupported.", widget.id);
    }
    const measurementsValue = drawing?.measurements;
    const measurements = isRecord(measurementsValue) ? measurementsValue : undefined;
    if (measurementsValue !== undefined && !measurements) {
      pushIssue(issues, "error", "widgets", "Local Map Shape measurements configuration must be an object.", widget.id);
    }
    for (const [measurement, mode] of [
      ["line", measurements?.line],
      ["polygon perimeter", measurements?.polygonPerimeter],
    ] as const) {
      if (mode !== undefined && (typeof mode !== "string" || !["none", "segments", "total"].includes(mode))) {
        pushIssue(issues, "error", "widgets", `Local Map ${measurement} measurement mode is unsupported.`, widget.id);
      }
    }
    for (const [setting, value] of [
      ["measurement enablement", measurements?.enabled],
      ["polygon area measurement", measurements?.polygonArea],
    ] as const) {
      if (value !== undefined && typeof value !== "boolean") {
        pushIssue(issues, "error", "widgets", `Local Map ${setting} setting must be a boolean.`, widget.id);
      }
    }
    for (const [output, binding] of [
      ["viewport bounds", widget.configuration.mapViewportBoundsBinding],
      ["drawn Shapes", drawing?.drawnShapesBinding],
      ["selected Shape", drawing?.selectedShapeBinding],
    ] as const) {
      if (binding === undefined) continue;
      const targetId = typeof binding === "string" && binding.startsWith("text-widget:")
        ? binding.slice("text-widget:".length)
        : "";
      if (!targetId || !textWidgetIds.has(targetId)) {
        pushIssue(
          issues,
          "error",
          "widgets",
          `Map ${output} references an unknown text input widget.`,
          widget.id,
        );
      }
    }
  }
}
