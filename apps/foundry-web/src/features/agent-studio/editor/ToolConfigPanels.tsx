import { Button, Icon, Tag } from "@blueprintjs/core";
import type { ReactNode } from "react";
import type { PlatformAgentApplicationVariable } from "#shared/agents";

import { useI18n } from "../../../i18n/context";
import type {
  AgentCommandBindingConfig,
  ActionTypeToolOption,
  ApplyActionToolConfig,
  CallFunctionToolConfig,
  CommandsToolConfig,
  LogicFunctionToolOption,
  QueryObjectsToolConfig,
  UpdateApplicationVariableToolConfig
} from "../model/types";

type QueryObjectsObjectType = {
  id: string;
  label: string;
  icon: string;
  properties?: Array<unknown>;
};

type ToolConfigShellProps = {
  children: ReactNode;
  icon: string;
  title: string;
  onBack: () => void;
  onDelete: () => void;
};

export function ToolConfigShell({ children, icon, title, onBack, onDelete }: ToolConfigShellProps) {
  const i18n = useI18n();
  return (
    <section className="agent-studio-editor__tool-config">
      <header className="agent-studio-editor__tool-config-backbar">
        <Button minimal icon="arrow-left" text={i18n.t("agentStudio.back")} onClick={onBack} />
      </header>
      <header className="agent-studio-editor__tool-config-heading">
        <span>
          <Icon icon={icon as never} />
          <strong>{title}</strong>
        </span>
        <Button minimal small icon="trash" aria-label={i18n.t("agentStudio.deleteTool")} onClick={onDelete} />
      </header>
      <div className="agent-studio-editor__tool-config-body">
        {children}
      </div>
    </section>
  );
}

export function QueryObjectsToolConfigPanel({
  config,
  objectTypes,
  onBack,
  onChange,
  onDelete,
  onOpenObjectTypePicker
}: {
  config: QueryObjectsToolConfig;
  objectTypes: QueryObjectsObjectType[];
  onBack: () => void;
  onChange: (patch: Partial<QueryObjectsToolConfig>) => void;
  onDelete: () => void;
  onOpenObjectTypePicker: () => void;
}) {
  const i18n = useI18n();
  return (
    <ToolConfigShell icon="cube" title={i18n.t("agentStudio.queryObjectsWithSql")} onBack={onBack} onDelete={onDelete}>
      <label className="agent-studio-editor__config-field">
        <span>{i18n.t("agentStudio.toolDescription")}</span>
        <small>{i18n.t("agentStudio.toolDescriptionHelp")}</small>
        <textarea
          className="agent-studio-editor__tool-description-input"
          onChange={(event) => onChange({ description: event.currentTarget.value })}
          placeholder={i18n.t("agentStudio.toolDescriptionPlaceholder")}
          rows={3}
          value={config.description}
        />
      </label>
      <label className="agent-studio-editor__config-field">
        <span>{i18n.t("agentStudio.maximumRows")}</span>
        <small>{i18n.t("agentStudio.maximumRowsHelp")}</small>
        <span className="agent-studio-editor__number-control">
          <input
            min={1}
            onChange={(event) => onChange({ maxRows: Number(event.currentTarget.value) })}
            type="number"
            value={config.maxRows}
          />
          <Button minimal icon="refresh" aria-label={i18n.t("agentStudio.resetMaximumRows")} onClick={() => onChange({ maxRows: 100 })} />
        </span>
      </label>
      <div className="agent-studio-editor__query-mode">
        <span>{i18n.t("agentStudio.objectTypeSelectionMode")}</span>
        <div role="group" aria-label={i18n.t("agentStudio.objectTypeSelectionMode")}>
          <button
            className={config.selectionMode === "fixed" ? "active" : ""}
            onClick={() => onChange({ selectionMode: "fixed" })}
            type="button"
          >
            <Icon icon="pin" />
            <span>{i18n.t("agentStudio.fixedObjectTypes")}</span>
          </button>
          <button
            className={config.selectionMode === "dynamic" ? "active" : ""}
            onClick={() => onChange({ selectionMode: "dynamic" })}
            type="button"
          >
            <Icon icon="changes" />
            <span>{i18n.t("agentStudio.dynamicObjectTypeAllowlist")}</span>
          </button>
        </div>
        <small>{config.selectionMode === "dynamic" ? i18n.t("agentStudio.dynamicObjectTypeAllowlistHelp") : i18n.t("agentStudio.fixedObjectTypesHelp")}</small>
      </div>
      <div className="agent-studio-editor__tool-object-types">
        <Button
          icon="plus"
          text={config.selectionMode === "dynamic" ? i18n.t("agentStudio.addAllowedObjectType") : i18n.t("agentStudio.addObjectType")}
          onClick={onOpenObjectTypePicker}
        />
        {objectTypes.map((objectType) => (
          <button className="agent-studio-editor__tool-object-card" key={objectType.id} type="button">
            <span className="agent-studio-editor__tool-object-icon">
              <Icon icon={objectType.icon as never} />
            </span>
            <span>
              <strong>
                {objectType.label}
                <Tag minimal intent="warning">{i18n.t("agentStudio.experimental")}</Tag>
              </strong>
              <small>{i18n.t("agentStudio.allProperties", { count: i18n.number(objectType.properties?.length ?? 0) })}</small>
            </span>
            <Icon icon="chevron-right" />
          </button>
        ))}
        {!objectTypes.length ? (
          <div className="agent-studio-editor__tool-object-empty">
            <Icon icon={config.selectionMode === "dynamic" ? "shield" : "cube"} />
            <span>{config.selectionMode === "dynamic" ? i18n.t("agentStudio.noAllowedObjectTypes") : i18n.t("agentStudio.noFixedObjectTypes")}</span>
          </div>
        ) : null}
      </div>
    </ToolConfigShell>
  );
}

