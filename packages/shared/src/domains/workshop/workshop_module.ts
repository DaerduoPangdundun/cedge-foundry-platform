export type WorkshopPrimitiveValueType =
  | "boolean"
  | "date"
  | "geo_point"
  | "geo_shape"
  | "numeric"
  | "string"
  | "timestamp";

export type WorkshopVariableType =
  | { kind: WorkshopPrimitiveValueType }
  | { kind: "array"; elementType: WorkshopPrimitiveValueType }
  | { kind: "object_set"; objectTypeIds: string[] }
  | { kind: "object_set_filter"; objectTypeIds: string[] }
  | { kind: "struct"; fields: WorkshopStructField[] }
  | { kind: "time_series_set"; objectTypeId: string; propertyId: string };

export interface WorkshopStructField {
  id: string;
  type: Exclude<WorkshopVariableType, { kind: "struct" }>;
}

export type WorkshopVariableRecomputePolicy =
  | "automatic"
  | "event_only"
  | "module_load_and_event";

export interface WorkshopModuleInterfaceSettings {
  enabled: boolean;
  direction: "input" | "input_output";
  displayName?: string;
  description?: string;
}

export interface WorkshopVariableSettings {
  externalId?: string;
  moduleInterface?: WorkshopModuleInterfaceSettings;
  routing?: boolean;
  stateSaving?: boolean;
  recompute?: WorkshopVariableRecomputePolicy;
  operationalRole?: "context" | "event" | "risk" | "focus" | "evidence" | "decision";
  requiredForPublish?: boolean;
}

export type WorkshopVariableDefinition =
  | WorkshopStaticVariableDefinition
  | WorkshopModuleInputVariableDefinition
  | WorkshopOntologyObjectSetVariableDefinition
  | WorkshopObjectSetFilterVariableDefinition
  | WorkshopFunctionVariableDefinition
  | WorkshopAggregationVariableDefinition
  | WorkshopObjectPropertyVariableDefinition
  | WorkshopTransformationVariableDefinition
  | WorkshopWidgetOutputVariableDefinition;

export interface WorkshopStaticVariableDefinition {
  kind: "static";
  value: unknown;
}

export interface WorkshopModuleInputVariableDefinition {
  kind: "module_input";
  defaultValue?: unknown;
}

export interface WorkshopOntologyObjectSetVariableDefinition {
  kind: "ontology_object_set";
  objectTypeIds: string[];
  savedObjectSetId?: string;
  /** Live membership is resolved from the project Ontology, without freezing a saved snapshot. */
  membershipMode?: "live" | "snapshot";
  baseVariableId?: string;
  filterVariableIds?: string[];
  filters?: WorkshopOntologyFilter[];
  searchAround?: WorkshopSearchAroundStep[];
}

export interface WorkshopOntologyFilter {
  propertyId: string;
  operator:
    | "equals"
    | "not_equals"
    | "in"
    | "not_in"
    | "contains"
    | "starts_with"
    | "greater_than"
    | "greater_than_or_equal"
    | "less_than"
    | "less_than_or_equal"
    | "is_null"
    | "is_not_null";
  value?: unknown;
  valueVariableId?: string;
}

export interface WorkshopSearchAroundStep {
  linkTypeId: string;
  direction: "outgoing" | "incoming";
  targetObjectTypeId: string;
}

export interface WorkshopObjectSetFilterVariableDefinition {
  kind: "object_set_filter";
  objectTypeIds: string[];
  filters?: WorkshopOntologyFilter[];
}

export interface WorkshopFunctionVariableDefinition {
  kind: "function";
  functionId: string;
  functionVersion?: string;
  functionVersionRange?: string;
  inputs: Record<string, string>;
}

export interface WorkshopAggregationVariableDefinition {
  kind: "aggregation";
  inputVariableId: string;
  operation: "count" | "sum" | "average" | "minimum" | "maximum" | "distinct";
  propertyId?: string;
}

export interface WorkshopObjectPropertyVariableDefinition {
  kind: "object_property";
  inputVariableId: string;
  propertyId: string;
}

