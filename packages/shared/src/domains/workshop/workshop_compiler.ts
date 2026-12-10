import {
  WORKSHOP_LEGACY_MODULE_FIELDS,
  workshopVariableDependencies,
  type WorkshopEventBinding,
  type WorkshopEventEffect,
  type WorkshopLayoutNode,
  type WorkshopModule,
  type WorkshopVariable,
  type WorkshopWidgetInstance,
  type WorkshopWidgetManifest,
  workshopWidgetManifestInputPort,
  workshopWidgetManifestOutputPort,
  workshopWidgetPortAcceptsVariableType
} from "./workshop_module.js";
import {
  isMachineryWidgetSettings,
  machineryRootProcessInputPortId,
} from "../../machinery.js";

export type WorkshopCompilationIssueSeverity = "error" | "warning";

export interface WorkshopCompilationIssue {
  severity: WorkshopCompilationIssueSeverity;
  code: string;
  path: string;
  message: string;
}

export interface WorkshopCompiledEventPlan {
  id: string;
  effects: WorkshopEventEffect[];
}

export interface WorkshopCompiledModule {
  module: WorkshopModule;
  variableOrder: string[];
  variableDependencies: Record<string, string[]>;
  variableConsumers: Record<string, string[]>;
  pageDemand: Record<string, string[]>;
  eventPlans: Record<string, WorkshopCompiledEventPlan>;
}

export interface WorkshopCompilationResult {
  ok: boolean;
  issues: WorkshopCompilationIssue[];
  compiled?: WorkshopCompiledModule;
}

export class WorkshopCompilationError extends Error {
  readonly issues: WorkshopCompilationIssue[];

  constructor(issues: WorkshopCompilationIssue[]) {
    super(issues.map((issue) => `${issue.path}: ${issue.message}`).join("\n"));
    this.name = "WorkshopCompilationError";
    this.issues = issues;
  }
}

export function compileWorkshopModule(
  module: WorkshopModule,
  manifests: readonly WorkshopWidgetManifest[] = []
): WorkshopCompiledModule {
  const result = validateAndCompileWorkshopModule(module, manifests);
  if (!result.ok || !result.compiled) throw new WorkshopCompilationError(result.issues);
  return result.compiled;
}

export function validateAndCompileWorkshopModule(
  module: WorkshopModule,
  manifests: readonly WorkshopWidgetManifest[] = []
): WorkshopCompilationResult {
  const issues: WorkshopCompilationIssue[] = [];
  rejectLegacyFields(module, issues);

  const variablesById = uniqueById(module.variables, "variables", issues);
  const widgetsById = uniqueById(module.widgets, "widgets", issues);
  const pagesById = uniqueById(module.layout.pages, "layout.pages", issues);
  const overlaysById = uniqueById(module.layout.overlays, "layout.overlays", issues);
  uniqueById(module.events, "events", issues);

  validateVariableSettings(module.variables, issues);
  const dependencies = validateVariableDependencies(module.variables, variablesById, issues);
  const variableOrder = topologicalVariableOrder(module.variables, dependencies, issues);
  const consumers = variableConsumers(module.variables, dependencies);
  validateVariableDefinitions(module.variables, widgetsById, issues);
  validateWidgets(module.widgets, variablesById, manifests, issues);
  validateLayout(module, widgetsById, variablesById, issues);
  validateEvents(module.events, widgetsById, variablesById, pagesById, overlaysById, issues);
  validateSettings(module, pagesById, issues);

  if (issues.some((issue) => issue.severity === "error")) return { ok: false, issues };

  return {
    ok: true,
    issues,
    compiled: {
      module,
      variableOrder,
      variableDependencies: Object.fromEntries(dependencies),
      variableConsumers: Object.fromEntries(consumers),
      pageDemand: compilePageDemand(module, dependencies, widgetsById),
      eventPlans: Object.fromEntries(module.events.map((event) => [
        event.id,
        { id: event.id, effects: event.effects.map((effect) => ({ ...effect })) }
      ]))
    }
  };
}

