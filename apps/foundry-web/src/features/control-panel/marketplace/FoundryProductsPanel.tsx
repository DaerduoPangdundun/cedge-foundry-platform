import { Button, Callout, Card, Icon, Intent, NonIdealState, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import type {
  MarketplaceFoundryProductInstallationRecord,
  MarketplaceFoundryProductInstallationsResponse,
  MarketplaceInstallationPageCursor,
} from "#shared/marketplace";
import { apiGet } from "../../../shared/api";
import type { PlatformAuthSessionResponse } from "../../../shared/types";
import { useI18n } from "../../../i18n/context";
import { PLATFORM_ADMIN_PERMISSION, sessionHasPlatformPermission } from "../shared/access";
import { compactDateTimeLabel, serviceAccountErrorMessage } from "../shared/utils";
import "./FoundryProductsPanel.css";

const PAGE_LIMIT = 500;
const MAX_INSTALLATIONS = 50_000;

export function ControlPanelFoundryProducts({
  authSession,
}: {
  authSession: PlatformAuthSessionResponse | null;
}) {
  const i18n = useI18n();
  const canInspect = sessionHasPlatformPermission(authSession, PLATFORM_ADMIN_PERMISSION);
  const [records, setRecords] = useState<MarketplaceFoundryProductInstallationRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [truncated, setTruncated] = useState(false);

  const selected = records.find((record) => record.installation.installationId === selectedId)
    ?? records[0]
    ?? null;
  const summary = useMemo(() => ({
    total: records.length,
    managed: records.filter((record) => record.management.deliveryMode === "managed").length,
    artifact: records.filter((record) => record.management.deliveryMode === "artifact").length,
    failed: records.filter((record) => record.health === "failed").length,
    inProgress: records.filter((record) => record.health === "in_progress").length,
  }), [records]);

  async function load(signal?: AbortSignal) {
    if (!canInspect) return;
    setLoading(true);
    setError(null);
    try {
      const result = await loadCompleteFoundryProductInstallations(signal);
      if (signal?.aborted) return;
      setRecords(result.installations);
      setTruncated(result.truncated);
      setSelectedId((current) => current && result.installations.some(
        (record) => record.installation.installationId === current,
      ) ? current : result.installations[0]?.installation.installationId ?? null);
    } catch (loadError) {
      if (signal?.aborted) return;
      setError(serviceAccountErrorMessage(loadError, i18n.t("controlPanel.foundryProducts.loadFailed")));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [canInspect]);

  return (
    <>
      <header className="control-panel-home-header">
        <div className="control-panel-home-heading">
          <div>
            <h1>{i18n.t("controlPanel.foundryProducts.title")}</h1>
            <p>{i18n.t("controlPanel.foundryProducts.subtitle")}</p>
          </div>
          <Button icon="refresh" loading={loading} onClick={() => void load()}>
            {i18n.t("common.refresh")}
          </Button>
        </div>
      </header>

      {!canInspect ? (
        <Callout intent={Intent.WARNING} title={i18n.t("controlPanel.foundryProducts.permissionTitle")}>
          {i18n.t("controlPanel.foundryProducts.permissionDescription")}
        </Callout>
      ) : error ? (
        <Callout intent={Intent.DANGER} title={i18n.t("controlPanel.foundryProducts.loadFailed")}>{error}</Callout>
      ) : loading && records.length === 0 ? (
        <div className="foundry-products-loading"><Spinner /></div>
      ) : records.length === 0 ? (
        <NonIdealState
          icon="cube"
          title={i18n.t("controlPanel.foundryProducts.emptyTitle")}
          description={i18n.t("controlPanel.foundryProducts.emptyDescription")}
        />
      ) : (
        <div className="foundry-products-layout">
          {truncated ? (
            <Callout intent={Intent.WARNING} title={i18n.t("controlPanel.foundryProducts.limitTitle")}>
              {i18n.t("controlPanel.foundryProducts.limitDescription", { count: MAX_INSTALLATIONS })}
            </Callout>
          ) : null}
          <section className="foundry-products-summary" aria-label={i18n.t("controlPanel.foundryProducts.summary")}>
            <SummaryCard icon="cube" label={i18n.t("controlPanel.foundryProducts.total")} value={summary.total} />
            <SummaryCard icon="cloud" label={i18n.t("controlPanel.foundryProducts.managed")} value={summary.managed} />
            <SummaryCard icon="import" label={i18n.t("controlPanel.foundryProducts.artifact")} value={summary.artifact} />
            <SummaryCard icon="warning-sign" label={i18n.t("controlPanel.foundryProducts.attention")} value={summary.failed + summary.inProgress} />
          </section>
          <div className="foundry-products-workspace">
            <section className="foundry-products-directory">
              {records.map((record) => (
                <Button
                  alignText="left"
                  className={record.installation.installationId === selected?.installation.installationId ? "is-selected" : ""}
                  fill
                  key={record.installation.installationId}
                  onClick={() => setSelectedId(record.installation.installationId)}
                  rightIcon={<HealthTag health={record.health} />}
                  text={(
                    <span className="foundry-products-directory-label">
                      <strong>{record.installation.productName}</strong>
                      <small>{record.installation.projectName} · {record.installation.version}</small>
                    </span>
                  )}
                />
              ))}
            </section>
            {selected ? <InstallationDetail record={selected} /> : null}
          </div>
        </div>
      )}
    </>
  );
}

export async function loadCompleteFoundryProductInstallations(signal?: AbortSignal): Promise<{
  installations: MarketplaceFoundryProductInstallationRecord[];
  truncated: boolean;
}> {
  const installations: MarketplaceFoundryProductInstallationRecord[] = [];
  const cursors = new Set<string>();
  let cursor: MarketplaceInstallationPageCursor | undefined;
  do {
    const params = new URLSearchParams({ limit: String(PAGE_LIMIT) });
    if (cursor) {
      params.set("cursorInstalledAt", cursor.installedAt);
      params.set("cursorInstallationId", cursor.installationId);
    }
    const page = await apiGet<MarketplaceFoundryProductInstallationsResponse>(
      `/api/marketplace/foundry-products/installations?${params}`,
      signal ? { signal } : undefined,
    );
    installations.push(...page.items);
    if (installations.length >= MAX_INSTALLATIONS) {
      return { installations: installations.slice(0, MAX_INSTALLATIONS), truncated: Boolean(page.page.nextCursor) };
    }
    cursor = page.page.nextCursor ?? undefined;
    if (cursor) {
      const key = `${cursor.installedAt}\u0000${cursor.installationId}`;
      if (cursors.has(key)) throw new Error("Foundry product installation pagination repeated a cursor.");
      cursors.add(key);
    }
  } while (cursor);
  return { installations, truncated: false };
}

function SummaryCard({ icon, label, value }: { icon: "cube" | "cloud" | "import" | "warning-sign"; label: string; value: number }) {
  return <Card compact><Icon icon={icon} /><div><strong>{value}</strong><span>{label}</span></div></Card>;
}

function HealthTag({ health }: Pick<MarketplaceFoundryProductInstallationRecord, "health">) {
  return <Tag minimal intent={health === "failed" ? Intent.DANGER : health === "in_progress" ? Intent.WARNING : Intent.SUCCESS}>{health}</Tag>;
}

function InstallationDetail({ record }: { record: MarketplaceFoundryProductInstallationRecord }) {
  const i18n = useI18n();
  const { installation, management } = record;
  return (
    <Card className="foundry-products-detail">
      <div className="foundry-products-detail-title">
        <div><h2>{installation.productName}</h2><p>{installation.installationId}</p></div>
        <HealthTag health={record.health} />
      </div>
      {record.diagnostic ? <Callout intent={record.health === "failed" ? Intent.DANGER : Intent.WARNING}>{record.diagnostic}</Callout> : null}
      <dl>
        <dt>{i18n.t("controlPanel.foundryProducts.project")}</dt><dd>{installation.projectName} ({installation.projectId})</dd>
        <dt>{i18n.t("controlPanel.foundryProducts.distribution")}</dt><dd>{management.distributionId}</dd>
        <dt>{i18n.t("controlPanel.foundryProducts.delivery")}</dt><dd>{management.deliveryMode}</dd>
        <dt>{i18n.t("controlPanel.foundryProducts.maintenance")}</dt><dd>{management.maintenanceAuthority}</dd>
        <dt>{i18n.t("controlPanel.foundryProducts.providerInstallation")}</dt><dd>{management.providerInstallationId ?? "—"}</dd>
        <dt>{i18n.t("controlPanel.foundryProducts.lastChange")}</dt><dd>{management.lastChange.kind} · {management.lastChange.status}</dd>
        <dt>{i18n.t("controlPanel.foundryProducts.changeId")}</dt><dd>{management.lastChange.changeId}</dd>
        <dt>{i18n.t("controlPanel.foundryProducts.changedAt")}</dt><dd>{compactDateTimeLabel(management.lastChange.changedAt)}</dd>
        <dt>{i18n.t("controlPanel.foundryProducts.reportingStatus")}</dt><dd>{management.reporting?.status ?? "—"}</dd>
        <dt>{i18n.t("controlPanel.foundryProducts.reportingAttempts")}</dt><dd>{management.reporting?.attempts ?? "—"}</dd>
        <dt>{i18n.t("controlPanel.foundryProducts.nextReportAttempt")}</dt><dd>{management.reporting?.nextAttemptAt ? compactDateTimeLabel(management.reporting.nextAttemptAt) : "—"}</dd>
      </dl>
    </Card>
  );
}
