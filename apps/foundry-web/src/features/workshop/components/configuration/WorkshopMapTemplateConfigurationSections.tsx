import type { PlatformProjectResourceRecord } from "#shared/projects";
import type { SimulationScenario } from "#shared/simulation";
import type { WorkshopVariable } from "#shared/workshop";
import type { ActionType } from "../../../../shared/types";
import { Callout, FormGroup, HTMLSelect, InputGroup, Switch } from "@blueprintjs/core";
import { useI18n } from "../../../../i18n/context";

export type WorkshopMapTemplateConfiguration = Record<string, unknown>;
export type WorkshopMapTemplateConfigurationPatch = (updates: WorkshopMapTemplateConfiguration) => void;

export interface WorkshopMapTemplateConfigurationSectionsProps {
  configuration: WorkshopMapTemplateConfiguration;
  configuredActionIds: string[] | undefined;
  folderError: string | null;
  folders: PlatformProjectResourceRecord[];
  projectActions: ActionType[];
  scenarioError: string | null;
  scenarios: SimulationScenario[];
  variables: WorkshopVariable[];
  onPatch: WorkshopMapTemplateConfigurationPatch;
}

export function WorkshopMapTemplateConfigurationSections({
  configuration,
  configuredActionIds,
  folderError,
  folders,
  projectActions,
  scenarioError,
  scenarios,
  variables,
  onPatch,
}: WorkshopMapTemplateConfigurationSectionsProps): JSX.Element {
  const i18n = useI18n();
  const createdMapAction = projectActions.find((action) => action.id === configuration.mapCreatedActionId);
  return <>
    <div className="workshop-canonical__map-subsection"><strong>{i18n.t("workshop.map.resourceControl")}</strong></div>
    <WorkshopMapTemplateVariableBinding
      label={i18n.t("workshop.map.overrideResource")}
      value={text(configuration.mapOverrideResourceVariableId) ?? ""}
      variables={variables.filter((variable) => variable.type.kind === "string")}
      onChange={(mapOverrideResourceVariableId) => onPatch({ mapOverrideResourceVariableId: mapOverrideResourceVariableId || undefined })}
    />
    <WorkshopMapTemplateVariableBinding
      label={i18n.t("workshop.map.refreshKey")}
      value={text(configuration.mapTemplateRefreshVariableId) ?? ""}
      variables={variables}
      onChange={(mapTemplateRefreshVariableId) => onPatch({ mapTemplateRefreshVariableId: mapTemplateRefreshVariableId || undefined })}
    />
    <FormGroup helperText={i18n.t("workshop.map.scenarioHint")} label={i18n.t("workshop.map.scenario")}>
      <HTMLSelect
        fill
        value={text(configuration.mapScenarioId) ?? ""}
        onChange={(event) => onPatch({
          mapScenarioId: event.currentTarget.value || undefined,
          ...(event.currentTarget.value ? {} : { mapRegenerateAfterScenarioChange: undefined }),
        })}
      >
        <option value="">{i18n.t("workshop.none")}</option>
        {scenarios.map((scenario) => <option key={scenario.scenarioId} value={scenario.scenarioId}>{scenario.name}</option>)}
      </HTMLSelect>
    </FormGroup>
    {scenarioError ? <Callout intent="warning">{i18n.t("workshop.map.scenarioCatalogUnavailable", { error: scenarioError })}</Callout> : null}
    {text(configuration.mapScenarioId) ? <Switch
      checked={configuration.mapRegenerateAfterScenarioChange === true}
      label={i18n.t("workshop.map.regenerateAfterScenarioChange")}
      onChange={(event) => onPatch({ mapRegenerateAfterScenarioChange: event.currentTarget.checked })}
    /> : null}
    <div className="workshop-canonical__map-subsection"><strong>{i18n.t("workshop.map.interface")}</strong></div>
    <Switch checked={configuration.mapShowBaseLayerPicker === true} label={i18n.t("workshop.map.showBaseLayerPicker")} onChange={(event) => onPatch({ mapShowBaseLayerPicker: event.currentTarget.checked })} />
    <Switch checked={configuration.mapShowTemplateLayersPanel === true} label={i18n.t("workshop.map.showLayersPanel")} onChange={(event) => onPatch({ mapShowTemplateLayersPanel: event.currentTarget.checked })} />
    <Switch checked={configuration.mapShowHistogram === true} label={i18n.t("workshop.map.showHistogram")} onChange={(event) => onPatch({ mapShowHistogram: event.currentTarget.checked })} />
    <Switch
      checked={(configuration.mapShowTimelinePanel ?? configuration.mapShowSeriesPanel) === true}
      label={i18n.t("workshop.map.showTimelinePanel")}
      onChange={(event) => onPatch({ mapShowTimelinePanel: event.currentTarget.checked })}
    />
    <Switch checked={configuration.mapEnableClipboardExport === true} label={i18n.t("workshop.map.enableClipboardExport")} onChange={(event) => onPatch({ mapEnableClipboardExport: event.currentTarget.checked })} />
    <FormGroup label={i18n.t("workshop.map.incompleteInputsMessage")}>
      <InputGroup value={text(configuration.mapIncompleteInputsMessage) ?? ""} onChange={(event) => onPatch({ mapIncompleteInputsMessage: event.currentTarget.value })} />
    </FormGroup>
    <div className="workshop-canonical__map-subsection"><strong>{i18n.t("workshop.map.availableActions")}</strong></div>
    {!projectActions.length ? <Callout>{i18n.t("workshop.map.noAvailableActions")}</Callout> : projectActions.map((action) => {
      const enabled = configuredActionIds?.includes(action.id) ?? true;
      const parameterBindings = nestedStringRecord(configuration.mapActionParameterBindings)[action.id] ?? {};
      return <div className="workshop-canonical__map-action" key={action.id}>
        <Switch
          checked={enabled}
          label={action.name ?? action.title ?? action.id}
          onChange={(event) => {
            const current = configuredActionIds ?? projectActions.map((candidate) => candidate.id);
            const next = event.currentTarget.checked
              ? [...new Set([...current, action.id])]
              : current.filter((candidate) => candidate !== action.id);
            const allBindings = nestedStringRecord(configuration.mapActionParameterBindings);
            if (!event.currentTarget.checked) delete allBindings[action.id];
            onPatch({
              mapAvailableActionIds: next.length === projectActions.length ? undefined : next,
              mapActionParameterBindings: Object.keys(allBindings).length ? allBindings : undefined,
            });
          }}
        />
        {enabled ? (action.parameters ?? [])
          .filter(bindableActionParameter)
          .map((parameter) => <WorkshopMapTemplateVariableBinding
            key={parameter.id}
            label={parameter.label ?? parameter.id}
            value={parameterBindings[parameter.id] ?? ""}
            variables={variables.filter(actionDefaultVariable)}
            onChange={(variableId) => {
              const allBindings = nestedStringRecord(configuration.mapActionParameterBindings);
              const nextActionBindings = { ...(allBindings[action.id] ?? {}) };
              if (variableId) nextActionBindings[parameter.id] = variableId;
              else delete nextActionBindings[parameter.id];
              if (Object.keys(nextActionBindings).length) allBindings[action.id] = nextActionBindings;
              else delete allBindings[action.id];
              onPatch({ mapActionParameterBindings: Object.keys(allBindings).length ? allBindings : undefined });
            }}
          />) : null}
      </div>;
    })}
    <div className="workshop-canonical__map-subsection"><strong>{i18n.t("workshop.map.onCreateNewMap")}</strong></div>
    <FormGroup label={i18n.t("workshop.map.action")}>
      <HTMLSelect
        fill
        value={text(configuration.mapCreatedActionId) ?? ""}
        onChange={(event) => onPatch({
          mapCreatedActionId: event.currentTarget.value || undefined,
          mapCreatedActionSavedMapRidParameterId: undefined,
        })}
      >
        <option value="">{i18n.t("workshop.map.noAction")}</option>
        {projectActions.map((action) => <option key={action.id} value={action.id}>{action.name ?? action.title ?? action.id}</option>)}
      </HTMLSelect>
    </FormGroup>
    {createdMapAction ? <FormGroup helperText={i18n.t("workshop.map.savedMapRidParameterHint")} label={i18n.t("workshop.map.savedMapRidParameter")}>
      <HTMLSelect
        fill
        value={text(configuration.mapCreatedActionSavedMapRidParameterId) ?? ""}
        onChange={(event) => onPatch({ mapCreatedActionSavedMapRidParameterId: event.currentTarget.value || undefined })}
      >
        <option value="">{i18n.t("workshop.map.noParameter")}</option>
        {(createdMapAction.parameters ?? [])
          .filter((parameter) => parameter.type === "string")
          .map((parameter) => <option key={parameter.id} value={parameter.id}>{parameter.label ?? parameter.id}</option>)}
      </HTMLSelect>
    </FormGroup> : null}
    <Switch checked={configuration.mapSavingEnabled === true} label={i18n.t("workshop.map.enableSaving")} onChange={(event) => onPatch({ mapSavingEnabled: event.currentTarget.checked })} />
    {configuration.mapSavingEnabled === true ? <>
      <FormGroup label={i18n.t("workshop.map.defaultResourceName")}>
        <InputGroup value={text(configuration.mapDefaultResourceName) ?? ""} onChange={(event) => onPatch({ mapDefaultResourceName: event.currentTarget.value })} />
      </FormGroup>
      <FormGroup helperText={i18n.t("workshop.map.saveFolderHint")} label={i18n.t("workshop.map.defaultFolder")}>
        <HTMLSelect
          fill
          value={text(configuration.mapDefaultFolderId) ?? ""}
          onChange={(event) => onPatch({ mapDefaultFolderId: event.currentTarget.value || undefined })}
        >
          <option value="">{i18n.t("workshop.map.projectRoot")}</option>
          {folders.map((folder) => <option key={folder.resourceId} value={folder.resourceId}>{folder.name}</option>)}
        </HTMLSelect>
      </FormGroup>
      {folderError ? <Callout intent="warning">{i18n.t("workshop.map.saveFolderCatalogUnavailable", { error: folderError })}</Callout> : null}
      <Switch checked={configuration.mapShowResourceDialog !== false} label={i18n.t("workshop.map.showResourceDialogWhenSaving")} onChange={(event) => onPatch({ mapShowResourceDialog: event.currentTarget.checked })} />
    </> : null}
  </>;
}

