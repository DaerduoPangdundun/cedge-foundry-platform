import { Button, Card, Checkbox, Icon, Intent, Slider, Tag, TextArea } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import {
  AGENT_BUILDER_TOOL_OPTIONS,
  AGENT_RETRIEVAL_CONTEXT_OPTIONS,
  agentOntologyContextRetrievalMode,
  agentOntologyContextTitle
} from "./longTurnMemoryAgentDemoModel";
import type { LongTurnMemoryAgentStudioBuilderProps } from "./LongTurnMemoryAgentStudioBuilderTypes";
import "../../../styles/vendor/blueprint-slider.scss";

type LongTurnMemoryAgentBuilderConfigPanelProps = Pick<
  LongTurnMemoryAgentStudioBuilderProps,
  | "addAgentInputVariable"
  | "addAgentRetrievalContext"
  | "agentBuilderSection"
  | "agentInputVariables"
  | "agentInstructionText"
  | "agentInstructionToolMenuOpen"
  | "agentOntologyContexts"
  | "agentRetrievalContextMenuOpen"
  | "agentRetrievalContexts"
  | "agentTemperature"
  | "agentToolMenuOpen"
  | "configuredDatasetId"
  | "defaultAgentInstructionText"
  | "draftAgentName"
  | "insertAgentInstructionTool"
  | "logicActionTypeApiName"
  | "logicActionTypeTitle"
  | "openAgentKnowledgePicker"
  | "requiredAgentVariables"
  | "selectAgentBuilderTool"
  | "selectedAgentToolCards"
  | "setAgentBuilderSection"
  | "setAgentInstructionToolMenuOpen"
  | "setAgentRetrievalContextMenuOpen"
  | "setAgentTemperature"
  | "setAgentToolMenuOpen"
  | "updateAgentInputVariable"
  | "updateAgentInstructionDraft"
>;