export function CallFunctionToolConfigPanel({
  config,
  loading,
  options,
  selectedFunction,
  onBack,
  onChange,
  onDelete,
  onRefresh
}: {
  config: CallFunctionToolConfig;
  loading: boolean;
  options: LogicFunctionToolOption[];
  selectedFunction: LogicFunctionToolOption | null;
  onBack: () => void;
  onChange: (patch: Partial<CallFunctionToolConfig>) => void;
  onDelete: () => void;
  onRefresh: () => void;
}) {
  const i18n = useI18n();
  return (
    <ToolConfigShell icon="function" title={i18n.t("agentStudio.tool.callFunction")} onBack={onBack} onDelete={onDelete}>
      <div className="agent-studio-editor__context-boundary-note agent-studio-editor__context-boundary-note--logic">
        <Icon icon="data-lineage" size={14} />
        <span>
          <strong>{i18n.t("agentStudio.logicFunctionContextTitle")}</strong>
          <small>{i18n.t("agentStudio.logicFunctionContextDescription")}</small>
          <small>{i18n.t("agentStudio.logicFunctionInputBoundary")}</small>
        </span>
      </div>
      <label className="agent-studio-editor__config-field">
        <span>{i18n.t("agentStudio.toolDescription")}</span>
        <small>{i18n.t("agentStudio.toolDescriptionHelp")}</small>
        <textarea
          className="agent-studio-editor__tool-description-input"
          onChange={(event) => onChange({ description: event.currentTarget.value })}
          placeholder={i18n.t("agentStudio.callFunctionDescriptionPlaceholder")}
          rows={3}
          value={config.description}
        />
      </label>
      <label className="agent-studio-editor__config-field">
        <span>{i18n.t("agentStudio.logicFunction")}</span>
        <small>{i18n.t("agentStudio.logicFunctionHelp")}</small>
        <select
          className="agent-studio-editor__tool-config-select"
          disabled={loading}
          onChange={(event) => onChange({ functionId: event.currentTarget.value })}
          value={config.functionId}
        >
          <option value="">{loading ? i18n.t("agentStudio.loadingLogicFunctions") : i18n.t("agentStudio.selectLogicFunction")}</option>
          {options.map((option) => (
            <option key={option.id} value={option.id}>{option.label}</option>
          ))}
        </select>
      </label>
      {selectedFunction ? (
        <div className="agent-studio-editor__tool-resource-card">
          <strong>{selectedFunction.label}</strong>
          <small>{selectedFunction.description || selectedFunction.id}</small>
          <span>
            {selectedFunction.status ? <Tag minimal>{selectedFunction.status}</Tag> : null}
            {selectedFunction.version ? <Tag minimal>v{selectedFunction.version}</Tag> : null}
            <Tag minimal>{i18n.t("agentStudio.functionInputs", { count: i18n.number(selectedFunction.inputCount) })}</Tag>
            <Tag minimal>{i18n.t("agentStudio.functionOutputs", { count: i18n.number(selectedFunction.outputCount) })}</Tag>
          </span>
        </div>
      ) : (
        <div className="agent-studio-editor__tool-resource-card muted">
          <strong>{i18n.t("agentStudio.noLogicFunctionSelected")}</strong>
          <small>{i18n.t("agentStudio.noLogicFunctionSelectedDescription")}</small>
          <Button small icon="refresh" text={i18n.t("agentStudio.refreshLogicFunctions")} onClick={onRefresh} />
        </div>
      )}
    </ToolConfigShell>
  );
}

