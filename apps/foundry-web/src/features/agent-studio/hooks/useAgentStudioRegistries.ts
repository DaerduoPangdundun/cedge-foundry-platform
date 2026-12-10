import { useEffect, useRef, useState } from "react";
import type {
  RegisteredToolDescriptor,
  ToolboxDescriptor,
  ToolboxId
} from "#shared";
import type { OntologyCatalogResponse, OntologyRegistryResponse } from "#shared/ontology";

import { apiGet } from "../../../shared/api";
import {
  fetchToolboxRegistry,
  fetchToolboxTools,
  preferredAgentToolboxId
} from "../../../shared/tool-registry";
import type { ActionTypeRegistryResponse, LogicRegistryResponse } from "../../../shared/types";
import { localizedRuntimeValue } from "../lib/utils";
import {
  actionTypeToolOptions,
  logicFunctionToolOptions,
  projectCatalogQuery,
  queryObjectsDataBindingFromSource
} from "../model/agentStudioModel";
import type {
  ActionTypeToolOption,
  LogicFunctionToolOption,
  RuntimeObjectTypeOption
} from "../model/types";

type UseAgentStudioRegistriesOptions = {
  currentProjectId: string | null;
  enabled: boolean;
  locale: string;
  runtimeOntologyLabel: string;
  toolsLoadFailedMessage: string;
  setAgentNotice: (message: string | null) => void;
};

type AgentStudioOntologyResponse = OntologyCatalogResponse | OntologyRegistryResponse;
type ToolboxCatalogScope = {
  projectId: string | null;
  signal: AbortSignal;
  status: "idle" | "loading" | "loaded";
};

