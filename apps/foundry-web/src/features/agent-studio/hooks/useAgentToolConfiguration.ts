import { useEffect, useState } from "react";
import type { PlatformAgentApplicationVariable } from "#shared/agents";

import {
  APPLY_ACTION_TOOL_NAME,
  CALL_FUNCTION_TOOL_NAME,
  QUERY_OBJECTS_TOOL_NAME,
  QUERY_CONNECTION_RECORDS_TOOL_NAME,
  UPDATE_APPLICATION_VARIABLE_TOOL_NAME,
  applyActionConfigFromBindings,
  callFunctionConfigForOption,
  callFunctionConfigFromBindings,
  commandsConfigFromBindings,
  commonQueryObjectsDataBinding,
  defaultApplyActionToolConfig,
  defaultCallFunctionToolConfig,
  defaultCommandsToolConfig,
  defaultQueryObjectsToolConfig,
  defaultQueryConnectionRecordsToolConfig,
  defaultUpdateApplicationVariableToolConfig,
  logicFunctionOptionForConfig,
  normalizeAgentToolNames,
  normalizedQueryObjectsMaxRows,
  normalizedStringArray,
  queryObjectsConfigFromBindings,
  queryConnectionRecordsConfigFromBindings,
  updateApplicationVariableConfigFromBindings
} from "../model/agentStudioModel";
import type {
  ActionTypeToolOption,
  ApplyActionToolConfig,
  CallFunctionToolConfig,
  CommandsToolConfig,
  LogicFunctionToolOption,
  QueryObjectsToolConfig,
  QueryConnectionRecordsToolConfig,
  RuntimeObjectTypeOption,
  UpdateApplicationVariableToolConfig
} from "../model/types";
import type { PlatformAgentToolBinding } from "#shared/agents";

type UseAgentToolConfigurationOptions = {
  actionTypeOptions: ActionTypeToolOption[];
  agentVariables: PlatformAgentApplicationVariable[];
  currentProjectId: string | null;
  logicFunctionOptions: LogicFunctionToolOption[];
  objectTypeOptions: RuntimeObjectTypeOption[];
  onLoadActionTypes: () => void;
  onLoadLogicFunctions: () => void;
};