export function ApplyActionToolConfigPanel({
  config,
  loading,
  options,
  selectedAction,
  onBack,
  onChange,
  onDelete,
  onRefresh
}: {
  config: ApplyActionToolConfig;
  loading: boolean;
  options: ActionTypeToolOption[];
  selectedAction: ActionTypeToolOption | null;
  onBack: () => void;
  onChange: (patch: Partial<ApplyActionToolConfig>) => void;
  onDelete: () => void;
  onRefresh: () => void;
}) {
  const i18n = useI18n();
  return (
    <ToolConfigShell icon="edit" title={i18n.t("agentStudio.tool.applyAction")} onBack={onBack} onDelete={onDelete}>
      <label className="agent-studio-editor__config-field">
        <span>{i18n.t("agentStudio.toolDescription")}</span>
        <small>{i18n.t("agentStudio.applyActionDescriptionHelp")}</small>
        <textarea
          className="agent-studio-editor__tool-description-input"
          onChange={(event) => onChange({ description: event.currentTarget.value })}
          placeholder={i18n.t("agentStudio.applyActionDescriptionPlaceholder")}
          rows={3}
          value={config.description}
        />
      </label>
      <label className="agent-studio-editor__config-field">
        <span>{i18n.t("agentStudio.actionType")}</span>
        <small>{i18n.t("agentStudio.actionTypeHelp")}</small>
        <select
          className="agent-studio-editor__tool-config-select"
          disabled={loading}
          onChange={(event) => onChange({ actionTypeId: event.currentTarget.value })}
          value={config.actionTypeId}
        >
          <option value="">{loading ? i18n.t("agentStudio.loadingActionTypes") : i18n.t("agentStudio.selectActionType")}</option>
          {options.map((option) => (
            <option key={option.id} value={option.id}>{option.label}</option>
          ))}
        </select>
      </label>
      {selectedAction ? (
        <div className="agent-studio-editor__tool-resource-card">
          <strong>{selectedAction.label}</strong>
          <small>{selectedAction.description || selectedAction.id}</small>
          <span>
            {selectedAction.riskLevel ? <Tag minimal intent="warning">{selectedAction.riskLevel}</Tag> : null}
            {selectedAction.approvalRequired ? <Tag minimal intent="primary">{i18n.t("agentStudio.approvalRequired")}</Tag> : null}
            <Tag minimal>{i18n.t("agentStudio.actionParameters", { count: i18n.number(selectedAction.parameterCount) })}</Tag>
          </span>
          {selectedAction.objectTypeIds.length ? (
            <select
              className="agent-studio-editor__tool-config-select"
              onChange={(event) => onChange({ objectTypeId: event.currentTarget.value })}
              value={config.objectTypeId}
            >
              {selectedAction.objectTypeIds.map((objectTypeId) => (
                <option key={objectTypeId} value={objectTypeId}>{objectTypeId}</option>
              ))}
            </select>
          ) : null}
        </div>
      ) : (
        <div className="agent-studio-editor__tool-resource-card muted">
          <strong>{i18n.t("agentStudio.noActionTypeSelected")}</strong>
          <small>{i18n.t("agentStudio.noActionTypeSelectedDescription")}</small>
          <Button small icon="refresh" text={i18n.t("agentStudio.refreshActionTypes")} onClick={onRefresh} />
        </div>
      )}
    </ToolConfigShell>
  );
}