export function WorkshopMapTemplateVariableBinding({ label, labelInfo, value, variables, onChange }: {
  label: string;
  labelInfo?: string;
  value: string;
  variables: WorkshopVariable[];
  onChange: (variableId: string) => void;
}): JSX.Element {
  const i18n = useI18n();
  return <FormGroup label={label} labelInfo={labelInfo}>
    <HTMLSelect fill value={value} onChange={(event) => onChange(event.currentTarget.value)}>
      <option value="">{i18n.t("workshop.map.unbound")}</option>
      {variables.map((variable) => <option key={variable.id} value={variable.id}>{variable.name}</option>)}
    </HTMLSelect>
  </FormGroup>;
}

function nestedStringRecord(value: unknown): Record<string, Record<string, string>> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).flatMap(([actionId, bindings]) => {
    const parsed = stringRecord(bindings);
    return Object.keys(parsed).length ? [[actionId, parsed]] : [];
  }));
}

function stringRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).flatMap(([key, candidate]) => {
    const parsed = text(candidate);
    return parsed ? [[key, parsed]] : [];
  }));
}

function bindableActionParameter(parameter: NonNullable<ActionType["parameters"]>[number]): boolean {
  return parameter.visibility !== "hidden"
    && parameter.inputMode !== "read_only"
    && !["object_ref", "interface_ref", "file", "attachment", "media_reference", "object_type", "struct"].includes(parameter.type ?? "");
}

function actionDefaultVariable(variable: WorkshopVariable): boolean {
  return !["object_set", "object_set_filter", "array", "struct", "time_series_set"].includes(variable.type.kind);
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
