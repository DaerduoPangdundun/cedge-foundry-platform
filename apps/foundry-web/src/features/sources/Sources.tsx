import { Button, Card, Divider, HTMLTable, Icon, Tag } from "@blueprintjs/core";
import { useMemo, useState } from "react";
import { businessCapabilitiesForDataSource } from "../../shared/business-capabilities";
import { BusinessCapabilityList } from "../../components/BusinessCapabilityList";
import { EmptyState, Metric, Panel, StudioHeader } from "../../components/common";
import { useI18n } from "../../i18n/context";
import { runtimeSourceSystemDescription, runtimeSourceSystemName } from "../../shared/runtime-ui";
import type { DataConnectionRegistryResponse, DataConnectionStatus, OntologyRegistryResponse, PlatformRuntimeResponse, Selection } from "../../shared/types";
import { count, matchesQuery, statusIntent } from "../../shared/utils";
import { sourceCoverage, sourceName } from "../../shared/foundry-model";
import "./Sources.css";

type ConnectionSource = DataConnectionRegistryResponse["sources"][number];
type ConnectionSync = DataConnectionRegistryResponse["syncs"][number];
type ConnectionAgent = DataConnectionRegistryResponse["agents"][number];
type ConnectionWebhook = DataConnectionRegistryResponse["webhooks"][number];
type ConnectionDetailType = "source" | "sync" | "agent" | "webhook";
type ConnectionDetailRef = { type: ConnectionDetailType; id: string };
type ConnectionSelection = NonNullable<Selection>;

type ConnectionActivate = (ref: ConnectionDetailRef, selection: ConnectionSelection) => void;

function sourceIcon(kind: string): string {
  if (kind.includes("wrs") || kind.includes("cloud")) return "cloud";
  if (kind.includes("export")) return "archive";
  if (kind.includes("public")) return "globe-network";
  if (kind.includes("derived")) return "git-merge";
  if (kind.includes("webhook")) return "exchange";
  return "database";
}

function statusLabel(status: DataConnectionStatus, i18n: ReturnType<typeof useI18n>) {
  return (
    <Tag minimal intent={statusIntent(status)}>
      {i18n.status(status)}
    </Tag>
  );
}

function tags(i18n: ReturnType<typeof useI18n>, values: string[], intent: "none" | "success" | "warning" | "primary" = "none", limit = 5) {
  return (
    <div className="tag-row">
      {values.slice(0, limit).map((item) => (
        <Tag key={item} minimal intent={intent === "none" ? undefined : intent}>
          {item}
        </Tag>
      ))}
      {values.length > limit ? <Tag minimal>+{values.length - limit}</Tag> : null}
      {!values.length ? <span className="muted">{i18n.t("common.none")}</span> : null}
    </div>
  );
}

function connectionRefFromSelection(selection: ConnectionSelection): ConnectionDetailRef | null {
  if (selection.type === "dataConnectionSource") return { type: "source", id: selection.id };
  if (selection.type === "dataConnectionSync") return { type: "sync", id: selection.id };
  if (selection.type === "dataConnectionAgent") return { type: "agent", id: selection.id };
  if (selection.type === "dataConnectionWebhook") return { type: "webhook", id: selection.id };
  return null;
}

function connectionSelection(type: ConnectionDetailType, item: ConnectionSource | ConnectionSync | ConnectionAgent | ConnectionWebhook): ConnectionSelection {
  const selectionTypeByDetail: Record<ConnectionDetailType, string> = {
    source: "dataConnectionSource",
    sync: "dataConnectionSync",
    agent: "dataConnectionAgent",
    webhook: "dataConnectionWebhook"
  };
  return { type: selectionTypeByDetail[type], id: item.id, payload: item };
}

function metaRows(rows: Array<[string, string | number | boolean | undefined]>) {
  return (
    <dl className="connection-detail-meta">
      {rows
        .filter(([, value]) => value !== undefined && value !== "")
        .map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{String(value)}</dd>
          </div>
        ))}
    </dl>
  );
}

