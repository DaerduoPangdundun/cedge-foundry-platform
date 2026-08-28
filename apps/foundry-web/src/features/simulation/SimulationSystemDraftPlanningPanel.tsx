import { Button, Card, Icon, Intent, Tag } from "@blueprintjs/core";
import { useI18n } from "../../i18n/context";
import {
  buildSimulationSystemDraftPlanningReport,
  validateSimulationSystemDraftPlanningReport
} from "./clients";
import type { SimulationSystemDraftPlanningPanelData } from "./clients";
import type {
  SimulationSystemDraftPlanningPipelinePrimaryAction,
  SimulationSystemDraftPlanningPipelineSurfaceViewModel
} from "./clients";
import "./SimulationSystemDraftPlanningPanel.css";

export interface SimulationSystemDraftPlanningPanelProps {
  data: SimulationSystemDraftPlanningPanelData;
}

export function SimulationSystemDraftPlanningPanel({ data }: SimulationSystemDraftPlanningPanelProps) {
  const i18n = useI18n();
  const viewModel = data.viewModel;
  const messages = localizedPlanningMessages(i18n, data);
  const report = buildSimulationSystemDraftPlanningReport(data);
  const reportValidation = validateSimulationSystemDraftPlanningReport(report);
  const copySnapshot = () => {
    void navigator.clipboard?.writeText(JSON.stringify(data.pipeline.snapshot, null, 2));
  };
  const copyReport = () => {
    void navigator.clipboard?.writeText(JSON.stringify(report, null, 2));
  };

  return (
    <Card className="simulation-planning-panel" role="region" aria-label={i18n.t("controlPanel.simulationPlanning.regionLabel")}>
      <header className="simulation-planning-panel__header">
        <div>
          <span className="simulation-planning-panel__eyebrow">{i18n.t("controlPanel.simulationPlanning.draftEyebrow")}</span>
          <h2>{i18n.t("controlPanel.simulationPlanning.readinessTitle")}</h2>
          <p>{i18n.t("controlPanel.simulationPlanning.readinessDescription")}</p>
        </div>
        <div className="simulation-planning-panel__header-actions">
          <Tag intent={statusIntent(viewModel.status)} minimal>
            {statusLabel(i18n, viewModel.status)}
          </Tag>
          <Tag intent={reportValidation.status === "accepted" ? Intent.SUCCESS : Intent.WARNING} minimal>
            {reportValidation.status === "accepted"
              ? i18n.t("controlPanel.simulationPlanning.reportValid")
              : i18n.t("controlPanel.simulationPlanning.reportInvalid")} ({i18n.t("controlPanel.simulationPlanning.issueCount", { count: reportValidation.issueCount })})
          </Tag>
          <Button icon="duplicate" minimal small onClick={copySnapshot}>
            {i18n.t("controlPanel.simulationPlanning.copySnapshot")}
          </Button>
          <Button icon="clipboard" minimal small onClick={copyReport}>
            {i18n.t("controlPanel.simulationPlanning.copyReport")}
          </Button>
        </div>
      </header>

      <div className="simulation-planning-panel__metrics" aria-label={i18n.t("controlPanel.simulationPlanning.metricsLabel")}>
        <Metric label={i18n.t("controlPanel.simulationPlanning.metricTarget")} value={targetLevelLabel(i18n, viewModel.targetLevel)} />
        <Metric label={i18n.t("controlPanel.simulationPlanning.metricFixtures")} value={viewModel.fixtureCount} />
        <Metric label={i18n.t("controlPanel.simulationPlanning.metricProfiles")} value={viewModel.profileCount} />
        <Metric label={i18n.t("controlPanel.simulationPlanning.metricActions")} value={viewModel.actionCount} />
        <Metric label={i18n.t("controlPanel.simulationPlanning.metricChanges")} value={viewModel.diffChangeCount} />
      </div>

      <div className="simulation-planning-panel__body">
        <Card className="simulation-planning-panel__section">
          <div className="simulation-planning-panel__section-header">
            <Icon icon="flow-review" />
            <span>
              <strong>{i18n.t("controlPanel.simulationPlanning.suggestedAction")}</strong>
              <small>{primaryActionLabel(i18n, viewModel.primaryAction)}</small>
            </span>
          </div>
          <ul className="simulation-planning-panel__messages">
            {messages.map((message) => (
              <li key={message}>{message}</li>
            ))}
          </ul>
        </Card>

        <Card className="simulation-planning-panel__section">
          <div className="simulation-planning-panel__section-header">
            <Icon icon="layout-grid" />
            <span>
              <strong>{i18n.t("controlPanel.simulationPlanning.runtimeSurfaces")}</strong>
              <small>{i18n.t("controlPanel.simulationPlanning.readyBlocked", {
                blocked: viewModel.blockedSurfaceCount,
                ready: viewModel.readySurfaceCount
              })}</small>
            </span>
          </div>
          <div className="simulation-planning-panel__surfaces">
            {viewModel.surfaces.map((surface) => (
              <SurfaceRow i18n={i18n} key={surface.surface} surface={surface} />
            ))}
          </div>
        </Card>
      </div>
      <RegressionPolicySummary data={data} />
    </Card>
  );
}

