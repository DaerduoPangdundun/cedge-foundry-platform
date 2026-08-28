import { Button, Icon, Intent, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import { compactDateTimeLabel } from "../shared/utils";
import { agentOntologyContextTitle } from "./longTurnMemoryAgentDemoModel";
import type { LongTurnMemoryAgentStudioBuilderProps } from "./LongTurnMemoryAgentStudioBuilderTypes";

type LongTurnMemoryAgentPreviewPanelProps = Pick<
  LongTurnMemoryAgentStudioBuilderProps,
  | "agentDraftSavedAt"
  | "agentOntologyContexts"
  | "agentPublishedAt"
  | "agentVersion"
  | "configuredDatasetId"
  | "draftAgentName"
  | "enabledKnowledgeSources"
  | "publishedAgentSummary"
  | "requiredAgentVariables"
  | "selectedAgentToolCards"
  | "setAgentStudioMode"
>;

export function LongTurnMemoryAgentPreviewPanel({
  agentDraftSavedAt,
  agentOntologyContexts,
  agentPublishedAt,
  agentVersion,
  configuredDatasetId,
  draftAgentName,
  enabledKnowledgeSources,
  publishedAgentSummary,
  requiredAgentVariables,
  selectedAgentToolCards,
  setAgentStudioMode
}: LongTurnMemoryAgentPreviewPanelProps) {
  const i18n = useI18n();

  return (
    <aside>
      <strong>{i18n.t("aipControl.longTurnMemory.previewAndEvaluate")}</strong>
      <Tag intent={Intent.SUCCESS}>{publishedAgentSummary?.title ?? draftAgentName}</Tag>
      <section className="aip-control-long-turn-agent-preview-section aip-control-long-turn-agent-version-section">
        <span>{i18n.t("aipControl.longTurnMemory.agentVersion")}</span>
        <article>
          <Icon icon={agentPublishedAt ? "tick-circle" : "time"} />
          <strong>{agentVersion}</strong>
          <small>
            {agentPublishedAt
              ? i18n.t("aipControl.longTurnMemory.agentPublishedAt", { time: compactDateTimeLabel(agentPublishedAt) })
              : agentDraftSavedAt
                ? i18n.t("aipControl.longTurnMemory.agentDraftSavedAt", { time: compactDateTimeLabel(agentDraftSavedAt) })
                : i18n.t("aipControl.longTurnMemory.agentDraftUnsaved")}
          </small>
        </article>
      </section>
      <section className="aip-control-long-turn-agent-preview-section">
        <span>{i18n.t("aipControl.longTurnMemory.model")}</span>
        <Tag icon="predictive-analysis">{i18n.t("aipControl.longTurnMemory.demoModel")}</Tag>
      </section>
      {agentOntologyContexts.length ? (
        <section className="aip-control-long-turn-agent-preview-section">
          <span>{i18n.t("aipControl.longTurnMemory.contexts")}</span>
          {agentOntologyContexts.map((context) => (
            <article key={context.id} className="is-context">
              <Icon icon="diagram-tree" />
              <strong>{i18n.t("aipControl.longTurnMemory.ontology")}</strong>
              <small>{agentOntologyContextTitle(context, i18n)}</small>
            </article>
          ))}
        </section>
      ) : null}
      <section className="aip-control-long-turn-agent-preview-section">
        <span>{i18n.t("aipControl.longTurnMemory.tools")} <Tag minimal>{selectedAgentToolCards.length}</Tag></span>
        {selectedAgentToolCards.map((tool) => (
          <article key={tool.id}>
            <Icon icon={tool.icon} />
            <strong>{tool.title}</strong>
            <small>{tool.meta}</small>
          </article>
        ))}
      </section>
      {agentPublishedAt ? (
        <section className="aip-control-long-turn-agent-handoff">
          <div>
            <span className="aip-control-long-turn-agent-handoff-mark">
              <Icon icon="manual" />
            </span>
            <span>
              <strong>{i18n.t("aipControl.longTurnMemory.agentHandoffReady")}</strong>
              <small>{i18n.t("aipControl.longTurnMemory.agentHandoffHint")}</small>
            </span>
          </div>
          <dl>
            <div>
              <dt>{i18n.t("aipControl.longTurnMemory.memoryRepository")}</dt>
              <dd>{publishedAgentSummary?.datasetId ?? configuredDatasetId}</dd>
            </div>
            <div>
              <dt>{i18n.t("aipControl.longTurnMemory.agentVersion")}</dt>
              <dd>{agentVersion}</dd>
            </div>
            <div>
              <dt>{i18n.t("aipControl.longTurnMemory.reviewKnowledgeSources")}</dt>
              <dd>{enabledKnowledgeSources.length || publishedAgentSummary?.sourceCount || 1}</dd>
            </div>
          </dl>
          <div>
            <Button icon="search-around" small onClick={() => setAgentStudioMode("object")}>
              {i18n.t("aipControl.longTurnMemory.openAgentMemoryObject")}
            </Button>
            <Button icon="panel-stats" small minimal onClick={() => setAgentStudioMode("memory")}>
              {i18n.t("aipControl.longTurnMemory.returnToMemoryControl")}
            </Button>
          </div>
        </section>
      ) : null}
      <span>{i18n.t("aipControl.longTurnMemory.reviewKnowledgeSources")} {enabledKnowledgeSources.length || 1}</span>
      <span>{i18n.t("aipControl.longTurnMemory.reviewInputVariables")} {requiredAgentVariables.length}</span>
    </aside>
  );
}
