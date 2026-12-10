import { Callout, Icon, Intent, Tag } from "@blueprintjs/core";
import type { PlatformAgentJobRecord } from "#shared/agents";
import { useI18n } from "../../../i18n/context";
import type { AgentStudioOperatorDiagnosticCard } from "../model/agentRuntimeDiagnostics";
import "./AgentAttentionPanel.css";
import {AgentExceptionReview} from "./AgentExceptionReview";

export function AgentAttentionPanel({ card }: { card: AgentStudioOperatorDiagnosticCard }) {
  const i18n = useI18n();
  return <section className="agent-attention" aria-label={i18n.t("agentStudio.attentionTitle")}>
    <header><strong>{i18n.t("agentReview.title")}</strong><Tag minimal intent={card.details.length ? Intent.WARNING : Intent.SUCCESS}>{card.details.length}</Tag></header>
    {card.reasons.length > 0 && <Callout compact intent={Intent.WARNING}>{i18n.t("agentStudio.attentionLimited")}</Callout>}
    {!card.details.length && <p>{i18n.t("agentStudio.attentionEmpty")}</p>}
    <div className="agent-attention-list">{card.details.map(item => {
      const job = item.payload as PlatformAgentJobRecord;
      return <details key={item.id}>
        <summary><Icon icon="warning-sign" intent={Intent.WARNING} /><span>{item.id}</span></summary>
        <dl>
          <dt>{i18n.t("agentStudio.attentionReason")}</dt><dd>{job.error || i18n.t("agentStudio.attentionNoReason")}</dd>
          <dt>{i18n.t("agentStudio.attentionUpdated")}</dt><dd><time dateTime={job.updatedAt}>{job.updatedAt}</time></dd>
          <dt>{i18n.t("agentStudio.attentionAttempts")}</dt><dd>{job.attempts}</dd>
        </dl>
        {["failed","canceled"].includes(job.status) && job.projectId && job.resourceId ? <AgentExceptionReview key={job.jobId} job={job}/> : null}
      </details>;
    })}</div>
  </section>;
}
