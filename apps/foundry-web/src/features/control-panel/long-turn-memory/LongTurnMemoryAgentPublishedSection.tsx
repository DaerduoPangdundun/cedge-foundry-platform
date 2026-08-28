import { Callout, Intent } from "@blueprintjs/core";
import type { Dispatch, ReactNode, SetStateAction } from "react";
import { useI18n } from "../../../i18n/context";
import type { AgentTestRun, PublishedAgentSummary } from "./longTurnMemoryAgentDemoModel";
import type { ActionPreviewMode, FunctionCodeTab } from "./longTurnMemoryAgentMemoryActionModel";
import { LongTurnMemoryAgentMemoryActionBuilder } from "./LongTurnMemoryAgentMemoryActionBuilder";
import { LongTurnMemoryPublishedAgentTestSection } from "./LongTurnMemoryPublishedAgentTestSection";
import { LongTurnMemorySavedOntologyDetail } from "./LongTurnMemorySavedOntologyDetail";

export function LongTurnMemoryAgentPublishedSection({
  actionPreviewMode,
  agentTestPrompt,
  agentTestRun,
  children,
  functionCodeTab,
  logicActionTypeApiName,
  logicActionTypeDescription,
  logicActionTypeTitle,
  ontologySavedAt,
  publishedAgentSummary,
  runPublishedAgentTest,
  setActionPreviewMode,
  setAgentTestPrompt,
  setFunctionCodeTab,
  setLogicWorkspaceOpen,
  setOntologyReviewOpen
}: {
  actionPreviewMode: ActionPreviewMode;
  agentTestPrompt: string;
  agentTestRun: AgentTestRun | null;
  children?: ReactNode;
  functionCodeTab: FunctionCodeTab;
  logicActionTypeApiName: string;
  logicActionTypeDescription: string;
  logicActionTypeTitle: string;
  ontologySavedAt: string | null;
  publishedAgentSummary: PublishedAgentSummary | null;
  runPublishedAgentTest: () => void | Promise<void>;
  setActionPreviewMode: Dispatch<SetStateAction<ActionPreviewMode>>;
  setAgentTestPrompt: Dispatch<SetStateAction<string>>;
  setFunctionCodeTab: Dispatch<SetStateAction<FunctionCodeTab>>;
  setLogicWorkspaceOpen: Dispatch<SetStateAction<boolean>>;
  setOntologyReviewOpen: Dispatch<SetStateAction<boolean>>;
}) {
  const i18n = useI18n();

  if (!publishedAgentSummary) return null;

  return (
    <Callout className="aip-control-long-turn-agent-published" intent={Intent.SUCCESS} icon="tick-circle" title={i18n.t("aipControl.longTurnMemory.agentSavedTitle")}>
      <LongTurnMemoryPublishedAgentTestSection
        agentTestPrompt={agentTestPrompt}
        agentTestRun={agentTestRun}
        publishedAgentSummary={publishedAgentSummary}
        runPublishedAgentTest={runPublishedAgentTest}
        setAgentTestPrompt={setAgentTestPrompt}
      />
      <LongTurnMemoryAgentMemoryActionBuilder
        actionPreviewMode={actionPreviewMode}
        functionCodeTab={functionCodeTab}
        ontologySavedAt={ontologySavedAt}
        publishedAgentSummary={publishedAgentSummary}
        setActionPreviewMode={setActionPreviewMode}
        setFunctionCodeTab={setFunctionCodeTab}
        setOntologyReviewOpen={setOntologyReviewOpen}
      />
      {ontologySavedAt ? (
        <LongTurnMemorySavedOntologyDetail
          logicActionTypeApiName={logicActionTypeApiName}
          logicActionTypeDescription={logicActionTypeDescription}
          logicActionTypeTitle={logicActionTypeTitle}
          ontologySavedAt={ontologySavedAt}
          setLogicWorkspaceOpen={setLogicWorkspaceOpen}
        />
      ) : null}
      {children}
    </Callout>
  );
}