export interface WorkshopTransformationVariableDefinition {
  kind: "transformation";
  operation:
    | "coalesce"
    | "concatenate"
    | "equals"
    | "filter"
    | "format"
    | "if_else"
    | "map"
    | "not"
    | "sort";
  inputVariableIds: string[];
  arguments?: Record<string, unknown>;
}

export interface WorkshopWidgetOutputVariableDefinition {
  kind: "widget_output";
  widgetId: string;
  outputId: string;
  defaultValue?: unknown;
}

export interface WorkshopVariable {
  id: string;
  name: string;
  type: WorkshopVariableType;
  definition: WorkshopVariableDefinition;
  settings?: WorkshopVariableSettings;
}

export interface WorkshopWidgetVariableBinding {
  variableId: string;
}

export interface WorkshopWidgetInstance {
  id: string;
  kind: string;
  name: string;
  inputs: Record<string, WorkshopWidgetVariableBinding>;
  outputs: Record<string, WorkshopWidgetVariableBinding>;
  configuration: Record<string, unknown>;
}

export interface WorkshopWidgetManifestPort {
  id: string;
  acceptedTypes: readonly WorkshopVariableType["kind"][];
  acceptedArrayElementTypes?: readonly WorkshopPrimitiveValueType[];
  required?: boolean;
  multiple?: boolean;
}

export interface WorkshopWidgetManifestDynamicPort
  extends Omit<WorkshopWidgetManifestPort, "id" | "required"> {
  idPrefix: string;
}

export function workshopWidgetPortAcceptsVariableType(
  port: WorkshopWidgetManifestPort,
  type: WorkshopVariableType
): boolean {
  if (!port.acceptedTypes.includes(type.kind)) return false;
  if (type.kind !== "array" || !port.acceptedArrayElementTypes?.length) return true;
  return port.acceptedArrayElementTypes.includes(type.elementType);
}

export interface WorkshopWidgetManifest {
  kind: string;
  displayName: string;
  inputs: readonly WorkshopWidgetManifestPort[];
  outputs: readonly WorkshopWidgetManifestPort[];
  dynamicInputs?: readonly WorkshopWidgetManifestDynamicPort[];
  dynamicOutputs?: readonly WorkshopWidgetManifestDynamicPort[];
  events: readonly string[];
  configurationSchema: Record<string, unknown>;
}

export function workshopWidgetManifestInputPort(
  manifest: WorkshopWidgetManifest,
  portId: string,
): WorkshopWidgetManifestPort | undefined {
  const declared = manifest.inputs.find((candidate) => candidate.id === portId);
  if (declared) return declared;
  const dynamic = manifest.dynamicInputs?.find((candidate) => (
    portId.startsWith(candidate.idPrefix)
    && portId.length > candidate.idPrefix.length
  ));
  return dynamic ? { ...dynamic, id: portId } : undefined;
}

export function workshopWidgetManifestOutputPort(
  manifest: WorkshopWidgetManifest,
  portId: string,
): WorkshopWidgetManifestPort | undefined {
  const declared = manifest.outputs.find((candidate) => candidate.id === portId);
  if (declared) return declared;
  const dynamic = manifest.dynamicOutputs?.find((candidate) => (
    portId.startsWith(candidate.idPrefix)
    && portId.length > candidate.idPrefix.length
  ));
  return dynamic ? { ...dynamic, id: portId } : undefined;
}

export type WorkshopLayoutNode =
  | WorkshopSectionLayoutNode
  | WorkshopContainerLayoutNode
  | WorkshopTabsLayoutNode
  | WorkshopLoopLayoutNode
  | WorkshopWidgetLayoutNode;

export interface WorkshopLayoutNodeBase {
  id: string;
  visibilityVariableId?: string;
}

export interface WorkshopSectionLayoutNode extends WorkshopLayoutNodeBase {
  kind: "section";
  title?: string;
  description?: string;
  collapsible?: boolean;
  collapsedVariableId?: string;
  content: WorkshopLayoutNode;
  style?: Record<string, unknown>;
}

export interface WorkshopContainerLayoutNode extends WorkshopLayoutNodeBase {
  kind: "container";
  direction: "columns" | "rows" | "flow" | "toolbar";
  children: WorkshopLayoutNode[];
  scroll?: boolean;
  gap?: number;
}

