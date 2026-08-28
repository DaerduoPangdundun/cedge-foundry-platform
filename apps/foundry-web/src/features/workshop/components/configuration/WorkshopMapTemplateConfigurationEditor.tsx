import { MAP_TEMPLATE_RESOURCE_TYPE, type PlatformProjectResourceRecord } from "#shared/projects";
import type { SimulationScenario } from "#shared/simulation";
import type { WorkshopVariable, WorkshopWidgetInstance } from "#shared/workshop";
import type { ActionType } from "../../../../shared/types";
import {
  Callout,
  FormGroup,
  HTMLSelect,
  Spinner,
} from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import { loadAllProjectResources } from "../../../../shared/projectResourcePagination";
import {
  savedMapTemplateState,
  type MapTemplateParameter
} from "../../../map/model/templates/mapTemplate";
import { loadSimulationScenarios } from "../../../simulation/clients/simulationDiscoveryClient";
import { createProjectScopedSimulationUrl } from "../../../simulation/clients/simulationClientUrl";
import { useI18n } from "../../../../i18n/context";
import { workshopMapTemplateParameterAcceptsVariable } from "../../model/workshopCanonicalMapTemplateRuntime";
import {
  WorkshopMapTemplateConfigurationSections,
  WorkshopMapTemplateVariableBinding,
} from "./WorkshopMapTemplateConfigurationSections";

export function WorkshopMapTemplateConfigurationEditor({
  actionTypes,
  projectId,
  variables,
  widget,
  onChange
}: {
  actionTypes: ActionType[];
  projectId: string;
  variables: WorkshopVariable[];
  widget: WorkshopWidgetInstance;
  onChange: (widget: WorkshopWidgetInstance) => void;
}) {
  const i18n = useI18n();
  const [resources, setResources] = useState<PlatformProjectResourceRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scenarios, setScenarios] = useState<SimulationScenario[]>([]);
  const [scenarioError, setScenarioError] = useState<string | null>(null);
  const [folders, setFolders] = useState<PlatformProjectResourceRecord[]>([]);
  const [folderError, setFolderError] = useState<string | null>(null);
  const configuration = widget.configuration;
  const resourceId = text(configuration.mapTemplateResourceId);
  const configuredActionIds = stringArray(configuration.mapAvailableActionIds);
  const projectActions = actionTypes.filter((action) => (
    !projectId
    || action.projectId === projectId
    || action.projectBinding?.projectId === projectId
  ));
  useEffect(() => {
    if (!projectId) {
      setResources([]);
      return undefined;
    }
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void loadAllProjectResources({
      context: "Workshop Map template picker",
      filters: { resourceType: MAP_TEMPLATE_RESOURCE_TYPE },
      maxItems: 500,
      projectId,
      signal: controller.signal
    }).then((candidates) => {
      if (!controller.signal.aborted) {
        setResources(candidates.filter((candidate) => (
          candidate.projectId === projectId
          && candidate.resourceType === MAP_TEMPLATE_RESOURCE_TYPE
          && candidate.status === "active"
        )));
      }
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : String(cause));
      }
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [projectId]);
  useEffect(() => {
    if (!projectId) {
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
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) {
        setFolders([]);
        setFolderError(cause instanceof Error ? cause.message : String(cause));
      }
    });
    return () => controller.abort();
  }, [projectId]);
  useEffect(() => {
    if (!projectId) {
      setScenarios([]);
      setScenarioError(null);
      return undefined;
    }
    const controller = new AbortController();
    setScenarioError(null);
    void loadSimulationScenarios(
      createProjectScopedSimulationUrl(projectId),
      { limit: 100 },
      controller.signal
    ).then((response) => {
      if (!controller.signal.aborted) setScenarios(response.scenarios);
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) {
        setScenarios([]);
        setScenarioError(cause instanceof Error ? cause.message : i18n.t("workshop.map.scenarioCatalogUnavailable", { error: "unknown error" }));
      }
    });
    return () => controller.abort();
  }, [i18n, projectId]);
  const selectedResource = resources.find((resource) => resource.resourceId === resourceId);
  const template = useMemo(
    () => selectedResource ? savedMapTemplateState(selectedResource.metadata) : null,
    [selectedResource]
  );
  const bindings = stringRecord(configuration.mapTemplateParameterBindings);
  const patch = (updates: Record<string, unknown>) => onChange({
    ...widget,
    configuration: { ...configuration, ...updates }
  });
  const selectResource = (nextResourceId: string) => patch({
    mapTemplateProjectId: projectId,
    mapTemplateResourceId: nextResourceId || undefined,
    mapTemplateParameterBindings: nextResourceId === resourceId ? bindings : {}
  });
  return <>
    <FormGroup helperText={i18n.t("workshop.map.templateResourceHint")} label={i18n.t("workshop.map.templateResource")}>
      <HTMLSelect disabled={!projectId || loading} fill value={resourceId ?? ""} onChange={(event) => selectResource(event.currentTarget.value)}>
        <option value="">{i18n.t("workshop.map.selectTemplate")}</option>
        {resources.map((resource) => <option key={resource.resourceId} value={resource.resourceId}>{resource.name}</option>)}
      </HTMLSelect>
    </FormGroup>
    {loading ? <Spinner size={18} /> : null}
    {error ? <Callout intent="danger">{i18n.t("workshop.map.catalogUnavailable", { error })}</Callout> : null}
    {resourceId && !loading && !selectedResource ? <Callout intent="danger">{i18n.t("workshop.map.selectedTemplateUnavailable")}</Callout> : null}
    {selectedResource && !template ? <Callout intent="danger">{i18n.t("workshop.map.invalidTemplateContract")}</Callout> : null}
    {template ? <>
      <div className="workshop-canonical__map-subsection"><strong>{i18n.t("workshop.map.parameters")}</strong></div>
      {template.parameters.length ? template.parameters.map((parameter) => <TemplateParameterBinding
        binding={bindings[parameter.id] ?? ""}
        key={parameter.id}
        parameter={parameter}
        variables={variables}
        onChange={(variableId) => patch({
          mapTemplateParameterBindings: {
            ...bindings,
            [parameter.id]: variableId || undefined
          }
        })}
      />) : <Callout>{i18n.t("workshop.map.noTemplateParameters")}</Callout>}
    </> : null}
    <WorkshopMapTemplateConfigurationSections
      configuration={configuration}
      configuredActionIds={configuredActionIds}
      folderError={folderError}
      folders={folders}
      projectActions={projectActions}
      scenarioError={scenarioError}
      scenarios={scenarios}
      variables={variables}
      onPatch={patch}
    />
  </>;
}

function TemplateParameterBinding({ binding, parameter, variables, onChange }: {
  binding: string;
  parameter: MapTemplateParameter;
  variables: WorkshopVariable[];
  onChange: (variableId: string) => void;
}) {
  const compatible = variables.filter((variable) => workshopMapTemplateParameterAcceptsVariable(parameter, variable));
  const type = parameter.type === "object" ? `ObjectSet<${parameter.objectTypeId}>` : parameter.type;
  return <WorkshopMapTemplateVariableBinding
    label={`${parameter.name}${parameter.required ? " *" : ""}`}
    labelInfo={type}
    value={binding}
    variables={compatible}
    onChange={onChange}
  />;
}

function stringRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).flatMap(([key, candidate]) => {
    const parsed = text(candidate);
    return parsed ? [[key, parsed]] : [];
  }));
}

function stringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const parsed = value.filter((candidate): candidate is string => typeof candidate === "string" && candidate.trim().length > 0);
  return parsed.length === value.length ? parsed.map((candidate) => candidate.trim()) : undefined;
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
