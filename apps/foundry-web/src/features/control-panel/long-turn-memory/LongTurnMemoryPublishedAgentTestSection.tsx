import { Button, InputGroup, Intent, Tag } from "@blueprintjs/core";
import type { Dispatch, SetStateAction } from "react";
import { useI18n } from "../../../i18n/context";
import { compactDateTimeLabel } from "../shared/utils";
import type { AgentTestRun, PublishedAgentSummary } from "./longTurnMemoryAgentDemoModel";

export function LongTurnMemoryPublishedAgentTestSection({
  agentTestPrompt,
  agentTestRun,
  publishedAgentSummary,
  runPublishedAgentTest,
  setAgentTestPrompt
}: {
  agentTestPrompt: string;
  agentTestRun: AgentTestRun | null;
  publishedAgentSummary: PublishedAgentSummary;
  runPublishedAgentTest: () => void | Promise<void>;
  setAgentTestPrompt: Dispatch<SetStateAction<string>>;
}) {
  const i18n = useI18n();

  return (
    <>
      <div className="aip-control-long-turn-agent-published-grid">
        <span>{i18n.t("aipControl.longTurnMemory.agentSavedName")}<strong>{publishedAgentSummary.title}</strong></span>
        <span>{i18n.t("aipControl.longTurnMemory.agentSavedDataset")}<strong>{publishedAgentSummary.datasetId}</strong></span>
        <span>{i18n.t("aipControl.longTurnMemory.agentSavedSources")}<strong>{publishedAgentSummary.sourceCount}</strong></span>
        <span>{i18n.t("aipControl.longTurnMemory.agentSavedVariables")}<strong>{publishedAgentSummary.variableCount}</strong></span>
        <span>{i18n.t("aipControl.longTurnMemory.agentSavedAt")}<strong>{compactDateTimeLabel(publishedAgentSummary.publishedAt)}</strong></span>
      </div>
      <div className="aip-control-long-turn-agent-test">
        <header>
          <div>
            <strong>{i18n.t("aipControl.longTurnMemory.agentTestTitle")}</strong>
            <span>{i18n.t("aipControl.longTurnMemory.agentTestHint")}</span>
          </div>
          <Tag minimal icon="lab-test">{publishedAgentSummary.datasetId}</Tag>
        </header>
        <div className="aip-control-long-turn-agent-test-input">
          <InputGroup
            value={agentTestPrompt}
            onChange={(event) => setAgentTestPrompt(event.currentTarget.value)}
            placeholder={i18n.t("aipControl.longTurnMemory.agentTestPlaceholder")}
          />
          <Button icon="play" intent={Intent.PRIMARY} onClick={runPublishedAgentTest}>
            {i18n.t("aipControl.longTurnMemory.runAgentTest")}
          </Button>
        </div>
        {agentTestRun ? (
          <div className="aip-control-long-turn-agent-run">
            <div className="aip-control-long-turn-agent-run-steps">
              <Tag intent={Intent.SUCCESS} icon="search">{i18n.t("aipControl.longTurnMemory.agentRunRetrieve")}</Tag>
              <Tag intent={Intent.PRIMARY} icon="database">{agentTestRun.datasetId}</Tag>
              <Tag icon="annotation">{i18n.t("aipControl.longTurnMemory.agentRunAnswer")}</Tag>
            </div>
            <p>{i18n.t("aipControl.longTurnMemory.agentRunResponse", { prompt: agentTestRun.prompt })}</p>
            <blockquote>
              <strong>{agentTestRun.memoryTitle}</strong>
              <span>{agentTestRun.memoryText}</span>
            </blockquote>
            <small>{i18n.t("aipControl.longTurnMemory.agentRunCompletedAt", { time: compactDateTimeLabel(agentTestRun.completedAt) })}</small>
          </div>
        ) : null}
      </div>
    </>
  );
}