function RelatedButton({
  icon,
  item,
  label,
  type,
  onActivate
}: {
  icon: string;
  item: ConnectionSource | ConnectionSync | ConnectionAgent | ConnectionWebhook;
  label: string;
  type: ConnectionDetailType;
  onActivate: ConnectionActivate;
}) {
  return (
    <button className="connection-related-row" onClick={() => onActivate({ type, id: item.id }, connectionSelection(type, item))} type="button">
      <Icon icon={icon as never} />
      <span>
        <strong>{label}</strong>
        <small>{item.id}</small>
      </span>
    </button>
  );
}

function ConnectionDetailPanel({
  active,
  registry,
  runtime,
  onActivate,
  onSelect,
  onClose
}: {
  active: ConnectionDetailRef | null;
  registry: DataConnectionRegistryResponse;
  runtime: PlatformRuntimeResponse | null;
  onActivate: ConnectionActivate;
  onSelect: (selection: Selection) => void;
  onClose: () => void;
}) {
  const i18n = useI18n();
  if (!active) {
    return (
      <Panel title={i18n.t("dataConnection.detailTitle")} icon="layout-hierarchy" className="connection-detail-panel">
        <div className="connection-detail-empty">{i18n.t("dataConnection.selectPrompt")}</div>
      </Panel>
    );
  }

  const sourceById = new Map(registry.sources.map((source) => [source.id, source]));
  const syncById = new Map(registry.syncs.map((sync) => [sync.id, sync]));
  const agentById = new Map(registry.agents.map((agent) => [agent.id, agent]));
  const webhookById = new Map(registry.webhooks.map((webhook) => [webhook.id, webhook]));
  const item =
    active.type === "source" ? sourceById.get(active.id)
      : active.type === "sync" ? syncById.get(active.id)
        : active.type === "agent" ? agentById.get(active.id)
          : webhookById.get(active.id);

  if (!item) {
    return (
      <Panel title={i18n.t("dataConnection.detailTitle")} icon="layout-hierarchy" className="connection-detail-panel">
        <div className="connection-detail-empty">{i18n.t("dataConnection.selectionMissing")}</div>
      </Panel>
    );
  }

  const source = active.type === "source" ? item as ConnectionSource : sourceById.get((item as ConnectionSync | ConnectionAgent | ConnectionWebhook).sourceId);
  const relatedSyncs = active.type === "source" ? (item as ConnectionSource).syncIds.map((id) => syncById.get(id)).filter((sync): sync is ConnectionSync => Boolean(sync)) : [];
  const relatedAgents = active.type === "source" ? (item as ConnectionSource).agentIds.map((id) => agentById.get(id)).filter((agent): agent is ConnectionAgent => Boolean(agent)) : [];
  const relatedWebhooks = active.type === "source" ? (item as ConnectionSource).webhookIds.map((id) => webhookById.get(id)).filter((webhook): webhook is ConnectionWebhook => Boolean(webhook)) : [];
  const businessCapabilities = businessCapabilitiesForDataSource(
    runtime,
    active.type === "source"
      ? [item.id, ...(item as ConnectionSource).ontologyDataSources]
      : source
        ? [source.id, ...source.ontologyDataSources]
        : item.id
  );
  const title = item.name;
  const status = item.status;
  const description = active.type === "agent" ? item.id : (item as ConnectionSource | ConnectionSync | ConnectionWebhook).description;

  return (
    <Panel title={i18n.t("dataConnection.detailTitle")} icon="layout-hierarchy" className="connection-detail-panel">
      <div className="connection-detail">
        <div className="connection-detail-hero">
          <Icon icon={active.type === "source" ? sourceIcon((item as ConnectionSource).kind) as never : active.type === "sync" ? "flow-linear" : active.type === "agent" ? "console" : "exchange"} intent={status ? statusIntent(status) : undefined} />
          <div>
            <h3>{title}</h3>
            <p>{description}</p>
            <div className="connection-detail-tags">
              <Tag minimal>{active.type}</Tag>
              {status ? statusLabel(status, i18n) : null}
              {source ? <Tag minimal icon="database">{source.name}</Tag> : null}
            </div>
          </div>
          <Button aria-label={i18n.t("dataConnection.closeDetail")} icon="cross" minimal onClick={onClose} />
        </div>

        {active.type === "source" ? (
          <>
            {metaRows([
              [i18n.t("detail.identifier"), item.id],
              [i18n.t("table.kind"), (item as ConnectionSource).kind],
              [i18n.t("dataConnection.system"), (item as ConnectionSource).system],
              [i18n.t("dataConnection.runtime"), (item as ConnectionSource).runtime],
              [i18n.t("dataConnection.owner"), (item as ConnectionSource).owner],
              [i18n.t("dataConnection.authMode"), (item as ConnectionSource).authMode],
              [i18n.t("dataConnection.endpoint"), (item as ConnectionSource).endpoint]
            ])}
            <div className="connection-detail-section">
              <h4>{i18n.t("dataConnection.capabilities")}</h4>
              {tags(i18n, (item as ConnectionSource).capabilities, "success", 12)}
            </div>
            <div className="connection-detail-section">
              <h4>{i18n.t("dataConnection.ontologyMappings")}</h4>
              {tags(i18n, (item as ConnectionSource).ontologyDataSources, "primary", 12)}
            </div>
            <BusinessCapabilityList capabilities={businessCapabilities} compact validation={runtime?.businessCapabilityValidation} onSelect={onSelect} />
            <div className="connection-detail-section">
              <h4>{i18n.t("dataConnection.health")}</h4>
              <p>{(item as ConnectionSource).health.summary ?? i18n.t("common.notLoaded")}</p>
              {tags(i18n, (item as ConnectionSource).health.diagnostics, "warning", 8)}
            </div>
            <div className="connection-detail-related">
              <div>
                <h4>{i18n.t("dataConnection.syncs")}</h4>
                {relatedSyncs.map((sync) => <RelatedButton icon="flow-linear" item={sync} key={sync.id} label={sync.name} type="sync" onActivate={onActivate} />)}
              </div>
              <div>
                <h4>{i18n.t("dataConnection.agents")}</h4>
                {relatedAgents.map((agent) => <RelatedButton icon="console" item={agent} key={agent.id} label={agent.name} type="agent" onActivate={onActivate} />)}
              </div>
              <div>
                <h4>{i18n.t("dataConnection.webhooks")}</h4>
                {relatedWebhooks.length ? relatedWebhooks.map((webhook) => <RelatedButton icon="exchange" item={webhook} key={webhook.id} label={webhook.name} type="webhook" onActivate={onActivate} />) : <span className="muted">{i18n.t("dataConnection.noRelatedWebhooks")}</span>}
              </div>
            </div>
          </>
        ) : null}

        {active.type === "sync" ? (
          <>
            {metaRows([
              [i18n.t("detail.identifier"), item.id],
              [i18n.t("dataConnection.mode"), (item as ConnectionSync).mode],
              [i18n.t("dataConnection.target"), (item as ConnectionSync).target],
              [i18n.t("dataConnection.schedule"), (item as ConnectionSync).schedule],
              [i18n.t("dataConnection.rows"), (item as ConnectionSync).rows],
              [i18n.t("dataConnection.lastRunAt"), (item as ConnectionSync).lastRunAt]
            ])}
            {source ? <RelatedButton icon="database" item={source} label={source.name} type="source" onActivate={onActivate} /> : null}
            <BusinessCapabilityList capabilities={businessCapabilities} compact validation={runtime?.businessCapabilityValidation} onSelect={onSelect} />
            <div className="connection-detail-section">
              <h4>{i18n.t("dataConnection.tools")}</h4>
              {tags(i18n, (item as ConnectionSync).tools, "primary", 12)}
            </div>
            <div className="connection-detail-section">
              <h4>{i18n.t("dataConnection.blockers")}</h4>
              {tags(i18n, (item as ConnectionSync).blockers, "warning", 10)}
            </div>
          </>
        ) : null}

        {active.type === "agent" ? (
          <>
            {metaRows([
              [i18n.t("detail.identifier"), item.id],
              [i18n.t("dataConnection.runtime"), (item as ConnectionAgent).runtime],
              [i18n.t("dataConnection.host"), (item as ConnectionAgent).host]
            ])}
            {source ? <RelatedButton icon="database" item={source} label={source.name} type="source" onActivate={onActivate} /> : null}
            <BusinessCapabilityList capabilities={businessCapabilities} compact validation={runtime?.businessCapabilityValidation} onSelect={onSelect} />
            <div className="connection-detail-section">
              <h4>{i18n.t("dataConnection.capabilities")}</h4>
              {tags(i18n, (item as ConnectionAgent).capabilities, "success", 12)}
            </div>
            <div className="connection-detail-section">
              <h4>{i18n.t("dataConnection.diagnostics")}</h4>
              {tags(i18n, (item as ConnectionAgent).diagnostics, "warning", 10)}
            </div>
          </>
        ) : null}

        {active.type === "webhook" ? (
          <>
            {metaRows([
              [i18n.t("detail.identifier"), item.id],
              [i18n.t("dataConnection.direction"), (item as ConnectionWebhook).direction],
              [i18n.t("dataConnection.endpointPolicy"), (item as ConnectionWebhook).endpointPolicy]
            ])}
            {source ? <RelatedButton icon="database" item={source} label={source.name} type="source" onActivate={onActivate} /> : null}
            <BusinessCapabilityList capabilities={businessCapabilities} compact validation={runtime?.businessCapabilityValidation} onSelect={onSelect} />
            <div className="connection-detail-section">
              <h4>{i18n.t("dataConnection.actionTypes")}</h4>
              {tags(i18n, (item as ConnectionWebhook).actionTypes, "primary", 12)}
            </div>
            <div className="connection-detail-section">
              <h4>{i18n.t("dataConnection.guardrails")}</h4>
              {tags(i18n, (item as ConnectionWebhook).guardrails, "warning", 10)}
            </div>
          </>
        ) : null}
      </div>
    </Panel>
  );
}

