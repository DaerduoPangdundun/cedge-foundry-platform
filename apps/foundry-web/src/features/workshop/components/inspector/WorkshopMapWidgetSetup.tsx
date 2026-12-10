import type { PlatformProjectResourceRecord } from "#shared/projects";
import type { SimulationScenario } from "#shared/simulation";
import type { WorkshopMapEventTrigger } from "#shared/workshop";
import { useEffect, useState } from "react";
import { useI18n } from "../../../../i18n/context";
import type { ObjectType } from "../../../../shared/types";
import type { ActionType } from "../../../../shared/types";
import { actionName } from "../../../../shared/action-type-model";
import { loadAllProjectResources } from "../../../../shared/projectResourcePagination";
import {
  savedMapTemplateState,
  type SavedMapTemplateState
} from "../../../map/model/templates/mapTemplate";
import { loadMapOntologyCatalog } from "../../../map/runtime/services/mapService";
import {
  loadWorkshopMapTemplate,
  loadWorkshopMapTemplates
} from "../../clients/workshopMapTemplateClient";
import { loadSimulationScenarios } from "../../../simulation/clients/simulationDiscoveryClient";
import { createProjectScopedSimulationUrl } from "../../../simulation/clients/simulationClientUrl";
import {
  workshopObjectPropertyBinding,
  workshopObjectVariableBinding,
  workshopMapProjectActions,
  workshopTextWidgetBinding
} from "../../model/mapTemplateRuntime";
import type {
  ObjectSetVariable,
  Page,
  PlacedWidget,
  WorkshopMapWidgetConfiguration
} from "../../workshopTypes";
import {
  ObjectSetVariablePicker,
  objectPropertyDisplayName,
  objectSetVariableDisplayName
} from "./WorkshopObjectSetVariableControls";
import { WorkshopLocalMapWidgetSetup } from "./WorkshopLocalMapWidgetSetup";
import { WorkshopMapOverlayEditor } from "../configuration/WorkshopMapConfigurationEditor";

