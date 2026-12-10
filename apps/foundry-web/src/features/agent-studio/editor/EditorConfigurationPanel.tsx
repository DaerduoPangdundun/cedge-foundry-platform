import {
  Alert,
  Button,
  Callout,
  Icon,
  Intent
} from "@blueprintjs/core";
import { useMemo, useState } from "react";
import type {
  RegisteredToolDescriptor,
  ToolboxDescriptor,
  ToolboxId
} from "#shared";
import type {
  PlatformAgentApplicationVariable,
  PlatformAgentConversationSettings,
  PlatformAgentExecutionMode,
  PlatformAgentGovernanceSettings,
  PlatformAgentKnowledgeSourceBinding,
  PlatformAgentOutputContract,
  PlatformAgentPublishSettings
} from "#shared/agents";
import type { AipControlSettingsResponse } from "../../../shared/types";
import { AGENT_STUDIO_TOOLBOX_ID } from "../../../shared/tool-registry";
import { useI18n } from "../../../i18n/context";
import { studioCopy } from "../model/copy";
import type {
  ActionTypeToolOption,
  ApplyActionToolConfig,
  ApplicationVariableKind,
  CallFunctionToolConfig,
  CommandsToolConfig,
  AgentCommandBindingConfig,
  LogicFunctionToolOption,
  QueryObjectsToolConfig,
  QueryConnectionRecordsToolConfig,
  RuntimeObjectTypeOption,
  UpdateApplicationVariableToolConfig
} from "../model/types";
import type { PersistedAgentEditorState } from "../model/agentStudioModel";
import type { AgentKnowledgeSessionState } from "../hooks/useAgentKnowledgeSessions";
import type { RuntimeAgentResourceBinding } from "../model/resourceBinding";
import {
  AGENT_STUDIO_TOOL_PRESENTATION,
  COMMAND_CATALOG,
} from "./editorConfigurationCatalog";
import {
  ApplyActionToolConfigPanel,
  CallFunctionToolConfigPanel,
  CommandsToolConfigPanel,
  GeotemporalToolConfigPanel,
  QueryObjectsToolConfigPanel,
  UpdateVariableToolConfigPanel
} from "./ToolConfigPanels";
import { MailboxConnectionToolConfigPanel } from "./MailboxConnectionToolConfigPanel";
import { ApplicationStateSection } from "./ApplicationStateSection";
import { useCommandPicker } from "./useCommandPicker";
import { useInstructionsComposer } from "./useInstructionsComposer";
import { useQueryObjectsPicker } from "./useQueryObjectsPicker";
import { SqlObjectTypePickerModal } from "./SqlObjectTypePickerModal";
import { CommandPickerModal } from "./CommandPickerModal";
import { AgentConversationStartersSection } from "./AgentConversationStartersSection";
import { AgentLlmSettingsSection } from "./AgentLlmSettingsSection";
import { AgentGuardrailsSection } from "./AgentGuardrailsSection";
import { AgentToolsSection } from "./AgentToolsSection";
import { ProjectKnowledgeFilePicker } from "./ProjectKnowledgeFilePicker";
import { RetrievalContextConfigPanel } from "./RetrievalContextConfigPanel";
import { BoundKnowledgeSourceRow } from "./BoundKnowledgeSourceRow";
import { ProjectReferencePicker } from "./ProjectReferencePicker";
import { useAgentKnowledgeContext } from "./useAgentKnowledgeContext";
import { AgentToolDetailPanel } from "./AgentToolDetailPanel";
import { AgentToolCatalogPanel } from "./AgentToolCatalogPanel";