function ConnectionSourceCard({ active, source, onSelect }: { active: boolean; source: ConnectionSource; onSelect: (selection: Selection) => void }) {
  const i18n = useI18n();
  return (
    <Card key={source.id} className={`source-card connection-source-card${active ? " active" : ""}`} interactive onClick={() => onSelect({ type: "dataConnectionSource", id: source.id, payload: source })}>
      <div className="card-heading">
        <Icon icon={sourceIcon(source.kind) as never} intent={statusIntent(source.status)} />
        <div>
          <h3>{source.name}</h3>
          <p>{source.description}</p>
        </div>
        {statusLabel(source.status, i18n)}
      </div>
      <div className="connection-card-meta">
        <Tag minimal icon="database">{source.system}</Tag>
        <Tag minimal icon="cog">{source.runtime}</Tag>
        <Tag minimal icon={source.health.configured ? "tick" : "warning-sign"} intent={source.health.configured ? "success" : "warning"}>
          {source.authMode}
        </Tag>
      </div>
      <Divider />
      <div className="coverage-block">
        <h4>{i18n.t("dataConnection.capabilities")}</h4>
        {tags(i18n, source.capabilities, "success", 6)}
      </div>
      <div className="coverage-block">
        <h4>{i18n.t("dataConnection.health")}</h4>
        <p className="connection-summary-text">{source.health.summary}</p>
        {source.health.diagnostics.length ? tags(i18n, source.health.diagnostics, "warning", 3) : null}
      </div>
    </Card>
  );
}