export function WorkshopMapWidgetSetup({
  actions,
  objectTypes,
  objectVariables,
  pages,
  placedWidgets,
  projectId,
  selectedWidgetInstance,
  widgetVariable,
  onAddObjectSetVariable,
  onMapChange,
  onWidgetVariableChange
}: {
  actions: ActionType[];
  objectTypes: ObjectType[];
  objectVariables: ObjectSetVariable[];
  pages: Page[];
  placedWidgets: PlacedWidget[];
  projectId?: string;
  selectedWidgetInstance: PlacedWidget;
  widgetVariable: ObjectSetVariable | null;
  onAddObjectSetVariable: (objectTypeId?: string) => void;
  onMapChange: (updates: Partial<WorkshopMapWidgetConfiguration>) => void;
  onWidgetVariableChange: (variableId: string) => void;
}) {
  const i18n = useI18n();
  const objectType = widgetVariable
    ? objectTypes.find((candidate) => candidate.id === widgetVariable.objectTypeId) ?? null
    : null;
  const properties = objectType?.properties ?? [];
  const activeVariable = selectedWidgetInstance.activeVariableId
    ? objectVariables.find((variable) => variable.id === selectedWidgetInstance.activeVariableId) ?? null
    : null;
  const projectActions = workshopMapProjectActions(actions, projectId);
  const createdMapAction = selectedWidgetInstance.mapCreatedActionId
    ? projectActions.find((action) => action.id === selectedWidgetInstance.mapCreatedActionId) ?? null
    : null;
  const [templates, setTemplates] = useState<PlatformProjectResourceRecord[]>([]);
  const [template, setTemplate] = useState<SavedMapTemplateState | null>(null);
  const [templateError, setTemplateError] = useState<string | null>(null);
  const [scenarios, setScenarios] = useState<SimulationScenario[]>([]);
  const [scenarioError, setScenarioError] = useState<string | null>(null);
  const [folders, setFolders] = useState<PlatformProjectResourceRecord[]>([]);
  const [folderError, setFolderError] = useState<string | null>(null);
  const [publishedObjectTypes, setPublishedObjectTypes] = useState<ObjectType[] | null>(null);
  const [publishedCatalogError, setPublishedCatalogError] = useState<string | null>(null);
  const templateMode = selectedWidgetInstance.mapSourceMode === "template";

  useEffect(() => {
    if (templateMode || !projectId) {
      setPublishedObjectTypes(null);
      setPublishedCatalogError(null);
      return undefined;
    }
    const controller = new AbortController();
    setPublishedObjectTypes(null);
    setPublishedCatalogError(null);
    void loadMapOntologyCatalog({ projectId }, controller.signal)
      .then((catalog) => {
        if (!controller.signal.aborted) setPublishedObjectTypes(catalog.canonicalObjectTypes);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setPublishedObjectTypes(null);
        setPublishedCatalogError(error instanceof Error ? error.message : "Published Ontology catalog unavailable");
      });
    return () => controller.abort();
  }, [projectId, templateMode]);

  useEffect(() => {
    if (!templateMode || !projectId) {
      setFolders([]);
      setFolderError(null);
      return undefined;
    }
    const controller = new AbortController();
    setFolderError(null);
    void loadAllProjectResources({
      context: "Workshop Map save folder picker",
      filters: { resourceType: "folder" },
      maxItems: 500,
      projectId,
      signal: controller.signal
    }).then((candidates) => {
      if (controller.signal.aborted) return;
      setFolders(candidates.filter((candidate) => (
        candidate.projectId === projectId
        && candidate.kind === "folder"
        && candidate.status !== "archived"
        && candidate.status !== "deleted"
      )));
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) {
        setFolders([]);
        setFolderError(error instanceof Error ? error.message : "Save folder catalog unavailable");
      }
    });
    return () => controller.abort();
  }, [projectId, templateMode]);

  useEffect(() => {
    if (!templateMode || !projectId) {
      setTemplates([]);
      return undefined;
    }
    const controller = new AbortController();
    setTemplateError(null);
    void loadWorkshopMapTemplates(projectId, controller.signal)
      .then(setTemplates)
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setTemplateError(error instanceof Error ? error.message : "Map templates unavailable");
        }
      });
    return () => controller.abort();
  }, [projectId, templateMode]);

  useEffect(() => {
    if (!templateMode || !projectId) {
      setScenarios([]);
      return undefined;
    }
    const controller = new AbortController();
    setScenarioError(null);
    void loadSimulationScenarios(
      createProjectScopedSimulationUrl(projectId),
      { limit: 100 },
      controller.signal
    )
      .then((response) => {
        if (!controller.signal.aborted) setScenarios(response.scenarios);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setScenarios([]);
          setScenarioError(error instanceof Error ? error.message : "Scenarios unavailable");
        }
      });
    return () => controller.abort();
  }, [projectId, templateMode]);

  useEffect(() => {
    const resourceId = selectedWidgetInstance.mapTemplateResourceId;
    const templateProjectId = selectedWidgetInstance.mapTemplateProjectId ?? projectId;
    if (!templateMode || !templateProjectId || !resourceId) {
      setTemplate(null);
      return undefined;
    }
    const controller = new AbortController();
    setTemplateError(null);
    void loadWorkshopMapTemplate(templateProjectId, resourceId, controller.signal)
      .then((response) => {
        const parsed = savedMapTemplateState(response.resource.metadata);
        if (!parsed) throw new Error("The selected Map template is invalid");
        setTemplate(parsed);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setTemplate(null);
          setTemplateError(error instanceof Error ? error.message : "Map template unavailable");
        }
      });
    return () => controller.abort();
  }, [
    projectId,
    selectedWidgetInstance.mapTemplateProjectId,
    selectedWidgetInstance.mapTemplateResourceId,
    templateMode
  ]);

  function propertySelect(
    value: string | undefined,
    key: "mapLongitudePropertyId" | "mapLatitudePropertyId" | "mapLabelPropertyId"
  ) {
    return (
      <select
        disabled={!properties.length}
        value={value ?? ""}
        onChange={(event) => onMapChange({ [key]: event.currentTarget.value || undefined })}
      >
        <option value="">{i18n.t("workshop.map.autoDetectProperty")}</option>
        {properties.map((property) => (
          <option key={property.id} value={property.id}>{objectPropertyDisplayName(property)}</option>
        ))}
      </select>
    );
  }

  function updateNumericValue(
    value: string,
    key: "mapInitialLongitude" | "mapInitialLatitude" | "mapInitialZoom"
  ) {
    const trimmed = value.trim();
    const parsed = trimmed ? Number(trimmed) : undefined;
    onMapChange({ [key]: parsed !== undefined && Number.isFinite(parsed) ? parsed : undefined });
  }

  function updateTemplateParameterBinding(parameterId: string, binding: string) {
    const bindings = { ...(selectedWidgetInstance.mapTemplateParameterBindings ?? {}) };
    if (binding) bindings[parameterId] = binding;
    else delete bindings[parameterId];
    onMapChange({
      mapTemplateParameterBindings: Object.keys(bindings).length ? bindings : undefined
    });
  }

  const textWidgets = placedWidgets.filter((widget) => widget.kind === "textInput");
  const refreshOptions = [
    ...objectVariables.map((variable) => ({
      value: workshopObjectVariableBinding(variable.id),
      label: variable.name
    })),
    ...textWidgets.map((widget) => ({
      value: workshopTextWidgetBinding(widget.id),
      label: widget.textInputValueName ?? widget.textInputLabel ?? widget.id
    }))
  ];
  const overrideResourceOptions = [
    ...textWidgets.map((widget) => ({
      value: workshopTextWidgetBinding(widget.id),
      label: widget.textInputValueName ?? widget.textInputLabel ?? widget.id
    })),
    ...objectVariables.flatMap((variable) => {
      const variableObjectType = objectTypes.find(
        (candidate) => candidate.id === variable.objectTypeId
      );
      return (variableObjectType?.properties ?? []).map((property) => ({
        value: workshopObjectPropertyBinding(variable.id, property.id),
        label: `${variable.name} \u00b7 ${objectPropertyDisplayName(property)}`
      }));
    })
  ];
  function toggleAvailableAction(actionId: string, checked: boolean) {
    const current = selectedWidgetInstance.mapAvailableActionIds
      ?? projectActions.map((action) => action.id);
    const next = checked
      ? [...new Set([...current, actionId])]
      : current.filter((candidate) => candidate !== actionId);
    const actionBindings = { ...(selectedWidgetInstance.mapActionParameterBindings ?? {}) };
    if (!checked) delete actionBindings[actionId];
    onMapChange({
      mapAvailableActionIds: next,
      mapActionParameterBindings: Object.keys(actionBindings).length
        ? actionBindings
        : undefined
    });
  }

  function updateActionParameterBinding(
    actionId: string,
    parameterId: string,
    binding: string
  ) {
    const allBindings = { ...(selectedWidgetInstance.mapActionParameterBindings ?? {}) };
    const actionBindings = { ...(allBindings[actionId] ?? {}) };
    if (binding) actionBindings[parameterId] = binding;
    else delete actionBindings[parameterId];
    if (Object.keys(actionBindings).length) allBindings[actionId] = actionBindings;
    else delete allBindings[actionId];
    onMapChange({
      mapActionParameterBindings: Object.keys(allBindings).length
        ? allBindings
        : undefined
    });
  }

  function eventPageId(trigger: WorkshopMapEventTrigger): string {
    return selectedWidgetInstance.mapEventBindings
      ?.find((binding) => binding.trigger === trigger)?.effect.pageId ?? "";
  }

  function updateEventPage(trigger: WorkshopMapEventTrigger, pageId: string) {
    const bindings = (selectedWidgetInstance.mapEventBindings ?? [])
      .filter((binding) => binding.trigger !== trigger);
    if (pageId) bindings.push({ trigger, effect: { type: "navigate_page", pageId } });
    onMapChange({ mapEventBindings: bindings.length ? bindings : undefined });
  }

  return (
    <>
      <section className="workshop-config-section">
        <h3>{i18n.t("workshop.map.source")}</h3>
        <label>
          <span>{i18n.t("workshop.map.sourceMode")}</span>
          <select
            value={selectedWidgetInstance.mapSourceMode ?? "local"}
            onChange={(event) => onMapChange({
              mapSourceMode: event.currentTarget.value as "local" | "template"
            })}
          >
            <option value="local">{i18n.t("workshop.map.localConfiguration")}</option>
            <option value="template">{i18n.t("workshop.map.importTemplate")}</option>
          </select>
        </label>
        {templateMode ? (
          <>
            <label>
              <span>{i18n.t("workshop.map.templateResource")}</span>
              <select
                disabled={!projectId}
                value={selectedWidgetInstance.mapTemplateResourceId ?? ""}
                onChange={(event) => onMapChange({
                  mapTemplateProjectId: projectId,
                  mapTemplateResourceId: event.currentTarget.value || undefined,
                  mapTemplateParameterBindings: undefined
                })}
              >
                <option value="">{i18n.t("workshop.map.selectTemplate")}</option>
                {templates.map((resource) => (
                  <option key={resource.resourceId} value={resource.resourceId}>
                    {resource.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>{i18n.t("workshop.map.overrideResource")}</span>
              <select
                value={selectedWidgetInstance.mapOverrideResourceBinding ?? ""}
                onChange={(event) => onMapChange({
                  mapOverrideResourceBinding: event.currentTarget.value || undefined
                })}
              >
                <option value="">{i18n.t("workshop.map.generateFromTemplate")}</option>
                {overrideResourceOptions.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
              <small>{i18n.t("workshop.map.overrideResourceHint")}</small>
            </label>
            {template?.parameters.map((parameter) => {
              const objectParameter = parameter.type === "object";
              const candidates = objectParameter
                ? objectVariables
                    .filter((variable) => variable.objectTypeId === parameter.objectTypeId)
                    .map((variable) => ({
                      value: workshopObjectVariableBinding(variable.id),
                      label: variable.name
                    }))
                : textWidgets.map((widget) => ({
                    value: workshopTextWidgetBinding(widget.id),
                    label: widget.textInputValueName ?? widget.textInputLabel ?? widget.id
                  }));
              return (
                <label key={parameter.id}>
                  <span>{parameter.name}{parameter.required ? " *" : ""}</span>
                  <select
                    value={selectedWidgetInstance.mapTemplateParameterBindings?.[parameter.id] ?? ""}
                    onChange={(event) => updateTemplateParameterBinding(
                      parameter.id,
                      event.currentTarget.value
                    )}
                  >
                    <option value="">{i18n.t("workshop.map.unboundParameter")}</option>
                    {candidates.map((candidate) => (
                      <option key={candidate.value} value={candidate.value}>{candidate.label}</option>
                    ))}
                  </select>
                </label>
              );
            })}
            <label>
              <span>{i18n.t("workshop.map.objectSetFilter")}</span>
              <ObjectSetVariablePicker
                allowClear
                objectTypes={objectTypes}
                objectVariables={objectVariables}
                value={selectedWidgetInstance.mapObjectSetFilterVariableId ?? ""}
                onChange={(variableId) => onMapChange({
                  mapObjectSetFilterVariableId: variableId || undefined
                })}
              />
              <small>{i18n.t("workshop.map.objectSetFilterHint")}</small>
            </label>
            <label>
              <span>{i18n.t("workshop.map.scenario")}</span>
              <select
                disabled={!projectId}
                value={selectedWidgetInstance.mapScenarioId ?? ""}
                onChange={(event) => onMapChange({
                  mapScenarioId: event.currentTarget.value || undefined
                })}
              >
                <option value="">{i18n.t("common.none")}</option>
                {scenarios.map((scenario) => (
                  <option key={scenario.scenarioId} value={scenario.scenarioId}>
                    {scenario.name}
                  </option>
                ))}
              </select>
              <small>{i18n.t("workshop.map.scenarioHint")}</small>
            </label>
            {selectedWidgetInstance.mapScenarioId ? (
              <label>
                <input
                  checked={selectedWidgetInstance.mapRegenerateAfterScenarioChange === true}
                  type="checkbox"
                  onChange={(event) => onMapChange({
                    mapRegenerateAfterScenarioChange: event.currentTarget.checked
                  })}
                />
                <span>{i18n.t("workshop.map.regenerateAfterScenarioChange")}</span>
              </label>
            ) : null}
            <label>
              <span>{i18n.t("workshop.map.refreshKey")}</span>
              <select
                value={selectedWidgetInstance.mapTemplateRefreshBinding ?? ""}
                onChange={(event) => onMapChange({
                  mapTemplateRefreshBinding: event.currentTarget.value || undefined
                })}
              >
                <option value="">{i18n.t("common.none")}</option>
                {refreshOptions.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </label>
            <label>
              <span>{i18n.t("workshop.map.selectedObjectsOutput")}</span>
              <ObjectSetVariablePicker
                allowClear
                objectTypes={objectTypes}
                objectVariables={objectVariables}
                value={selectedWidgetInstance.mapSelectedObjectsVariableId ?? ""}
                onChange={(variableId) => onMapChange({
                  mapSelectedObjectsVariableId: variableId || undefined
                })}
              />
            </label>
            <label>
              <span>{i18n.t("workshop.map.visibleObjectsOutput")}</span>
              <ObjectSetVariablePicker
                allowClear
                objectTypes={objectTypes}
                objectVariables={objectVariables}
                value={selectedWidgetInstance.mapVisibleObjectsVariableId ?? ""}
                onChange={(variableId) => onMapChange({
                  mapVisibleObjectsVariableId: variableId || undefined
                })}
              />
              <small>{i18n.t("workshop.map.objectSetOutputHint")}</small>
            </label>
            <fieldset className="workshop-map-action-options">
              <legend>{i18n.t("workshop.map.events")}</legend>
              {([
                ["selected_objects_change", "workshop.map.onSelectedObjectsChange"],
                ["selected_action_application", "workshop.map.onSelectedActionApplication"],
                ["create_new_map", "workshop.map.onCreateNewMap"],
                ["drawn_shape_change", "workshop.map.onDrawnShapeChange"]
              ] as const).map(([trigger, labelKey]) => (
                <label key={trigger}>
                  <span>{i18n.t(labelKey)}</span>
                  <select
                    value={eventPageId(trigger)}
                    onChange={(event) => updateEventPage(trigger, event.currentTarget.value)}
                  >
                    <option value="">{i18n.t("common.none")}</option>
                    {pages.map((page) => (
                      <option key={page.id} value={page.id}>{page.title}</option>
                    ))}
                  </select>
                </label>
              ))}
              <small>{i18n.t("workshop.map.eventNavigationHint")}</small>
              <label>
                <span>{i18n.t("workshop.map.onCreateNewMapAction")}</span>
                <select
                  value={selectedWidgetInstance.mapCreatedActionId ?? ""}
                  onChange={(event) => onMapChange({
                    mapCreatedActionId: event.currentTarget.value || undefined,
                    mapCreatedActionSavedMapRidParameterId: undefined
                  })}
                >
                  <option value="">{i18n.t("common.none")}</option>
                  {projectActions.map((action) => (
                    <option key={action.id} value={action.id}>{actionName(action)}</option>
                  ))}
                </select>
              </label>
              {createdMapAction ? (
                <label>
                  <span>{i18n.t("workshop.map.savedMapRidParameter")}</span>
                  <select
                    value={selectedWidgetInstance.mapCreatedActionSavedMapRidParameterId ?? ""}
                    onChange={(event) => onMapChange({
                      mapCreatedActionSavedMapRidParameterId:
                        event.currentTarget.value || undefined
                    })}
                  >
                    <option value="">{i18n.t("common.none")}</option>
                    {(createdMapAction.parameters ?? [])
                      .filter((parameter) => parameter.type === "string")
                      .map((parameter) => (
                        <option key={parameter.id} value={parameter.id}>
                          {parameter.label ?? parameter.id}
                        </option>
                      ))}
                  </select>
                  <small>{i18n.t("workshop.map.savedMapRidParameterHint")}</small>
                </label>
              ) : null}
            </fieldset>
            <fieldset className="workshop-map-action-options">
              <legend>{i18n.t("workshop.map.availableActions")}</legend>
              {!projectActions.length ? (
                <small>{i18n.t("workshop.map.noAvailableActions")}</small>
              ) : projectActions.map((action) => (
                <div key={action.id} className="workshop-map-action-configuration">
                  <label>
                    <input
                      checked={selectedWidgetInstance.mapAvailableActionIds?.includes(action.id) ?? true}
                      type="checkbox"
                      onChange={(event) => toggleAvailableAction(action.id, event.currentTarget.checked)}
                    />
                    <span>{actionName(action)}</span>
                  </label>
                  {(selectedWidgetInstance.mapAvailableActionIds?.includes(action.id) ?? true)
                    ? (action.parameters ?? [])
                        .filter((parameter) => (
                          parameter.visibility !== "hidden"
                          && parameter.inputMode !== "read_only"
                          && parameter.type !== "object_ref"
                          && parameter.type !== "interface_ref"
                          && parameter.type !== "file"
                          && parameter.type !== "attachment"
                          && parameter.type !== "media_reference"
                          && parameter.type !== "object_type"
                          && parameter.type !== "struct"
                        ))
                        .map((parameter) => (
                          <label className="workshop-map-action-default" key={parameter.id}>
                            <span>{parameter.label || parameter.id}</span>
                            <select
                              value={selectedWidgetInstance
                                .mapActionParameterBindings?.[action.id]?.[parameter.id] ?? ""}
                              onChange={(event) => updateActionParameterBinding(
                                action.id,
                                parameter.id,
                                event.currentTarget.value
                              )}
                            >
                              <option value="">{i18n.t("workshop.map.actionDefaultUnbound")}</option>
                              {overrideResourceOptions.map((option) => (
                                <option key={option.value} value={option.value}>
                                  {option.label}
                                </option>
                              ))}
                            </select>
                          </label>
                        ))
                    : null}
                </div>
              ))}
              <small>{i18n.t("workshop.map.actionDefaultsHint")}</small>
              <small>{i18n.t("workshop.map.actionSuccessEventHint")}</small>
            </fieldset>
            <fieldset className="workshop-map-action-options">
              <legend>{i18n.t("workshop.map.savingSettings")}</legend>
              <label>
                <input
                  checked={selectedWidgetInstance.mapSavingEnabled === true}
                  type="checkbox"
                  onChange={(event) => onMapChange({
                    mapSavingEnabled: event.currentTarget.checked
                  })}
                />
                <span>{i18n.t("workshop.map.enableSaving")}</span>
              </label>
              {selectedWidgetInstance.mapSavingEnabled ? (
                <>
                  <label>
                    <span>{i18n.t("workshop.map.defaultResourceName")}</span>
                    <input
                      value={selectedWidgetInstance.mapDefaultResourceName ?? ""}
                      onChange={(event) => onMapChange({
                        mapDefaultResourceName: event.currentTarget.value || undefined
                      })}
                    />
                  </label>
                  <label>
                    <span>{i18n.t("workshop.map.defaultFolder")}</span>
                    <select
                      value={selectedWidgetInstance.mapDefaultFolderId ?? ""}
                      onChange={(event) => onMapChange({
                        mapDefaultFolderId: event.currentTarget.value || undefined
                      })}
                    >
                      <option value="">{i18n.t("workshop.map.projectRoot")}</option>
                      {folders.map((folder) => (
                        <option key={folder.resourceId} value={folder.resourceId}>{folder.name}</option>
                      ))}
                    </select>
                  </label>
                  {folderError ? <small className="workshop-inspector-error">{folderError}</small> : null}
                  <label>
                    <input
                      checked={selectedWidgetInstance.mapShowResourceDialog !== false}
                      type="checkbox"
                      onChange={(event) => onMapChange({
                        mapShowResourceDialog: event.currentTarget.checked
                      })}
                    />
                    <span>{i18n.t("workshop.map.showResourceDialog")}</span>
                  </label>
                  <small>{i18n.t("workshop.map.savingBehaviorHint")}</small>
                </>
              ) : null}
            </fieldset>
            <label>
              <span>{i18n.t("workshop.map.incompleteInputsMessage")}</span>
              <input
                value={selectedWidgetInstance.mapIncompleteInputsMessage ?? ""}
                onChange={(event) => onMapChange({
                  mapIncompleteInputsMessage: event.currentTarget.value || undefined
                })}
              />
            </label>
            <label>
              <input
                checked={selectedWidgetInstance.mapShowLayersPanel === true}
                type="checkbox"
                onChange={(event) => onMapChange({ mapShowLayersPanel: event.currentTarget.checked })}
              />
              <span>{i18n.t("workshop.map.showLayersPanel")}</span>
            </label>
            <label>
              <input
                checked={selectedWidgetInstance.mapShowBaseLayerPicker === true}
                type="checkbox"
                onChange={(event) => onMapChange({
                  mapShowBaseLayerPicker: event.currentTarget.checked
                })}
              />
              <span>{i18n.t("workshop.map.showBaseLayerPicker")}</span>
            </label>
            <label>
              <input
                checked={selectedWidgetInstance.mapShowHistogram === true}
                type="checkbox"
                onChange={(event) => onMapChange({ mapShowHistogram: event.currentTarget.checked })}
              />
              <span>{i18n.t("workshop.map.showHistogram")}</span>
            </label>
            <label>
              <input
                checked={selectedWidgetInstance.mapShowSeriesPanel === true}
                type="checkbox"
                onChange={(event) => onMapChange({ mapShowSeriesPanel: event.currentTarget.checked })}
              />
              <span>{i18n.t("workshop.map.showSeriesPanel")}</span>
            </label>
            <label>
              <input
                checked={selectedWidgetInstance.mapEnableClipboardExport === true}
                type="checkbox"
                onChange={(event) => onMapChange({
                  mapEnableClipboardExport: event.currentTarget.checked
                })}
              />
              <span>{i18n.t("workshop.map.enableClipboardExport")}</span>
            </label>
            {templateError ? <small className="workshop-inspector-error">{templateError}</small> : null}
            {scenarioError ? <small className="workshop-inspector-error">{scenarioError}</small> : null}
          </>
        ) : null}
      </section>

      {!templateMode ? (
      <>
      <WorkshopLocalMapWidgetSetup
        objectTypes={objectTypes}
        objectVariables={objectVariables}
        placedWidgets={placedWidgets}
        projectId={projectId}
        publishedCatalogError={publishedCatalogError}
        publishedObjectTypes={publishedObjectTypes}
        selectedWidgetInstance={selectedWidgetInstance}
        onMapChange={onMapChange}
      />
      {projectId ? <WorkshopMapOverlayEditor
        configuration={selectedWidgetInstance as unknown as Record<string, unknown>}
        onChange={(updates) => onMapChange(updates as Partial<WorkshopMapWidgetConfiguration>)}
        projectId={projectId}
      /> : null}
      {!selectedWidgetInstance.mapObjectLayers?.length ? (
      <section className="workshop-config-section workshop-map-inspector-data">
        <h3>{i18n.t("workshop.map.dataAndSelection")}</h3>
        <ObjectSetVariablePicker
          objectTypes={objectTypes}
          objectVariables={objectVariables}
          value={widgetVariable?.id ?? ""}
          onChange={onWidgetVariableChange}
          onCreateVariable={onAddObjectSetVariable}
        />
        <label>
          <span>{i18n.t("workshop.map.longitudeProperty")}</span>
          {propertySelect(selectedWidgetInstance.mapLongitudePropertyId, "mapLongitudePropertyId")}
        </label>
        <label>
          <span>{i18n.t("workshop.map.latitudeProperty")}</span>
          {propertySelect(selectedWidgetInstance.mapLatitudePropertyId, "mapLatitudePropertyId")}
        </label>
        <label>
          <span>{i18n.t("workshop.map.labelProperty")}</span>
          {propertySelect(selectedWidgetInstance.mapLabelPropertyId, "mapLabelPropertyId")}
        </label>
        <div className="workshop-inspector-item-card">
          <strong>{i18n.t("workshop.inspector.activeObjectVariable")}</strong>
          <span>{activeVariable
            ? objectSetVariableDisplayName(activeVariable, objectVariables, i18n)
            : i18n.t("common.notAvailable")}</span>
          <small>{i18n.t("workshop.map.selectionOutputHint")}</small>
        </div>
      </section>
      ) : null}

      <section className="workshop-config-section workshop-map-inspector-basemap">
        <h3>{i18n.t("workshop.map.basemap")}</h3>
        <label>
          <span>{i18n.t("workshop.map.basemapMode")}</span>
          <select
            value={selectedWidgetInstance.mapBasemap ?? "osm_default"}
            onChange={(event) => onMapChange({
              mapBasemap: event.currentTarget.value as NonNullable<WorkshopMapWidgetConfiguration["mapBasemap"]>
            })}
          >
            <option value="osm_default">{i18n.t("workshop.map.basemapOsm")}</option>
            <option value="custom_raster">{i18n.t("workshop.map.basemapCustomRaster")}</option>
            <option value="custom_vector">{i18n.t("workshop.map.basemapCustomVector")}</option>
            <option value="none">{i18n.t("workshop.map.basemapNone")}</option>
          </select>
        </label>
        {selectedWidgetInstance.mapBasemap === "custom_raster"
          || selectedWidgetInstance.mapBasemap === "custom_vector" ? (
          <>
            <label>
              <span>{i18n.t("workshop.map.tileUrlTemplate")}</span>
              <input
                placeholder={selectedWidgetInstance.mapBasemap === "custom_vector"
                  ? "/api/map"
                  : "https://maps.example/{z}/{x}/{y}.png"}
                value={selectedWidgetInstance.mapTileUrlTemplate ?? ""}
                onChange={(event) => onMapChange({ mapTileUrlTemplate: event.currentTarget.value || undefined })}
              />
            </label>
            <label>
              <span>{i18n.t("workshop.map.attribution")}</span>
              <input
                value={selectedWidgetInstance.mapAttribution ?? ""}
                onChange={(event) => onMapChange({ mapAttribution: event.currentTarget.value || undefined })}
              />
            </label>
          </>
        ) : null}
      </section>

      <section className="workshop-config-section workshop-map-inspector-viewport">
        <h3>{i18n.t("workshop.map.initialViewport")}</h3>
        <label>
          <span>{i18n.t("workshop.map.viewportAutoZoom")}</span>
          <select
            value={selectedWidgetInstance.mapViewportAutoZoom ?? "disabled"}
            onChange={(event) => {
              const mapViewportAutoZoom = event.currentTarget.value;
              onMapChange(mapViewportAutoZoom === "allObjects"
                ? { mapViewportAutoZoom: "allObjects", mapViewportAutoZoomObjectSetVariableId: undefined }
                : mapViewportAutoZoom === "objectSet"
                  ? {
                      mapViewportAutoZoom: "objectSet",
                      mapViewportAutoZoomObjectSetVariableId: objectVariables.find((variable) => variable.id === selectedWidgetInstance.mapViewportAutoZoomObjectSetVariableId)?.id
                        ?? objectVariables[0]?.id
                    }
                : {
                    mapViewportAutoZoom: "disabled",
                    mapViewportAutoZoomOnlyWhenOutside: undefined,
                    mapViewportAutoZoomObjectSetVariableId: undefined
                  });
            }}
          >
            <option value="disabled">{i18n.t("workshop.map.viewportAutoZoomDisabled")}</option>
            <option disabled={!objectVariables.length} value="objectSet">{i18n.t("workshop.map.viewportAutoZoomObjectSet")}</option>
            <option value="allObjects">{i18n.t("workshop.map.viewportAutoZoomAllObjects")}</option>
          </select>
        </label>
        {selectedWidgetInstance.mapViewportAutoZoom === "objectSet" ? (
          <label>
            <span>{i18n.t("workshop.map.viewportAutoZoomObjectSet")}</span>
            <select
              value={selectedWidgetInstance.mapViewportAutoZoomObjectSetVariableId ?? ""}
              onChange={(event) => onMapChange({ mapViewportAutoZoomObjectSetVariableId: event.currentTarget.value || undefined })}
            >
              <option value="">{i18n.t("workshop.map.viewportAutoZoomObjectSetPlaceholder")}</option>
              {objectVariables.map((variable) => <option key={variable.id} value={variable.id}>{variable.name}</option>)}
            </select>
          </label>
        ) : null}
        {selectedWidgetInstance.mapViewportAutoZoom === "allObjects" ? (
          <label>
            <input
              checked={selectedWidgetInstance.mapViewportAutoZoomOnlyWhenOutside === true}
              type="checkbox"
              onChange={(event) => onMapChange({
                mapViewportAutoZoomOnlyWhenOutside: event.currentTarget.checked || undefined
              })}
            />
            <span>{i18n.t("workshop.map.viewportAutoZoomOnlyWhenOutside")}</span>
          </label>
        ) : null}
        <small>{i18n.t("workshop.map.viewportAutoZoomHint")}</small>
        <label>
          <span>{i18n.t("workshop.map.initialLongitude")}</span>
          <input
            inputMode="decimal"
            max="180"
            min="-180"
            step="any"
            type="number"
            value={selectedWidgetInstance.mapInitialLongitude ?? ""}
            onChange={(event) => updateNumericValue(event.currentTarget.value, "mapInitialLongitude")}
          />
        </label>
        <label>
          <span>{i18n.t("workshop.map.initialLatitude")}</span>
          <input
            inputMode="decimal"
            max="90"
            min="-90"
            step="any"
            type="number"
            value={selectedWidgetInstance.mapInitialLatitude ?? ""}
            onChange={(event) => updateNumericValue(event.currentTarget.value, "mapInitialLatitude")}
          />
        </label>
        <label>
          <span>{i18n.t("workshop.map.initialZoom")}</span>
          <input
            inputMode="decimal"
            max="24"
            min="0"
            step="0.1"
            type="number"
            value={selectedWidgetInstance.mapInitialZoom ?? ""}
            onChange={(event) => updateNumericValue(event.currentTarget.value, "mapInitialZoom")}
          />
        </label>
      </section>

      <section className="workshop-config-section workshop-map-inspector-interface">
        <h3>{i18n.t("workshop.map.interface")}</h3>
        <label>
          <input
            checked={selectedWidgetInstance.mapShowLayersPanel !== false}
            type="checkbox"
            onChange={(event) => onMapChange({ mapShowLayersPanel: event.currentTarget.checked })}
          />
          <span>{i18n.t("workshop.map.showLegendPanel")}</span>
        </label>
        <label>
          <input
            checked={selectedWidgetInstance.mapLegendCollapsed === true}
            type="checkbox"
            onChange={(event) => onMapChange({ mapLegendCollapsed: event.currentTarget.checked })}
          />
          <span>{i18n.t("workshop.map.collapseLegendByDefault")}</span>
        </label>
        <label>
          <span>{i18n.t("workshop.map.legendPanelSize")}</span>
          <select
            value={selectedWidgetInstance.mapLegendPanelSize ?? "compact"}
            onChange={(event) => onMapChange({
              mapLegendPanelSize: event.currentTarget.value as NonNullable<PlacedWidget["mapLegendPanelSize"]>
            })}
          >
            <option value="compact">{i18n.t("workshop.map.legendPanelCompact")}</option>
            <option value="full">{i18n.t("workshop.map.legendPanelFull")}</option>
          </select>
        </label>
        <label>
          <input
            checked={selectedWidgetInstance.mapShowBaseLayerPicker === true}
            type="checkbox"
            onChange={(event) => onMapChange({ mapShowBaseLayerPicker: event.currentTarget.checked })}
          />
          <span>{i18n.t("workshop.map.showBaseLayerPicker")}</span>
        </label>
        <label>
          <input
            checked={selectedWidgetInstance.mapSearchAroundEnabled === true}
            type="checkbox"
            onChange={(event) => onMapChange({ mapSearchAroundEnabled: event.currentTarget.checked })}
          />
          <span>{i18n.t("workshop.map.enableSearchAround")}</span>
        </label>
        <label>
          <input
            checked={selectedWidgetInstance.mapAdvancedSelectionEnabled === true}
            type="checkbox"
            onChange={(event) => onMapChange({ mapAdvancedSelectionEnabled: event.currentTarget.checked })}
          />
          <span>{i18n.t("workshop.map.enableAdvancedSelection")}</span>
        </label>
        <label>
          <input
            checked={selectedWidgetInstance.mapShowSelectionPanel === true}
            type="checkbox"
            onChange={(event) => onMapChange({ mapShowSelectionPanel: event.currentTarget.checked })}
          />
          <span>{i18n.t("workshop.map.showSelectionPanel")}</span>
        </label>
        <label>
          <input
            checked={selectedWidgetInstance.mapExperimentalLabels === true}
            type="checkbox"
            onChange={(event) => onMapChange({ mapExperimentalLabels: event.currentTarget.checked })}
          />
          <span>{i18n.t("workshop.map.enableExperimentalLabelPlacement")}</span>
        </label>
        <label>
          <input
            checked={selectedWidgetInstance.mapTransitionToFullMapEnabled === true}
            type="checkbox"
            onChange={(event) => onMapChange({ mapTransitionToFullMapEnabled: event.currentTarget.checked })}
          />
          <span>{i18n.t("workshop.map.allowTransitionToFullMap")}</span>
        </label>
      </section>
      </>
      ) : null}
    </>
  );
}
