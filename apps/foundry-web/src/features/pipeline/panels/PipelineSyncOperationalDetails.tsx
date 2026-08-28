import { Button, Icon, Tag } from "@blueprintjs/core";
import type { DataConnectionRegistryResponse } from "../../../shared/types";
import type { I18nApi } from "../../../i18n";
import { currentDataConnectionSourceHref } from "../integrations/pipelineDataConnectionNavigation";
import type { PipelineNode } from "../core/pipelineTypes";

type Sync = DataConnectionRegistryResponse["syncs"][number];
type Source = DataConnectionRegistryResponse["sources"][number];
const nextActionKeys = {
  sourceUnavailable: "pipeline.syncDetails.nextAction.sourceUnavailable",
  configureConnection: "pipeline.syncDetails.nextAction.configureConnection",
  resolveBlockers: "pipeline.syncDetails.nextAction.resolveBlockers",
  reviewReadiness: "pipeline.syncDetails.nextAction.reviewReadiness",
  runSync: "pipeline.syncDetails.nextAction.runSync",
  previewOrRun: "pipeline.syncDetails.nextAction.previewOrRun"
} as const;
type NextActionKey = typeof nextActionKeys[keyof typeof nextActionKeys];

function formatTimestamp(value: string | undefined, i18n: I18nApi): string {
  if (!value) return i18n.t("pipeline.syncDetails.notAvailable");
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toLocaleString(i18n.locale) : value;
}

function sourceForSync(sync: Sync, sources: Source[]): Source | undefined {
  return sources.find((source) => source.id === sync.sourceId);
}

function nextActionKey(sync: Sync, source: Source | undefined): NextActionKey {
  if (!source) return nextActionKeys.sourceUnavailable;
  if (!source.health.configured) return nextActionKeys.configureConnection;
  if (sync.blockers.length || sync.readiness?.missingObjectRefs.length) {
    return nextActionKeys.resolveBlockers;
  }
  if (sync.status !== "ready") return nextActionKeys.reviewReadiness;
  if (!sync.lastRunAt) return nextActionKeys.runSync;
  return nextActionKeys.previewOrRun;
}

export function PipelineSyncOperationalDetails({
  activeNode,
  dataConnection,
  i18n
}: {
  activeNode: PipelineNode | null;
  dataConnection?: DataConnectionRegistryResponse;
  i18n: I18nApi;
}) {
  if (!activeNode || activeNode.kind !== "sync" || !dataConnection) return null;
  const sync = dataConnection.syncs.find((candidate) => candidate.id === activeNode.syncId);
  if (!sync) return null;
  const source = sourceForSync(sync, dataConnection.sources);
  const operationalState = activeNode.operationalState;
  const blockers = Array.from(new Set([
    ...sync.blockers,
    ...(sync.readiness?.missingObjectRefs ?? [])
  ].filter(Boolean)));
  const connectionState = source?.health.configured
    ? i18n.t("pipeline.syncDetails.connectionConfigured")
    : i18n.t("pipeline.syncDetails.connectionRequired");
  const sourceHref = source
    ? currentDataConnectionSourceHref(source.id, "editSyncs", sync.id)
    : undefined;

  return (
    <section className="pipeline-sync-operational-details" aria-label={i18n.t("pipeline.syncDetails.title")}>
      <div className="pipeline-sync-operational-details__heading">
        <span>
          <Icon icon="pulse" />
          <strong>{i18n.t("pipeline.syncDetails.title")}</strong>
        </span>
        <Tag minimal intent={sync.status === "ready" ? "success" : sync.status === "blocked" ? "danger" : "warning"}>
          {i18n.status(sync.status)}
        </Tag>
      </div>
      <dl className="pipeline-sync-operational-details__facts">
        <dt>{i18n.t("pipeline.syncDetails.connectionTest")}</dt>
        <dd>{connectionState}</dd>
        <dt>{i18n.t("pipeline.syncDetails.checkedAt")}</dt>
        <dd>{formatTimestamp(source?.health.lastCheckedAt ?? operationalState?.lastCheckedAt, i18n)}</dd>
        <dt>{i18n.t("pipeline.syncDetails.lastSuccessfulRun")}</dt>
        <dd>{formatTimestamp(sync.lastRunAt ?? operationalState?.lastRunAt, i18n)}</dd>
        <dt>{i18n.t("pipeline.syncDetails.nextAction")}</dt>
        <dd>{i18n.t(nextActionKey(sync, source))}</dd>
      </dl>
      {source?.health.summary ? <p className="pipeline-sync-operational-details__summary">{source.health.summary}</p> : null}
      {blockers.length ? (
        <div className="pipeline-sync-operational-details__blockers" role="note">
          <strong>{i18n.t("pipeline.syncDetails.blockers")}</strong>
          <ul>{blockers.map((blocker) => <li key={blocker}>{blocker}</li>)}</ul>
        </div>
      ) : null}
      {sourceHref ? (
        <Button
          fill
          icon="arrow-right"
          onClick={() => {
            window.location.assign(sourceHref);
          }}
          small
        >
          {i18n.t("pipeline.syncDetails.openDataConnection")}
        </Button>
      ) : null}
    </section>
  );
}
