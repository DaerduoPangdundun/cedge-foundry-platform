import { Button, Icon, Tag } from "@blueprintjs/core";
import type { PlatformAgentDraftRecord, PlatformAgentRunRecord } from "#shared/agents";
import { useI18n } from "../../../i18n/context";
import { displayActor, formatAgentDate } from "../lib/utils";
import { overviewDecimal, overviewPercent, summarizeAgentRuns } from "../model/agentOverviewMetrics";

export function EditorOverviewPanel({
  activeAgent,
  actorDisplayNames,
  agentDescription,
  agentName,
  selectedAgentTitle,
  onAgentDescriptionChange,
  onAgentNameChange,
  onCollapsePanel,
  runHistory = []
}: {
  activeAgent: PlatformAgentDraftRecord | null;
  actorDisplayNames: ReadonlyMap<string, string>;
  agentDescription: string;
  agentName: string;
  selectedAgentTitle: string;
  onAgentDescriptionChange: (description: string) => void;
  onAgentNameChange: (name: string) => void;
  onCollapsePanel: () => void;
  runHistory?: PlatformAgentRunRecord[];
}) {
  const i18n = useI18n();
  const metrics = summarizeAgentRuns(runHistory);

  return (
    <>
      <section className="agent-studio-editor__profile">
        <span className="agent-studio-editor__profile-avatar">
          <Icon icon="home" />
        </span>
        <div className="agent-studio-editor__profile-fields">
          <label>
            <span>{i18n.t("agentStudio.nameLabel")}</span>
            <input onChange={(event) => onAgentNameChange(event.currentTarget.value)} value={agentName} />
          </label>
          <label>
            <span>{i18n.t("agentStudio.descriptionLabel")}</span>
            <textarea onChange={(event) => onAgentDescriptionChange(event.currentTarget.value)} rows={3} value={agentDescription} />
          </label>
          <Tag minimal intent="success">{selectedAgentTitle}</Tag>
        </div>
        <Button
          minimal
          small
          icon="double-chevron-left"
          aria-label={i18n.t("agentStudio.collapseProfile")}
          onClick={onCollapsePanel}
        />
      </section>

      <section className="agent-studio-editor__stats">
        <div>
          <span>{i18n.t("agentStudio.sessions")}</span>
          <strong>{i18n.number(metrics.sessions)}</strong>
        </div>
        <div>
          <span>{i18n.t("agentStudio.users")}</span>
          <strong>{metrics.users === null ? "-" : i18n.number(metrics.users)}</strong>
        </div>
      </section>

      <section className="agent-studio-editor__accordion">
        <header>
          <strong>{i18n.t("agentStudio.metrics")}</strong>
          <Icon icon="chevron-up" />
        </header>
        <dl>
          <dt>{i18n.t("agentStudio.metricHelpful")}</dt>
          <dd>{overviewPercent(metrics.helpfulPercent)}</dd>
          <dt>{i18n.t("agentStudio.metricUnhelpful")}</dt>
          <dd>{overviewPercent(metrics.unhelpfulPercent)}</dd>
          <dt>{i18n.t("agentStudio.metricAvgSessions")}</dt>
          <dd>{overviewDecimal(metrics.averageSessionsPerUser)}</dd>
        </dl>
      </section>

      <section className="agent-studio-editor__accordion">
        <header>
          <strong>{i18n.t("agentStudio.runsCount", { count: i18n.number(metrics.recordedRuns) })}</strong>
          <Icon icon="chevron-up" />
        </header>
        <p>{i18n.t("agentStudio.runsDescription")}</p>
      </section>

      <section className="agent-studio-editor__accordion">
        <header>
          <strong>{i18n.t("agentStudio.properties")}</strong>
          <Icon icon="chevron-up" />
        </header>
        <dl>
          <dt>{i18n.t("agentStudio.lastModifiedBy")}</dt>
          <dd>{displayActor(activeAgent?.updatedBy, actorDisplayNames, i18n.t("agentStudio.platformActor"))}</dd>
          <dt>{i18n.t("agentStudio.lastModifiedOn")}</dt>
          <dd>{activeAgent ? formatAgentDate(activeAgent.updatedAt) : i18n.t("agentStudio.fewSecondsAgo")}</dd>
          <dt>{i18n.t("agentStudio.createdByLabel")}</dt>
          <dd>{displayActor(activeAgent?.createdBy, actorDisplayNames, i18n.t("agentStudio.platformActor"))}</dd>
          <dt>{i18n.t("agentStudio.createdOn")}</dt>
          <dd>{activeAgent ? formatAgentDate(activeAgent.createdAt) : i18n.t("agentStudio.fewSecondsAgo")}</dd>
        </dl>
      </section>
    </>
  );
}