export function useAgentStudioRegistries({
  currentProjectId,
  enabled,
  locale,
  runtimeOntologyLabel,
  toolsLoadFailedMessage,
  setAgentNotice
}: UseAgentStudioRegistriesOptions) {
  const [objectTypeOptions, setObjectTypeOptions] = useState<RuntimeObjectTypeOption[]>([]);
  const [logicFunctionOptions, setLogicFunctionOptions] = useState<LogicFunctionToolOption[]>([]);
  const [actionTypeOptions, setActionTypeOptions] = useState<ActionTypeToolOption[]>([]);
  const [loadingLogicFunctions, setLoadingLogicFunctions] = useState(false);
  const [loadingActionTypes, setLoadingActionTypes] = useState(false);
  const [toolboxes, setToolboxes] = useState<ToolboxDescriptor[]>([]);
  const [toolboxTools, setToolboxTools] = useState<Record<string, RegisteredToolDescriptor[]>>({});
  const [activeToolboxId, setActiveToolboxId] = useState<ToolboxId | null>(null);
  const [loadingToolboxId, setLoadingToolboxId] = useState<ToolboxId | null>(null);
  const objectTypesRequestRef = useRef(0);
  const logicFunctionsRequestRef = useRef(0);
  const actionTypesRequestRef = useRef(0);
  const catalogScopeRef = useRef("");
  const toolboxScopeRef = useRef<ToolboxCatalogScope | null>(null);
  const toolboxToolsRef = useRef(toolboxTools);
  toolboxToolsRef.current = toolboxTools;

  async function loadObjectTypes() {
    const requestId = objectTypesRequestRef.current + 1;
    objectTypesRequestRef.current = requestId;
    const requestProjectId = currentProjectId;
    if (!requestProjectId) {
      setObjectTypeOptions([]);
      return;
    }
    try {
      const response = await apiGet<AgentStudioOntologyResponse>(`/api/ontology/catalog?${projectCatalogQuery(requestProjectId)}`);
      if (requestId !== objectTypesRequestRef.current || requestProjectId !== currentProjectId) return;
      const links = response.links ?? [];
      const objectTypes = "canonicalObjectTypes" in response
        ? response.canonicalObjectTypes
        : response.objectTypes;
      const ontologyVersion = "baseVersion" in response ? response.baseVersion : response.version;
      const options = objectTypes.map((objectType) => {
        const dataSources = objectType.dataSources ?? [];
        const binding = dataSources
          .map((sourceId) => queryObjectsDataBindingFromSource(sourceId, requestProjectId))
          .find(Boolean) ?? null;
        return {
          optionKey: [objectType.id, binding?.resourceType, binding?.resourceId, ...dataSources]
            .filter(Boolean)
            .join("::"),
          id: objectType.id,
          label: localizedRuntimeValue(objectType.label, locale) ?? objectType.id,
          apiName: objectType.id,
          category: objectType.category,
          description: localizedRuntimeValue(objectType.description, locale) ?? "",
          icon: "cube",
          linkedObjectTypeCount: links.filter((link) => link.from === objectType.id || link.to === objectType.id).length,
          ontologyName: ontologyVersion || runtimeOntologyLabel,
          dataSources,
          ...(binding ? {
            objectProjectId: binding.projectId,
            objectResourceId: binding.resourceId,
            objectResourceType: binding.resourceType
          } : {}),
          properties: objectType.properties.map((property) => ({
            id: property.id,
            label: localizedRuntimeValue(property.label, locale) ?? property.id,
            required: property.required,
            type: property.type
          })),
          sampleCount: objectType.sampleCount,
          objectCount: objectType.objectCount,
          objectCountStatus: objectType.objectCountStatus
        };
      });
      setObjectTypeOptions(options);
    } catch {
      if (requestId !== objectTypesRequestRef.current || requestProjectId !== currentProjectId) return;
      setObjectTypeOptions([]);
    }
  }

  async function loadLogicFunctions() {
    const requestId = logicFunctionsRequestRef.current + 1;
    logicFunctionsRequestRef.current = requestId;
    const requestProjectId = currentProjectId;
    if (!requestProjectId) {
      setLogicFunctionOptions([]);
      return;
    }
    setLoadingLogicFunctions(true);
    try {
      const response = await apiGet<LogicRegistryResponse>(`/api/logic/functions?${projectCatalogQuery(requestProjectId)}`);
      if (requestId !== logicFunctionsRequestRef.current || requestProjectId !== currentProjectId) return;
      setLogicFunctionOptions(logicFunctionToolOptions(response, locale));
    } catch {
      if (requestId !== logicFunctionsRequestRef.current || requestProjectId !== currentProjectId) return;
      setLogicFunctionOptions([]);
    } finally {
      if (requestId === logicFunctionsRequestRef.current) setLoadingLogicFunctions(false);
    }
  }

  async function loadActionTypes() {
    const requestId = actionTypesRequestRef.current + 1;
    actionTypesRequestRef.current = requestId;
    const requestProjectId = currentProjectId;
    if (!requestProjectId) {
      setActionTypeOptions([]);
      return;
    }
    setLoadingActionTypes(true);
    try {
      const response = await apiGet<ActionTypeRegistryResponse>(`/api/action-types?${projectCatalogQuery(requestProjectId)}`);
      if (requestId !== actionTypesRequestRef.current || requestProjectId !== currentProjectId) return;
      setActionTypeOptions(actionTypeToolOptions(response));
    } catch {
      if (requestId !== actionTypesRequestRef.current || requestProjectId !== currentProjectId) return;
      setActionTypeOptions([]);
    } finally {
      if (requestId === actionTypesRequestRef.current) setLoadingActionTypes(false);
    }
  }

  async function loadToolboxes(scope: ToolboxCatalogScope) {
    if (scope.status !== "idle") return;
    scope.status = "loading";
    try {
      const response = await fetchToolboxRegistry(scope.signal, scope.projectId);
      if (scope.signal.aborted) return;
      scope.status = "loaded";
      setToolboxes(response.toolboxes);
      const preferredToolboxId = preferredAgentToolboxId(response.toolboxes);
      setActiveToolboxId((current) => current ?? preferredToolboxId);
      if (preferredToolboxId) void loadToolboxTools(preferredToolboxId, scope);
    } catch (error) {
      if (scope.signal.aborted) return;
      scope.status = "idle";
      setAgentNotice(error instanceof Error ? error.message : toolsLoadFailedMessage);
    }
  }

  async function loadToolboxTools(toolboxId: ToolboxId, scope = toolboxScopeRef.current) {
    if (!scope || scope.signal.aborted || scope.projectId !== currentProjectId || toolboxToolsRef.current[toolboxId]) return;
    setLoadingToolboxId(toolboxId);
    try {
      const response = await fetchToolboxTools(toolboxId, scope.signal, scope.projectId);
      if (scope.signal.aborted) return;
      setToolboxTools((current) => ({ ...current, [toolboxId]: response.tools }));
    } catch (error) {
      if (!scope.signal.aborted) setAgentNotice(error instanceof Error ? error.message : toolsLoadFailedMessage);
    } finally {
      if (!scope.signal.aborted) setLoadingToolboxId((current) => current === toolboxId ? null : current);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    toolboxScopeRef.current = { projectId: currentProjectId, signal: controller.signal, status: "idle" };
    toolboxToolsRef.current = {};
    setToolboxes([]);
    setToolboxTools({});
    setActiveToolboxId(null);
    setLoadingToolboxId(null);
    return () => controller.abort();
  }, [currentProjectId]);

  useEffect(() => {
    const scope = toolboxScopeRef.current;
    if (enabled && scope) void loadToolboxes(scope);
  }, [currentProjectId, enabled]);

  useEffect(() => {
    if (!enabled) return;
    const catalogScope = `${currentProjectId ?? ""}\0${locale}`;
    if (catalogScopeRef.current === catalogScope) return;
    catalogScopeRef.current = catalogScope;
    void loadObjectTypes();
    void loadLogicFunctions();
    void loadActionTypes();
  }, [currentProjectId, enabled, locale]);

  const currentToolboxScope = toolboxScopeRef.current?.projectId === currentProjectId;
  return {
    objectTypeOptions,
    logicFunctionOptions,
    actionTypeOptions,
    loadingLogicFunctions,
    loadingActionTypes,
    toolboxes: currentToolboxScope ? toolboxes : [],
    toolboxTools: currentToolboxScope ? toolboxTools : {},
    activeToolboxId: currentToolboxScope ? activeToolboxId : null,
    setActiveToolboxId,
    loadingToolboxId: currentToolboxScope ? loadingToolboxId : null,
    loadObjectTypes,
    loadLogicFunctions,
    loadActionTypes,
    loadToolboxTools
  };
}