export function assertCanonicalWorkshopModuleInput(value: unknown): asserts value is WorkshopModule {
  if (!isRecord(value)) throw new WorkshopCompilationError([issue("module", "module.invalid", "Workshop module must be an object.")]);
  const legacyField = WORKSHOP_LEGACY_MODULE_FIELDS.find((field) => field in value);
  if (legacyField) {
    throw new WorkshopCompilationError([
      issue(`module.${legacyField}`, "module.legacy_field", `Legacy Workshop field ${legacyField} is not accepted by the main module contract.`)
    ]);
  }
  for (const field of ["id", "name", "variables", "widgets", "layout", "events", "settings"] as const) {
    if (!(field in value)) {
      throw new WorkshopCompilationError([
        issue(`module.${field}`, "module.missing_field", `Workshop module is missing ${field}.`)
      ]);
    }
  }
}

function rejectLegacyFields(module: WorkshopModule, issues: WorkshopCompilationIssue[]): void {
  const record = module as unknown as Record<string, unknown>;
  for (const field of WORKSHOP_LEGACY_MODULE_FIELDS) {
    if (field in record) {
      issues.push(issue(`module.${field}`, "module.legacy_field", `Legacy Workshop field ${field} is not accepted by the main module contract.`));
    }
  }
}

function validateVariableSettings(variables: WorkshopVariable[], issues: WorkshopCompilationIssue[]): void {
  const externalIds = new Map<string, string>();
  variables.forEach((variable, index) => {
    const settings = variable.settings;
    const externalId = settings?.externalId?.trim();
    const usesExternalId = Boolean(settings?.moduleInterface?.enabled || settings?.routing || settings?.stateSaving);
    if (usesExternalId && !externalId) {
      issues.push(issue(
        `variables[${index}].settings.externalId`,
        "variable.external_id_required",
        "Module interface, routing, and state saving variables require an externalId."
      ));
    }
    if (!externalId) return;
    const existing = externalIds.get(externalId);
    if (existing) {
      issues.push(issue(
        `variables[${index}].settings.externalId`,
        "variable.external_id_duplicate",
        `externalId ${externalId} is already used by variable ${existing}.`
      ));
      return;
    }
    externalIds.set(externalId, variable.id);
  });
}

function validateVariableDependencies(
  variables: WorkshopVariable[],
  variablesById: Map<string, WorkshopVariable>,
  issues: WorkshopCompilationIssue[]
): Map<string, string[]> {
  return new Map(variables.map((variable, index) => {
    const dependencies = workshopVariableDependencies(variable);
    for (const dependencyId of dependencies) {
      if (!variablesById.has(dependencyId)) {
        issues.push(issue(
          `variables[${index}].definition`,
          "variable.dependency_missing",
          `Variable ${variable.id} references unknown variable ${dependencyId}.`
        ));
      }
      if (dependencyId === variable.id) {
        issues.push(issue(
          `variables[${index}].definition`,
          "variable.self_dependency",
          `Variable ${variable.id} cannot depend on itself.`
        ));
      }
    }
    return [variable.id, dependencies] as const;
  }));
}

function validateVariableDefinitions(
  variables: WorkshopVariable[],
  widgetsById: Map<string, WorkshopWidgetInstance>,
  issues: WorkshopCompilationIssue[]
): void {
  variables.forEach((variable, index) => {
    const definition = variable.definition;
    if (definition.kind === "ontology_object_set" && variable.type.kind !== "object_set") {
      issues.push(issue(`variables[${index}].type`, "variable.type_mismatch", "Ontology ObjectSet definitions require object_set variable type."));
    }
    if (definition.kind === "object_set_filter" && variable.type.kind !== "object_set_filter") {
      issues.push(issue(`variables[${index}].type`, "variable.type_mismatch", "ObjectSet filter definitions require object_set_filter variable type."));
    }
    if (definition.kind === "widget_output" && !widgetsById.has(definition.widgetId)) {
      issues.push(issue(
        `variables[${index}].definition.widgetId`,
        "variable.widget_missing",
        `Widget output variable ${variable.id} references unknown widget ${definition.widgetId}.`
      ));
    }
  });
}