function SyncTable({ activeId, syncs, onSelect }: { activeId?: string; syncs: ConnectionSync[]; onSelect: (selection: Selection) => void }) {
  const i18n = useI18n();
  return (
    <div className="connection-table-wrap">
      <HTMLTable compact interactive striped className="data-table detail-table connection-table">
        <thead>
          <tr>
            <th>{i18n.t("table.name")}</th>
            <th>{i18n.t("table.status")}</th>
            <th>{i18n.t("dataConnection.mode")}</th>
            <th>{i18n.t("dataConnection.target")}</th>
            <th>{i18n.t("dataConnection.rows")}</th>
          </tr>
        </thead>
        <tbody>
          {syncs.map((sync) => (
            <tr className={activeId === sync.id ? "active-row" : ""} key={sync.id} onClick={() => onSelect({ type: "dataConnectionSync", id: sync.id, payload: sync })}>
              <td>
                <strong>{sync.name}</strong>
                <span className="table-subtext">{sync.description}</span>
              </td>
              <td>{statusLabel(sync.status, i18n)}</td>
              <td>{sync.mode}</td>
              <td>{sync.target}</td>
              <td>{typeof sync.rows === "number" ? i18n.number(sync.rows) : "n/a"}</td>
            </tr>
          ))}
        </tbody>
      </HTMLTable>
    </div>
  );
}