export function EditorConfigurationPanel({
  activeAgentModel,
  aipControl,
  activeApplicationVariableId,
  activeToolboxId,
  agentGovernance,
  agentBinding = null,
  agentExecutionMode = "tool_loop",
  agentOutputContract = null,
  agentModelOptions,
  agentSpeechModel,
  agentSpeechModelOptions,
  agentPublishSettings,
  agentToolNames,
  agentVariables,
  actionTypeOptions,
  applicationVariableMenuOpen,
  applyActionToolConfig,
  callFunctionToolConfig,
  commandsToolConfig,
  currentAgentResourceId,
  currentAgentResourceType,
  currentProjectId,
  instructions,
  knowledgeSession,
  knowledgeSessionBusy = false,
  knowledgeSessionError = null,
  loadingActionTypes,
  loadingLogicFunctions,
  loadingToolboxId,
  logicFunctionOptions,
  objectTypeOptions,
  queryObjectsToolConfig,
  queryConnectionRecordsToolConfig,
  temperature,
  toolPickerOpen,
  toolboxes,
  toolboxTools,
  onAgentGovernanceChange,
  onAgentExecutionModeChange = () => undefined,
  onAgentOutputContractChange = () => undefined,
  onAgentModelChange,
  onAgentSpeechModelChange,
  onAgentPublishSettingsChange,
  onFlushActiveAgentDraft,
  onInstructionsChange,
  onClearKnowledgeSession,
  onUploadKnowledgeFiles,
  onOpenApplicationVariable,
  onApplyActionToolConfigChange,
  onCallFunctionToolConfigChange,
  onCommandsToolConfigChange,
  onQueryObjectsToolConfigChange,
  onQueryConnectionRecordsToolConfigChange,
  onRefreshActionTypes,
  onRefreshLogicFunctions,
  onRefreshObjectTypes,
  onSelectApplicationVariable,
  onTemperatureChange,
  onToggleAgentTool,
  onToggleApplicationVariableMenu,
  onToggleToolPicker,
  onUpdateApplicationVariableToolConfigChange,
  onOpenDetailsPanel,
  onCollapsePanel,
  updateApplicationVariableToolConfig
}: {
  activeAgentModel: string;
  aipControl?: AipControlSettingsResponse | null;
  activeApplicationVariableId: string | null;
  activeToolboxId: ToolboxId | null;
  agentGovernance: PlatformAgentGovernanceSettings;
  agentBinding?: RuntimeAgentResourceBinding | null;
  agentExecutionMode?: PlatformAgentExecutionMode;
  agentOutputContract?: PlatformAgentOutputContract | null;
  agentModelOptions: string[];
  agentSpeechModel: string;
  agentSpeechModelOptions: string[];
  agentPublishSettings: PlatformAgentPublishSettings;
  agentToolNames: string[];
  agentVariables: PlatformAgentApplicationVariable[];
  actionTypeOptions: ActionTypeToolOption[];
  applicationVariableMenuOpen: boolean;
  applyActionToolConfig: ApplyActionToolConfig;
  callFunctionToolConfig: CallFunctionToolConfig;
  commandsToolConfig: CommandsToolConfig;
  currentAgentResourceId?: string | null;
  currentAgentResourceType?: string | null;
  currentProjectId: string | null;
  instructions: string;
  knowledgeSession?: AgentKnowledgeSessionState | null;
  knowledgeSessionBusy?: boolean;
  knowledgeSessionError?: string | null;
  loadingActionTypes: boolean;
  loadingLogicFunctions: boolean;
  loadingToolboxId: ToolboxId | null;
  logicFunctionOptions: LogicFunctionToolOption[];
  objectTypeOptions: RuntimeObjectTypeOption[];
  queryObjectsToolConfig: QueryObjectsToolConfig;
  queryConnectionRecordsToolConfig: QueryConnectionRecordsToolConfig;
  temperature: number;
  toolPickerOpen: boolean;
  toolboxes: ToolboxDescriptor[];
  toolboxTools: Record<string, RegisteredToolDescriptor[]>;
  onAgentGovernanceChange: (patch: Partial<PlatformAgentGovernanceSettings>) => void;
  onAgentExecutionModeChange?: (mode: PlatformAgentExecutionMode) => void;
  onAgentOutputContractChange?: (contract: PlatformAgentOutputContract | null) => void;
  onAgentModelChange: (model: string) => void;
  onAgentSpeechModelChange: (model: string) => void;
  onAgentPublishSettingsChange: (settings: PlatformAgentPublishSettings) => void;
  onFlushActiveAgentDraft: (instructionsOverride?: string, statePatch?: Partial<PersistedAgentEditorState>) => void;
  onInstructionsChange: (instructions: string) => void;
  onClearKnowledgeSession?: () => Promise<void> | void;
  onUploadKnowledgeFiles?: (files: File[]) => Promise<void> | void;
  onOpenApplicationVariable: (kind: ApplicationVariableKind) => void;
  onApplyActionToolConfigChange: (patch: Partial<ApplyActionToolConfig>) => void;
  onCallFunctionToolConfigChange: (patch: Partial<CallFunctionToolConfig>) => void;
  onCommandsToolConfigChange: (patch: Partial<CommandsToolConfig>) => void;
  onQueryObjectsToolConfigChange: (patch: Partial<QueryObjectsToolConfig>) => void;
  onQueryConnectionRecordsToolConfigChange: (patch: Partial<QueryConnectionRecordsToolConfig>) => void;
  onRefreshActionTypes: () => void;
  onRefreshLogicFunctions: () => void;
  onRefreshObjectTypes: () => void;
  onSelectApplicationVariable: (variable: PlatformAgentApplicationVariable) => void;
  onTemperatureChange: (temperature: number) => void;
  onToggleAgentTool: (toolName: string) => void;
  onToggleApplicationVariableMenu: () => void;
  onToggleToolPicker: () => void;
  onUpdateApplicationVariableToolConfigChange: (patch: Partial<UpdateApplicationVariableToolConfig>) => void;
  onOpenDetailsPanel: () => void;
  onCollapsePanel: () => void;
  updateApplicationVariableToolConfig: UpdateApplicationVariableToolConfig;
}) {
  const i18n = useI18n();
  const copy = studioCopy(i18n);
  const [activeToolConfigName, setActiveToolConfigName] = useState<string | null>(null);
  const agentStudioTools = toolboxTools[AGENT_STUDIO_TOOLBOX_ID] ?? [];
  const activeTools = activeToolboxId ? toolboxTools[activeToolboxId] ?? [] : [];
  const queryObjectsSqlObjectTypeIds = queryObjectsToolConfig.selectionMode === "dynamic"
    ? queryObjectsToolConfig.allowedObjectTypeIds
    : queryObjectsToolConfig.objectTypeIds;
  const pickerTools = agentStudioTools.length ? agentStudioTools : activeTools;
  const pickerLoading = loadingToolboxId === AGENT_STUDIO_TOOLBOX_ID
    || (activeToolboxId ? loadingToolboxId === activeToolboxId : Boolean(loadingToolboxId));
  const pickerEmptyMessage = toolboxes.length
    ? i18n.t("agentStudio.selectToolbox")
    : i18n.t("agentStudio.noToolboxes");
  const queryObjectsSqlObjectTypes = useMemo(() => (
    queryObjectsSqlObjectTypeIds.map((objectTypeId) => (
      objectTypeOptions.find((objectType) => objectType.id === objectTypeId) ?? {
        id: objectTypeId,
        label: objectTypeId,
        icon: "cube"
      }
    ))
  ), [objectTypeOptions, queryObjectsSqlObjectTypeIds]);
  const {
    sqlObjectTypePickerOpen,
    sqlObjectTypeSearch,
    setSqlObjectTypeSearch,
    activeSqlObjectTypeId,
    setActiveSqlObjectTypeId,
    selectedSqlObjectTypeIds,
    selectedSqlObjectTypeIdSet,
    normalizedSqlObjectTypeSearch,
    objectTypeGroups,
    filteredObjectTypes,
    activeSqlObjectType,
    activeSqlObjectTypeSelected,
    activeSqlObjectTypeProperties,
    activeSqlObjectTypePreviewProperties,
    openSqlObjectTypePicker,
    confirmSqlObjectType,
    closeSqlObjectTypePicker,
    toggleSqlObjectTypeSelection
  } = useQueryObjectsPicker({
    objectTypeOptions,
    selectedObjectTypeIds: queryObjectsSqlObjectTypeIds,
    toolPickerOpen,
    onAddAgentTool: addAgentTool,
    onConfirmObjectTypes: (objectTypeIds) => {
      onQueryObjectsToolConfigChange(queryObjectsToolConfig.selectionMode === "dynamic"
        ? { allowedObjectTypeIds: objectTypeIds }
        : { objectTypeIds });
    },
    onOpenToolConfig: setActiveToolConfigName,
    onRefreshObjectTypes,
    onToggleToolPicker
  });
  const boundKnowledgeSourceCount = agentPublishSettings.knowledgeSources?.length ?? 0;
  const projectResourceToolLabels = agentToolNames
    .filter((toolName) => toolName === "agent.list_project_resources" || toolName === "agent.read_resource_file")
    .map((toolName) => toolTitle(toolName));
  const projectResourceToolList = projectResourceToolLabels.join(i18n.locale === "en-US" || i18n.locale === "de-DE" ? ", " : "、");
  const projectResourceToolsEnabled = projectResourceToolLabels.length > 0;
  const sqlObjectTypeListTitle = normalizedSqlObjectTypeSearch
    ? i18n.t("agentStudio.resultsFor", { query: normalizedSqlObjectTypeSearch })
    : i18n.t("agentStudio.all");
  const queryObjectsConfigOpen = activeToolConfigName === "agent.query_objects";
  const mailboxConnectionConfigOpen = activeToolConfigName === "agent.query_connection_records";
  const callFunctionConfigOpen = activeToolConfigName === "agent.call_function";
  const applyActionConfigOpen = activeToolConfigName === "agent.apply_action";
  const updateVariableConfigOpen = activeToolConfigName === "agent.update_application_variable";
  const commandsConfigOpen = activeToolConfigName === "agent.commands";
  const geotemporalConfigOpen = activeToolConfigName === "agent.query_geotemporal_series";
  const retrievalConfigOpen = activeToolConfigName === "automatic-retrieval-context";
  const specializedToolConfigNames = new Set([
    "agent.query_objects",
    "agent.query_connection_records",
    "agent.call_function",
    "agent.apply_action",
    "agent.update_application_variable",
    "agent.commands",
    "agent.query_geotemporal_series",
    "automatic-retrieval-context"
  ]);
  const activeGenericTool = activeToolConfigName && !specializedToolConfigNames.has(activeToolConfigName)
    ? Object.values(toolboxTools).flat().find((tool) => tool.name === activeToolConfigName) ?? null
    : null;
  const {
    buildProjectKnowledgeBase,
    clearTemporaryKnowledge,
    defaultEmbeddingModel,
    defaultEmbeddingModelRecord,
    defaultRetrievalContext,
    deletableRetrievalDatasetIds,
    deletePrimaryRetrievalContext,
    documentContextDataset,
    documentContextJob,
    enabledEmbeddingModelCount,
    openPrimaryRetrievalDelete,
    openRetrievalContextConfig,
    primaryRetrievalContext,
    projectKnowledgeBuilding,
    projectKnowledgeDeleteOpen,
    projectKnowledgeDeleting,
    projectKnowledgeError,
    retrievalIndexError,
    retrievalIndexLoading,
    retrievalProjectId,
    setProjectKnowledgeDeleteOpen,
    updatePrimaryRetrievalContext,
    uploadTemporaryKnowledge
  } = useAgentKnowledgeContext({
    agentPublishSettings,
    aipControl,
    currentAgentResourceId,
    currentAgentResourceType,
    currentProjectId,
    instructions,
    onAgentPublishSettingsChange,
    onClearKnowledgeSession,
    onFlushActiveAgentDraft,
    onOpenDetailsPanel,
    onUploadKnowledgeFiles,
    setActiveToolConfigName
  });
  const selectedLogicFunction = callFunctionToolConfig.functionId
    ? logicFunctionOptions.find((option) =>
      option.id === callFunctionToolConfig.functionId &&
      (!callFunctionToolConfig.functionResourceId || option.resourceId === callFunctionToolConfig.functionResourceId)
    ) ?? logicFunctionOptions.find((option) => option.id === callFunctionToolConfig.functionId) ?? null
    : null;
  const selectedActionType = applyActionToolConfig.actionTypeId
    ? actionTypeOptions.find((option) => option.id === applyActionToolConfig.actionTypeId) ?? null
    : null;
  const selectedUpdateVariable = updateApplicationVariableToolConfig.variableId
    ? agentVariables.find((variable) => variable.variableId === updateApplicationVariableToolConfig.variableId) ?? null
    : null;
  const activeConfiguredCommand = commandsToolConfig.activeCommandId
    ? commandsToolConfig.commands.find((command) => command.commandId === commandsToolConfig.activeCommandId) ?? commandsToolConfig.commands[0] ?? null
    : commandsToolConfig.commands[0] ?? null;
  const configuredLocalCommands = commandsToolConfig.commands.filter((command) => command.appId === "local");
  const configuredOtherCommands = commandsToolConfig.commands.filter((command) => command.appId !== "local");
  const {
    commandPickerOpen,
    commandSearch,
    setCommandSearch,
    activeCommandAppId,
    activeCatalogCommand,
    normalizedCommandSearch,
    filteredCommandCatalog,
    selectedCatalogCommandIds,
    selectedCatalogCommandIdSet,
    selectedCatalogCommands,
    setActiveCatalogCommandId,
    openCommandPicker,
    closeCommandPicker,
    selectCommandApp,
    toggleCatalogCommandSelection,
    confirmCommandSelection
  } = useCommandPicker({
    commandsToolConfig,
    toolPickerOpen,
    onAddAgentTool: addAgentTool,
    onCommandsToolConfigChange,
    onOpenToolConfig: setActiveToolConfigName,
    onToggleToolPicker
  });
  const instructionToolReferences = useMemo(() => {
    const references = agentToolNames.flatMap((toolName) => {
      if (toolName === "agent.commands") {
        return commandsToolConfig.commands.map((command) => ({
          id: `command:${command.commandId}`,
          label: command.title,
          icon: commandIcon(command.commandId)
        }));
      }
      return [{
        id: `tool:${toolName}`,
        label: toolName === "agent.query_objects" ? i18n.t("agentStudio.queryObjectsWithSql") : toolTitle(toolName),
        icon: toolIcon(toolName)
      }];
    });
    const seen = new Set<string>();
    return references.filter((reference) => {
      if (!reference.label || seen.has(reference.label)) return false;
      seen.add(reference.label);
      return true;
    });
  }, [agentToolNames, commandsToolConfig.commands, i18n]);
  const instructionReferenceLabels = useMemo(() => {
    const labels = [
      ...instructionToolReferences.map((reference) => reference.label),
      ...agentVariables.map((variable) => variable.name)
    ].filter(Boolean);
    return Array.from(new Set(labels)).sort((left, right) => right.length - left.length);
  }, [agentVariables, instructionToolReferences]);
  const normalizeInstructions = useMemo(() => {
    const currentCallFunctionLabel = i18n.t("agentStudio.tool.callFunction");
    const deprecatedCallFunctionLabels = [
      "Call function",
      "调用函数",
      "関数を呼び出す",
      "Funktion aufrufen"
    ].filter((label) => label !== currentCallFunctionLabel);
    return (value: string) => deprecatedCallFunctionLabels.reduce(
      (nextValue, deprecatedLabel) => nextValue.split(deprecatedLabel).join(currentCallFunctionLabel),
      value
    );
  }, [i18n]);
  const {
    instructionsEditorRef,
    instructionsMenuOpen,
    instructionsMenuPosition,
    handleInstructionsInput,
    insertInstructionReference,
    closeInstructionsMenu
  } = useInstructionsComposer({
    instructions,
    instructionReferenceLabels,
    normalizeInstructions,
    onInstructionsChange
  });

  function toolTitle(toolName: string): string {
    const presentation = AGENT_STUDIO_TOOL_PRESENTATION[toolName];
    return presentation ? i18n.t(presentation.titleKey) : toolName;
  }

  function toolDescription(tool: RegisteredToolDescriptor): string {
    const presentation = AGENT_STUDIO_TOOL_PRESENTATION[tool.name];
    return presentation ? i18n.t(presentation.descriptionKey) : tool.description;
  }

  function toolIcon(toolName: string): string {
    return AGENT_STUDIO_TOOL_PRESENTATION[toolName]?.icon ?? "build";
  }

  function commandIcon(commandId: string): string {
    return COMMAND_CATALOG.find((command) => command.id === commandId)?.icon ?? "console";
  }

  function commandDocumentation(command: AgentCommandBindingConfig): string {
    const catalogCommand = COMMAND_CATALOG.find((candidate) => candidate.id === command.commandId);
    return catalogCommand ? i18n.t(catalogCommand.documentationKey) : command.description;
  }

  function configuredToolTitle(toolName: string): string {
    if (toolName === "agent.commands" && commandsToolConfig.commands.length) {
      return i18n.t("agentStudio.commandsWithCount", { count: i18n.number(commandsToolConfig.commands.length) });
    }
    return toolName === "agent.query_objects" ? i18n.t("agentStudio.queryObjectsWithSql") : toolTitle(toolName);
  }

  function addAgentTool(toolName: string): void {
    if (!agentToolNames.includes(toolName)) onToggleAgentTool(toolName);
  }

  function updateConfiguredCommand(commandId: string, patch: Partial<AgentCommandBindingConfig>): void {
    const commands = commandsToolConfig.commands.map((command) => (
      command.commandId === commandId ? { ...command, ...patch } : command
    ));
    onCommandsToolConfigChange({ commands, activeCommandId: commandId });
  }

  function removeConfiguredCommand(commandId: string): void {
    const commands = commandsToolConfig.commands.filter((command) => command.commandId !== commandId);
    onCommandsToolConfigChange({ commands, activeCommandId: commands[0]?.commandId ?? "" });
    if (!commands.length && agentToolNames.includes("agent.commands")) {
      onToggleAgentTool("agent.commands");
      setActiveToolConfigName(null);
    }
  }

  function removeQueryObjectsSqlTool(): void {
    if (agentToolNames.includes("agent.query_objects")) {
      onToggleAgentTool("agent.query_objects");
    }
    setActiveToolConfigName(null);
    onQueryObjectsToolConfigChange({
      description: "",
      maxRows: 100,
      selectionMode: "fixed",
      objectTypeIds: [],
      allowedObjectTypeIds: []
    });
  }

  function removeConfiguredTool(toolName: string): void {
    if (agentToolNames.includes(toolName)) onToggleAgentTool(toolName);
    setActiveToolConfigName(null);
  }

  function removeCommandsTool(): void {
    if (agentToolNames.includes("agent.commands")) onToggleAgentTool("agent.commands");
    onCommandsToolConfigChange({ commands: [], activeCommandId: "" });
    setActiveToolConfigName(null);
  }

  function removeKnowledgeSourceBinding(source: PlatformAgentKnowledgeSourceBinding): void {
    const nextKnowledgeSources = (agentPublishSettings.knowledgeSources ?? [])
      .filter((candidate) => candidate.sourceType !== source.sourceType || candidate.sourceId !== source.sourceId);
    const nextPublishSettings = {
      ...agentPublishSettings,
      knowledgeSources: nextKnowledgeSources
    };
    onAgentPublishSettingsChange(nextPublishSettings);
    onFlushActiveAgentDraft(instructions, { publishSettings: nextPublishSettings });
  }

  function updateConversationSettings(conversation: PlatformAgentConversationSettings): void {
    const hasConversationSettings = Boolean(
      conversation.inputPlaceholder?.trim()
      || conversation.suggestedPrompts?.some((prompt) => prompt.trim())
    );
    const { conversation: _currentConversation, ...basePublishSettings } = agentPublishSettings;
    const nextPublishSettings: PlatformAgentPublishSettings = hasConversationSettings
      ? { ...basePublishSettings, conversation }
      : basePublishSettings;
    onAgentPublishSettingsChange(nextPublishSettings);
    onFlushActiveAgentDraft(instructions, { publishSettings: nextPublishSettings });
  }

  function openConfiguredTool(toolName: string): void {
    onOpenDetailsPanel();
    if (toolName === "agent.query_objects" && !queryObjectsSqlObjectTypeIds.length) {
      openSqlObjectTypePicker();
      return;
    }
    setActiveToolConfigName(toolName);
    if (toolName === "agent.call_function") onRefreshLogicFunctions();
    if (toolName === "agent.apply_action") onRefreshActionTypes();
  }

  function toggleCatalogTool(toolName: string, selected: boolean): void {
    if (selected) {
      if (toolName === "agent.query_objects") removeQueryObjectsSqlTool();
      else if (toolName === "agent.commands") removeCommandsTool();
      else removeConfiguredTool(toolName);
      return;
    }
    if (toolName === "agent.query_objects") {
      openSqlObjectTypePicker();
      return;
    }
    if (toolName === "agent.commands") {
      openCommandPicker();
      return;
    }
    if (["agent.call_function", "agent.apply_action", "agent.update_application_variable", "agent.query_connection_records"]
      .includes(toolName)) {
      openToolConfig(toolName);
      return;
    }
    addAgentTool(toolName);
  }

  function openToolConfig(toolName: string): void {
    addAgentTool(toolName);
    onOpenDetailsPanel();
    setActiveToolConfigName(toolName);
    if (toolName === "agent.call_function") onRefreshLogicFunctions();
    if (toolName === "agent.apply_action") onRefreshActionTypes();
    if (toolPickerOpen) onToggleToolPicker();
  }

  return (
    <>
      {retrievalConfigOpen ? (
        <RetrievalContextConfigPanel
          context={primaryRetrievalContext ?? defaultRetrievalContext()}
          defaultEmbeddingModel={defaultEmbeddingModel}
          defaultEmbeddingModelRecord={defaultEmbeddingModelRecord}
          enabledEmbeddingModelCount={enabledEmbeddingModelCount}
          loadingLogicFunctions={loadingLogicFunctions}
          logicFunctionOptions={logicFunctionOptions}
          objectTypes={objectTypeOptions}
          variables={agentVariables}
          onBack={() => setActiveToolConfigName(null)}
          onChange={updatePrimaryRetrievalContext}
          onDelete={primaryRetrievalContext ? openPrimaryRetrievalDelete : () => setActiveToolConfigName(null)}
          onRefreshLogicFunctions={onRefreshLogicFunctions}
        />
      ) : mailboxConnectionConfigOpen ? (
        <MailboxConnectionToolConfigPanel
          config={queryConnectionRecordsToolConfig}
          projectId={currentProjectId}
          onBack={() => setActiveToolConfigName(null)}
          onChange={onQueryConnectionRecordsToolConfigChange}
          onDelete={() => removeConfiguredTool("agent.query_connection_records")}
        />
      ) : queryObjectsConfigOpen ? (
        <QueryObjectsToolConfigPanel
          config={queryObjectsToolConfig}
          objectTypes={queryObjectsSqlObjectTypes}
          onBack={() => setActiveToolConfigName(null)}
          onChange={onQueryObjectsToolConfigChange}
          onDelete={removeQueryObjectsSqlTool}
          onOpenObjectTypePicker={() => openSqlObjectTypePicker(queryObjectsSqlObjectTypeIds)}
        />
      ) : callFunctionConfigOpen ? (
        <CallFunctionToolConfigPanel
          config={callFunctionToolConfig}
          loading={loadingLogicFunctions}
          options={logicFunctionOptions}
          selectedFunction={selectedLogicFunction}
          onBack={() => setActiveToolConfigName(null)}
          onChange={onCallFunctionToolConfigChange}
          onDelete={() => removeConfiguredTool("agent.call_function")}
          onRefresh={onRefreshLogicFunctions}
        />
      ) : applyActionConfigOpen ? (
        <ApplyActionToolConfigPanel
          config={applyActionToolConfig}
          loading={loadingActionTypes}
          options={actionTypeOptions}
          selectedAction={selectedActionType}
          onBack={() => setActiveToolConfigName(null)}
          onChange={onApplyActionToolConfigChange}
          onDelete={() => removeConfiguredTool("agent.apply_action")}
          onRefresh={onRefreshActionTypes}
        />
      ) : updateVariableConfigOpen ? (
        <UpdateVariableToolConfigPanel
          agentVariables={agentVariables}
          config={updateApplicationVariableToolConfig}
          selectedVariable={selectedUpdateVariable}
          onBack={() => setActiveToolConfigName(null)}
          onChange={onUpdateApplicationVariableToolConfigChange}
          onDelete={() => removeConfiguredTool("agent.update_application_variable")}
        />
      ) : commandsConfigOpen ? (
        <CommandsToolConfigPanel
          activeCommand={activeConfiguredCommand}
          commandsToolConfig={commandsToolConfig}
          configuredLocalCommands={configuredLocalCommands}
          configuredOtherCommands={configuredOtherCommands}
          commandDocumentation={commandDocumentation}
          commandIcon={commandIcon}
          onAddCommands={openCommandPicker}
          onBack={() => setActiveToolConfigName(null)}
          onChange={onCommandsToolConfigChange}
          onDelete={removeCommandsTool}
          onDeleteCommand={removeConfiguredCommand}
          onUpdateCommand={updateConfiguredCommand}
        />
      ) : geotemporalConfigOpen ? (
        <GeotemporalToolConfigPanel
          onBack={() => setActiveToolConfigName(null)}
          onDelete={() => removeConfiguredTool("agent.query_geotemporal_series")}
        />
      ) : activeGenericTool ? (
        <AgentToolDetailPanel
          binding={agentBinding}
          description={toolDescription(activeGenericTool)}
          icon={toolIcon(activeGenericTool.name)}
          title={toolTitle(activeGenericTool.name)}
          tool={activeGenericTool}
          onBack={() => setActiveToolConfigName(null)}
          onDelete={() => removeConfiguredTool(activeGenericTool.name)}
        />
      ) : toolPickerOpen ? (
        <AgentToolCatalogPanel
          agentToolNames={agentToolNames}
          emptyMessage={pickerEmptyMessage}
          loading={pickerLoading}
          tools={pickerTools}
          toolDescription={toolDescription}
          toolIcon={toolIcon}
          toolTitle={toolTitle}
          onBack={onToggleToolPicker}
          onToggle={toggleCatalogTool}
        />
      ) : (
        <>
      <header className="agent-studio-editor__config-title">
        <h1>{i18n.t("agentStudio.agentConfiguration")}</h1>
        <Button
          minimal
          small
          icon="double-chevron-left"
          aria-label={i18n.t("agentStudio.collapseConfiguration")}
          onClick={onCollapsePanel}
        />
      </header>

      <AgentLlmSettingsSection
        activeAgentModel={activeAgentModel}
        agentModelOptions={agentModelOptions}
        agentSpeechModel={agentSpeechModel}
        agentSpeechModelOptions={agentSpeechModelOptions}
        agentVariables={agentVariables}
        instructions={instructions}
        instructionsEditorRef={instructionsEditorRef}
        instructionsMenuOpen={instructionsMenuOpen}
        instructionsMenuPosition={instructionsMenuPosition}
        instructionToolReferences={instructionToolReferences}
        temperature={temperature}
        closeInstructionsMenu={closeInstructionsMenu}
        handleInstructionsInput={handleInstructionsInput}
        insertInstructionReference={insertInstructionReference}
        onAgentModelChange={onAgentModelChange}
        onAgentSpeechModelChange={onAgentSpeechModelChange}
        onFlushActiveAgentDraft={onFlushActiveAgentDraft}
        onTemperatureChange={onTemperatureChange}
      />

      <AgentConversationStartersSection
        conversation={agentPublishSettings.conversation}
        onChange={updateConversationSettings}
      />

      <section className="agent-studio-editor__config-section compact">
        <header>
          <strong>{i18n.t("agentStudio.knowledgeContextTitle")}</strong>
          <span><Icon icon="info-sign" size={12} /></span>
          <Icon icon="chevron-up" />
        </header>
        <p>{i18n.t("agentStudio.knowledgeContextDescription")}</p>
        {primaryRetrievalContext?.sourceType === "function" ? (
          <Callout
            icon="function"
            intent={Intent.PRIMARY}
            title={i18n.t("agentStudio.knowledgeFunctionContextNoticeTitle")}
          >
            <p>{i18n.t("agentStudio.knowledgeFunctionContextNoticeDescription")}</p>
          </Callout>
        ) : (
          <ProjectKnowledgeFilePicker
            building={projectKnowledgeBuilding || knowledgeSessionBusy}
            compact
            defaultEmbeddingModel={defaultEmbeddingModel}
            defaultEmbeddingModelRecord={defaultEmbeddingModelRecord}
            enabledEmbeddingModelCount={enabledEmbeddingModelCount}
            error={projectKnowledgeError || knowledgeSessionError || retrievalIndexError}
            loading={retrievalIndexLoading}
            projectId={retrievalProjectId}
            documentContextDataset={documentContextDataset}
            documentContextJob={documentContextJob}
            sessionFiles={knowledgeSession?.files ?? []}
            sessionJob={knowledgeSession?.job ?? null}
            onBuild={buildProjectKnowledgeBase}
            onClearSessionKnowledge={clearTemporaryKnowledge}
            onUpload={uploadTemporaryKnowledge}
          />
        )}
        <Button
          fill
          icon="cog"
          text={i18n.t("agentStudio.knowledgeAdvancedSettings")}
          onClick={() => {
            openRetrievalContextConfig();
            onRefreshLogicFunctions();
          }}
        />
      </section>

      <section className="agent-studio-editor__config-section compact">
        <header>
          <strong>{i18n.t("agentStudio.documentationSources")}</strong>
          <span><Icon icon="document" size={12} /></span>
          <Icon icon="chevron-up" />
        </header>
        <p>{i18n.t("agentStudio.documentationSourcesDescription")}</p>
        {currentProjectId && <ProjectReferencePicker
          key={currentProjectId}
          projectId={currentProjectId}
          bindings={agentPublishSettings.knowledgeSources ?? []}
          onChange={knowledgeSources => onAgentPublishSettingsChange({ ...agentPublishSettings, knowledgeSources })}
        />}
        <div className={`agent-studio-editor__notepad-binding-summary${projectResourceToolsEnabled ? " active" : ""}`}>
          <Icon icon={projectResourceToolsEnabled ? "tick-circle" : "info-sign"} />
          <span>
            {projectResourceToolsEnabled
              ? i18n.t("agentStudio.projectResourceToolsEnabledSummary", { tools: projectResourceToolList })
              : i18n.t("agentStudio.projectResourceToolsMissingSummary")}
          </span>
        </div>
        {boundKnowledgeSourceCount ? (
          <div className="agent-studio-editor__notepad-binding-summary active">
            <Icon icon="saved" />
            <span>{i18n.t("agentStudio.documentationSourcesBoundSummary", { count: boundKnowledgeSourceCount })}</span>
          </div>
        ) : null}
        <div className="agent-studio-editor__notepad-source-list">
          {agentPublishSettings.knowledgeSources?.length ? agentPublishSettings.knowledgeSources.map((source) => (
            <BoundKnowledgeSourceRow
              key={`${source.sourceType}:${source.sourceId}`}
              source={source}
              onRemove={removeKnowledgeSourceBinding}
            />
          )) : currentProjectId || boundKnowledgeSourceCount || projectResourceToolsEnabled ? null : (
            <div className="agent-studio-editor__notepad-source-empty">
              <Icon icon="endorsed" />
              <span>{i18n.t("agentStudio.noDocumentationSources")}</span>
            </div>
          )}
        </div>
      </section>

      <AgentToolsSection
        agentToolNames={agentToolNames}
        configuredToolTitle={configuredToolTitle}
        openConfiguredTool={openConfiguredTool}
        toolIcon={toolIcon}
        onOpenToolCatalog={onToggleToolPicker}
      />

      <AgentGuardrailsSection
        agentGovernance={agentGovernance}
        executionMode={agentExecutionMode}
        outputContract={agentOutputContract}
        onAgentGovernanceChange={onAgentGovernanceChange}
        onExecutionModeChange={onAgentExecutionModeChange}
        onOutputContractChange={onAgentOutputContractChange}
      />

      <ApplicationStateSection
        activeApplicationVariableId={activeApplicationVariableId}
        agentVariables={agentVariables}
        applicationVariableMenuOpen={applicationVariableMenuOpen}
        onOpenApplicationVariable={onOpenApplicationVariable}
        onSelectApplicationVariable={onSelectApplicationVariable}
        onToggleApplicationVariableMenu={onToggleApplicationVariableMenu}
      />
        </>
      )}
      {sqlObjectTypePickerOpen ? (
        <SqlObjectTypePickerModal
          activeSqlObjectType={activeSqlObjectType}
          activeSqlObjectTypeId={activeSqlObjectTypeId}
          activeSqlObjectTypePreviewProperties={activeSqlObjectTypePreviewProperties}
          activeSqlObjectTypeProperties={activeSqlObjectTypeProperties}
          activeSqlObjectTypeSelected={activeSqlObjectTypeSelected}
          filteredObjectTypes={filteredObjectTypes}
          objectTypeGroups={objectTypeGroups}
          selectedSqlObjectTypeIds={selectedSqlObjectTypeIds}
          selectedSqlObjectTypeIdSet={selectedSqlObjectTypeIdSet}
          sqlObjectTypeListTitle={sqlObjectTypeListTitle}
          sqlObjectTypeSearch={sqlObjectTypeSearch}
          closeSqlObjectTypePicker={closeSqlObjectTypePicker}
          confirmSqlObjectType={confirmSqlObjectType}
          setActiveSqlObjectTypeId={setActiveSqlObjectTypeId}
          setSqlObjectTypeSearch={setSqlObjectTypeSearch}
          toggleSqlObjectTypeSelection={toggleSqlObjectTypeSelection}
        />
      ) : null}
      {commandPickerOpen ? (
        <CommandPickerModal
          activeCatalogCommand={activeCatalogCommand}
          activeCommandAppId={activeCommandAppId}
          commandSearch={commandSearch}
          filteredCommandCatalog={filteredCommandCatalog}
          normalizedCommandSearch={normalizedCommandSearch}
          selectedCatalogCommandIds={selectedCatalogCommandIds}
          selectedCatalogCommandIdSet={selectedCatalogCommandIdSet}
          selectedCatalogCommands={selectedCatalogCommands}
          closeCommandPicker={closeCommandPicker}
          confirmCommandSelection={confirmCommandSelection}
          selectCommandApp={selectCommandApp}
          setActiveCatalogCommandId={setActiveCatalogCommandId}
          setCommandSearch={setCommandSearch}
          toggleCatalogCommandSelection={toggleCatalogCommandSelection}
        />
      ) : null}
      <Alert
        cancelButtonText={i18n.t("common.cancel")}
        confirmButtonText={i18n.t("agentStudio.projectKnowledgeDeleteConfirm")}
        icon="trash"
        intent={Intent.DANGER}
        isOpen={projectKnowledgeDeleteOpen}
        loading={projectKnowledgeDeleting}
        onCancel={() => {
          if (!projectKnowledgeDeleting) setProjectKnowledgeDeleteOpen(false);
        }}
        onConfirm={() => void deletePrimaryRetrievalContext()}
      >
        <p>
          {i18n.t("agentStudio.projectKnowledgeDeleteBody", {
            count: i18n.number(deletableRetrievalDatasetIds().length)
          })}
        </p>
        {projectKnowledgeError ? <p>{projectKnowledgeError}</p> : null}
      </Alert>
    </>
  );
}