export function LongTurnMemoryAgentBuilderConfigPanel({
  addAgentInputVariable,
  addAgentRetrievalContext,
  agentBuilderSection,
  agentInputVariables,
  agentInstructionText,
  agentInstructionToolMenuOpen,
  agentOntologyContexts,
  agentRetrievalContextMenuOpen,
  agentRetrievalContexts,
  agentTemperature,
  agentToolMenuOpen,
  configuredDatasetId,
  defaultAgentInstructionText,
  draftAgentName,
  insertAgentInstructionTool,
  logicActionTypeApiName,
  logicActionTypeTitle,
  openAgentKnowledgePicker,
  requiredAgentVariables,
  selectAgentBuilderTool,
  selectedAgentToolCards,
  setAgentBuilderSection,
  setAgentInstructionToolMenuOpen,
  setAgentRetrievalContextMenuOpen,
  setAgentTemperature,
  setAgentToolMenuOpen,
  updateAgentInputVariable,
  updateAgentInstructionDraft
}: LongTurnMemoryAgentBuilderConfigPanelProps) {
  const i18n = useI18n();

  return (
    <aside>
      <strong>{draftAgentName}</strong>
      <Button icon="cog" fill intent={Intent.PRIMARY}>{i18n.t("aipControl.longTurnMemory.configureAgentMemory")}</Button>
      <div className="aip-control-long-turn-agent-builder-sections">
        {([
          ["model", "aipControl.longTurnMemory.demoModel", "model", i18n.t("aipControl.longTurnMemory.demoModel")],
          ["variables", "aipControl.longTurnMemory.agentInputVariables", "variable", i18n.t("aipControl.longTurnMemory.requiredVariablesCount", { count: requiredAgentVariables.length })],
          ["knowledge", "aipControl.longTurnMemory.agentKnowledgeSources", "database", configuredDatasetId],
          ["tools", "aipControl.longTurnMemory.tools", "build", i18n.t("aipControl.longTurnMemory.nativeToolCalling")],
          ["actions", "aipControl.longTurnMemory.actionTypes", "clean", logicActionTypeTitle]
        ] as const).map(([section, labelKey, icon, meta]) => (
          <Button
            key={section}
            className={agentBuilderSection === section ? "is-active" : undefined}
            minimal
            onClick={() => setAgentBuilderSection(section)}
          >
            <Icon icon={icon} />
            <span>
              <strong>{i18n.t(labelKey)}</strong>
              <small>{meta}</small>
            </span>
            <Icon icon={agentBuilderSection === section ? "caret-down" : "caret-right"} />
          </Button>
        ))}
      </div>
      <section className="aip-control-long-turn-agent-builder-detail">
        {agentBuilderSection === "model" ? (
          <>
            <span>{i18n.t("aipControl.longTurnMemory.model")}</span>
            <Tag icon="predictive-analysis">{i18n.t("aipControl.longTurnMemory.demoModel")}</Tag>
            <small>{i18n.t("aipControl.longTurnMemory.modelSectionHint")}</small>
            <div className="aip-control-long-turn-agent-model-settings">
              <strong>{i18n.t("aipControl.temperature")}</strong>
              <Slider
                min={0}
                max={1}
                stepSize={0.05}
                labelStepSize={0.25}
                value={agentTemperature}
                onChange={setAgentTemperature}
              />
              <article>
                <span>{i18n.t("aipControl.longTurnMemory.advancedSettings")}</span>
                <Button minimal small>{i18n.t("common.edit")}</Button>
                <small>{i18n.t("aipControl.longTurnMemory.outputTokenLimit")}</small>
                <strong>{i18n.t("aipControl.longTurnMemory.noLimit")}</strong>
                <small>{i18n.t("aipControl.longTurnMemory.completionRetryStrategy")}</small>
                <strong>{i18n.t("aipControl.longTurnMemory.retryUpToThreeTimes")}</strong>
              </article>
            </div>
          </>
        ) : agentBuilderSection === "variables" ? (
          <>
            <span>{i18n.t("aipControl.longTurnMemory.agentInputVariables")}</span>
            {agentInputVariables.map((variable) => (
              <Checkbox
                key={variable.id}
                checked={variable.required}
                label={`${variable.name}: ${variable.value || variable.type}`}
                onChange={(event) => updateAgentInputVariable(variable.id, { required: event.currentTarget.checked })}
              />
            ))}
            <Button icon="add" small onClick={addAgentInputVariable}>{i18n.t("aipControl.longTurnMemory.addVariable")}</Button>
          </>
        ) : agentBuilderSection === "knowledge" ? (
          <>
            <span>{i18n.t("aipControl.longTurnMemory.memoryRepository")}</span>
            <div className="aip-control-long-turn-agent-studio-bound-source">
              <Icon icon="database" />
              <strong>{configuredDatasetId}</strong>
              <small>{i18n.t("aipControl.longTurnMemory.boundKnowledgeSource")}</small>
            </div>
            <Button icon="add" onClick={openAgentKnowledgePicker}>
              {i18n.t("aipControl.longTurnMemory.addKnowledgeSource")}
            </Button>
          </>
        ) : agentBuilderSection === "tools" ? (
          <>
            <span>{i18n.t("aipControl.longTurnMemory.tools")}</span>
            <div className="aip-control-long-turn-agent-native-tool-card">
              <Icon icon="folder-close" />
              <span>
                <strong>{i18n.t("aipControl.longTurnMemory.nativeToolCalling")}</strong>
                <small>{i18n.t("aipControl.longTurnMemory.nativeToolCallingHint")}</small>
              </span>
              <Button minimal small>{i18n.t("common.edit")}</Button>
            </div>
            <Button icon="add" onClick={() => setAgentToolMenuOpen((open) => !open)}>
              {i18n.t("aipControl.longTurnMemory.addTool")}
            </Button>
            {agentToolMenuOpen ? (
              <Card className="aip-control-long-turn-agent-tool-menu">
                {AGENT_BUILDER_TOOL_OPTIONS.map((option) => (
                  <Button key={option.id} minimal onClick={() => selectAgentBuilderTool(option.id)}>
                    <Icon icon={option.icon} />
                    <span>
                      <strong>{i18n.t(option.titleKey)}</strong>
                      <small>{i18n.t(option.descriptionKey)}</small>
                    </span>
                  </Button>
                ))}
              </Card>
            ) : null}
            {selectedAgentToolCards.map((tool) => (
              <article key={tool.id} className="aip-control-long-turn-agent-selected-tool">
                <Icon icon={tool.icon} />
                <span>
                  <strong>{tool.title}</strong>
                  <small>{tool.description}</small>
                </span>
                <Tag minimal>{tool.meta}</Tag>
              </article>
            ))}
            <small>{i18n.t("aipControl.longTurnMemory.toolsSectionHint")}</small>
          </>
        ) : (
          <>
            <span>{i18n.t("aipControl.longTurnMemory.actionTypes")}</span>
            <Tag icon="clean" intent={Intent.SUCCESS}>{logicActionTypeTitle}</Tag>
            <small>{logicActionTypeApiName}</small>
          </>
        )}
      </section>
      <section>
        <span>{i18n.t("aipControl.longTurnMemory.agentInstructions")}</span>
        <div className="aip-control-long-turn-agent-instruction-editor">
          <TextArea
            fill
            rows={7}
            value={agentInstructionText || defaultAgentInstructionText}
            onFocus={() => setAgentInstructionToolMenuOpen((agentInstructionText || defaultAgentInstructionText).trimEnd().endsWith("/"))}
            onChange={(event) => updateAgentInstructionDraft(event.currentTarget.value)}
          />
          {agentInstructionToolMenuOpen ? (
            <Card className="aip-control-long-turn-agent-instruction-menu">
              <strong>{i18n.t("aipControl.longTurnMemory.tools")}</strong>
              <Button icon="build" minimal onClick={insertAgentInstructionTool}>
                {i18n.t("aipControl.longTurnMemory.createAndEmbedAgentMemory")}
              </Button>
              <strong>{i18n.t("aipControl.longTurnMemory.applicationState")}</strong>
              <small>{i18n.t("aipControl.longTurnMemory.noVariablesAvailable")}</small>
            </Card>
          ) : null}
        </div>
      </section>
      <section className="aip-control-long-turn-agent-retrieval-context">
        <header>
          <span>{i18n.t("aipControl.longTurnMemory.retrievalContext")}</span>
          <Icon icon="info-sign" />
        </header>
        <small>{i18n.t("aipControl.longTurnMemory.retrievalContextHint")}</small>
        <Button icon="add" onClick={() => setAgentRetrievalContextMenuOpen((open) => !open)}>
          {i18n.t("aipControl.longTurnMemory.addRetrievalContext")}
        </Button>
        {agentRetrievalContextMenuOpen ? (
          <Card className="aip-control-long-turn-agent-retrieval-context-menu">
            {AGENT_RETRIEVAL_CONTEXT_OPTIONS.map((option) => (
              <Button key={option.id} minimal onClick={() => addAgentRetrievalContext(option.id)}>
                <Icon icon={option.icon} />
                <span>
                  <strong>{i18n.t(option.titleKey)}</strong>
                  <small>{i18n.t(option.descriptionKey)}</small>
                </span>
              </Button>
            ))}
          </Card>
        ) : null}
        {agentRetrievalContexts.map((contextType) => {
          const option = AGENT_RETRIEVAL_CONTEXT_OPTIONS.find((item) => item.id === contextType);
          if (!option) return null;
          if (contextType === "ontology") {
            return agentOntologyContexts.map((context) => (
              <article key={`${contextType}-${context.id}`} className="aip-control-long-turn-agent-selected-context">
                <Icon icon="diagram-tree" />
                <span>
                  <strong>{agentOntologyContextTitle(context, i18n)}</strong>
                  <small>{context.group} / {agentOntologyContextRetrievalMode(context, i18n)}</small>
                </span>
                <Icon icon="caret-right" />
              </article>
            ));
          }
          return (
            <article key={contextType}>
              <Icon icon={option.icon} />
              <span>
                <strong>{i18n.t(option.titleKey)}</strong>
                <small>{i18n.t(option.descriptionKey)}</small>
              </span>
            </article>
          );
        })}
      </section>
    </aside>
  );
}
