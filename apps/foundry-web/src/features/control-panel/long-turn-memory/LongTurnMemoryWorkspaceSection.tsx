import { Button, Icon, Intent, InputGroup, Tag, TextArea } from "@blueprintjs/core";
import type { Dispatch, SetStateAction } from "react";
import type {
  PlatformLongTurnMemoryIndexResponse,
  PlatformLongTurnMemoryIngestJobMetricsResponse,
  PlatformLongTurnMemorySearchResponse
} from "../../../shared/types";
import { useI18n } from "../../../i18n/context";
import { LongTurnSourceImage } from "./longTurnMemoryDemoComponents";
import type {
  LongTurnMemoryRecommendationSource,
  LongTurnMemorySessionItem
} from "./longTurnMemoryWorkspaceDerivedState";
import {
  TUTORIAL_FOLLOWUP_SEARCH,
  TUTORIAL_SAMPLE_DATASET_ID
} from "./longTurnMemoryRuntime";

type WorkspaceCitation = PlatformLongTurnMemorySearchResponse["results"][number];

export function LongTurnMemoryWorkspaceSection({
  activeDataset,
  attachContext,
  composerText,
  documentTitle,
  index,
  memoryConfirmation,
  metrics,
  recommendationSources,
  runComposerSearch,
  scopeReady,
  selectedDatasetId,
  selectMemoryContext,
  sessionItems,
  setComposerText,
  setSourcesExpanded,
  sourcesExpanded,
  startNewConversation,
  toolStatus,
  useTutorialSample,
  working,
  workspaceAnswerText,
  workspaceCitations,
  workspaceMemoryText,
  workspacePrompt,
  workspaceResultTitle
}: {
  activeDataset?: PlatformLongTurnMemoryIndexResponse["datasets"][number];
  attachContext: (result?: WorkspaceCitation) => void;
  composerText: string;
  documentTitle: string;
  index: PlatformLongTurnMemoryIndexResponse | null;
  memoryConfirmation: string;
  metrics: PlatformLongTurnMemoryIngestJobMetricsResponse | null;
  recommendationSources: LongTurnMemoryRecommendationSource[];
  runComposerSearch: () => void | Promise<void>;
  scopeReady: boolean;
  selectedDatasetId: string;
  selectMemoryContext: (datasetId: string) => void;
  sessionItems: LongTurnMemorySessionItem[];
  setComposerText: Dispatch<SetStateAction<string>>;
  setSourcesExpanded: Dispatch<SetStateAction<boolean>>;
  sourcesExpanded: boolean;
  startNewConversation: () => void;
  toolStatus: string;
  useTutorialSample: () => void;
  working: boolean;
  workspaceAnswerText: string;
  workspaceCitations: WorkspaceCitation[];
  workspaceMemoryText: string;
  workspacePrompt: string;
  workspaceResultTitle?: string;
}) {
  const i18n = useI18n();
  return (
    <section className="control-panel-home-panel aip-control-long-turn-workspace">
      <header>
        <h2>{i18n.t("aipControl.longTurnMemory.workspaceTitle")}</h2>
        <span>{selectedDatasetId || i18n.t("aipControl.longTurnMemory.allDatasets")}</span>
      </header>
      <div className="aip-control-long-turn-workspace-grid">
        <aside className="aip-control-long-turn-session-rail">
          <header>
            <strong>{i18n.t("aipControl.longTurnMemory.sessionHistory")}</strong>
            <Button icon="plus" minimal small onClick={startNewConversation} aria-label={i18n.t("aipControl.longTurnMemory.newConversation")} />
          </header>
          <InputGroup leftIcon="search" placeholder={i18n.t("common.search")} small />
          <span>{i18n.t("aipControl.longTurnMemory.recent")}</span>
          {sessionItems.length ? sessionItems.map((item) => (
            <Button
              className="aip-control-long-turn-session-item"
              icon={item.icon === "error" ? "error" : item.icon === "tick-circle" ? "tick-circle" : item.icon === "database" ? "database" : "time"}
              key={item.id}
              minimal
              onClick={() => selectMemoryContext(item.datasetId)}
            >
              <strong>{item.title}</strong>
              <em>{item.meta}</em>
            </Button>
          )) : (
            <Button className="aip-control-long-turn-session-item" icon="manual" minimal onClick={useTutorialSample}>
              <strong>{i18n.t("aipControl.longTurnMemory.newConversation")}</strong>
              <em>{i18n.t("common.notAvailable")}</em>
            </Button>
          )}
        </aside>
        <div className="aip-control-long-turn-workspace-canvas">
          <div className="aip-control-long-turn-workspace-banner">
            <Icon icon="manual" />
            {i18n.t("aipControl.longTurnMemory.viewModeBanner")}
          </div>
          <div className="aip-control-long-turn-workspace-result">
            <div className="aip-control-long-turn-user-message">
              <p>{workspacePrompt}</p>
            </div>
            <div className="aip-control-long-turn-agent-status">
              <Icon icon="manual" size={18} />
              <strong>{i18n.t("aipControl.longTurnMemory.agentName")}</strong>
            </div>
            <div className="aip-control-long-turn-instruction-step">
              <Icon icon="properties" />
              <span>{i18n.t("aipControl.longTurnMemory.readInstructions")}</span>
              <Icon icon="caret-right" />
            </div>
            <div className="aip-control-long-turn-tool-card">
              <header>
                <span><Icon icon="build" /> {i18n.t("aipControl.longTurnMemory.createAndEmbedAgentMemory")}</span>
                <Tag minimal intent={working ? Intent.WARNING : workspaceResultTitle ? Intent.SUCCESS : Intent.PRIMARY}>{toolStatus}</Tag>
              </header>
              <ol>
                <li>{i18n.t("aipControl.longTurnMemory.toolStepExtract")}</li>
                <li>{i18n.t("aipControl.longTurnMemory.toolStepChunk")}</li>
                <li>{i18n.t("aipControl.longTurnMemory.toolStepEmbed")}</li>
              </ol>
              <p>{workspaceMemoryText}</p>
            </div>
            <div className="aip-control-long-turn-memory-chip">
              <Icon icon="document" />
              <span>{workspaceResultTitle ?? documentTitle}</span>
            </div>
            <p className="aip-control-long-turn-agent-answer">{memoryConfirmation}</p>
            {workspaceCitations.length ? (
              <div className="aip-control-long-turn-citations">
                {workspaceCitations.map((result) => (
                  <Button className="aip-control-long-turn-citation-button" icon="citation" key={result.chunkId} minimal onClick={() => attachContext(result)}>
                    <span className="aip-control-long-turn-citation-title">{result.title}</span>
                    <Tag minimal>{result.score.toFixed(2)}</Tag>
                  </Button>
                ))}
              </div>
            ) : null}
            <div className="aip-control-long-turn-thinking">
              <Icon icon="properties" />
              {working ? i18n.t("aipControl.longTurnMemory.thinking") : i18n.t("aipControl.longTurnMemory.memoryReady")}
            </div>
            <div className="aip-control-long-turn-user-message">
              <p>{TUTORIAL_FOLLOWUP_SEARCH}</p>
            </div>
            <div className="aip-control-long-turn-agent-status">
              <Icon icon="manual" size={18} />
              <strong>{i18n.t("aipControl.longTurnMemory.agentName")}</strong>
            </div>
            <div className="aip-control-long-turn-instruction-step">
              <Icon icon="properties" />
              <span>{i18n.t("aipControl.longTurnMemory.readInstructions")}</span>
              <Icon icon="caret-down" />
            </div>
            <div className="aip-control-long-turn-profile-context">
              <Icon icon="document" />
              <span>{i18n.t("aipControl.longTurnMemory.contextFromRetrievedMemory")}</span>
              <Tag minimal icon="database">{selectedDatasetId || TUTORIAL_SAMPLE_DATASET_ID}</Tag>
            </div>
            <div className="aip-control-long-turn-instruction-step">
              <Icon icon="draw" />
              <span>{i18n.t("aipControl.longTurnMemory.prompt")}</span>
              <Icon icon="caret-right" />
            </div>
            <div className="aip-control-long-turn-agent-recommendation">
              <p>{i18n.t("aipControl.longTurnMemory.videoFrameAnswerIntro")}</p>
              <strong>{i18n.t("aipControl.longTurnMemory.videoFrameEvidenceTitle")}</strong>
              <ul>
                {recommendationSources.map((source) => (
                  <li key={source.id}>
                    <span>{source.title}</span>
                    <Tag minimal icon="citation">{source.score == null ? i18n.t("aipControl.longTurnMemory.frameEvidenceTag") : source.score.toFixed(2)}</Tag>
                  </li>
                ))}
              </ul>
              <p>{i18n.t("aipControl.longTurnMemory.videoFrameRecommendationReason")}</p>
              <Button
                className="aip-control-long-turn-sources-toggle"
                icon="citation"
                minimal
                small
                rightIcon={sourcesExpanded ? "caret-down" : "caret-right"}
                onClick={() => setSourcesExpanded((expanded) => !expanded)}
              >
                {i18n.t("aipControl.longTurnMemory.sourcesCount", { count: recommendationSources.length })}
              </Button>
              {sourcesExpanded ? (
                <div className="aip-control-long-turn-source-panel">
                  {recommendationSources.map((source) => (
                    <Button className="aip-control-long-turn-source-card" key={source.id} minimal onClick={() => {
                      const result = workspaceCitations.find((citation) => citation.chunkId === source.id);
                      if (result) attachContext(result);
                    }}>
                      <strong>{source.title}</strong>
                      <em>{source.meta}{source.score == null ? "" : ` / ${source.score.toFixed(2)}`}</em>
                      {source.sourceUri ? <em>{source.sourceUri}</em> : null}
                      <LongTurnSourceImage sourceUri={source.sourceUri} title={source.title} />
                      <span className="aip-control-long-turn-source-card-copy">{source.text}</span>
                    </Button>
                  ))}
                </div>
              ) : null}
              <div className="aip-control-long-turn-response-actions" aria-label={i18n.t("aipControl.longTurnMemory.responseActions")}>
                <Button
                  icon="clipboard"
                  minimal
                  small
                  aria-label={i18n.t("aipControl.longTurnMemory.copyAnswer")}
                  onClick={() => void navigator.clipboard?.writeText(workspaceAnswerText).catch(() => undefined)}
                />
                <Button icon="endorsed" minimal small aria-label={i18n.t("aipControl.longTurnMemory.markUseful")} />
                <Button icon="double-caret-vertical" minimal small aria-label={i18n.t("aipControl.longTurnMemory.moreResponseActions")} />
              </div>
            </div>
          </div>
          <div className="aip-control-long-turn-workspace-input">
            <Button icon="plus" minimal onClick={() => attachContext()} aria-label={i18n.t("aipControl.longTurnMemory.attachContext")} />
            <TextArea
              fill
              rows={2}
              placeholder={i18n.t("aipControl.longTurnMemory.askPlaceholder")}
              value={composerText}
              onChange={(event) => setComposerText(event.currentTarget.value)}
            />
            <Button icon="microphone" minimal aria-label={i18n.t("aipControl.longTurnMemory.voiceInput")} />
            <Button icon={working ? "stop" : "send-message"} intent={Intent.PRIMARY} loading={working} disabled={!scopeReady || !composerText.trim()} onClick={runComposerSearch} aria-label={i18n.t("common.search")} />
            <span>{i18n.t("aipControl.longTurnMemory.sessionExpires")}</span>
          </div>
        </div>
        <aside className="aip-control-long-turn-workspace-context">
          <header>
            <Icon icon="manual" />
            <strong>{i18n.t("aipControl.longTurnMemory.agentName")}</strong>
            <span>v1.0</span>
          </header>
          <section>
            <span>{i18n.t("aipControl.longTurnMemory.model")}</span>
            <strong>{i18n.t("aipControl.longTurnMemory.demoModel")}</strong>
          </section>
          <section>
            <span>{i18n.t("aipControl.longTurnMemory.contexts")}</span>
            <div className="aip-control-long-turn-context-card">
              <strong>{activeDataset?.datasetId ?? i18n.t("aipControl.longTurnMemory.ontologyContext")}</strong>
              <em>{activeDataset ? `${activeDataset.documents} ${i18n.t("aipControl.longTurnMemory.documents")} / ${activeDataset.chunks} ${i18n.t("aipControl.longTurnMemory.chunks")}` : i18n.t("aipControl.longTurnMemory.fullObjectRetrieval")}</em>
              <Tag minimal icon="graph">{selectedDatasetId || i18n.t("aipControl.longTurnMemory.workspaceContext")}</Tag>
            </div>
          </section>
          {workspaceCitations.length ? (
            <section>
              <span>{i18n.t("aipControl.longTurnMemory.retrievedContext")}</span>
              <div className="aip-control-long-turn-context-list">
                {workspaceCitations.map((result) => (
                  <Button className="aip-control-long-turn-context-button" key={result.chunkId} minimal onClick={() => attachContext(result)}>
                    <strong>{result.title}</strong>
                    <em>{result.datasetId} / #{result.chunkIndex + 1}</em>
                  </Button>
                ))}
              </div>
            </section>
          ) : null}
          <section>
            <span>{i18n.t("aipControl.longTurnMemory.tools")}</span>
            <strong>{i18n.t("aipControl.longTurnMemory.nativeToolCalling")}</strong>
            <div>
              <Tag minimal icon="database">{index?.datasets.length ?? 0} {i18n.t("aipControl.longTurnMemory.datasets")}</Tag>
              <Tag minimal icon="layers">{metrics?.chunks ?? 0} {i18n.t("aipControl.longTurnMemory.chunks")}</Tag>
              <Tag minimal icon="time">{metrics?.queued ?? 0} {i18n.t("aipControl.longTurnMemory.queued")}</Tag>
            </div>
            <Button icon="build" small disabled={working} onClick={useTutorialSample}>
              {i18n.t("aipControl.longTurnMemory.createAndEmbedAgentMemory")}
            </Button>
          </section>
          <Button icon="manual" small disabled={working} onClick={useTutorialSample}>
            {i18n.t("aipControl.longTurnMemory.useTutorialSample")}
          </Button>
        </aside>
      </div>
    </section>
  );
}