function RuntimeList({
  active,
  agents,
  webhooks,
  onSelect
}: {
  active: ConnectionDetailRef | null;
  agents: ConnectionAgent[];
  webhooks: ConnectionWebhook[];
  onSelect: (selection: Selection) => void;
}) {
  const i18n = useI18n();
  return (
    <div className="connection-two-column">
      <Panel title={i18n.t("dataConnection.agents")} icon="console">
        <div className="connection-list">
          {agents.map((agent) => (
            <button className={`connection-row${active?.type === "agent" && active.id === agent.id ? " active" : ""}`} key={agent.id} onClick={() => onSelect({ type: "dataConnectionAgent", id: agent.id, payload: agent })} type="button">
              <Icon icon="desktop" />
              <span>
                <strong>{agent.name}</strong>
                <small>{agent.host}</small>
              </span>
              {statusLabel(agent.status, i18n)}
            </button>
          ))}
        </div>
      </Panel>
      <Panel title={i18n.t("dataConnection.webhooks")} icon="exchange">
        <div className="connection-list">
          {webhooks.map((webhook) => (
            <button className={`connection-row${active?.type === "webhook" && active.id === webhook.id ? " active" : ""}`} key={webhook.id} onClick={() => onSelect({ type: "dataConnectionWebhook", id: webhook.id, payload: webhook })} type="button">
              <Icon icon={webhook.direction === "outbound" ? "export" : "import"} />
              <span>
                <strong>{webhook.name}</strong>
                <small>{webhook.endpointPolicy}</small>
              </span>
              {statusLabel(webhook.status, i18n)}
            </button>
          ))}
        </div>
      </Panel>
    </div>
  );
}

