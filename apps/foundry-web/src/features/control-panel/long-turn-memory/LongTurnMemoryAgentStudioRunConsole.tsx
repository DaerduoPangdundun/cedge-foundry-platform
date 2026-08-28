import { Button, Icon, InputGroup, Intent, NonIdealState, Spinner, Tag } from "@blueprintjs/core";
import type { Dispatch, SetStateAction } from "react";
import type { PlatformLongTurnMemorySearchResponse } from "../../../shared/types";
import { useI18n } from "../../../i18n/context";
import { LongTurnSourceImage } from "./longTurnMemoryDemoComponents";
import {
  type AgentQueryRun,
  type AgentStudioMode,
  type AgentTestRun,
  type PublishedAgentSummary
} from "./longTurnMemoryAgentDemoModel";
import type { LongTurnMemoryRecommendationSource } from "./longTurnMemoryWorkspaceDerivedState";

type AgentQuerySource = PlatformLongTurnMemorySearchResponse["results"][number];

export type LongTurnMemoryAgentStudioRunConsoleProps = {
  agentAnswerCopied: boolean;
  agentAnswerUseful: boolean;
  agentQueryRun: AgentQueryRun | null;
  agentQuerySourceCount: number;
  agentQuerySources: AgentQuerySource[];
  agentTestPrompt: string;
  agentTestRun: AgentTestRun | null;
  agentTestRunning: boolean;
  agentTestRuns: AgentTestRun[];
  copyAgentAnswer: () => void;
  draftAgentName: string;
  publishedAgentSummary: PublishedAgentSummary | null;
  recommendationSources: LongTurnMemoryRecommendationSource[];
  runPublishedAgentTest: () => void | Promise<void>;
  setAgentAnswerUseful: Dispatch<SetStateAction<boolean>>;
  setAgentStudioMode: Dispatch<SetStateAction<AgentStudioMode>>;
  setAgentTestPrompt: Dispatch<SetStateAction<string>>;
  setAgentTestRun: Dispatch<SetStateAction<AgentTestRun | null>>;
  setAgentTestRunning: Dispatch<SetStateAction<boolean>>;
};