function validateWidgets(
  widgets: WorkshopWidgetInstance[],
  variablesById: Map<string, WorkshopVariable>,
  manifests: readonly WorkshopWidgetManifest[],
  issues: WorkshopCompilationIssue[]
): void {
  const manifestsByKind = new Map(manifests.map((manifest) => [manifest.kind, manifest]));
  widgets.forEach((widget, index) => {
    const manifest = manifestsByKind.get(widget.kind);
    if (manifests.length && !manifest) {
      issues.push(issue(`widgets[${index}].kind`, "widget.manifest_missing", `Widget kind ${widget.kind} has no registered manifest.`));
      return;
    }
    if (manifest) validateWidgetConfiguration(widget, index, manifest, issues);
    for (const [portId, binding] of Object.entries(widget.inputs)) {
      const variable = variablesById.get(binding.variableId);
      if (!variable) {
        issues.push(issue(`widgets[${index}].inputs.${portId}`, "widget.variable_missing", `Input ${portId} references unknown variable ${binding.variableId}.`));
        continue;
      }
      const port = manifest
        ? workshopWidgetManifestInputPort(manifest, portId)
        : undefined;
      if (manifest && !port) {
        issues.push(issue(`widgets[${index}].inputs.${portId}`, "widget.port_missing", `Input port ${portId} is not declared by ${widget.kind}.`));
      } else if (port && !workshopWidgetPortAcceptsVariableType(port, variable.type)) {
        issues.push(issue(`widgets[${index}].inputs.${portId}`, "widget.port_type", `Input ${portId} does not accept ${variable.type.kind}.`));
      }
    }
    for (const [portId, binding] of Object.entries(widget.outputs)) {
      const variable = variablesById.get(binding.variableId);
      if (!variable) {
        issues.push(issue(`widgets[${index}].outputs.${portId}`, "widget.variable_missing", `Output ${portId} references unknown variable ${binding.variableId}.`));
        continue;
      }
      const port = manifest
        ? workshopWidgetManifestOutputPort(manifest, portId)
        : undefined;
      if (manifest && !port) {
        issues.push(issue(`widgets[${index}].outputs.${portId}`, "widget.port_missing", `Output port ${portId} is not declared by ${widget.kind}.`));
      } else if (port && !workshopWidgetPortAcceptsVariableType(port, variable.type)) {
        issues.push(issue(`widgets[${index}].outputs.${portId}`, "widget.port_type", `Output ${portId} does not accept ${variable.type.kind}.`));
      }
    }
    for (const port of manifest?.inputs ?? []) {
      if (port.required && !widget.inputs[port.id]) {
        issues.push(issue(`widgets[${index}].inputs.${port.id}`, "widget.port_required", `Required input ${port.id} is not bound.`));
      }
    }
    for (const port of manifest?.outputs ?? []) {
      if (port.required && !widget.outputs[port.id]) {
        issues.push(issue(`widgets[${index}].outputs.${port.id}`, "widget.port_required", `Required output ${port.id} is not bound.`));
      }
    }
  });
}

function validateWidgetConfiguration(
  widget: WorkshopWidgetInstance,
  index: number,
  manifest: WorkshopWidgetManifest,
  issues: WorkshopCompilationIssue[]
): void {
  if (widget.kind === "machineryOverview") {
    if (typeof widget.configuration.machineryResourceId !== "string"
      || !widget.configuration.machineryResourceId.trim()) {
      issues.push(issue(
        `widgets[${index}].configuration.machineryResourceId`,
        "widget.configuration_required",
        "Machinery Overview requires a Machinery graph resource.",
      ));
    }
    if (!isMachineryWidgetSettings(widget.configuration.machinerySettings)) {
      issues.push(issue(
        `widgets[${index}].configuration.machinerySettings`,
        "widget.configuration_type",
        "Machinery Overview requires complete typed analysis settings.",
      ));
    }
    const rootProcessObjectIds = widget.configuration.machineryRootProcessObjectIds;
    if (!Array.isArray(rootProcessObjectIds)
      || !rootProcessObjectIds.length
      || !rootProcessObjectIds.every((value) => typeof value === "string" && value.trim())
      || new Set(rootProcessObjectIds).size !== rootProcessObjectIds.length) {
      issues.push(issue(
        `widgets[${index}].configuration.machineryRootProcessObjectIds`,
        "widget.configuration_type",
        "Machinery Overview requires the exact, unique root process Object identifiers from its graph.",
      ));
    } else {
      for (const processObjectId of rootProcessObjectIds) {
        const portId = machineryRootProcessInputPortId(processObjectId);
        if (!widget.inputs[portId]) {
          issues.push(issue(
            `widgets[${index}].inputs.${portId}`,
            "widget.port_required",
            `Root process ${processObjectId} requires an ObjectSet input.`,
          ));
        }
      }
      const expectedPorts = new Set(rootProcessObjectIds.map(machineryRootProcessInputPortId));
      for (const portId of Object.keys(widget.inputs)) {
        if (portId.startsWith("root:") && !expectedPorts.has(portId)) {
          issues.push(issue(
            `widgets[${index}].inputs.${portId}`,
            "widget.port_missing",
            `Root input ${portId} does not belong to the configured Machinery graph.`,
          ));
        }
      }
    }
  }
  for (const [field, rule] of Object.entries(manifest.configurationSchema)) {
    const value = widget.configuration[field];
    if (value === undefined) continue;
    const valid = rule === "boolean"
      ? typeof value === "boolean"
      : rule === "string"
        ? typeof value === "string"
        : rule === "number"
          ? typeof value === "number" && Number.isFinite(value)
          : rule === "array"
            ? Array.isArray(value)
          : Array.isArray(rule)
            ? rule.includes(value)
            : true;
    if (!valid) {
      issues.push(issue(
        `widgets[${index}].configuration.${field}`,
        "widget.configuration_type",
        `Configuration ${field} is invalid for ${widget.kind}.`
      ));
    }
  }
}