export function UpdateVariableToolConfigPanel({
  agentVariables,
  config,
  selectedVariable,
  onBack,
  onChange,
  onDelete
}: {
  agentVariables: PlatformAgentApplicationVariable[];
  config: UpdateApplicationVariableToolConfig;
  selectedVariable: PlatformAgentApplicationVariable | null;
  onBack: () => void;
  onChange: (patch: Partial<UpdateApplicationVariableToolConfig>) => void;
  onDelete: () => void;
}) {
  const i18n = useI18n();
  const writableVariables = agentVariables.filter((variable) => variable.accessMode === "READ_WRITE");
  return (
    <ToolConfigShell icon="variable" title={i18n.t("agentStudio.tool.updateVariable")} onBack={onBack} onDelete={onDelete}>
      <label className="agent-studio-editor__config-field">
        <span>{i18n.t("agentStudio.toolDescription")}</span>
        <small>{i18n.t("agentStudio.updateVariableDescriptionHelp")}</small>
        <textarea
          className="agent-studio-editor__tool-description-input"
          onChange={(event) => onChange({ description: event.currentTarget.value })}
          placeholder={i18n.t("agentStudio.updateVariableDescriptionPlaceholder")}
          rows={3}
          value={config.description}
        />
      </label>
      <label className="agent-studio-editor__config-field">
        <span>{i18n.t("agentStudio.applicationVariable")}</span>
        <small>{i18n.t("agentStudio.applicationVariableToolHelp")}</small>
        <select
          className="agent-studio-editor__tool-config-select"
          onChange={(event) => onChange({ variableId: event.currentTarget.value })}
          value={config.variableId}
        >
          <option value="">{i18n.t("agentStudio.selectApplicationVariable")}</option>
          {writableVariables.map((variable) => (
            <option key={variable.variableId} value={variable.variableId}>{variable.name}</option>
          ))}
        </select>
      </label>
      {selectedVariable ? (
        <div className="agent-studio-editor__tool-resource-card">
          <strong>{selectedVariable.name}</strong>
          <small>{selectedVariable.description || selectedVariable.variableId}</small>
          <span>
            <Tag minimal>{selectedVariable.kind}</Tag>
            <Tag minimal intent="warning">{i18n.t("agentStudio.readWrite")}</Tag>
            {selectedVariable.llmVisible ? <Tag minimal intent="success">{i18n.t("agentStudio.llmVisible")}</Tag> : null}
            {selectedVariable.savedObjectSetId ? <Tag minimal intent="primary">{i18n.t("agentStudio.savedObjectSet")}</Tag> : null}
          </span>
        </div>
      ) : (
        <div className="agent-studio-editor__tool-resource-card muted">
          <strong>{i18n.t("agentStudio.noApplicationVariableSelected")}</strong>
          <small>{i18n.t("agentStudio.noApplicationVariableSelectedDescription")}</small>
        </div>
      )}
    </ToolConfigShell>
  );
}

