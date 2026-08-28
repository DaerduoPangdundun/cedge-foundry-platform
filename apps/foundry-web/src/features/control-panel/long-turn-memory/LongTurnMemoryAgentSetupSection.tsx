import { Button, Card, Checkbox, FormGroup, HTMLSelect, Icon, InputGroup, Intent, NumericInput, Tag, TextArea } from "@blueprintjs/core";
import type { Dispatch, ReactNode, SetStateAction } from "react";
import type { NotepadKnowledgeSource } from "../../notepad/model/notepadKnowledgeSources";
import { useI18n } from "../../../i18n/context";
import { compactDateTimeLabel } from "../shared/utils";
import type {
  AgentInputVariable,
  AgentKnowledgeSource
} from "./longTurnMemoryAgentDemoModel";
import type { LongTurnMemoryAgentLaunchItem } from "./longTurnMemoryAgentDerivedState";
import { TUTORIAL_SAMPLE_DATASET_ID } from "./longTurnMemoryRuntime";

export function LongTurnMemoryAgentSetupSection({
  addAgentInputVariable,
  addAgentKnowledgeSource,
  agentInputVariables,
  agentInstructionText,
  agentKnowledgeSources,
  agentLaunchItems,
  applyAgentConfiguration,
  applyAgentInputVariables,
  applyAgentKnowledgeSources,
  children,
  configuredAgent,
  configuredDatasetId,
  datasetOptions,
  defaultAgentInstructionText,
  enabledKnowledgeSources,
  knowledgeSourceSelectOptions,
  launchAgent,
  notepadKnowledgeSources,
  openAgentConfiguration,
  publishAgentConfiguration,
  requiredAgentVariables,
  runAgent,
  scopeReady,
  selectedDatasetId,
  setAgentInstructionText,
  setConfiguredAgentId,
  setConfiguredMemoryDatasetId,
  updateAgentInputVariable,
  updateAgentKnowledgeSource,
  working
}: {
  addAgentInputVariable: () => void;
  addAgentKnowledgeSource: () => void;
  agentInputVariables: AgentInputVariable[];
  agentInstructionText: string;
  agentKnowledgeSources: AgentKnowledgeSource[];
  agentLaunchItems: LongTurnMemoryAgentLaunchItem[];
  applyAgentConfiguration: () => void;
  applyAgentInputVariables: () => void;
  applyAgentKnowledgeSources: () => void;
  children?: ReactNode;
  configuredAgent?: LongTurnMemoryAgentLaunchItem;
  configuredDatasetId: string;
  datasetOptions: string[];
  defaultAgentInstructionText: string;
  enabledKnowledgeSources: AgentKnowledgeSource[];
  knowledgeSourceSelectOptions: string[];
  launchAgent: (datasetId: string) => void;
  notepadKnowledgeSources: NotepadKnowledgeSource[];
  openAgentConfiguration: (agentId: string, datasetId: string) => void;
  publishAgentConfiguration: () => void;
  requiredAgentVariables: AgentInputVariable[];
  runAgent: (datasetId: string) => void | Promise<void>;
  scopeReady: boolean;
  selectedDatasetId: string;
  setAgentInstructionText: Dispatch<SetStateAction<string>>;
  setConfiguredAgentId: Dispatch<SetStateAction<string>>;
  setConfiguredMemoryDatasetId: Dispatch<SetStateAction<string>>;
  updateAgentInputVariable: (id: string, patch: Partial<AgentInputVariable>) => void;
  updateAgentKnowledgeSource: (id: string, patch: Partial<AgentKnowledgeSource>) => void;
  working: boolean;
}) {
  const i18n = useI18n();

  return (
    <section className="control-panel-home-panel">
      <header>
        <h2>{i18n.t("aipControl.longTurnMemory.agentLaunchpadTitle")}</h2>
        <span>{i18n.t("aipControl.longTurnMemory.agentLaunchpadHint")}</span>
      </header>
      <div className="aip-control-long-turn-agent-grid">
        {agentLaunchItems.map((agent) => (
          <Card className="aip-control-long-turn-agent-card" key={agent.id}>
            <header>
              <span className="control-panel-task-card-icon"><Icon icon="manual" /></span>
              <div>
                <strong>{agent.title}</strong>
                <em>{agent.description}</em>
              </div>
              <Tag minimal intent={agent.status === "completed" || agent.status === "ready" ? Intent.SUCCESS : agent.status === "failed" ? Intent.DANGER : Intent.PRIMARY}>{agent.status}</Tag>
            </header>
            <div className="aip-control-runtime-business-meta">
              <span>{i18n.t("aipControl.longTurnMemory.datasetId")}: <strong>{agent.datasetId}</strong></span>
              <span>{i18n.t("aipControl.longTurnMemory.updated")}: <strong>{agent.updatedAt ? compactDateTimeLabel(agent.updatedAt) : i18n.t("common.notAvailable")}</strong></span>
            </div>
            <div className="control-panel-page-actions">
              <Button icon="chat" small onClick={() => launchAgent(agent.datasetId)}>
                {i18n.t("aipControl.longTurnMemory.openAgentSession")}
              </Button>
              <Button icon="cog" small onClick={() => openAgentConfiguration(agent.id, agent.datasetId)}>
                {i18n.t("aipControl.longTurnMemory.configureAgentMemory")}
              </Button>
              <Button icon="play" small intent={Intent.PRIMARY} loading={working && selectedDatasetId === agent.datasetId} disabled={!scopeReady} onClick={() => void runAgent(agent.datasetId)}>
                {i18n.t("aipControl.longTurnMemory.runAgent")}
              </Button>
            </div>
          </Card>
        ))}
      </div>
      {configuredAgent ? (
        <Card className="aip-control-long-turn-agent-config">
          <header>
            <div>
              <strong>{i18n.t("aipControl.longTurnMemory.agentMemoryConfiguration")}</strong>
              <em>{configuredAgent.title}</em>
            </div>
            <Tag minimal icon="database">{configuredDatasetId}</Tag>
          </header>
          <div className="aip-control-long-turn-agent-config-grid">
            <FormGroup label={i18n.t("aipControl.longTurnMemory.memoryRepository")} labelFor="long-turn-agent-memory-repository">
              <HTMLSelect id="long-turn-agent-memory-repository" fill value={configuredDatasetId} onChange={(event) => setConfiguredMemoryDatasetId(event.currentTarget.value)}>
                <option value={TUTORIAL_SAMPLE_DATASET_ID}>{TUTORIAL_SAMPLE_DATASET_ID}</option>
                {datasetOptions.map((value) => <option key={value} value={value}>{value}</option>)}
              </HTMLSelect>
            </FormGroup>
            <FormGroup label={i18n.t("aipControl.longTurnMemory.agentInstructions")} labelFor="long-turn-agent-instructions">
              <TextArea
                id="long-turn-agent-instructions"
                fill
                rows={4}
                value={agentInstructionText || defaultAgentInstructionText}
                onChange={(event) => setAgentInstructionText(event.currentTarget.value)}
              />
            </FormGroup>
          </div>
          <section className="aip-control-long-turn-variable-panel">
            <header>
              <div>
                <strong>{i18n.t("aipControl.longTurnMemory.agentInputVariables")}</strong>
                <span>{i18n.t("aipControl.longTurnMemory.agentInputVariablesHint")}</span>
              </div>
              <Button icon="add" small onClick={addAgentInputVariable}>
                {i18n.t("aipControl.longTurnMemory.addVariable")}
              </Button>
            </header>
            <div className="aip-control-long-turn-variable-list">
              {agentInputVariables.map((variable) => (
                <div className="aip-control-long-turn-variable-row" key={variable.id}>
                  <FormGroup label={i18n.t("aipControl.longTurnMemory.variableName")} labelFor={`long-turn-agent-variable-name-${variable.id}`}>
                    <InputGroup
                      id={`long-turn-agent-variable-name-${variable.id}`}
                      value={variable.name}
                      onChange={(event) => updateAgentInputVariable(variable.id, { name: event.currentTarget.value })}
                    />
                  </FormGroup>
                  <FormGroup label={i18n.t("aipControl.longTurnMemory.variableType")} labelFor={`long-turn-agent-variable-type-${variable.id}`}>
                    <HTMLSelect
                      id={`long-turn-agent-variable-type-${variable.id}`}
                      fill
                      value={variable.type}
                      onChange={(event) => updateAgentInputVariable(variable.id, { type: event.currentTarget.value as AgentInputVariable["type"] })}
                    >
                      <option value="text">{i18n.t("aipControl.longTurnMemory.variableTypeText")}</option>
                      <option value="select">{i18n.t("aipControl.longTurnMemory.variableTypeSelect")}</option>
                      <option value="boolean">{i18n.t("aipControl.longTurnMemory.variableTypeBoolean")}</option>
                    </HTMLSelect>
                  </FormGroup>
                  <FormGroup label={i18n.t("aipControl.longTurnMemory.variableDefault")} labelFor={`long-turn-agent-variable-value-${variable.id}`}>
                    {variable.type === "boolean" ? (
                      <HTMLSelect
                        id={`long-turn-agent-variable-value-${variable.id}`}
                        fill
                        value={variable.value === "false" ? "false" : "true"}
                        onChange={(event) => updateAgentInputVariable(variable.id, { value: event.currentTarget.value })}
                      >
                        <option value="true">true</option>
                        <option value="false">false</option>
                      </HTMLSelect>
                    ) : (
                      <InputGroup
                        id={`long-turn-agent-variable-value-${variable.id}`}
                        value={variable.value}
                        onChange={(event) => updateAgentInputVariable(variable.id, { value: event.currentTarget.value })}
                      />
                    )}
                  </FormGroup>
                  <Checkbox
                    checked={variable.required}
                    label={i18n.t("aipControl.longTurnMemory.variableRequired")}
                    onChange={(event) => updateAgentInputVariable(variable.id, { required: event.currentTarget.checked })}
                  />
                </div>
              ))}
            </div>
          </section>
          <section className="aip-control-long-turn-knowledge-panel">
            <header>
              <div>
                <strong>{i18n.t("aipControl.longTurnMemory.agentKnowledgeSources")}</strong>
                <span>{i18n.t("aipControl.longTurnMemory.agentKnowledgeSourcesHint")}</span>
              </div>
              <Button icon="add-to-artifact" small onClick={addAgentKnowledgeSource}>
                {i18n.t("aipControl.longTurnMemory.addKnowledgeSource")}
              </Button>
            </header>
            <div className="aip-control-long-turn-knowledge-list">
              {agentKnowledgeSources.map((source) => (
                <div className="aip-control-long-turn-knowledge-row" key={source.id}>
                  <Checkbox
                    checked={source.enabled}
                    label={i18n.t("aipControl.longTurnMemory.sourceEnabled")}
                    onChange={(event) => updateAgentKnowledgeSource(source.id, { enabled: event.currentTarget.checked })}
                  />
                  <FormGroup label={i18n.t("aipControl.longTurnMemory.sourceDataset")} labelFor={`long-turn-agent-source-dataset-${source.id}`}>
                    <HTMLSelect
                      id={`long-turn-agent-source-dataset-${source.id}`}
                      fill
                      value={source.datasetId}
                      onChange={(event) => updateAgentKnowledgeSource(source.id, { datasetId: event.currentTarget.value })}
                    >
                      {knowledgeSourceSelectOptions.map((value) => (
                        <option key={value} value={value}>
                          {notepadKnowledgeSources.find((candidate) => candidate.datasetId === value)?.title ?? value}
                        </option>
                      ))}
                    </HTMLSelect>
                    {source.sourceType === "notepad" ? (
                      <Tag minimal icon="document">{source.title ?? source.datasetId}</Tag>
                    ) : null}
                  </FormGroup>
                  <FormGroup label={i18n.t("aipControl.longTurnMemory.sourceRole")} labelFor={`long-turn-agent-source-role-${source.id}`}>
                    <HTMLSelect
                      id={`long-turn-agent-source-role-${source.id}`}
                      fill
                      value={source.role}
                      onChange={(event) => updateAgentKnowledgeSource(source.id, { role: event.currentTarget.value as AgentKnowledgeSource["role"] })}
                    >
                      <option value="longTermMemory">{i18n.t("aipControl.longTurnMemory.sourceRoleLongTermMemory")}</option>
                      <option value="referenceKnowledge">{i18n.t("aipControl.longTurnMemory.sourceRoleReferenceKnowledge")}</option>
                      <option value="sessionContext">{i18n.t("aipControl.longTurnMemory.sourceRoleSessionContext")}</option>
                    </HTMLSelect>
                  </FormGroup>
                  <FormGroup label={i18n.t("aipControl.longTurnMemory.sourceTopK")} labelFor={`long-turn-agent-source-topk-${source.id}`}>
                    <NumericInput
                      id={`long-turn-agent-source-topk-${source.id}`}
                      fill
                      min={1}
                      max={10}
                      value={source.topK}
                      onValueChange={(value) => updateAgentKnowledgeSource(source.id, { topK: Number.isFinite(value) ? value : 3 })}
                    />
                  </FormGroup>
                </div>
              ))}
            </div>
          </section>
          <section className="aip-control-long-turn-publish-review">
            <header>
              <div>
                <strong>{i18n.t("aipControl.longTurnMemory.publishReviewTitle")}</strong>
                <span>{i18n.t("aipControl.longTurnMemory.publishReviewHint")}</span>
              </div>
              <Tag intent={Intent.SUCCESS} minimal icon="endorsed">
                {i18n.t("aipControl.longTurnMemory.readyToSave")}
              </Tag>
            </header>
            <div className="aip-control-long-turn-publish-grid">
              <span>{i18n.t("aipControl.longTurnMemory.reviewMemoryRepository")}<strong>{configuredDatasetId}</strong></span>
              <span>{i18n.t("aipControl.longTurnMemory.reviewInputVariables")}<strong>{requiredAgentVariables.length}</strong></span>
              <span>{i18n.t("aipControl.longTurnMemory.reviewKnowledgeSources")}<strong>{enabledKnowledgeSources.length || 1}</strong></span>
              <span>{i18n.t("aipControl.longTurnMemory.reviewInstructions")}<strong>{(agentInstructionText || defaultAgentInstructionText).trim().length}</strong></span>
            </div>
          </section>
          <div className="control-panel-page-actions">
            <Button icon="cross" small onClick={() => setConfiguredAgentId("")}>
              {i18n.t("common.cancel")}
            </Button>
            <Button icon="properties" small onClick={applyAgentInputVariables}>
              {i18n.t("aipControl.longTurnMemory.applyVariables")}
            </Button>
            <Button icon="database" small onClick={applyAgentKnowledgeSources}>
              {i18n.t("aipControl.longTurnMemory.applyKnowledgeSources")}
            </Button>
            <Button icon="tick" small intent={Intent.PRIMARY} onClick={applyAgentConfiguration}>
              {i18n.t("aipControl.longTurnMemory.applyAgentConfiguration")}
            </Button>
            <Button icon="floppy-disk" small intent={Intent.SUCCESS} onClick={publishAgentConfiguration}>
              {i18n.t("aipControl.longTurnMemory.saveAndOpenAgent")}
            </Button>
          </div>
        </Card>
      ) : null}
      {children}
    </section>
  );
}