function validateLayout(
  module: WorkshopModule,
  widgetsById: Map<string, WorkshopWidgetInstance>,
  variablesById: Map<string, WorkshopVariable>,
  issues: WorkshopCompilationIssue[]
): void {
  const layoutIds = new Set<string>();
  const validateNode = (node: WorkshopLayoutNode, path: string): void => {
    if (layoutIds.has(node.id)) {
      issues.push(issue(`${path}.id`, "layout.id_duplicate", `Layout node id ${node.id} must be unique.`));
    }
    layoutIds.add(node.id);
    validateBooleanVariable(node.visibilityVariableId, `${path}.visibilityVariableId`, variablesById, issues);
    if (node.kind === "widget") {
      if (!widgetsById.has(node.widgetId)) {
        issues.push(issue(`${path}.widgetId`, "layout.widget_missing", `Layout references unknown widget ${node.widgetId}.`));
      }
      return;
    }
    if (node.kind === "section") {
      validateBooleanVariable(node.collapsedVariableId, `${path}.collapsedVariableId`, variablesById, issues);
      validateNode(node.content, `${path}.content`);
      return;
    }
    if (node.kind === "container") {
      node.children.forEach((child, index) => validateNode(child, `${path}.children[${index}]`));
      return;
    }
    if (node.kind === "tabs") {
      validateStringVariable(node.selectedTabVariableId, `${path}.selectedTabVariableId`, variablesById, issues);
      uniqueById(node.tabs, `${path}.tabs`, issues);
      node.tabs.forEach((tab, index) => validateNode(tab.content, `${path}.tabs[${index}].content`));
      return;
    }
    if (node.kind === "loop") {
      if (!variablesById.has(node.collectionVariableId)) {
        issues.push(issue(`${path}.collectionVariableId`, "layout.variable_missing", `Loop collection variable ${node.collectionVariableId} does not exist.`));
      }
      if (!variablesById.has(node.itemVariableId)) {
        issues.push(issue(`${path}.itemVariableId`, "layout.variable_missing", `Loop item variable ${node.itemVariableId} does not exist.`));
      }
      validateNode(node.content, `${path}.content`);
      if (node.emptyContent) validateNode(node.emptyContent, `${path}.emptyContent`);
    }
  };

  if (module.layout.header) validateNode(module.layout.header, "layout.header");
  module.layout.pages.forEach((page, index) => validateNode(page.root, `layout.pages[${index}].root`));
  module.layout.overlays.forEach((overlay, index) => {
    validateBooleanVariable(overlay.visibilityVariableId, `layout.overlays[${index}].visibilityVariableId`, variablesById, issues);
    validateNode(overlay.content, `layout.overlays[${index}].content`);
  });
}