function Metric({ label, value }: { label: string; value: number | string }) {
  return (
    <Card className="simulation-planning-panel__metric" compact>
      <strong>{value}</strong>
      <small>{label}</small>
    </Card>
  );
}

function SurfaceRow({
  i18n,
  surface
}: {
  i18n: ReturnType<typeof useI18n>;
  surface: SimulationSystemDraftPlanningPipelineSurfaceViewModel;
}) {
  return (
    <span className={surface.blocked ? "simulation-planning-panel__surface is-blocked" : "simulation-planning-panel__surface"}>
      <span>
        <strong>{surfaceLabel(i18n, surface.surface, surface.label)}</strong>
        {surface.mode ? <small>{surface.mode}</small> : null}
      </span>
      <Tag intent={surface.blocked ? Intent.WARNING : Intent.SUCCESS} minimal>
        {statusLabel(i18n, surface.status)}
      </Tag>
    </span>
  );
}

function RegressionPolicySummary({ data }: { data: SimulationSystemDraftPlanningPanelData }) {
  const i18n = useI18n();
  const diff = data.pipeline.diffViewModel;
  const policy = data.pipeline.policy;
  if (!diff || !policy) return null;

  return (
    <Card className="simulation-planning-panel__regression" role="region" aria-label={i18n.t("controlPanel.simulationPlanning.regressionPolicy")}>
      <div className="simulation-planning-panel__section-header">
        <Icon icon="git-branch" />
        <span>
          <strong>{i18n.t("controlPanel.simulationPlanning.regressionPolicy")}</strong>
          <small>{policy.allowMerge
            ? i18n.t("controlPanel.simulationPlanning.baselineMayBeAccepted")
            : i18n.t("controlPanel.simulationPlanning.baselineBlocksPlan")}</small>
        </span>
      </div>
      <div className="simulation-planning-panel__regression-status">
        <Tag intent={policyIntent(policy.status)} minimal>
          {statusLabel(i18n, policy.status)}
        </Tag>
        <span>{i18n.t("controlPanel.simulationPlanning.totalChanges", { count: diff.totalChangeCount })}</span>
        <span>{i18n.t("controlPanel.simulationPlanning.severity", { severity: statusLabel(i18n, diff.severity) })}</span>
        <span>{i18n.t("controlPanel.simulationPlanning.targetChanged", {
          changed: i18n.t(diff.targetChanged ? "common.yes" : "common.no")
        })}</span>
        <span>{i18n.t("controlPanel.simulationPlanning.profileCount", { count: diff.profileChangeCount })}</span>
        <span>{i18n.t("controlPanel.simulationPlanning.kindGroupCount", { count: diff.kindGroupChangeCount })}</span>
        <span>{i18n.t("controlPanel.simulationPlanning.actionCount", { count: diff.actionChangeCount })}</span>
        {data.baseline?.source ? <span>{i18n.t("controlPanel.simulationPlanning.baselineSource", {
          source: baselineSourceLabel(i18n, data.baseline.source)
        })}</span> : null}
      </div>
      <ul className="simulation-planning-panel__messages">
        {policy.reasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
    </Card>
  );
}

function statusIntent(status: SimulationSystemDraftPlanningPanelData["viewModel"]["status"]): Intent {
  if (status === "ready") return Intent.SUCCESS;
  if (status === "blocked") return Intent.DANGER;
  return Intent.WARNING;
}

function policyIntent(status: NonNullable<SimulationSystemDraftPlanningPanelData["pipeline"]["policy"]>["status"]): Intent {
  if (status === "pass") return Intent.SUCCESS;
  if (status === "fail") return Intent.DANGER;
  return Intent.WARNING;
}

function primaryActionLabel(
  i18n: ReturnType<typeof useI18n>,
  action: SimulationSystemDraftPlanningPipelinePrimaryAction
): string {
  if (action === "inspect_blockers") return i18n.t("controlPanel.simulationPlanning.actionInspectBlockers");
  if (action === "review_changes") return i18n.t("controlPanel.simulationPlanning.actionReviewChanges");
  if (action === "upgrade_fixtures") return i18n.t("controlPanel.simulationPlanning.actionUpgradeFixtures");
  return i18n.t("controlPanel.simulationPlanning.actionStartBasicLoop");
}

function targetLevelLabel(i18n: ReturnType<typeof useI18n>, targetLevel: string): string {
  if (targetLevel === "basic_ready") return i18n.t("controlPanel.simulationPlanning.levelBasic");
  if (targetLevel === "derived_ready") return i18n.t("controlPanel.simulationPlanning.levelDerived");
  if (targetLevel === "async_ready") return i18n.t("controlPanel.simulationPlanning.levelAsync");
  return targetLevel;
}

function localizedPlanningMessages(
  i18n: ReturnType<typeof useI18n>,
  data: SimulationSystemDraftPlanningPanelData
): string[] {
  const { planning, policy, readiness, status } = data.pipeline;
  const messages = readiness.blockedSurfaces
    .filter((surface) => surface.surface === "runtime" || surface.surface === "store")
    .map((surface) => i18n.t("controlPanel.simulationPlanning.messageSurfaceBlocked", {
      status: statusLabel(i18n, surface.status),
      surface: surfaceLabel(i18n, surface.surface, surface.surface)
    }));
  if (planning.gaps.totals.blockedProfileCount > 0) {
    messages.push(i18n.t("controlPanel.simulationPlanning.messageProfilesBlocked", {
      count: planning.gaps.totals.blockedProfileCount
    }));
  }
  messages.push(...(policy?.reasons ?? []));
  if (planning.gaps.totals.gapProfileCount > 0) {
    messages.push(i18n.t("controlPanel.simulationPlanning.messageProfilesNeedUpgrade", {
      count: planning.gaps.totals.gapProfileCount
    }));
  }
  if (planning.gaps.totals.missingSurfaceCount > 0) {
    messages.push(i18n.t("controlPanel.simulationPlanning.messageSurfacesMissing", {
      count: planning.gaps.totals.missingSurfaceCount
    }));
  }
  if (messages.length === 0) {
    messages.push(i18n.t("controlPanel.simulationPlanning.messagePipelineStatus", {
      status: statusLabel(i18n, status)
    }));
  }
  return [...new Set(messages)];
}

function surfaceLabel(
  i18n: ReturnType<typeof useI18n>,
  surface: SimulationSystemDraftPlanningPipelineSurfaceViewModel["surface"],
  fallback: string
): string {
  if (surface === "proposal_evidence") return i18n.t("controlPanel.simulationPlanning.surfaceProposalEvidence");
  if (surface === "replay_evidence") return i18n.t("controlPanel.simulationPlanning.surfaceReplayEvidence");
  return fallback;
}

function statusLabel(i18n: ReturnType<typeof useI18n>, status: string): string {
  if (status === "ready") return i18n.t("controlPanel.simulationPlanning.statusReady");
  if (status === "blocked") return i18n.t("controlPanel.simulationPlanning.statusBlocked");
  if (status === "degraded") return i18n.t("controlPanel.simulationPlanning.statusDegraded");
  if (status === "changed") return i18n.t("controlPanel.simulationPlanning.statusChanged");
  if (status === "pass") return i18n.t("controlPanel.simulationPlanning.statusPass");
  if (status === "fail") return i18n.t("controlPanel.simulationPlanning.statusFail");
  if (status === "warn" || status === "warning") return i18n.t("controlPanel.simulationPlanning.statusWarning");
  if (status === "not_ready") return i18n.t("controlPanel.simulationPlanning.statusNotReady");
  if (status === "not_configured") return i18n.t("controlPanel.simulationPlanning.statusNotConfigured");
  return status;
}

function baselineSourceLabel(i18n: ReturnType<typeof useI18n>, source: string): string {
  if (source === "report") return i18n.t("controlPanel.simulationPlanning.sourceReport");
  if (source === "snapshot") return i18n.t("controlPanel.simulationPlanning.sourceSnapshot");
  return source;
}
