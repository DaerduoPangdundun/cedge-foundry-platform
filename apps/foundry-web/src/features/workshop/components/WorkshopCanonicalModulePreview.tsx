import {
  previewPropertyKeys,
  previewPropertyLabel,
  formatPreviewValue,
  formatPreviewMetricValue,
  configurationString,
  configurationStringArray,
  configurationStringRecord,
  configurationNumber,
  message,
  mapActionParameterValues,
} from "./workshopCanonicalPreviewFormatting";
import { Button, ButtonGroup, Callout, Card, Icon, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import {
  createWorkshopRuntimeState,
  type WorkshopCompiledModule,
  type WorkshopDraftPayload,
  type WorkshopEventTrigger,
  type WorkshopLayoutNode,
  type WorkshopRuntimeState,
  type WorkshopVariable,
  type WorkshopWidgetInstance,
} from "#shared/workshop";
import type { PlatformObjectRecord } from "#shared/objects";
import { filterWorkshopCollection } from "../model/workshopCollectionFilter";
import {
  isMachineryWidgetSettings,
  machineryProcessObjectIdFromRootInputPort,
  machineryProcessObjectIdsFromOutputPorts,
  machineryProcessOutputPortId,
  type MachineryRuntimeProcessOutputResponse,
} from "#shared/machinery";
import type { ActionType } from "../../../shared/types";
import type { WorkshopResourceBinding } from "../model";
import type {
  PlacedWidget,
  WorkshopRuntimeObject,
  WorkshopRuntimeObjectSets,
} from "../workshopTypes";
import {
  workshopPlatformRecordFromRuntimeObject,
  workshopRuntimeObjectFromPlatformRecord,
} from "../model/workshopObjectRuntime";
import { mergeMachineryRuntimeObjectSetPage } from "../model/workshopRuntimeObjectSetPagination";
import { workshopLiveFilter } from "../model/workshopLiveQuery";
import { startWorkshopLiveRefresh } from "../model/workshopLiveRefresh";
import { executeWorkshopCanonicalEvent } from "../model/workshopCanonicalEventRuntime";
import {
  isWorkshopTemporalRuntimeUpdate,
  workshopTemporalOutputValue,
} from "../model/workshopCanonicalMapRuntime";
import {
  loadWorkshopCanonicalObjectType,
  loadWorkshopLiveObjectType,
  loadWorkshopSavedObjectSet,
  runWorkshopWidget,
} from "../clients/workshopClient";
import { WorkshopMachineryOverviewWidget } from "./WorkshopMachineryOverviewWidget";
import { queryMachineryRuntimeProcessOutput } from "../../machinery/services/machineryResourceClient";
import { WorkshopCanonicalMapPreview } from "./WorkshopCanonicalMapPreview";
import {
  isCanonicalStandardWidget,
  WorkshopCanonicalStandardWidgetPreview,
} from "./WorkshopCanonicalStandardWidgetPreview";
import { WorkshopCanonicalActionWidgetPreview } from "./WorkshopCanonicalActionWidgetPreview";
import { WorkshopNestedPreviewTabs } from "./WorkshopNestedPreviewTabs";
import { WorkshopRuntimePageTabs } from "./WorkshopRuntimePageTabs";
import { useI18n } from "../../../i18n/context";
import { EditableWorkshopSection, WorkshopLayoutEditing } from "./WorkshopLayoutEditing";

export function ModulePreview({ actionTypes, binding, compiled, module, onPageIdChange, onWidgetSelect, onLayoutUpdate, pageId, projectId, selectedWidgetId, variablesById }: {
  onLayoutUpdate?: (change: (draft: WorkshopDraftPayload) => WorkshopDraftPayload) => void;
  actionTypes: ActionType[];
  binding: WorkshopResourceBinding | null;
  compiled?: WorkshopCompiledModule;
  module: WorkshopDraftPayload;
  onPageIdChange: (pageId: string) => void;
  onWidgetSelect?: (widgetId: string) => void;
  pageId: string;
  projectId: string;
  selectedWidgetId: string | null;
  variablesById: Map<string, WorkshopVariable>;
}) {
  const i18n = useI18n();
  const [runtimeObjectSets, setRuntimeObjectSets] = useState<WorkshopRuntimeObjectSets>({});
  const [loadingObjectSetId, setLoadingObjectSetId] = useState<string | null>(null);
  const [runtimeValueOverrides, setRuntimeValueOverrides] = useState<Record<string, unknown>>({});
  const [runtimeRefreshRevision, setRuntimeRefreshRevision] = useState(0);
  const eventRuntimeStateRef = useRef<WorkshopRuntimeState | null>(null);
  const moduleLoadKeyRef = useRef<string | null>(null);
  const visibleLayerObjectsRef = useRef(new Map<string, Map<string, WorkshopRuntimeObject[]>>());
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const refreshingRef = useRef(false);
  const refreshStateRef = useRef({ runtimeObjectSets, loadingObjectSetId });
  refreshStateRef.current = { runtimeObjectSets, loadingObjectSetId };
  const staticRuntimeValues = useMemo(() => Object.fromEntries(
    module.variables.flatMap((variable) => {
      if (variable.definition.kind === "static") {
        return [[variable.id, variable.definition.value] as const];
      }
      if (variable.definition.kind === "module_input") {
        return [[variable.id, variable.definition.defaultValue] as const];
      }
      if (variable.definition.kind === "widget_output") {
        return [[variable.id, variable.definition.defaultValue] as const];
      }
      return [];
    })
  ), [module.variables]);
  const runtimeValues = useMemo(
    () => ({ ...staticRuntimeValues, ...runtimeValueOverrides }),
    [runtimeValueOverrides, staticRuntimeValues]
  );

  const objectSetSourceKey = module.variables.map((variable) => {
    const definition = variable.definition;
    return definition.kind === "ontology_object_set"
      ? `${variable.id}:${definition.membershipMode ?? "snapshot"}:${definition.savedObjectSetId ?? definition.objectTypeIds.join(",")}:${JSON.stringify([definition, (definition.filters ?? []).map(filter => filter.valueVariableId ? runtimeValues[filter.valueVariableId] : filter.value)])}`
      : "";
  }).filter(Boolean).sort().join("\u0000");
  const hasLiveSource = module.variables.some(variable => variable.definition.kind === "ontology_object_set"
    && variable.definition.membershipMode === "live" && !variable.definition.savedObjectSetId);
  useEffect(() => {
    if (!projectId || !hasLiveSource) return;
    return startWorkshopLiveRefresh({
      canRefresh: () => {
        if (document.hidden || refreshingRef.current || refreshStateRef.current.loadingObjectSetId) return false;
        const focused = document.activeElement;
        if (focused instanceof HTMLElement && (focused.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(focused.tagName))) return false;
        // Keep selected objects, action forms and expanded result pages stable while in use.
        return !Object.values(refreshStateRef.current.runtimeObjectSets).some(set =>
          (set.source.kind === "widget_materialized" && set.records.length > 0)
          || (set.source.kind === "live_ontology" && set.records.length > 200));
      },
      refresh: () => setRuntimeRefreshRevision(revision => revision + 1),
    });
  }, [projectId, objectSetSourceKey, hasLiveSource]);

  useEffect(() => {
    eventRuntimeStateRef.current = compiled ? createWorkshopRuntimeState(compiled.module) : null;
  }, [compiled]);

  useEffect(() => {
    setRuntimeValueOverrides({});
    visibleLayerObjectsRef.current.clear();
  }, [binding?.resourceId, module.id]);

  useEffect(() => {
    if (!projectId || !objectSetSourceKey) {
      setRuntimeObjectSets({});
      setRuntimeError(projectId ? null : i18n.t("workshop.preview.selectProjectBeforeObjects"));
      return;
    }
    const controller = new AbortController();
    refreshingRef.current = true;
    const sources = module.variables.flatMap((variable) => {
      const definition = variable.definition;
      if (
        variable.type.kind !== "object_set" ||
        definition.kind !== "ontology_object_set" ||
        !definition.objectTypeIds.length
      ) return [];
      return [{
        variableId: variable.id,
        definition,
        objectSetId: definition.savedObjectSetId,
        live: definition.membershipMode === "live",
        objectTypeIds: definition.objectTypeIds,
      }];
    });
    setRuntimeError(null);
    void Promise.all(sources.map(async (source) => {
      try {
        if (source.live && !source.objectSetId && source.objectTypeIds.length === 1) {
          const objectTypeId = source.objectTypeIds[0]!;
          const filterExpression = workshopLiveFilter(source.definition, runtimeValues);
          const response = await loadWorkshopLiveObjectType({ objectTypeId, projectId, filterExpression, signal: controller.signal });
          return { variableId: source.variableId, error: null, objectSet: {
            objectTypeId, records: response.items.map(workshopRuntimeObjectFromPlatformRecord),
            total: response.total, totalMode: response.totalMode ?? "lower_bound" as const,
            hasMore: Boolean(response.page.nextCursor),
            ...(response.page.nextCursor ? { nextCursor: response.page.nextCursor } : {}),
            source: { kind: "live_ontology" as const, projectId, objectTypeId, ...(filterExpression ? { filterExpression } : {}) },
          } };
        }
        if (source.objectSetId && binding) {
          const response = await loadWorkshopSavedObjectSet({
            binding,
            objectSetId: source.objectSetId,
            signal: controller.signal,
          });
          return {
            variableId: source.variableId,
            objectSet: {
              objectTypeId: response.objectSet.objectTypeId ?? response.objectSet.query.objectTypeId ?? "unknown",
              records: response.records.map(workshopRuntimeObjectFromPlatformRecord),
              total: response.objectSet.total,
              totalMode: response.objectSet.objectIdsTotalMode ?? "exact" as const,
              hasMore: response.objectSet.objectIdsHasMore ?? false,
              ...(response.objectSet.nextObjectIdsCursor ? { nextCursor: response.objectSet.nextObjectIdsCursor } : {}),
              source: {
                kind: "saved_object_set" as const,
                objectSetId: response.objectSet.objectSetId,
                membershipVersion: response.objectSet.membershipVersion,
              },
            },
            error: null,
          };
        }
        const responses = await Promise.all(source.objectTypeIds.map((objectTypeId) => (
          loadWorkshopCanonicalObjectType({ objectTypeId, projectId, signal: controller.signal })
        )));
        const records = responses.flatMap((response) => response.items.map(workshopRuntimeObjectFromPlatformRecord));
        return {
          variableId: source.variableId,
          objectSet: {
            objectTypeId: source.objectTypeIds[0] ?? "unknown",
            records,
            total: responses.reduce((sum, response) => sum + response.total, 0),
            totalMode: responses.some((response) => response.totalMode !== "exact") ? "lower_bound" as const : "exact" as const,
            hasMore: responses.some((response) => response.page.nextCursor !== null),
            source: { kind: "widget_materialized" as const },
          },
          error: null,
        };
      } catch (cause) {
        if (controller.signal.aborted) throw cause;
        return { variableId: source.variableId, objectSet: null, error: message(cause, i18n.t("workshop.operationFailed")) };
      }
    })).then((loaded) => {
      if (controller.signal.aborted) return;
      const nextObjectSets: WorkshopRuntimeObjectSets = {};
      const failures: string[] = [];
      for (const result of loaded) {
        if (result.objectSet) nextObjectSets[result.variableId] = result.objectSet;
        if (result.error) failures.push(`${result.variableId}: ${result.error}`);
      }
      setRuntimeObjectSets(nextObjectSets);
      setRuntimeError(failures.length ? failures.join("\n") : null);
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setRuntimeError(message(cause, i18n.t("workshop.operationFailed")));
    }).finally(() => { if (!controller.signal.aborted) refreshingRef.current = false; });
    return () => { controller.abort(); refreshingRef.current = false; };
  }, [binding?.projectId, binding?.resourceId, i18n, objectSetSourceKey, projectId, runtimeRefreshRevision]);

  const page = module.layout.pages.find((candidate) => candidate.id === pageId)
    ?? module.layout.pages[0];

  function publishWidgetOutput(
    widget: WorkshopWidgetInstance,
    records: PlatformObjectRecord[],
    portId?: string
  ): void {
    const selectedOutput = (portId ? widget.outputs[portId] : undefined)
      ?? widget.outputs.selected_objects
      ?? widget.outputs.active_object
      ?? Object.values(widget.outputs)[0];
    if (!selectedOutput) return;
    const outputVariable = variablesById.get(selectedOutput.variableId);
    const outputObjectTypeIds = outputVariable?.type.kind === "object_set"
      ? outputVariable.type.objectTypeIds
      : [];
    setRuntimeObjectSets((current) => ({
      ...current,
      [selectedOutput.variableId]: {
        objectTypeId: records[0]?.objectTypeId
          ?? outputObjectTypeIds[0]
          ?? "unknown",
        records: records.map(workshopRuntimeObjectFromPlatformRecord),
        total: records.length,
        totalMode: "exact",
        hasMore: false,
        source: { kind: "widget_materialized" },
      },
    }));
  }

  function publishWidgetObjectSetOutput(
    variableId: string,
    records: PlatformObjectRecord[]
  ): void {
    const outputVariable = variablesById.get(variableId);
    const outputObjectTypeIds = outputVariable?.type.kind === "object_set"
      ? outputVariable.type.objectTypeIds
      : [];
    setRuntimeObjectSets((current) => ({
      ...current,
      [variableId]: {
        objectTypeId: records[0]?.objectTypeId ?? outputObjectTypeIds[0] ?? "unknown",
        records: records.map(workshopRuntimeObjectFromPlatformRecord),
        total: records.length,
        totalMode: "exact",
        hasMore: false,
        source: { kind: "widget_materialized" },
      },
    }));
  }

  function publishWidgetValue(
    widget: WorkshopWidgetInstance,
    portId: string,
    value: unknown
  ): void {
    const variableIds = new Set([
      widget.inputs[portId]?.variableId,
      widget.outputs[portId]?.variableId
    ].filter((variableId): variableId is string => Boolean(variableId)));
    if (!variableIds.size) return;
    const updates = Object.fromEntries([...variableIds].map((variableId) => {
      const variable = variablesById.get(variableId);
      return [
        variableId,
        isWorkshopTemporalRuntimeUpdate(value) && variable
          ? workshopTemporalOutputValue(variable, value.timestamp)
          : value
      ];
    }));
    const changedVariableIds = Object.entries(updates)
      .filter(([variableId, nextValue]) => !Object.is(runtimeValues[variableId], nextValue))
      .map(([variableId]) => variableId);
    if (!changedVariableIds.length) return;
    setRuntimeValueOverrides((current) => {
      if (Object.entries(updates).every(([variableId, nextValue]) => (
        Object.is(current[variableId], nextValue)
      ))) return current;
      return { ...current, ...updates };
    });
    for (const variableId of changedVariableIds) {
      executeEventTrigger({ kind: "variable_change", variableId }, variableId);
    }
  }

  function executeEventTrigger(trigger: WorkshopEventTrigger, eventLabel: string): void {
    if (!compiled) return;
    const execution = executeWorkshopCanonicalEvent({
      compiled,
      currentPageId: pageId,
      runtimeValues,
      state: eventRuntimeStateRef.current ?? createWorkshopRuntimeState(compiled.module),
      trigger
    });
    eventRuntimeStateRef.current = execution.state;
    onPageIdChange(execution.state.activePageId);
    if (execution.refreshRequested) setRuntimeRefreshRevision((current) => current + 1);
    if (execution.touchedVariableIds.length) {
      setRuntimeValueOverrides((current) => {
        const next = { ...current };
        let changed = false;
        for (const variableId of execution.touchedVariableIds) {
          const value = execution.state.variables[variableId]?.value;
          if (value === undefined) {
            if (Object.prototype.hasOwnProperty.call(next, variableId)) {
              delete next[variableId];
              changed = true;
            }
          } else if (!Object.is(next[variableId], value)) {
            next[variableId] = value;
            changed = true;
          }
        }
        return changed ? next : current;
      });
    }
    if (execution.unsupportedCommands.length) {
      setRuntimeError(i18n.t("workshop.preview.unsupportedCommands", {
        event: eventLabel,
        commands: execution.unsupportedCommands.join(", "),
      }));
    }
  }

  function publishWidgetEvent(widget: WorkshopWidgetInstance, eventId: string): void {
    executeEventTrigger({
      kind: "widget",
      widgetId: widget.id,
      eventId,
    }, eventId);
  }

  async function runMapCreatedAction(widget: WorkshopWidgetInstance, savedMapRid: string): Promise<void> {
    const actionId = typeof widget.configuration.mapCreatedActionId === "string"
      ? widget.configuration.mapCreatedActionId.trim()
      : "";
    if (!actionId) return;
    if (!binding) {
      setRuntimeError(i18n.t("workshop.preview.mapCreatedWithoutBinding"));
      return;
    }
    const parameterId = typeof widget.configuration.mapCreatedActionSavedMapRidParameterId === "string"
      ? widget.configuration.mapCreatedActionSavedMapRidParameterId.trim()
      : "";
    const action = actionTypes.find((candidate) => candidate.id === actionId);
    if (!action) {
      setRuntimeError(i18n.t("workshop.preview.mapActionUnavailable", { id: actionId }));
      return;
    }
    try {
      const input = mapActionParameterValues(
        widget.configuration.mapActionParameterBindings,
        action.id,
        runtimeValues,
      );
      if (parameterId) input[parameterId] = savedMapRid;
      await runWorkshopWidget({
        actionId: action.id,
        binding,
        draftId: module.id,
        input,
        widgetId: widget.id,
      });
      publishWidgetEvent(widget, "action_applied");
    } catch (cause: unknown) {
      setRuntimeError(i18n.t("workshop.preview.actionFailed", { message: message(cause, i18n.t("workshop.operationFailed")) }));
    }
  }

  useEffect(() => {
    if (!compiled) return;
    const key = `${module.id}:${binding?.resourceId ?? ""}`;
    if (moduleLoadKeyRef.current === key) return;
    moduleLoadKeyRef.current = key;
    executeEventTrigger({ kind: "module_load" }, "module_load");
  }, [binding?.resourceId, compiled, module.id]);

  function publishMachineryOutput(
    widget: WorkshopWidgetInstance,
    output: MachineryRuntimeProcessOutputResponse,
  ): void {
    const target = widget.outputs[output.outputPortId];
    if (!target) return;
    setRuntimeObjectSets((current) => ({
      ...current,
      [target.variableId]: {
        objectTypeId: output.objectTypeId,
        records: output.items.map(workshopRuntimeObjectFromPlatformRecord),
        total: output.total,
        totalMode: output.totalMode,
        hasMore: output.page.nextCursor !== null,
        ...(output.page.nextCursor ? { nextCursor: output.page.nextCursor } : {}),
        source: {
          kind: "machinery_process_output",
          projectId: output.projectId,
          machineryResourceId: output.machineryResourceId,
          query: output.query,
        },
      },
    }));
  }

  async function loadMoreObjectSet(variableId: string): Promise<void> {
    const objectSet = runtimeObjectSets[variableId];
    if (objectSet?.source.kind === "live_ontology" && objectSet.hasMore && objectSet.nextCursor && !loadingObjectSetId) {
      const expected = objectSet;
      setLoadingObjectSetId(variableId);
      setRuntimeError(null);
      try {
        const output = await loadWorkshopLiveObjectType({ ...objectSet.source, cursor: objectSet.nextCursor });
        if (output.page.nextCursor === objectSet.nextCursor) throw new Error("Object pagination did not advance");
        setRuntimeObjectSets(current => {
          if (current[variableId] !== expected) return current;
          const records = new Map(expected.records.map(record => [record.id, record]));
          for (const record of output.items.map(workshopRuntimeObjectFromPlatformRecord)) records.set(record.id, record);
          return { ...current, [variableId]: { ...expected, records: [...records.values()], total: output.total,
            totalMode: output.totalMode ?? "lower_bound", hasMore: Boolean(output.page.nextCursor), nextCursor: output.page.nextCursor ?? undefined } };
        });
      } catch (cause) { setRuntimeError(message(cause, i18n.t("workshop.operationFailed"))); }
      finally { setLoadingObjectSetId(null); }
      return;
    }
    if (!objectSet?.hasMore || !objectSet.nextCursor
      || objectSet.source.kind !== "machinery_process_output"
      || loadingObjectSetId) return;
    const requestedCursor = objectSet.nextCursor;
    const { rootInputs, processObjectId, ...query } = objectSet.source.query;
    setLoadingObjectSetId(variableId);
    setRuntimeError(null);
    try {
      const output = await queryMachineryRuntimeProcessOutput(
        objectSet.source.projectId,
        objectSet.source.machineryResourceId,
        Object.fromEntries(rootInputs.map((input) => [input.processObjectId, input.objectSetId])),
        processObjectId,
        { ...query, cursor: requestedCursor, limit: 1_000 },
      );
      setRuntimeObjectSets((current) => {
        const existing = current[variableId];
        if (!existing || existing.source.kind !== "machinery_process_output"
          || existing.nextCursor !== requestedCursor) return current;
        return {
          ...current,
          [variableId]: mergeMachineryRuntimeObjectSetPage(existing, output, requestedCursor),
        };
      });
    } catch (cause: unknown) {
      setRuntimeError(message(cause, i18n.t("workshop.operationFailed")));
    } finally {
      setLoadingObjectSetId(null);
    }
  }

  function publishWidgetLayerOutput(
    widget: WorkshopWidgetInstance,
    portId: string,
    layerId: string,
    records: WorkshopRuntimeObject[]
  ): void {
    const layerOutputs = visibleLayerObjectsRef.current.get(widget.id) ?? new Map();
    layerOutputs.set(layerId, records);
    visibleLayerObjectsRef.current.set(widget.id, layerOutputs);
    const uniqueRecords = new Map(
      [...layerOutputs.values()].flat().map((record) => [
        `${record.objectTypeId}:${record.id}`,
        record
      ])
    );
    publishWidgetOutput(
      widget,
      [...uniqueRecords.values()].map(workshopPlatformRecordFromRuntimeObject),
      portId
    );
  }

  return <WorkshopLayoutEditing.Provider value={onLayoutUpdate}><div className={`workshop-native-canonical__runtime-canvas${runtimeError ? " has-runtime-error" : ""}`}>
    <WorkshopRuntimePageTabs
      activePageId={page?.id}
      label={i18n.t("workshop.pages.label")}
      onPageIdChange={onPageIdChange}
      pages={module.layout.pages}
    />
    {runtimeError ? <Callout intent="warning">{runtimeError}</Callout> : null}
    {page ? <div
      aria-labelledby={`workshop-runtime-page-tab-${page.id}`}
      className={`workshop-page ${page.root.kind === "container" ? page.root.direction : "columns"}`}
      id={`workshop-runtime-page-panel-${page.id}`}
      role="tabpanel"
    >
      <header className="workshop-runtime-page-header">
        <h1>{page.title || i18n.t("workshop.page")}</h1>
      </header>
      <PreviewNode
        actionTypes={actionTypes}
        binding={binding}
        module={module}
        node={page.root}
        loadingObjectSetId={loadingObjectSetId}
        onWidgetSelect={onWidgetSelect}
        projectId={projectId}
        runtimeObjectSets={runtimeObjectSets}
        runtimeValues={runtimeValues}
        selectedWidgetId={selectedWidgetId}
        variablesById={variablesById}
        onMachineryOutput={publishMachineryOutput}
        onLoadMoreObjectSet={loadMoreObjectSet}
        onWidgetOutput={publishWidgetOutput}
        onWidgetLayerOutput={publishWidgetLayerOutput}
        onWidgetObjectSetOutput={publishWidgetObjectSetOutput}
        onWidgetEvent={publishWidgetEvent}
        onWidgetValue={publishWidgetValue}
        onMapCreatedAction={runMapCreatedAction}
      />
    </div> : <Callout intent="warning">{i18n.t("workshop.preview.noPageConfigured")}</Callout>}
  </div></WorkshopLayoutEditing.Provider>;
}

interface PreviewNodeProps {
  actionTypes: ActionType[];
  binding: WorkshopResourceBinding | null;
  loadingObjectSetId: string | null;
  module: WorkshopDraftPayload;
  node: WorkshopLayoutNode;
  onMachineryOutput: (
    widget: WorkshopWidgetInstance,
    output: MachineryRuntimeProcessOutputResponse,
  ) => void;
  onLoadMoreObjectSet: (variableId: string) => Promise<void>;
  onWidgetOutput: (widget: WorkshopWidgetInstance, records: PlatformObjectRecord[], portId?: string) => void;
  onWidgetLayerOutput: (
    widget: WorkshopWidgetInstance,
    portId: string,
    layerId: string,
    records: WorkshopRuntimeObject[]
  ) => void;
  onWidgetObjectSetOutput: (variableId: string, records: PlatformObjectRecord[]) => void;
  onWidgetSelect?: (widgetId: string) => void;
  onWidgetEvent: (widget: WorkshopWidgetInstance, eventId: string) => void;
  onWidgetValue: (widget: WorkshopWidgetInstance, portId: string, value: unknown) => void;
  onMapCreatedAction: (widget: WorkshopWidgetInstance, savedMapRid: string) => Promise<void>;
  projectId: string;
  runtimeObjectSets: WorkshopRuntimeObjectSets;
  runtimeValues: Record<string, unknown>;
  selectedWidgetId: string | null;
  variablesById: Map<string, WorkshopVariable>;
}

function PreviewNode({ actionTypes, binding, loadingObjectSetId, module, node, onLoadMoreObjectSet, onMachineryOutput, onMapCreatedAction, onWidgetEvent, onWidgetLayerOutput, onWidgetObjectSetOutput, onWidgetOutput, onWidgetSelect, onWidgetValue, projectId, runtimeObjectSets, runtimeValues, selectedWidgetId, variablesById }: PreviewNodeProps): JSX.Element | null {
  const i18n = useI18n();
  if (node.kind === "widget") {
    const widget = module.widgets.find((candidate) => candidate.id === node.widgetId);
    if (!widget) return <Callout intent="danger">{i18n.t("workshop.preview.unknownWidget", { id: node.widgetId })}</Callout>;
    const wrapWidget = (content: JSX.Element): JSX.Element => <PreviewWidgetFrame
      onSelect={onWidgetSelect ? () => onWidgetSelect(widget.id) : undefined}
      selected={Boolean(onWidgetSelect) && selectedWidgetId === widget.id}
      widget={widget}
    >{content}</PreviewWidgetFrame>;
    if (widget.kind === "machineryOverview") {
      const configuration = widget.configuration;
      const rootProcessVariableIds = Object.fromEntries(Object.entries(widget.inputs).flatMap(
        ([portId, binding]) => {
          const processObjectId = machineryProcessObjectIdFromRootInputPort(portId);
          return processObjectId ? [[processObjectId, binding.variableId]] : [];
        },
      ));
      const projectedWidget: PlacedWidget = {
        id: widget.id,
        canonicalName: widget.name,
        kind: "machineryOverview",
        sectionId: "canonical-preview",
        machineryRootProcessVariableIds: rootProcessVariableIds,
        machineryRootProcessObjectIds: Array.isArray(configuration.machineryRootProcessObjectIds)
          ? configuration.machineryRootProcessObjectIds.filter(
              (value): value is string => typeof value === "string" && Boolean(value.trim()),
            )
          : [],
        ...(typeof configuration.machineryResourceId === "string"
          ? { machineryResourceId: configuration.machineryResourceId }
          : {}),
        ...(isMachineryWidgetSettings(configuration.machinerySettings)
          ? { machinerySettings: configuration.machinerySettings }
          : {}),
      };
      const boundOutputProcessObjectIds = machineryProcessObjectIdsFromOutputPorts(
        Object.keys(widget.outputs),
      );
      return wrapWidget(<WorkshopMachineryOverviewWidget
        projectId={projectId}
        boundOutputProcessObjectIds={boundOutputProcessObjectIds}
        rootObjectSetIds={Object.fromEntries(Object.entries(rootProcessVariableIds).flatMap(
          ([processObjectId, variableId]) => {
            const definition = variablesById.get(variableId)?.definition;
            return definition?.kind === "ontology_object_set" && definition.savedObjectSetId
              ? [[processObjectId, definition.savedObjectSetId] as const]
              : [];
          },
        ))}
        widget={projectedWidget}
        onOutputs={(outputsByProcessObject) => {
          for (const [processObjectId, output] of Object.entries(outputsByProcessObject)) {
            const portId = machineryProcessOutputPortId(processObjectId);
            if (widget.outputs[portId]) onMachineryOutput(widget, output);
          }
        }}
      />);
    }
    if (widget.kind === "map") {
      return wrapWidget(<WorkshopCanonicalMapPreview
        module={module}
        onLayerObjectOutput={(portId, layerId, records) => onWidgetLayerOutput(
          widget,
          portId,
          layerId,
          records
        )}
        onLayerVariableOutput={onWidgetObjectSetOutput}
        onObjectOutput={(portId, records) => onWidgetOutput(widget, records, portId)}
        onMapCreatedAction={(savedMapRid) => onMapCreatedAction(widget, savedMapRid)}
        onEvent={(eventId) => onWidgetEvent(widget, eventId)}
        onValueOutput={(portId, value) => onWidgetValue(widget, portId, value)}
        projectId={projectId}
        runtimeObjectSets={runtimeObjectSets}
        runtimeValues={runtimeValues}
        widget={widget}
      />);
    }
    if (widget.kind === "actionForm" || widget.kind === "buttonGroup") {
      const inputVariableId = widget.inputs.objects?.variableId;
      const records = inputVariableId ? runtimeObjectSets[inputVariableId]?.records ?? [] : [];
      return wrapWidget(<Card className="workshop-canonical__preview-widget workshop-canonical__standard-widget-card">
        <WorkshopCanonicalActionWidgetPreview
          actionTypes={actionTypes}
          binding={binding}
          draftId={module.id}
          onEvent={(eventId) => onWidgetEvent(widget, eventId)}
          onObjectOutput={(portId, outputRecords) => onWidgetOutput(widget, outputRecords.map(workshopPlatformRecordFromRuntimeObject), portId)}
          records={records}
          widget={widget}
        />
      </Card>);
    }
    if (isCanonicalStandardWidget(widget.kind)) {
      const firstInputVariableId = Object.values(widget.inputs)[0]?.variableId;
      const records = firstInputVariableId ? runtimeObjectSets[firstInputVariableId]?.records ?? [] : [];
      const inputValue = widget.inputs.value?.variableId
        ? runtimeValues[widget.inputs.value.variableId]
        : firstInputVariableId
          ? runtimeValues[firstInputVariableId]
          : undefined;
      return wrapWidget(<Card className="workshop-canonical__preview-widget workshop-canonical__standard-widget-card">
        <WorkshopCanonicalStandardWidgetPreview
          binding={binding}
          inputValue={inputValue}
          onEvent={(eventId) => onWidgetEvent(widget, eventId)}
          onObjectOutput={(portId, outputRecords) => onWidgetOutput(
            widget,
            outputRecords.map(workshopPlatformRecordFromRuntimeObject),
            portId,
          )}
          onValueOutput={(portId, value) => onWidgetValue(widget, portId, value)}
          projectId={projectId}
          records={records}
          widget={widget}
        />
      </Card>);
    }
    if (widget.kind === "metricCard") {
      const inputVariableId = widget.inputs.value?.variableId;
      const objectSet = inputVariableId ? runtimeObjectSets[inputVariableId] : undefined;
      const value = objectSet
        ? objectSet.total
        : inputVariableId
          ? runtimeValues[inputVariableId]
          : undefined;
      return wrapWidget(<PreviewMetricCard
        label={configurationString(widget.configuration.label)
          ?? (inputVariableId ? variablesById.get(inputVariableId)?.name ?? widget.name : widget.name)}
        name={widget.name}
        precision={configurationNumber(widget.configuration.precision, 0, 12)}
        prefix={configurationString(widget.configuration.prefix) ?? ""}
        suffix={configurationString(widget.configuration.suffix) ?? ""}
        value={value}
      />);
    }
    if (widget.kind === "objectList" || widget.kind === "objectTable") {
      const inputVariableId = widget.inputs.objects?.variableId;
      const objectSet = inputVariableId ? runtimeObjectSets[inputVariableId] : undefined;
      const sourceRecords = objectSet?.records ?? [];
      const filter = widget.inputs.filter?.variableId ? runtimeValues[widget.inputs.filter.variableId] : undefined;
      const records = filterWorkshopCollection(sourceRecords, filter);
      return wrapWidget(<PreviewObjectCollection
        hasMore={objectSet?.hasMore ?? false}
        kind={widget.kind}
        loading={loadingObjectSetId === inputVariableId}
        name={widget.name}
        emptyMessage={configurationString(widget.configuration.emptyMessage) ?? i18n.t("workshop.preview.noGovernedObjects")}
        onLoadMore={inputVariableId ? () => void onLoadMoreObjectSet(inputVariableId) : undefined}
        onSelect={(record) => onWidgetOutput(widget, [workshopPlatformRecordFromRuntimeObject(record)])}
        pageSize={configurationNumber(widget.configuration.pageSize, 1, 100) ?? 12}
        propertyLabels={configurationStringRecord(widget.configuration.propertyLabels)}
        propertyKeys={configurationStringArray(widget.configuration.propertyKeys)}
        records={records}
        total={records === sourceRecords ? objectSet?.total ?? 0 : records.length}
      />);
    }
    if (widget.kind === "objectDetail") {
      const inputVariableId = widget.inputs.object?.variableId;
      const record = inputVariableId ? runtimeObjectSets[inputVariableId]?.records[0] : undefined;
      return wrapWidget(<PreviewObjectDetail
        emptyMessage={configurationString(widget.configuration.emptyMessage) ?? i18n.t("workshop.preview.noSelectedObject")}
        name={widget.name}
        propertyLabels={configurationStringRecord(widget.configuration.propertyLabels)}
        propertyKeys={configurationStringArray(widget.configuration.propertyKeys)}
        record={record}
      />);
    }
    if (widget.kind === "relationshipGraph") {
      const inputVariableId = widget.inputs.objects?.variableId;
      const records = inputVariableId ? runtimeObjectSets[inputVariableId]?.records ?? [] : [];
      return wrapWidget(<PreviewRelationshipGraph
        emptyMessage={configurationString(widget.configuration.emptyMessage) ?? i18n.t("workshop.preview.noGraphObjects")}
        maxNodes={configurationNumber(widget.configuration.maxNodes, 1, 50) ?? 6}
        name={widget.name}
        onSelect={(record) => onWidgetOutput(widget, [workshopPlatformRecordFromRuntimeObject(record)])}
        records={records}
      />);
    }
    return wrapWidget(<Card className="workshop-canonical__preview-widget"><strong>{widget.name}</strong><div>{widget.kind}</div><div>{Object.entries(widget.inputs).map(([port, portBinding]) => `${port} → ${variablesById.get(portBinding.variableId)?.name ?? portBinding.variableId}`).join(" · ")}</div></Card>);
  }
  const nestedPreviewProps = {
    actionTypes,
    binding,
    loadingObjectSetId,
    module,
    onLoadMoreObjectSet,
    onMachineryOutput,
    onMapCreatedAction,
    onWidgetEvent,
    onWidgetLayerOutput,
    onWidgetObjectSetOutput,
    onWidgetOutput,
    onWidgetSelect,
    onWidgetValue,
    projectId,
    runtimeObjectSets,
    runtimeValues,
    selectedWidgetId,
    variablesById
  };
  if (node.kind === "section") return <EditableWorkshopSection node={node}><PreviewNode {...nestedPreviewProps} node={node.content} /></EditableWorkshopSection>;
  if (node.kind === "container") return <div className={`workshop-canonical__preview-container workshop-canonical__preview-container--${node.direction}`}>{node.children.map((child) => <PreviewNode {...nestedPreviewProps} key={child.id} node={child} />)}</div>;
  if (node.kind === "tabs") return <WorkshopNestedPreviewTabs
    emptyMessage={i18n.t("workshop.preview.noTabsConfigured")}
    label={i18n.t("workshop.preview.tabs")}
    node={node}
    render={(content) => <PreviewNode {...nestedPreviewProps} node={content} />}
  />;
  if (node.kind === "loop") return <div><Tag>{i18n.t("workshop.preview.loop", { id: node.collectionVariableId })}</Tag><PreviewNode {...nestedPreviewProps} node={node.content} /></div>;
  return null;
}

function PreviewWidgetFrame({ children, onSelect, selected, widget }: {
  children: JSX.Element;
  onSelect?: () => void;
  selected: boolean;
  widget: WorkshopWidgetInstance;
}): JSX.Element {
  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (!onSelect || event.target !== event.currentTarget) return;
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    onSelect();
  }

  return <div
    aria-label={widget.name}
    aria-pressed={onSelect ? selected : undefined}
    className={`workshop-canonical__preview-widget-frame${onSelect ? " is-interactive" : ""}${selected ? " is-selected" : ""}`}
    data-selected={selected ? "true" : "false"}
    data-widget-id={widget.id}
    onClick={onSelect}
    onKeyDown={handleKeyDown}
    role={onSelect ? "button" : "group"}
    tabIndex={onSelect ? 0 : undefined}
  >{children}</div>;
}

