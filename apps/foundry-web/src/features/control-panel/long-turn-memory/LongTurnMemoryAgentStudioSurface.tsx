import { Button, Icon, InputGroup, Intent, Spinner } from "@blueprintjs/core";
import type { Dispatch, SetStateAction } from "react";
import { useMemo, useRef } from "react";
import {
  useProductContextActions,
  useProductContextCrumb,
  useProductContextMenu
} from "../../../components/layout/ProductContextActions";
import { useI18n } from "../../../i18n/context";
import { LongTurnMemoryAgentStudioBuilder } from "./LongTurnMemoryAgentStudioBuilder";
import type { LongTurnMemoryAgentStudioBuilderProps } from "./LongTurnMemoryAgentStudioBuilderTypes";
import {
  LongTurnMemoryAgentMemoryObjectView,
  LongTurnMemoryAgentStudioCreateView,
  LongTurnMemoryAgentStudioHomeView,
  LongTurnMemoryObjectExplorerView
} from "./LongTurnMemoryAgentStudioModeViews";
import {
  type AgentStudioMode
} from "./longTurnMemoryAgentDemoModel";
import "./LongTurnMemoryAgentStudio.css";
import "./LongTurnMemoryLogic.css";

type LongTurnMemoryAgentStudioSurfaceProps = LongTurnMemoryAgentStudioBuilderProps & {
  agentStudioMode: AgentStudioMode;
  createAipAgent: () => void;
  draftAgentDescription: string;
  publishAgentStudioVersion: () => void;
  saveAgentStudioDraft: () => void;
  setDraftAgentDescription: Dispatch<SetStateAction<string>>;
  setDraftAgentName: Dispatch<SetStateAction<string>>;
};

type LongTurnMemoryAgentStudioSurfaceHandlers = Pick<
  LongTurnMemoryAgentStudioSurfaceProps,
  "publishAgentStudioVersion" | "saveAgentStudioDraft" | "setAgentStudioMode"
>;