function validateEvents(
  events: WorkshopEventBinding[],
  widgetsById: Map<string, WorkshopWidgetInstance>,
  variablesById: Map<string, WorkshopVariable>,
  pagesById: Map<string, { id: string }>,
  overlaysById: Map<string, { id: string }>,
  issues: WorkshopCompilationIssue[]
): void {
  events.forEach((event, eventIndex) => {
    const path = `events[${eventIndex}]`;
    if (!event.effects.length) issues.push(issue(`${path}.effects`, "event.effects_empty", "Event bindings require at least one effect."));
    if (event.trigger.kind === "widget" && !widgetsById.has(event.trigger.widgetId)) {
      issues.push(issue(`${path}.trigger.widgetId`, "event.widget_missing", `Event references unknown widget ${event.trigger.widgetId}.`));
    }
    if (event.trigger.kind === "variable_change" && !variablesById.has(event.trigger.variableId)) {
      issues.push(issue(`${path}.trigger.variableId`, "event.variable_missing", `Event references unknown variable ${event.trigger.variableId}.`));
    }
    if (event.trigger.kind === "overlay_close" && !overlaysById.has(event.trigger.overlayId)) {
      issues.push(issue(`${path}.trigger.overlayId`, "event.overlay_missing", `Event references unknown overlay ${event.trigger.overlayId}.`));
    }
    event.effects.forEach((effect, effectIndex) => {
      const effectPath = `${path}.effects[${effectIndex}]`;
      for (const variableId of effectVariableIds(effect)) {
        if (!variablesById.has(variableId)) {
          issues.push(issue(effectPath, "event.variable_missing", `Event effect references unknown variable ${variableId}.`));
        }
      }
      if (effect.kind === "navigate_page" && !pagesById.has(effect.pageId)) {
        issues.push(issue(`${effectPath}.pageId`, "event.page_missing", `Event effect references unknown page ${effect.pageId}.`));
      }
      if (effect.kind === "set_overlay_visibility" && !overlaysById.has(effect.overlayId)) {
        issues.push(issue(`${effectPath}.overlayId`, "event.overlay_missing", `Event effect references unknown overlay ${effect.overlayId}.`));
      }
    });
  });
}

function validateSettings(
  module: WorkshopModule,
  pagesById: Map<string, { id: string }>,
  issues: WorkshopCompilationIssue[]
): void {
  if (!pagesById.has(module.settings.defaultPageId)) {
    issues.push(issue("settings.defaultPageId", "settings.page_missing", `Default page ${module.settings.defaultPageId} does not exist.`));
  }
  const pageExternalIds = new Set<string>();
  module.layout.pages.forEach((page, index) => {
    if (!page.externalId) return;
    if (pageExternalIds.has(page.externalId)) {
      issues.push(issue(`layout.pages[${index}].externalId`, "page.external_id_duplicate", `Page externalId ${page.externalId} must be unique.`));
    }
    pageExternalIds.add(page.externalId);
  });
}

function topologicalVariableOrder(
  variables: WorkshopVariable[],
  dependencies: Map<string, string[]>,
  issues: WorkshopCompilationIssue[]
): string[] {
  const order: string[] = [];
  const permanent = new Set<string>();
  const temporary = new Set<string>();
  const stack: string[] = [];
  const visit = (variableId: string): void => {
    if (permanent.has(variableId)) return;
    if (temporary.has(variableId)) {
      const cycleStart = stack.indexOf(variableId);
      const cycle = [...stack.slice(cycleStart), variableId];
      issues.push(issue("variables", "variable.dependency_cycle", `Variable dependency cycle: ${cycle.join(" -> ")}.`));
      return;
    }
    temporary.add(variableId);
    stack.push(variableId);
    for (const dependencyId of dependencies.get(variableId) ?? []) {
      if (dependencies.has(dependencyId)) visit(dependencyId);
    }
    stack.pop();
    temporary.delete(variableId);
    permanent.add(variableId);
    order.push(variableId);
  };
  for (const variable of variables) visit(variable.id);
  return order;
}

function variableConsumers(
  variables: WorkshopVariable[],
  dependencies: Map<string, string[]>
): Map<string, string[]> {
  const consumers = new Map(variables.map((variable) => [variable.id, [] as string[]]));
  for (const [variableId, dependencyIds] of dependencies) {
    for (const dependencyId of dependencyIds) consumers.get(dependencyId)?.push(variableId);
  }
  return consumers;
}