export interface WorkshopTabDefinition {
  id: string;
  title: string;
  content: WorkshopLayoutNode;
}

export interface WorkshopTabsLayoutNode extends WorkshopLayoutNodeBase {
  kind: "tabs";
  selectedTabVariableId: string;
  tabs: WorkshopTabDefinition[];
}

export interface WorkshopLoopLayoutNode extends WorkshopLayoutNodeBase {
  kind: "loop";
  collectionVariableId: string;
  itemVariableId: string;
  content: WorkshopLayoutNode;
  emptyContent?: WorkshopLayoutNode;
}

export interface WorkshopWidgetLayoutNode extends WorkshopLayoutNodeBase {
  kind: "widget";
  widgetId: string;
  width?: { mode: "absolute" | "flex"; value: number };
  height?: { mode: "absolute" | "auto" | "flex"; value?: number };
}

export interface WorkshopPageDefinition {
  id: string;
  title: string;
  externalId?: string;
  root: WorkshopLayoutNode;
}

export interface WorkshopOverlayDefinition {
  id: string;
  kind: "drawer" | "modal";
  title?: string;
  visibilityVariableId?: string;
  closeOnBackdrop?: boolean;
  content: WorkshopLayoutNode;
}

export interface WorkshopModuleLayout {
  header?: WorkshopLayoutNode;
  pages: WorkshopPageDefinition[];
  overlays: WorkshopOverlayDefinition[];
}

export type WorkshopEventTrigger =
  | { kind: "module_load" }
  | { kind: "widget"; widgetId: string; eventId: string }
  | { kind: "variable_change"; variableId: string }
  | { kind: "overlay_close"; overlayId: string };

export type WorkshopEventEffect =
  | { kind: "set_variable"; targetVariableId: string; sourceVariableId?: string; value?: unknown }
  | { kind: "reset_variable"; variableId: string }
  | { kind: "recompute_variable"; variableId: string }
  | { kind: "navigate_page"; pageId: string }
  | { kind: "set_overlay_visibility"; overlayId: string; visible: boolean }
  | { kind: "refresh_data" }
  | { kind: "execute_action"; actionTypeId: string; parameterBindings: Record<string, string> }
  | { kind: "open_resource"; resourceType: string; resourceIdVariableId?: string; resourceId?: string }
  | { kind: "open_workshop_module"; moduleId: string; variableMappings: Record<string, string> };

export interface WorkshopEventBinding {
  id: string;
  trigger: WorkshopEventTrigger;
  effects: WorkshopEventEffect[];
}

export interface WorkshopRoutingSettings {
  enabled: boolean;
  preservePage: boolean;
}

export interface WorkshopStateSavingSettings {
  enabled: boolean;
  preservePage: boolean;
  displayName?: string;
  displayNamePlural?: string;
  allowUserHome?: boolean;
  allowAnyProjectLocation?: boolean;
  locationShortcuts?: Array<{ id: string; displayName: string }>;
}

export interface WorkshopModuleSettings {
  defaultPageId: string;
  routing: WorkshopRoutingSettings;
  stateSaving: WorkshopStateSavingSettings;
  theme?: "light" | "dark" | "system";
}

export interface WorkshopModule {
  id: string;
  name: string;
  description?: string;
  variables: WorkshopVariable[];
  widgets: WorkshopWidgetInstance[];
  layout: WorkshopModuleLayout;
  events: WorkshopEventBinding[];
  settings: WorkshopModuleSettings;
}

export const WORKSHOP_LEGACY_MODULE_FIELDS = [
  "canvasSections",
  "dataSources",
  "hideDividers",
  "layoutDirection",
  "objectVariables",
  "placedWidgets"
] as const;

export function isWorkshopObjectSetVariable(variable: WorkshopVariable): boolean {
  return variable.type.kind === "object_set";
}