export function useAgentToolConfiguration({
  actionTypeOptions,
  agentVariables,
  currentProjectId,
  logicFunctionOptions,
  objectTypeOptions,
  onLoadActionTypes,
  onLoadLogicFunctions
}: UseAgentToolConfigurationOptions) {
  const [agentToolNames, setAgentToolNames] = useState<string[]>([]);
  const [queryObjectsToolConfig, setQueryObjectsToolConfig] = useState<QueryObjectsToolConfig>(() => defaultQueryObjectsToolConfig());
  const [queryConnectionRecordsToolConfig, setQueryConnectionRecordsToolConfig] = useState<QueryConnectionRecordsToolConfig>(() => defaultQueryConnectionRecordsToolConfig());
  const [callFunctionToolConfig, setCallFunctionToolConfig] = useState<CallFunctionToolConfig>(() => defaultCallFunctionToolConfig());
  const [applyActionToolConfig, setApplyActionToolConfig] = useState<ApplyActionToolConfig>(() => defaultApplyActionToolConfig());
  const [updateApplicationVariableToolConfig, setUpdateApplicationVariableToolConfig] = useState<UpdateApplicationVariableToolConfig>(() => defaultUpdateApplicationVariableToolConfig());
  const [commandsToolConfig, setCommandsToolConfig] = useState<CommandsToolConfig>(() => defaultCommandsToolConfig());

  useEffect(() => {
    setQueryObjectsToolConfig((current) => {
      const selectedObjectTypeIds = current.selectionMode === "dynamic"
        ? current.allowedObjectTypeIds
        : current.objectTypeIds;
      if (current.objectResourceId || !selectedObjectTypeIds.length || !objectTypeOptions.length) return current;
      const binding = commonQueryObjectsDataBinding(selectedObjectTypeIds, objectTypeOptions, currentProjectId);
      if (!binding) return current;
      return {
        ...current,
        objectProjectId: binding.projectId,
        objectResourceId: binding.resourceId,
        objectResourceType: binding.resourceType
      };
    });
  }, [currentProjectId, objectTypeOptions]);

  useEffect(() => {
    if (!agentToolNames.includes(CALL_FUNCTION_TOOL_NAME) || callFunctionToolConfig.functionId || !logicFunctionOptions.length) return;
    const option = logicFunctionOptions[0] ?? null;
    setCallFunctionToolConfig((current) => ({
      ...current,
      ...callFunctionConfigForOption(option),
      functionId: current.functionId || option?.id || ""
    }));
  }, [agentToolNames, callFunctionToolConfig.functionId, logicFunctionOptions]);

  useEffect(() => {
    if (!agentToolNames.includes(CALL_FUNCTION_TOOL_NAME) || !callFunctionToolConfig.functionId || !logicFunctionOptions.length) return;
    const option = logicFunctionOptionForConfig(logicFunctionOptions, callFunctionToolConfig);
    if (!option) return;
    if (
      callFunctionToolConfig.functionProjectId === (option.projectId ?? "") &&
      callFunctionToolConfig.functionResourceId === (option.resourceId ?? "") &&
      callFunctionToolConfig.functionResourceType === (option.resourceType ?? "")
    ) {
      return;
    }
    setCallFunctionToolConfig((current) => ({
      ...current,
      ...callFunctionConfigForOption(option)
    }));
  }, [
    agentToolNames,
    callFunctionToolConfig,
    logicFunctionOptions
  ]);

  useEffect(() => {
    if (!agentToolNames.includes(APPLY_ACTION_TOOL_NAME) || applyActionToolConfig.actionTypeId || !actionTypeOptions.length) return;
    const action = actionTypeOptions[0];
    setApplyActionToolConfig((current) => ({
      ...current,
      actionTypeId: current.actionTypeId || action.id,
      objectTypeId: current.objectTypeId || action.objectTypeIds[0] || ""
    }));
  }, [actionTypeOptions, agentToolNames, applyActionToolConfig.actionTypeId]);

  useEffect(() => {
    if (!agentToolNames.includes(UPDATE_APPLICATION_VARIABLE_TOOL_NAME)) return;
    const writableVariables = agentVariables.filter((variable) => variable.accessMode === "READ_WRITE");
    if (!writableVariables.length) {
      if (updateApplicationVariableToolConfig.variableId) {
        setUpdateApplicationVariableToolConfig(defaultUpdateApplicationVariableToolConfig());
      }
      return;
    }
    if (
      updateApplicationVariableToolConfig.variableId &&
      writableVariables.some((variable) => variable.variableId === updateApplicationVariableToolConfig.variableId)
    ) {
      return;
    }
    setUpdateApplicationVariableToolConfig((current) => ({
      ...current,
      variableId: writableVariables[0]?.variableId || ""
    }));
  }, [agentToolNames, agentVariables, updateApplicationVariableToolConfig.variableId]);

  function applyToolBindings(toolNames: string[], toolBindings: PlatformAgentToolBinding[] = []) {
    setAgentToolNames(normalizeAgentToolNames(toolNames));
    setQueryObjectsToolConfig(queryObjectsConfigFromBindings(toolBindings));
    setQueryConnectionRecordsToolConfig(queryConnectionRecordsConfigFromBindings(toolBindings));
    setCallFunctionToolConfig(callFunctionConfigFromBindings(toolBindings));
    setApplyActionToolConfig(applyActionConfigFromBindings(toolBindings));
    setUpdateApplicationVariableToolConfig(updateApplicationVariableConfigFromBindings(toolBindings));
    setCommandsToolConfig(commandsConfigFromBindings(toolBindings));
  }

  function resetToolConfiguration() {
    setAgentToolNames([]);
    setQueryObjectsToolConfig(defaultQueryObjectsToolConfig());
    setQueryConnectionRecordsToolConfig(defaultQueryConnectionRecordsToolConfig());
    setCallFunctionToolConfig(defaultCallFunctionToolConfig());
    setApplyActionToolConfig(defaultApplyActionToolConfig());
    setUpdateApplicationVariableToolConfig(defaultUpdateApplicationVariableToolConfig());
    setCommandsToolConfig(defaultCommandsToolConfig());
  }

  function updateQueryObjectsToolConfig(patch: Partial<QueryObjectsToolConfig>) {
    setQueryObjectsToolConfig((current) => {
      const objectTypeIds = patch.objectTypeIds === undefined ? current.objectTypeIds : normalizedStringArray(patch.objectTypeIds);
      const allowedObjectTypeIds = patch.allowedObjectTypeIds === undefined ? current.allowedObjectTypeIds : normalizedStringArray(patch.allowedObjectTypeIds);
      const selectionMode = patch.selectionMode ?? current.selectionMode;
      const selectedObjectTypeIds = selectionMode === "dynamic" ? allowedObjectTypeIds : objectTypeIds;
      const selectionChanged = patch.objectTypeIds !== undefined || patch.allowedObjectTypeIds !== undefined || patch.selectionMode !== undefined;
      const inferredBinding = !selectionChanged
        ? null
        : commonQueryObjectsDataBinding(selectedObjectTypeIds, objectTypeOptions, currentProjectId);
      return {
        description: patch.description ?? current.description,
        maxRows: patch.maxRows === undefined ? current.maxRows : normalizedQueryObjectsMaxRows(patch.maxRows),
        selectionMode,
        objectTypeIds,
        allowedObjectTypeIds,
        objectProjectId: patch.objectProjectId ?? (!selectionChanged ? current.objectProjectId : inferredBinding?.projectId ?? ""),
        objectResourceId: patch.objectResourceId ?? (!selectionChanged ? current.objectResourceId : inferredBinding?.resourceId ?? ""),
        objectResourceType: patch.objectResourceType ?? (!selectionChanged ? current.objectResourceType : inferredBinding?.resourceType ?? "")
      };
    });
  }

  function updateQueryConnectionRecordsToolConfig(patch: Partial<QueryConnectionRecordsToolConfig>) {
    setQueryConnectionRecordsToolConfig((current) => ({
      ...current,
      ...patch,
      maxRows: patch.maxRows === undefined ? current.maxRows : normalizedQueryObjectsMaxRows(patch.maxRows),
      previewFields: patch.previewFields === undefined ? current.previewFields : normalizedStringArray(patch.previewFields),
      timestampFields: patch.timestampFields === undefined ? current.timestampFields : normalizedStringArray(patch.timestampFields)
    }));
  }

  function updateCallFunctionToolConfig(patch: Partial<CallFunctionToolConfig>) {
    const selectedOption = patch.functionId !== undefined
      ? logicFunctionOptions.find((option) => option.id === patch.functionId) ?? null
      : undefined;
    setCallFunctionToolConfig((current) => ({
      description: patch.description ?? current.description,
      functionId: patch.functionId ?? current.functionId,
      functionProjectId: patch.functionProjectId
        ?? selectedOption?.projectId
        ?? (patch.functionId !== undefined ? "" : current.functionProjectId),
      functionResourceId: patch.functionResourceId
        ?? selectedOption?.resourceId
        ?? (patch.functionId !== undefined ? "" : current.functionResourceId),
      functionResourceType: patch.functionResourceType
        ?? selectedOption?.resourceType
        ?? (patch.functionId !== undefined ? "" : current.functionResourceType)
    }));
  }

  function updateApplyActionToolConfig(patch: Partial<ApplyActionToolConfig>) {
    setApplyActionToolConfig((current) => {
      const selectedAction = patch.actionTypeId
        ? actionTypeOptions.find((actionType) => actionType.id === patch.actionTypeId)
        : null;
      return {
        description: patch.description ?? current.description,
        actionTypeId: patch.actionTypeId ?? current.actionTypeId,
        objectTypeId: patch.objectTypeId ?? selectedAction?.objectTypeIds[0] ?? current.objectTypeId
      };
    });
  }

  function updateApplicationVariableToolConfigPatch(patch: Partial<UpdateApplicationVariableToolConfig>) {
    setUpdateApplicationVariableToolConfig((current) => ({
      description: patch.description ?? current.description,
      variableId: patch.variableId ?? current.variableId
    }));
  }

  function updateCommandsToolConfig(patch: Partial<CommandsToolConfig>) {
    setCommandsToolConfig((current) => {
      const commands = patch.commands ?? current.commands;
      const activeCommandId = patch.activeCommandId !== undefined
        ? patch.activeCommandId
        : current.activeCommandId;
      return {
        commands,
        activeCommandId: commands.some((command) => command.commandId === activeCommandId)
          ? activeCommandId
          : commands[0]?.commandId ?? ""
      };
    });
  }

  function toggleAgentTool(toolName: string) {
    const removingQueryObjectsTool = toolName === QUERY_OBJECTS_TOOL_NAME && agentToolNames.includes(toolName);
    const removingQueryConnectionRecordsTool = toolName === QUERY_CONNECTION_RECORDS_TOOL_NAME && agentToolNames.includes(toolName);
    const removingCallFunctionTool = toolName === CALL_FUNCTION_TOOL_NAME && agentToolNames.includes(toolName);
    const removingApplyActionTool = toolName === APPLY_ACTION_TOOL_NAME && agentToolNames.includes(toolName);
    const removingUpdateApplicationVariableTool = toolName === UPDATE_APPLICATION_VARIABLE_TOOL_NAME && agentToolNames.includes(toolName);
    setAgentToolNames((names) =>
      normalizeAgentToolNames(names.includes(toolName)
        ? names.filter((name) => name !== toolName)
        : [...names, toolName])
    );
    if (removingQueryObjectsTool) setQueryObjectsToolConfig(defaultQueryObjectsToolConfig());
    if (removingQueryConnectionRecordsTool) setQueryConnectionRecordsToolConfig(defaultQueryConnectionRecordsToolConfig());
    if (removingCallFunctionTool) setCallFunctionToolConfig(defaultCallFunctionToolConfig());
    if (removingApplyActionTool) setApplyActionToolConfig(defaultApplyActionToolConfig());
    if (removingUpdateApplicationVariableTool) setUpdateApplicationVariableToolConfig(defaultUpdateApplicationVariableToolConfig());
    if (toolName === CALL_FUNCTION_TOOL_NAME && !agentToolNames.includes(toolName)) onLoadLogicFunctions();
    if (toolName === APPLY_ACTION_TOOL_NAME && !agentToolNames.includes(toolName)) onLoadActionTypes();
  }

  return {
    agentToolNames,
    queryObjectsToolConfig,
    queryConnectionRecordsToolConfig,
    callFunctionToolConfig,
    applyActionToolConfig,
    updateApplicationVariableToolConfig,
    commandsToolConfig,
    applyToolBindings,
    resetToolConfiguration,
    setAgentToolNames,
    updateQueryObjectsToolConfig,
    updateQueryConnectionRecordsToolConfig,
    updateCallFunctionToolConfig,
    updateApplyActionToolConfig,
    updateApplicationVariableToolConfigPatch,
    updateCommandsToolConfig,
    toggleAgentTool
  };
}