export function CommandsToolConfigPanel({
  activeCommand,
  commandsToolConfig,
  configuredLocalCommands,
  configuredOtherCommands,
  commandDocumentation,
  commandIcon,
  onAddCommands,
  onBack,
  onChange,
  onDelete,
  onDeleteCommand,
  onUpdateCommand
}: {
  activeCommand: AgentCommandBindingConfig | null;
  commandsToolConfig: CommandsToolConfig;
  configuredLocalCommands: AgentCommandBindingConfig[];
  configuredOtherCommands: AgentCommandBindingConfig[];
  commandDocumentation: (command: AgentCommandBindingConfig) => string;
  commandIcon: (commandId: string) => string;
  onAddCommands: () => void;
  onBack: () => void;
  onChange: (patch: Partial<CommandsToolConfig>) => void;
  onDelete: () => void;
  onDeleteCommand: (commandId: string) => void;
  onUpdateCommand: (commandId: string, patch: Partial<AgentCommandBindingConfig>) => void;
}) {
  const i18n = useI18n();
  return (
    <section className="agent-studio-editor__tool-config agent-studio-editor__commands-config">
      <header className="agent-studio-editor__tool-config-backbar">
        <Button minimal icon="arrow-left" text={i18n.t("agentStudio.back")} onClick={onBack} />
      </header>
      <header className="agent-studio-editor__tool-config-heading">
        <span>
          <Icon icon="console" />
          <strong>{i18n.t("agentStudio.tool.commands")}</strong>
        </span>
        <Button
          minimal
          small
          icon="trash"
          aria-label={i18n.t("agentStudio.deleteTool")}
          onClick={onDelete}
        />
      </header>
      <div className="agent-studio-editor__tool-config-body">
        <Button fill icon="plus" text={i18n.t("agentStudio.addCommands")} onClick={onAddCommands} />
        {commandsToolConfig.commands.length ? (
          <div className="agent-studio-editor__command-config-list">
            {configuredLocalCommands.length ? (
              <section>
                <strong>{i18n.t("agentStudio.commandApp.local")}</strong>
                <small>{i18n.t("agentStudio.other")}</small>
                {configuredLocalCommands.map((command) => (
                  <button
                    className={command.commandId === activeCommand?.commandId ? "active" : ""}
                    key={command.commandId}
                    onClick={() => onChange({ activeCommandId: command.commandId })}
                    type="button"
                  >
                    <Icon icon={commandIcon(command.commandId) as never} />
                    <span>{command.title}</span>
                    {command.requiresApproval ? <Tag minimal>{i18n.t("agentStudio.asksForApproval")}</Tag> : null}
                    <Icon icon="chevron-right" size={14} />
                  </button>
                ))}
              </section>
            ) : null}
            {configuredOtherCommands.length ? (
              <section>
                <strong>{i18n.t("agentStudio.other")}</strong>
                {configuredOtherCommands.map((command) => (
                  <button
                    className={command.commandId === activeCommand?.commandId ? "active" : ""}
                    key={command.commandId}
                    onClick={() => onChange({ activeCommandId: command.commandId })}
                    type="button"
                  >
                    <Icon icon={commandIcon(command.commandId) as never} />
                    <span>{command.title}</span>
                    {command.requiresApproval ? <Tag minimal>{i18n.t("agentStudio.asksForApproval")}</Tag> : null}
                    <Icon icon="chevron-right" size={14} />
                  </button>
                ))}
              </section>
            ) : null}
          </div>
        ) : (
          <div className="agent-studio-editor__tool-resource-card muted">
            <strong>{i18n.t("agentStudio.noCommandsSelected")}</strong>
            <small>{i18n.t("agentStudio.noCommandsSelectedDescription")}</small>
          </div>
        )}
      </div>
      {activeCommand ? (
        <aside className="agent-studio-editor__command-detail-popover">
          <header>
            <span>
              <Icon icon={commandIcon(activeCommand.commandId) as never} />
              <strong>{activeCommand.title}</strong>
            </span>
            <Button minimal small icon="trash" aria-label={i18n.t("agentStudio.deleteCommand")} onClick={() => onDeleteCommand(activeCommand.commandId)} />
            <Button minimal small icon="cross" aria-label={i18n.t("common.cancel")} onClick={onBack} />
          </header>
          <p>{commandDocumentation(activeCommand)}</p>
          <label className="agent-studio-editor__config-field">
            <span>{i18n.t("agentStudio.commandAdditionalDescription")}</span>
            <small>{i18n.t("agentStudio.commandAdditionalDescriptionHelp")}</small>
            <textarea
              className="agent-studio-editor__command-description-input"
              onChange={(event) => onUpdateCommand(activeCommand.commandId, { additionalDescription: event.currentTarget.value })}
              placeholder={i18n.t("agentStudio.commandAdditionalDescriptionPlaceholder")}
              rows={3}
              value={activeCommand.additionalDescription}
            />
          </label>
          <label className="agent-studio-editor__command-approval-toggle">
            <input
              checked={activeCommand.requiresApproval}
              onChange={(event) => onUpdateCommand(activeCommand.commandId, { requiresApproval: event.currentTarget.checked })}
              type="checkbox"
            />
            <span />
            <strong>{i18n.t("agentStudio.commandRequiresApproval")}</strong>
            <small>{i18n.t("agentStudio.commandRequiresApprovalDescription")}</small>
          </label>
          <label className="agent-studio-editor__config-field">
            <span>{i18n.t("agentStudio.commandTargetApp")}</span>
            <small>{i18n.t("agentStudio.commandTargetAppHelp")}</small>
            <select
              className="agent-studio-editor__tool-config-select"
              onChange={(event) => onUpdateCommand(activeCommand.commandId, { targetApp: event.currentTarget.value })}
              value={activeCommand.targetApp}
            >
              <option value="paired-app">{i18n.t("agentStudio.commandPairedApp")}</option>
            </select>
          </label>
          <section className="agent-studio-editor__command-inputs">
            <strong>{i18n.t("agentStudio.commandInputParameters")}</strong>
            <small>{i18n.t("agentStudio.commandInputParametersDescription")}</small>
            <Button icon="plus" text={i18n.t("agentStudio.addParameterOverride")} />
          </section>
        </aside>
      ) : null}
    </section>
  );
}

export function GeotemporalToolConfigPanel({
  onBack,
  onDelete
}: {
  onBack: () => void;
  onDelete: () => void;
}) {
  const i18n = useI18n();
  return (
    <ToolConfigShell icon="timeline-area-chart" title={i18n.t("agentStudio.tool.queryGeotemporal")} onBack={onBack} onDelete={onDelete}>
      <div className="agent-studio-editor__tool-resource-card muted">
        <strong>{i18n.t("agentStudio.geotemporalProviderRequired")}</strong>
        <small>{i18n.t("agentStudio.geotemporalProviderRequiredDescription")}</small>
        <Tag minimal intent="warning">{i18n.t("agentStudio.notEnabledInRuntime")}</Tag>
      </div>
    </ToolConfigShell>
  );
}
