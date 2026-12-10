import { Icon } from "@blueprintjs/core";
import type { RefCallback } from "react";
import { useI18n } from "../../../i18n/context";
import { studioCopy } from "../model/copy";
import type { PersistedAgentEditorState } from "../model/agentStudioModel";

type InstructionReference = {
  id: string;
  label: string;
  icon: string;
};

type ApplicationVariableReference = {
  variableId: string;
  name: string;
};

export function AgentLlmSettingsSection({
  activeAgentModel,
  agentModelOptions,
  agentSpeechModel,
  agentSpeechModelOptions,
  agentVariables,
  instructions,
  instructionsEditorRef,
  instructionsMenuOpen,
  instructionsMenuPosition,
  instructionToolReferences,
  temperature,
  closeInstructionsMenu,
  handleInstructionsInput,
  insertInstructionReference,
  onAgentModelChange,
  onAgentSpeechModelChange,
  onFlushActiveAgentDraft,
  onTemperatureChange
}: {
  activeAgentModel: string;
  agentModelOptions: string[];
  agentSpeechModel: string;
  agentSpeechModelOptions: string[];
  agentVariables: ApplicationVariableReference[];
  instructions: string;
  instructionsEditorRef: RefCallback<HTMLDivElement>;
  instructionsMenuOpen: boolean;
  instructionsMenuPosition: { left: number; top: number };
  instructionToolReferences: InstructionReference[];
  temperature: number;
  closeInstructionsMenu: () => void;
  handleInstructionsInput: (options?: { protectEmptyRead?: boolean }) => string | null;
  insertInstructionReference: (label: string) => void;
  onAgentModelChange: (model: string) => void;
  onAgentSpeechModelChange: (model: string) => void;
  onFlushActiveAgentDraft: (instructionsOverride?: string, statePatch?: Partial<PersistedAgentEditorState>) => void;
  onTemperatureChange: (temperature: number) => void;
}) {
  const i18n = useI18n();
  const copy = studioCopy(i18n);

  return (
    <section className="agent-studio-editor__config-section">
      <header>
        <strong>{i18n.t("agentStudio.llmSettings")}</strong>
        <span><Icon icon="info-sign" size={12} /></span>
        <Icon icon="chevron-up" />
      </header>

      <label className="agent-studio-editor__config-field">
        <span>{copy.model}</span>
        <select
          className="agent-studio-editor__model-select"
          onChange={(event) => onAgentModelChange(event.currentTarget.value)}
          value={activeAgentModel}
        >
          {agentModelOptions.map((model) => (
            <option key={model} value={model}>{model === "runtime-default" ? `AIP · ${i18n.t("aipControl.defaultChatModel")}` : model}</option>
          ))}
        </select>
        {activeAgentModel === "runtime-default" ? <small>{i18n.t("aipControl.longTurnMemory.modelSectionHint")}</small> : null}
      </label>

      <label className="agent-studio-editor__config-field">
        <span>{i18n.t("agentStudio.ttsModel")}</span>
        <select
          aria-label={i18n.t("agentStudio.ttsModel")}
          className="agent-studio-editor__model-select"
          onChange={(event) => onAgentSpeechModelChange(event.currentTarget.value)}
          value={agentSpeechModel}
        >
          <option value="">{i18n.t("agentStudio.none")}</option>
          {agentSpeechModelOptions.map((model) => (
            <option key={model} value={model}>{model}</option>
          ))}
        </select>
      </label>

      <div className="agent-studio-editor__config-field">
        <span>{i18n.t("agentStudio.instructions")}</span>
        <small>
          {i18n.t("agentStudio.instructionsHelp")}
        </small>
        <div className="agent-studio-editor__context-boundary-note">
          <Icon icon="route" size={14} />
          <span>
            <strong>{i18n.t("agentStudio.instructionsBoundaryTitle")}</strong>
            <small>{i18n.t("agentStudio.instructionsBoundaryDescription")}</small>
          </span>
        </div>
        <div className="agent-studio-editor__instructions-composer">
          <div
            ref={instructionsEditorRef}
            aria-label={i18n.t("agentStudio.instructions")}
            className="agent-studio-editor__instructions-editor"
            contentEditable
            data-empty={!instructions.trim()}
            data-placeholder={i18n.t("agentStudio.instructionsPlaceholder")}
            onBlur={() => {
              const nextInstructions = handleInstructionsInput({ protectEmptyRead: true });
              window.setTimeout(() => {
                closeInstructionsMenu();
                onFlushActiveAgentDraft(nextInstructions ?? undefined);
              }, 120);
            }}
            onInput={() => {
              handleInstructionsInput();
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                closeInstructionsMenu();
              }
            }}
            role="textbox"
            suppressContentEditableWarning
          />
          {instructionsMenuOpen ? (
            <div
              className="agent-studio-editor__instructions-slash-menu"
              style={{ left: instructionsMenuPosition.left, top: instructionsMenuPosition.top }}
            >
              <strong>{i18n.t("agentStudio.tools")}</strong>
              {instructionToolReferences.length ? instructionToolReferences.map((reference) => (
                <button
                  className="agent-studio-editor__instructions-slash-tool-button"
                  key={reference.id}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => insertInstructionReference(reference.label)}
                  type="button"
                >
                  <Icon icon={reference.icon as never} />
                  {reference.label}
                </button>
              )) : (
                <small>{i18n.t("agentStudio.noToolsAvailable")}</small>
              )}
              <strong>{i18n.t("agentStudio.applicationState")}</strong>
              {agentVariables.length ? agentVariables.map((variable) => (
                <button
                  key={variable.variableId}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => insertInstructionReference(variable.name)}
                  type="button"
                >
                  {variable.name}
                </button>
              )) : (
                <small>{i18n.t("agentStudio.noVariablesAvailable")}</small>
              )}
            </div>
          ) : null}
        </div>
      </div>

      <div className="agent-studio-editor__temperature">
        <strong>{copy.temperature}</strong>
        <p>{i18n.t("agentStudio.temperatureDescription")}</p>
        <input
          aria-label={copy.temperature}
          max={1}
          min={0}
          onChange={(event) => onTemperatureChange(Number(event.currentTarget.value))}
          step={0.01}
          type="range"
          value={temperature}
        />
        <div>
          <span>0</span>
          <span>0.25</span>
          <span>0.5</span>
          <span>0.75</span>
          <span>1</span>
        </div>
      </div>
    </section>
  );
}