export function LongTurnMemoryAgentStudioRunConsole({
  agentAnswerCopied,
  agentAnswerUseful,
  agentQueryRun,
  agentQuerySourceCount,
  agentQuerySources,
  agentTestPrompt,
  agentTestRun,
  agentTestRunning,
  agentTestRuns,
  copyAgentAnswer,
  draftAgentName,
  publishedAgentSummary,
  recommendationSources,
  runPublishedAgentTest,
  setAgentAnswerUseful,
  setAgentStudioMode,
  setAgentTestPrompt,
  setAgentTestRun,
  setAgentTestRunning
}: LongTurnMemoryAgentStudioRunConsoleProps) {
  const i18n = useI18n();

  return (
    <main>
      {agentTestRuns.length || agentQueryRun || agentTestRun ? (
        <section className="aip-control-long-turn-agent-run-console">
          {(agentTestRuns.length ? agentTestRuns : agentTestRun ? [agentTestRun] : []).map((run) => (
            <article key={`${run.memoryTitle}-${run.completedAt}`} className="aip-control-long-turn-agent-run-turn">
              <blockquote>{run.prompt}</blockquote>
              <div>
                <Icon icon="chat" />
                <strong>{publishedAgentSummary?.title ?? draftAgentName}</strong>
              </div>
              <ol>
                <li>
                  <Icon icon="properties" />
                  <span>{i18n.t("aipControl.longTurnMemory.readInstructions")}</span>
                  <Icon icon="caret-right" />
                </li>
                <li className="is-complete">
                  <Icon icon="tick-circle" />
                  <span>{i18n.t("aipControl.longTurnMemory.createdMemoryTool")}</span>
                </li>
              </ol>
              <article className="aip-control-long-turn-agent-tool-result">
                <header>
                  <Icon icon="clean" />
                  <strong>{i18n.t("aipControl.longTurnMemory.ranCreateMemoryTool")}</strong>
                  <Tag minimal>3.3s</Tag>
                </header>
                <p>{i18n.t("aipControl.longTurnMemory.createMemoryToolReason")}</p>
                <dl>
                  <dt>{i18n.t("aipControl.longTurnMemory.memoryTitle")}</dt>
                  <dd>{run.memoryTitle}</dd>
                  <dt>{i18n.t("aipControl.longTurnMemory.memoryText")}</dt>
                  <dd>{run.memoryText}</dd>
                </dl>
                <footer>
                  <span>{i18n.t("aipControl.longTurnMemory.actionAppliedSuccessfully")}</span>
                  <Button small minimal rightIcon="arrow-right" onClick={() => {
                    setAgentTestRun(run);
                    setAgentStudioMode("object");
                  }}>
                    {i18n.t("aipControl.longTurnMemory.openAgentMemoryObject")}
                  </Button>
                </footer>
                <p>{run.memoryTitle === i18n.t("aipControl.longTurnMemory.agentTestVegetableMemoryTitle")
                  ? i18n.t("aipControl.longTurnMemory.agentRememberedVegetableResponse")
                  : i18n.t("aipControl.longTurnMemory.agentRememberedFruitResponse")}</p>
              </article>
            </article>
          ))}
          {agentTestRunning && agentTestRun ? (
            <article className="aip-control-long-turn-agent-run-turn">
              <blockquote>{agentTestRun.prompt}</blockquote>
              <div>
                <Icon icon="chat" />
                <strong>{publishedAgentSummary?.title ?? draftAgentName}</strong>
              </div>
              <ol>
                <li>
                  <Icon icon="properties" />
                  <span>{i18n.t("aipControl.longTurnMemory.readInstructions")}</span>
                  <Icon icon="caret-right" />
                </li>
                <li className="is-running">
                  <Spinner size={16} />
                  <span>{i18n.t("aipControl.longTurnMemory.runningCreateMemoryTool")}</span>
                </li>
              </ol>
            </article>
          ) : null}
          {agentQueryRun ? (
            <article className="aip-control-long-turn-agent-run-turn">
              <blockquote>{agentQueryRun.prompt}</blockquote>
              <div>
                <Icon icon="chat" />
                <strong>{publishedAgentSummary?.title ?? draftAgentName}</strong>
              </div>
              <ol>
                <li>
                  <Icon icon="properties" />
                  <span>{i18n.t("aipControl.longTurnMemory.readInstructions")}</span>
                  <Icon icon="caret-right" />
                </li>
                <li>
                  <Icon icon="document" />
                  <span>{i18n.t("aipControl.longTurnMemory.contextFromRetrievedMemory")}</span>
                  {agentQuerySourceCount ? <Tag minimal>{agentQuerySourceCount}</Tag> : null}
                  <Icon icon="caret-right" />
                </li>
                <li>
                  <Icon icon="annotation" />
                  <span>{i18n.t("aipControl.longTurnMemory.prompt")}</span>
                  <Icon icon="caret-right" />
                </li>
              </ol>
              <article className="aip-control-long-turn-agent-answer-card">
                <p className="aip-control-long-turn-agent-cited-line">
                  <span>
                    {agentQuerySourceCount
                      ? i18n.t("aipControl.longTurnMemory.agentAnswerFromRetrievedFrames", {
                          count: agentQuerySourceCount,
                          dataset: agentQueryRun.datasetId
                        })
                      : i18n.t("aipControl.longTurnMemory.answerPreparedFrameMemory")}
                  </span>
                  {agentQuerySources.map((source) => (
                    <Tag key={source.chunkId} minimal icon="diagram-tree">{source.documentTitle || source.title}</Tag>
                  ))}
                </p>
                {agentQuerySourceCount ? (
                  <div className="aip-control-long-turn-agent-retrieved-sources">
                    {agentQuerySources.map((source) => (
                      <article key={`${source.chunkId}-source`}>
                        <strong>{source.documentTitle || source.title}</strong>
                        <small>{source.datasetId} / {source.documentId} / {agentQueryRun.retrieval} / {source.embedding?.status ?? "not embedded"}</small>
                        {source.sourceUri ? <em>{source.sourceUri}</em> : null}
                        <LongTurnSourceImage sourceUri={source.sourceUri} title={source.documentTitle || source.title} />
                        <p>{source.text}</p>
                      </article>
                    ))}
                  </div>
                ) : (
                  <>
                    <p>{i18n.t("aipControl.longTurnMemory.videoFrameAnswerIntro")}</p>
                    <strong>{i18n.t("aipControl.longTurnMemory.videoFrameEvidenceTitle")}</strong>
                    <ul>
                      {recommendationSources.map((source) => (
                        <li key={`${source.id}-agent-fallback`}>{source.title}</li>
                      ))}
                    </ul>
                    <p>{i18n.t("aipControl.longTurnMemory.videoFrameRecommendationReason")}</p>
                  </>
                )}
                <Button className="aip-control-long-turn-agent-sources-row" minimal small rightIcon="caret-right">
                  {i18n.t("aipControl.longTurnMemory.sourcesCount", {
                    count: agentQuerySourceCount
                  })}
                </Button>
                <footer className="aip-control-long-turn-agent-answer-actions">
                  <Button
                    aria-label={i18n.t("aipControl.longTurnMemory.copyAnswer")}
                    icon={agentAnswerCopied ? "tick-circle" : "clipboard"}
                    minimal
                    small
                    title={i18n.t("aipControl.longTurnMemory.copyAnswer")}
                    onClick={copyAgentAnswer}
                  />
                  <Button
                    aria-label={i18n.t("aipControl.longTurnMemory.markUseful")}
                    icon={agentAnswerUseful ? "tick-circle" : "endorsed"}
                    minimal
                    small
                    title={i18n.t("aipControl.longTurnMemory.markUseful")}
                    onClick={() => setAgentAnswerUseful((useful) => !useful)}
                  />
                  <Button
                    aria-label={i18n.t("aipControl.longTurnMemory.collapseAnswer")}
                    icon="chevron-up"
                    minimal
                    small
                    title={i18n.t("aipControl.longTurnMemory.collapseAnswer")}
                  />
                </footer>
              </article>
            </article>
          ) : null}
        </section>
      ) : (
        <NonIdealState icon="chat" title={i18n.t("aipControl.longTurnMemory.agentTestEmpty")} description={i18n.t("aipControl.longTurnMemory.agentTestEmptyHint")} />
      )}
      <div>
        <InputGroup value={agentTestPrompt} onChange={(event) => setAgentTestPrompt(event.currentTarget.value)} />
        <Button
          icon={agentTestRunning ? "stop" : "send-message"}
          intent={Intent.PRIMARY}
          onClick={() => {
            if (agentTestRunning) {
              setAgentTestRunning(false);
            } else {
              void runPublishedAgentTest();
            }
          }}
        >
          {i18n.t(agentTestRunning ? "aipControl.longTurnMemory.stopRun" : "aipControl.longTurnMemory.runAgent")}
        </Button>
      </div>
    </main>

  );
}