function compilePageDemand(
  module: WorkshopModule,
  dependencies: Map<string, string[]>,
  widgetsById: Map<string, WorkshopWidgetInstance>
): Record<string, string[]> {
  const demandClosure = (roots: Set<string>): string[] => {
    const demanded = new Set<string>();
    const visit = (variableId: string): void => {
      if (demanded.has(variableId)) return;
      demanded.add(variableId);
      for (const dependencyId of dependencies.get(variableId) ?? []) visit(dependencyId);
    };
    roots.forEach(visit);
    return [...demanded];
  };
  return Object.fromEntries(module.layout.pages.map((page) => {
    const variables = new Set<string>();
    collectLayoutVariableDemand(page.root, widgetsById, variables);
    return [page.id, demandClosure(variables)];
  }));
}

function collectLayoutVariableDemand(
  node: WorkshopLayoutNode,
  widgetsById: Map<string, WorkshopWidgetInstance>,
  demand: Set<string>
): void {
  if (node.visibilityVariableId) demand.add(node.visibilityVariableId);
  if (node.kind === "widget") {
    const widget = widgetsById.get(node.widgetId);
    Object.values(widget?.inputs ?? {}).forEach((binding) => demand.add(binding.variableId));
    return;
  }
  if (node.kind === "section") {
    if (node.collapsedVariableId) demand.add(node.collapsedVariableId);
    collectLayoutVariableDemand(node.content, widgetsById, demand);
    return;
  }
  if (node.kind === "container") {
    node.children.forEach((child) => collectLayoutVariableDemand(child, widgetsById, demand));
    return;
  }
  if (node.kind === "tabs") {
    demand.add(node.selectedTabVariableId);
    node.tabs.forEach((tab) => collectLayoutVariableDemand(tab.content, widgetsById, demand));
    return;
  }
  demand.add(node.collectionVariableId);
  collectLayoutVariableDemand(node.content, widgetsById, demand);
  if (node.emptyContent) collectLayoutVariableDemand(node.emptyContent, widgetsById, demand);
}

function effectVariableIds(effect: WorkshopEventEffect): string[] {
  if (effect.kind === "set_variable") return [effect.targetVariableId, effect.sourceVariableId].filter((value): value is string => Boolean(value));
  if (effect.kind === "reset_variable" || effect.kind === "recompute_variable") return [effect.variableId];
  if (effect.kind === "execute_action") return Object.values(effect.parameterBindings);
  if (effect.kind === "open_resource") return effect.resourceIdVariableId ? [effect.resourceIdVariableId] : [];
  if (effect.kind === "open_workshop_module") return Object.values(effect.variableMappings);
  return [];
}

function validateBooleanVariable(
  variableId: string | undefined,
  path: string,
  variablesById: Map<string, WorkshopVariable>,
  issues: WorkshopCompilationIssue[]
): void {
  validateVariableType(variableId, path, "boolean", variablesById, issues);
}

function validateStringVariable(
  variableId: string | undefined,
  path: string,
  variablesById: Map<string, WorkshopVariable>,
  issues: WorkshopCompilationIssue[]
): void {
  validateVariableType(variableId, path, "string", variablesById, issues);
}

function validateVariableType(
  variableId: string | undefined,
  path: string,
  expectedType: WorkshopVariable["type"]["kind"],
  variablesById: Map<string, WorkshopVariable>,
  issues: WorkshopCompilationIssue[]
): void {
  if (!variableId) return;
  const variable = variablesById.get(variableId);
  if (!variable) {
    issues.push(issue(path, "layout.variable_missing", `Layout references unknown variable ${variableId}.`));
  } else if (variable.type.kind !== expectedType) {
    issues.push(issue(path, "layout.variable_type", `Layout requires a ${expectedType} variable; ${variableId} is ${variable.type.kind}.`));
  }
}

function uniqueById<T extends { id: string }>(
  values: T[],
  path: string,
  issues: WorkshopCompilationIssue[]
): Map<string, T> {
  const byId = new Map<string, T>();
  values.forEach((value, index) => {
    if (!value.id?.trim()) {
      issues.push(issue(`${path}[${index}].id`, "id.required", "A non-empty id is required."));
    } else if (byId.has(value.id)) {
      issues.push(issue(`${path}[${index}].id`, "id.duplicate", `Duplicate id ${value.id}.`));
    } else {
      byId.set(value.id, value);
    }
  });
  return byId;
}

function issue(path: string, code: string, message: string): WorkshopCompilationIssue {
  return { severity: "error", code, path, message };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