export function workshopVariableDependencies(variable: WorkshopVariable): string[] {
  const definition = variable.definition;
  if (definition.kind === "ontology_object_set") {
    return uniqueStrings([
      definition.baseVariableId,
      ...(definition.filterVariableIds ?? []),
      ...(definition.filters ?? []).map((filter) => filter.valueVariableId)
    ]);
  }
  if (definition.kind === "object_set_filter") {
    return uniqueStrings((definition.filters ?? []).map((filter) => filter.valueVariableId));
  }
  if (definition.kind === "function") return uniqueStrings(Object.values(definition.inputs));
  if (definition.kind === "aggregation" || definition.kind === "object_property") {
    return [definition.inputVariableId];
  }
  if (definition.kind === "transformation") return uniqueStrings(definition.inputVariableIds);
  return [];
}

export function workshopObjectSetVariables(module: WorkshopModule): WorkshopVariable[] {
  return module.variables.filter((variable) =>
    variable.type.kind === "object_set" || variable.type.kind === "object_set_filter"
  );
}

export function workshopObjectTypeIds(module: WorkshopModule): string[] {
  return uniqueStrings(workshopObjectSetVariables(module).flatMap((variable) =>
    variable.type.kind === "object_set" || variable.type.kind === "object_set_filter"
      ? variable.type.objectTypeIds
      : []
  ));
}

export function workshopSavedObjectSetIds(module: WorkshopModule): string[] {
  return uniqueStrings(module.variables.map((variable) =>
    variable.definition.kind === "ontology_object_set"
      ? variable.definition.savedObjectSetId
      : undefined
  ));
}

export function workshopActionTypeIds(module: WorkshopModule): string[] {
  return uniqueStrings([
    ...module.widgets.flatMap((widget) => [
      stringProperty(widget.configuration, "actionId"),
      stringProperty(widget.configuration, "actionTypeId"),
      ...stringArrayProperty(widget.configuration, "mapAvailableActionIds"),
      ...stringArrayProperty(widget.configuration, "vertexAvailableActionIds")
    ]),
    ...module.events.flatMap((event) => event.effects.map((effect) =>
      effect.kind === "execute_action" ? effect.actionTypeId : undefined
    ))
  ]);
}

export function workshopFunctionIds(module: WorkshopModule): string[] {
  return uniqueStrings([
    ...module.variables.map((variable) =>
      variable.definition.kind === "function" ? variable.definition.functionId : undefined
    ),
    ...module.widgets.map((widget) => stringProperty(widget.configuration, "functionId"))
  ]);
}

export function workshopLayoutSectionCount(module: WorkshopModule): number {
  let sections = 0;
  for (const page of module.layout.pages) visitLayout(page.root, (node) => {
    if (node.kind === "section") sections += 1;
  });
  if (module.layout.header) visitLayout(module.layout.header, (node) => {
    if (node.kind === "section") sections += 1;
  });
  for (const overlay of module.layout.overlays) visitLayout(overlay.content, (node) => {
    if (node.kind === "section") sections += 1;
  });
  return sections;
}

export function visitWorkshopLayout(
  module: WorkshopModule,
  visitor: (node: WorkshopLayoutNode) => void
): void {
  if (module.layout.header) visitLayout(module.layout.header, visitor);
  module.layout.pages.forEach((page) => visitLayout(page.root, visitor));
  module.layout.overlays.forEach((overlay) => visitLayout(overlay.content, visitor));
}

function visitLayout(node: WorkshopLayoutNode, visitor: (node: WorkshopLayoutNode) => void): void {
  visitor(node);
  if (node.kind === "section") return visitLayout(node.content, visitor);
  if (node.kind === "container") return node.children.forEach((child) => visitLayout(child, visitor));
  if (node.kind === "tabs") return node.tabs.forEach((tab) => visitLayout(tab.content, visitor));
  if (node.kind === "loop") {
    visitLayout(node.content, visitor);
    if (node.emptyContent) visitLayout(node.emptyContent, visitor);
  }
}

function stringProperty(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function stringArrayProperty(record: Record<string, unknown>, key: string): string[] {
  const value = record[key];
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string" && Boolean(entry.trim()))
    : [];
}

function uniqueStrings(values: Array<string | undefined>): string[] {
  return [...new Set(values.filter((value): value is string => Boolean(value)))];
}