function PreviewMetricCard({ label, name, precision, prefix, suffix, value }: {
  label: string;
  name: string;
  precision?: number;
  prefix: string;
  suffix: string;
  value: unknown;
}): JSX.Element {
  return <Card className="workshop-canonical__preview-widget workshop-canonical__metric-widget">
    <div className="workshop-metric-card-preview" aria-label={name}>
      <strong>{prefix}{formatPreviewMetricValue(value ?? 0, precision)}{suffix}</strong>
      <span>{label}</span>
    </div>
  </Card>;
}

function PreviewObjectCollection({ emptyMessage, hasMore, kind, loading, name, onLoadMore, onSelect, pageSize, propertyKeys: configuredPropertyKeys, propertyLabels, records, total }: {
  emptyMessage: string;
  hasMore: boolean;
  kind: "objectList" | "objectTable";
  loading: boolean;
  name: string;
  onLoadMore?: () => void;
  onSelect: (record: WorkshopRuntimeObject) => void;
  pageSize: number;
  propertyLabels: Record<string, string>;
  propertyKeys: string[];
  records: WorkshopRuntimeObject[];
  total: number;
}): JSX.Element {
  const i18n = useI18n();
  const [pageIndex, setPageIndex] = useState(0);
  const pageCount = Math.max(1, Math.ceil(records.length / pageSize));
  const visibleRecords = records.slice(pageIndex * pageSize, (pageIndex + 1) * pageSize);

  useEffect(() => {
    if (pageIndex >= pageCount) setPageIndex(pageCount - 1);
  }, [pageCount, pageIndex]);

  const propertyKeys = configuredPropertyKeys.length
    ? configuredPropertyKeys
    : previewPropertyKeys(records, kind === "objectTable" ? 3 : 2);
  return <Card className="workshop-canonical__preview-widget workshop-canonical__collection-widget">
    <div className="workshop-canonical__widget-heading">
      <strong>{name}</strong>
      <Tag minimal>{i18n.t("workshop.preview.governedObjects", { count: total })}</Tag>
    </div>
    {records.length === 0 ? <div className="workshop-canonical__empty-state" role="status">{emptyMessage}</div> : kind === "objectTable" ? (
      <div className="workshop-canonical__table-scroll">
        <table className="workshop-canonical__object-table">
          <thead><tr><th>{i18n.t("workshop.preview.objectName")}</th>{propertyKeys.map((key) => <th key={key}>{propertyLabels[key] ?? previewPropertyLabel(key)}</th>)}</tr></thead>
          <tbody>{visibleRecords.map((record) => <tr key={`${record.objectTypeId}:${record.id}`}>
            <td><button type="button" onClick={() => onSelect(record)}>{record.title}</button></td>
            {propertyKeys.map((key) => <td key={key} title={formatPreviewValue(record.properties[key])}>{formatPreviewValue(record.properties[key])}</td>)}
          </tr>)}</tbody>
        </table>
      </div>
    ) : <div className="workshop-canonical__preview-records">
      {visibleRecords.map((record) => (
        <Button
          alignText="left"
          fill
          key={`${record.objectTypeId}:${record.id}`}
          minimal
          onClick={() => onSelect(record)}
          text={<><span>{record.title}</span><small>{propertyKeys.map((key) => formatPreviewValue(record.properties[key])).filter(Boolean).join(" · ")}</small></>}
        />
      ))}
    </div>}
    <div className="workshop-canonical__collection-footer">
      <span>{records.length ? i18n.t("workshop.preview.objectRange", {
        start: pageIndex * pageSize + 1,
        end: Math.min((pageIndex + 1) * pageSize, records.length),
        total: records.length,
      }) : i18n.t("workshop.preview.noObjectsRange")}</span>
      <ButtonGroup minimal>
        <Button aria-label={i18n.t("workshop.preview.previousObjectPage")} disabled={pageIndex === 0} icon="chevron-left" onClick={() => setPageIndex((current) => Math.max(0, current - 1))} />
        <Button aria-label={i18n.t("workshop.preview.nextObjectPage")} disabled={pageIndex >= pageCount - 1} icon="chevron-right" onClick={() => setPageIndex((current) => Math.min(pageCount - 1, current + 1))} />
      </ButtonGroup>
      {hasMore && onLoadMore ? <Button icon="more" loading={loading} text={i18n.t("workshop.preview.loadMore")} onClick={onLoadMore} /> : null}
    </div>
  </Card>;
}

