import {
  Callout,
  HTMLSelect,
  Icon,
  Spinner,
  Tag
} from "@blueprintjs/core";
import type { PlatformApplicationsResponse } from "#shared/applications";
import type { WriteProposalRecord } from "#shared/actions";
import { useI18n } from "../../../../i18n/context";
import type { MapSelection } from "../../model/shared/mapTypes";
import { useMapOperationalDecisions } from "../../runtime/hooks/useMapOperationalDecisions";

export function MapObjectDecisionPanel({
  applicationRegistry,
  projectId,
  selection
}: {
  applicationRegistry?: PlatformApplicationsResponse | null;
  projectId?: string;
  selection: MapSelection;
}) {
  const i18n = useI18n();
  const runtime = useMapOperationalDecisions({
    applicationRegistry,
    projectId,
    selection
  });
  const proposalCount = runtime.projection?.proposals.length ?? 0;

  return (
    <section
      aria-label={i18n.t("map.structuredDecisions")}
      className="map-object-situation__decisions"
    >
      <header className="map-object-situation__section-heading">
        <span>
          <Icon icon="endorsed" />
          <strong>{i18n.t("map.structuredDecisions")}</strong>
        </span>
        <Tag intent={proposalCount ? "success" : "none"} minimal>{proposalCount}</Tag>
      </header>

      {applicationRegistry == null ? (
        <div className="map-object-situation__loading">
          <Spinner size={16} />
          <span>{i18n.t("map.loadingDecisions")}</span>
        </div>
      ) : !runtime.applications.length ? (
        <Callout compact icon="info-sign">{i18n.t("map.noDecisionApplication")}</Callout>
      ) : (
        <>
          <label className="map-object-situation__field">
            <span>{i18n.t("map.decisionApplication")}</span>
            <HTMLSelect
              fill
              value={runtime.application?.applicationId ?? ""}
              onChange={(event) => runtime.onApplicationChange(event.currentTarget.value)}
            >
              {runtime.applications.map((application) => (
                <option key={application.applicationId} value={application.applicationId}>
                  {application.title}
                </option>
              ))}
            </HTMLSelect>
          </label>
          {runtime.application ? (
            <small className="map-object-situation__description">
              {runtime.application.description || i18n.t("map.decisionApplicationDescription")}
            </small>
          ) : null}
          {runtime.loading ? (
            <div className="map-object-situation__loading">
              <Spinner size={16} />
              <span>{i18n.t("map.loadingDecisions")}</span>
            </div>
          ) : null}
          {runtime.error ? <Callout compact intent="danger">{runtime.error}</Callout> : null}
          {runtime.decisions && runtime.projection ? (
            <>
              <div className="map-object-situation__decision-metrics">
                <Tag
                  intent={runtime.decisions.state === "ready"
                    ? "success"
                    : runtime.decisions.state === "blocked" ? "danger" : "warning"}
                  minimal
                >
                  {i18n.t(`map.decisionState.${runtime.decisions.state}`)}
                </Tag>
                <Tag minimal>{i18n.t("map.decisionPathCount", {
                  count: runtime.projection.availableActions.length
                })}</Tag>
                <Tag minimal>{i18n.t("map.relatedDecisionCount", {
                  count: runtime.projection.proposals.length
                })}</Tag>
              </div>
              {runtime.projection.availableActions.length ? (
                <div className="map-object-situation__decision-paths">
                  <small>{i18n.t("map.decisionPaths")}</small>
                  {runtime.projection.availableActions.map((action) => (
                    <div key={`${action.actionTypeId}:${action.bindingId ?? ""}`}>
                      <span>{action.label}</span>
                      <Tag minimal>{action.definition?.riskLevel ?? "unknown"}</Tag>
                    </div>
                  ))}
                </div>
              ) : null}
              {runtime.projection.proposals.length ? (
                <div className="map-object-situation__decision-list">
                  {runtime.projection.proposals.map((proposal) => (
                    <DecisionRecord key={proposal.proposalId} proposal={proposal} />
                  ))}
                </div>
              ) : (
                <span className="map-application__selection-empty">
                  {i18n.t("map.noObjectDecisions")}
                </span>
              )}
            </>
          ) : null}
        </>
      )}
    </section>
  );
}

function DecisionRecord({ proposal }: { proposal: WriteProposalRecord }) {
  const i18n = useI18n();
  return (
    <article>
      <header>
        <strong>{proposal.title}</strong>
        <Tag intent={decisionStatusIntent(proposal.status)} minimal>{proposal.status}</Tag>
      </header>
      <small>{i18n.t("map.decisionCreatedAt", {
        time: formattedDecisionTime(proposal.createdAt, i18n.locale)
      })}</small>
      {proposal.rationale ? <p>{proposal.rationale}</p> : null}
    </article>
  );
}

function decisionStatusIntent(status: WriteProposalRecord["status"]) {
  if (status === "approved" || status === "executed") return "success" as const;
  if (status === "rejected" || status === "failed") return "danger" as const;
  return "warning" as const;
}

function formattedDecisionTime(value: string, locale: string): string {
  const timestamp = new Date(value);
  return Number.isNaN(timestamp.getTime()) ? value : timestamp.toLocaleString(locale);
}