export function Sources({
  data,
  dataConnection,
  query,
  runtime,
  onSelect
}: {
  data: OntologyRegistryResponse | null;
  dataConnection: DataConnectionRegistryResponse | null;
  query: string;
  runtime: PlatformRuntimeResponse | null;
  onSelect: (selection: Selection) => void;
}) {
  const i18n = useI18n();
  const [activeConnection, setActiveConnection] = useState<ConnectionDetailRef | null>(null);
  const ontologySources = (data?.dataSources ?? []).filter((source) => matchesQuery(query, source));
  const connectionSources = (dataConnection?.sources ?? []).filter((source) => matchesQuery(query, source));
  const syncs = (dataConnection?.syncs ?? []).filter((sync) => matchesQuery(query, sync));
  const agents = (dataConnection?.agents ?? []).filter((agent) => matchesQuery(query, agent));
  const webhooks = (dataConnection?.webhooks ?? []).filter((webhook) => matchesQuery(query, webhook));
  const sourceSystem = runtimeSourceSystemName(runtime, i18n);
  const sourceSystemDescription = runtimeSourceSystemDescription(runtime, i18n);
  const dataConnectionTitle = sourceSystem ? i18n.t("dataConnection.titleWithSource", { source: sourceSystem }) : i18n.t("dataConnection.title");
  const sourcesTitle = sourceSystem ? i18n.t("sources.titleWithSource", { source: sourceSystem }) : i18n.t("sources.title");
  const detailSelection = useMemo<ConnectionDetailRef | null>(() => {
    if (!dataConnection) return null;
    if (activeConnection) return activeConnection;
    const firstVisibleSource = connectionSources[0];
    return firstVisibleSource ? { type: "source", id: firstVisibleSource.id } : null;
  }, [activeConnection, connectionSources, dataConnection]);

  function handleConnectionSelect(selection: Selection) {
    if (selection) {
      const ref = connectionRefFromSelection(selection);
      if (ref) setActiveConnection(ref);
    }
    onSelect(selection);
  }

  function handleConnectionActivate(ref: ConnectionDetailRef, selection: ConnectionSelection) {
    setActiveConnection(ref);
    onSelect(selection);
  }

  if (!data && !dataConnection) {
    return <EmptyState title={i18n.t("sources.unavailable")} description={i18n.t("sources.unavailableDescription")} />;
  }

  return (
    <div className="section-stack">
      <StudioHeader
        title={dataConnection ? dataConnectionTitle : sourcesTitle}
        subtitle={sourceSystemDescription ?? (dataConnection ? i18n.t("dataConnection.subtitle") : i18n.t("sources.subtitle"))}
        meta={[
          dataConnection ? i18n.t("common.version", { value: dataConnection.version }) : i18n.t("common.visibleSources", { count: ontologySources.length }),
          dataConnection ? i18n.t(dataConnection.configuration.configured ? "dataConnection.configConfigured" : "dataConnection.configFallback") : i18n.t("common.notLoaded"),
          i18n.t("dataConnection.visibleConnections", { count: connectionSources.length }),
          i18n.t("dataConnection.visibleSyncs", { count: syncs.length }),
          i18n.t("common.queryPatterns", { count: count(data?.queryPatterns) })
        ]}
      />

      {dataConnection ? (
        <>
          <div className="metric-grid">
            <Metric icon="database" label={i18n.t("dataConnection.metricSources")} value={dataConnection.summary.sources} intent="primary" />
            <Metric icon="flow-linear" label={i18n.t("dataConnection.metricSyncs")} value={dataConnection.summary.syncs} intent="success" />
            <Metric icon="console" label={i18n.t("dataConnection.metricAgents")} value={dataConnection.summary.agents} intent="warning" />
            <Metric icon="exchange" label={i18n.t("dataConnection.metricWebhooks")} value={dataConnection.summary.webhooks} intent="primary" />
          </div>

          <div className="source-grid">
            {connectionSources.map((source) => (
              <ConnectionSourceCard active={detailSelection?.type === "source" && detailSelection.id === source.id} key={source.id} source={source} onSelect={handleConnectionSelect} />
            ))}
          </div>

          {!connectionSources.length ? <EmptyState title={i18n.t("sources.noSources")} description={i18n.t("sources.noSourcesDescription")} /> : null}

          <ConnectionDetailPanel
            active={detailSelection}
            registry={dataConnection}
            runtime={runtime}
            onActivate={handleConnectionActivate}
            onSelect={onSelect}
            onClose={() => setActiveConnection(null)}
          />

          <div className="two-column wide-left">
            <Panel title={i18n.t("dataConnection.syncs")} icon="flow-linear">
              <SyncTable activeId={detailSelection?.type === "sync" ? detailSelection.id : undefined} syncs={syncs} onSelect={handleConnectionSelect} />
            </Panel>
            <Panel title={i18n.t("dataConnection.governance")} icon="shield">
              <div className="connection-governance">
                <p>{i18n.t("dataConnection.configMode", { mode: dataConnection.configuration.mode })}</p>
                <p>{dataConnection.configuration.files[0]?.path ?? dataConnection.configuration.root}</p>
                {tags(i18n, dataConnection.configuration.validation.warnings.filter((warning) => matchesQuery(query, warning)), "warning", 4)}
                <p>{dataConnection.governance.credentialStorage}</p>
                <p>{dataConnection.governance.writebackPolicy}</p>
                {tags(i18n, dataConnection.governance.audit, "primary", 6)}
                <Divider />
                {tags(i18n, dataConnection.gaps.filter((gap) => matchesQuery(query, gap)), "warning", 6)}
              </div>
            </Panel>
          </div>

          <RuntimeList active={detailSelection} agents={agents} webhooks={webhooks} onSelect={handleConnectionSelect} />
        </>
      ) : null}

      <Panel title={i18n.t("dataConnection.ontologySources")} icon="graph">
        <div className="source-grid source-grid-compact">
          {ontologySources.map((source) => (
            <Card key={source.id} className="source-card" interactive onClick={() => onSelect({ type: "dataSource", id: source.id, payload: source })}>
              <div className="card-heading">
                <Icon icon="database" />
                <div>
                  <h3>{sourceName(source)}</h3>
                  <p>{source.id}</p>
                </div>
                <Tag minimal intent={statusIntent(source.status)}>
                  {i18n.status(source.status ?? "unknown")}
                </Tag>
              </div>
              <div className="coverage-block">
                <h4>{i18n.t("sources.coverage")}</h4>
                {tags(i18n, sourceCoverage(source), "success")}
              </div>
              <div className="coverage-block">
                <h4>{i18n.t("sources.gaps")}</h4>
                {tags(i18n, source.gaps ?? [], "warning")}
              </div>
            </Card>
          ))}
        </div>
        {!ontologySources.length ? <EmptyState title={i18n.t("sources.noSources")} description={i18n.t("sources.noSourcesDescription")} /> : null}
      </Panel>
    </div>
  );
}