function PreviewObjectDetail({ emptyMessage, name, propertyKeys: configuredPropertyKeys, propertyLabels, record }: {
  emptyMessage: string;
  name: string;
  propertyLabels: Record<string, string>;
  propertyKeys: string[];
  record?: WorkshopRuntimeObject;
}): JSX.Element {
  const i18n = useI18n();
  const propertyKeys = record
    ? (configuredPropertyKeys.length ? configuredPropertyKeys : previewPropertyKeys([record], 14))
    : [];
  return <Card className="workshop-canonical__preview-widget workshop-canonical__detail-widget">
    <div className="workshop-canonical__widget-heading"><strong>{name}</strong>{record ? <Tag minimal>{record.objectTypeId}</Tag> : null}</div>
    {record ? <>
      <h3>{record.title}</h3>
      <dl className="workshop-canonical__property-grid">
        {propertyKeys.map((key) => <div key={key}><dt>{propertyLabels[key] ?? previewPropertyLabel(key)}</dt><dd>{formatPreviewValue(record.properties[key]) || i18n.t("workshop.none")}</dd></div>)}
      </dl>
    </> : <div className="workshop-canonical__empty-state"><Icon icon="cube" /><span>{emptyMessage}</span></div>}
  </Card>;
}

function PreviewRelationshipGraph({ emptyMessage, maxNodes, name, onSelect, records }: {
  emptyMessage: string;
  maxNodes: number;
  name: string;
  onSelect: (record: WorkshopRuntimeObject) => void;
  records: WorkshopRuntimeObject[];
}): JSX.Element {
  const i18n = useI18n();
  const visibleRecords = records.slice(0, maxNodes);
  return <Card className="workshop-canonical__preview-widget workshop-canonical__graph-widget">
    <div className="workshop-canonical__widget-heading"><strong>{name}</strong><Tag minimal>{i18n.t("workshop.preview.objects", { count: records.length })}</Tag></div>
    {visibleRecords.length ? <div className="workshop-graph-preview">
      {visibleRecords.map((record, index) => <button className={index === 0 ? "workshop-graph-node primary" : "workshop-graph-node"} key={`${record.objectTypeId}:${record.id}`} onClick={() => onSelect(record)} type="button">{record.title}</button>)}
    </div> : <div className="workshop-canonical__empty-state"><Icon icon="layout-hierarchy" /><span>{emptyMessage}</span></div>}
  </Card>;
}