export function LongTurnMemoryAgentStudioSurface({
  addAgentInputVariable,
  addAgentRetrievalContext,
  agentAnswerCopied,
  agentAnswerUseful,
  agentBuilderSection,
  agentDraftSavedAt,
  agentInputVariables,
  agentInstructionText,
  agentInstructionToolMenuOpen,
  agentOntologyContexts,
  agentPublishedAt,
  agentQueryRun,
  agentQuerySourceCount,
  agentQuerySources,
  agentRetrievalContextMenuOpen,
  agentRetrievalContexts,
  agentStudioMode,
  agentTemperature,
  agentTestPrompt,
  agentTestRun,
  agentTestRunning,
  agentTestRuns,
  agentToolMenuOpen,
  agentVersion,
  configuredDatasetId,
  copyAgentAnswer,
  createAipAgent,
  defaultAgentInstructionText,
  draftAgentDescription,
  draftAgentName,
  enabledKnowledgeSources,
  insertAgentInstructionTool,
  logicActionTypeApiName,
  logicActionTypeTitle,
  openAgentKnowledgePicker,
  publishedAgentSummary,
  publishAgentStudioVersion,
  recommendationSources,
  requiredAgentVariables,
  runPublishedAgentTest,
  saveAgentStudioDraft,
  selectAgentBuilderTool,
  selectedAgentToolCards,
  setAgentAnswerUseful,
  setAgentBuilderSection,
  setAgentInstructionToolMenuOpen,
  setAgentRetrievalContextMenuOpen,
  setAgentStudioMode,
  setAgentTemperature,
  setAgentTestPrompt,
  setAgentTestRun,
  setAgentTestRunning,
  setAgentToolMenuOpen,
  setDraftAgentDescription,
  setDraftAgentName,
  updateAgentInputVariable,
  updateAgentInstructionDraft
}: LongTurnMemoryAgentStudioSurfaceProps) {
  const i18n = useI18n();
  const agentStudioOpen = agentStudioMode !== "memory";
  const handlersRef = useRef<LongTurnMemoryAgentStudioSurfaceHandlers>({
    publishAgentStudioVersion,
    saveAgentStudioDraft,
    setAgentStudioMode
  });
  handlersRef.current = {
    publishAgentStudioVersion,
    saveAgentStudioDraft,
    setAgentStudioMode
  };

  const contextCrumb = useMemo(() => agentStudioOpen ? (
    <div className="aip-control-long-turn-agent-studio-context-crumb">
      <Icon icon="manual" />
      <span>
        <strong>{agentStudioMode === "builder" ? draftAgentName : i18n.t("aipControl.longTurnMemory.aipAgentStudioApp")}</strong>
        {agentStudioMode === "builder" ? (
          <small>[Gena] AIP Agents / {agentVersion}</small>
        ) : null}
      </span>
    </div>
  ) : null, [agentStudioMode, agentStudioOpen, agentVersion, draftAgentName, i18n]);

  const contextMenu = useMemo(() => agentStudioOpen ? (
    <div className="aip-control-long-turn-agent-studio-context-search">
      <InputGroup leftIcon="search" placeholder={i18n.t("aipControl.longTurnMemory.searchAgents")} />
    </div>
  ) : null, [agentStudioOpen, i18n]);

  const contextActions = useMemo(() => agentStudioOpen ? (
    <div className="aip-control-long-turn-agent-studio-actions aip-control-long-turn-agent-studio-context-actions">
      <Button icon="arrow-left" minimal onClick={() => handlersRef.current.setAgentStudioMode("memory")}>{i18n.t("common.back")}</Button>
      {agentStudioMode === "home" ? (
        <Button icon="plus" intent={Intent.SUCCESS} onClick={() => handlersRef.current.setAgentStudioMode("create")}>
          {i18n.t("aipControl.longTurnMemory.newAipAgent")}
        </Button>
      ) : null}
      {agentStudioMode === "builder" ? (
        <>
          <Button icon="play" minimal>{i18n.t("aipControl.longTurnMemory.viewAgent")}</Button>
          <Button icon="floppy-disk" minimal onClick={() => handlersRef.current.saveAgentStudioDraft()}>
            {agentDraftSavedAt
              ? i18n.t("aipControl.longTurnMemory.agentDraftSaved")
              : i18n.t("aipControl.longTurnMemory.saveAgentDraft")}
          </Button>
          <Button icon="upload" intent={Intent.PRIMARY} onClick={() => handlersRef.current.publishAgentStudioVersion()}>
            {i18n.t("aipControl.longTurnMemory.publish")}
          </Button>
          <Button icon="people" minimal>{i18n.t("aipControl.longTurnMemory.share")}</Button>
        </>
      ) : null}
    </div>
  ) : null, [agentDraftSavedAt, agentStudioMode, agentStudioOpen, i18n]);

  useProductContextCrumb(contextCrumb);
  useProductContextMenu(contextMenu);
  useProductContextActions(contextActions);

  return agentStudioMode !== "memory" ? (
        <section className="aip-control-long-turn-agent-studio-surface">
          {agentStudioMode === "home" ? (
            <LongTurnMemoryAgentStudioHomeView
              draftAgentName={draftAgentName}
              setAgentStudioMode={setAgentStudioMode}
              setDraftAgentName={setDraftAgentName}
            />
          ) : agentStudioMode === "create" ? (
            <LongTurnMemoryAgentStudioCreateView
              createAipAgent={createAipAgent}
              draftAgentDescription={draftAgentDescription}
              draftAgentName={draftAgentName}
              setAgentStudioMode={setAgentStudioMode}
              setDraftAgentDescription={setDraftAgentDescription}
              setDraftAgentName={setDraftAgentName}
            />
          ) : agentStudioMode === "loading" ? (
            <div className="aip-control-long-turn-agent-studio-loading">
              <Spinner size={48} />
            </div>
          ) : agentStudioMode === "explorer" ? (
            <LongTurnMemoryObjectExplorerView setAgentStudioMode={setAgentStudioMode} />
          ) : agentStudioMode === "object" ? (
            <LongTurnMemoryAgentMemoryObjectView agentTestRun={agentTestRun} />
          ) : (
            <LongTurnMemoryAgentStudioBuilder
              addAgentInputVariable={addAgentInputVariable}
              addAgentRetrievalContext={addAgentRetrievalContext}
              agentAnswerCopied={agentAnswerCopied}
              agentAnswerUseful={agentAnswerUseful}
              agentBuilderSection={agentBuilderSection}
              agentDraftSavedAt={agentDraftSavedAt}
              agentInputVariables={agentInputVariables}
              agentInstructionText={agentInstructionText}
              agentInstructionToolMenuOpen={agentInstructionToolMenuOpen}
              agentOntologyContexts={agentOntologyContexts}
              agentPublishedAt={agentPublishedAt}
              agentQueryRun={agentQueryRun}
              agentQuerySourceCount={agentQuerySourceCount}
              agentQuerySources={agentQuerySources}
              agentRetrievalContextMenuOpen={agentRetrievalContextMenuOpen}
              agentRetrievalContexts={agentRetrievalContexts}
              agentTemperature={agentTemperature}
              agentTestPrompt={agentTestPrompt}
              agentTestRun={agentTestRun}
              agentTestRunning={agentTestRunning}
              agentTestRuns={agentTestRuns}
              agentToolMenuOpen={agentToolMenuOpen}
              agentVersion={agentVersion}
              configuredDatasetId={configuredDatasetId}
              copyAgentAnswer={copyAgentAnswer}
              defaultAgentInstructionText={defaultAgentInstructionText}
              draftAgentName={draftAgentName}
              enabledKnowledgeSources={enabledKnowledgeSources}
              insertAgentInstructionTool={insertAgentInstructionTool}
              logicActionTypeApiName={logicActionTypeApiName}
              logicActionTypeTitle={logicActionTypeTitle}
              openAgentKnowledgePicker={openAgentKnowledgePicker}
              publishedAgentSummary={publishedAgentSummary}
              recommendationSources={recommendationSources}
              requiredAgentVariables={requiredAgentVariables}
              runPublishedAgentTest={runPublishedAgentTest}
              selectAgentBuilderTool={selectAgentBuilderTool}
              selectedAgentToolCards={selectedAgentToolCards}
              setAgentAnswerUseful={setAgentAnswerUseful}
              setAgentBuilderSection={setAgentBuilderSection}
              setAgentInstructionToolMenuOpen={setAgentInstructionToolMenuOpen}
              setAgentRetrievalContextMenuOpen={setAgentRetrievalContextMenuOpen}
              setAgentStudioMode={setAgentStudioMode}
              setAgentTemperature={setAgentTemperature}
              setAgentTestPrompt={setAgentTestPrompt}
              setAgentTestRun={setAgentTestRun}
              setAgentTestRunning={setAgentTestRunning}
              setAgentToolMenuOpen={setAgentToolMenuOpen}
              updateAgentInputVariable={updateAgentInputVariable}
              updateAgentInstructionDraft={updateAgentInstructionDraft}
            />
          )}
        </section>
  ) : null;
}
