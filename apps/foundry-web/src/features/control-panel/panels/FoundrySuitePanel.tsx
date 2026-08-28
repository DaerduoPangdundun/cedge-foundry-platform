import { Button, Callout, Card, FormGroup, HTMLSelect, Icon, InputGroup, Intent, NonIdealState, Spinner, Tag } from "@blueprintjs/core";
import type { IconName } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import { apiGet } from "../../../shared/api";
import { useI18n } from "../../../i18n/context";
import { localizedText } from "../../../shared/localized-text";
import { withProjectIdQuery } from "../../../shared/project-query";
import type {
  ControlPanelApprovalRecord,
  ControlPanelModuleDescriptor,
  ControlPanelModulesResponse,
  DataConnectionRegistryResponse,
  PlatformAuthSessionResponse,
  RuntimeBusinessCapability,
  RuntimeCapabilitiesResponse
} from "../../../shared/types";
import { PLATFORM_ADMIN_PERMISSION, sessionHasPlatformPermission } from "../shared/access";
import { loadCompleteControlPanelApprovalDirectory } from "../shared/approvals";
import { loadProjectDataConnectionRegistry } from "../shared/projectDataConnection";
import { compactDateTimeLabel, serviceAccountErrorMessage } from "../shared/utils";

type SuiteFilter = "all" | "needsAttention" | "modules" | "capabilities" | "data";
type SuiteRowKind = "module" | "capability" | "data";
type SuiteRowState = "ready" | "attention" | "blocked";

type SuiteRow = {
  id: string;
  description: string;
  details: string[];
  icon: IconName;
  kind: SuiteRowKind;
  searchText: string;
  state: SuiteRowState;
  status: string;
  tags: string[];
  title: string;
};

export function ControlPanelFoundrySuite({
  authSession,
  projectId
}: {
  authSession: PlatformAuthSessionResponse | null;
  projectId?: string | null;
}) {
  const i18n = useI18n();
  const canRead = sessionHasPlatformPermission(authSession, PLATFORM_ADMIN_PERMISSION);
  const [modules, setModules] = useState<ControlPanelModuleDescriptor[]>([]);
  const [registry, setRegistry] = useState<DataConnectionRegistryResponse | null>(null);
  const [capabilities, setCapabilities] = useState<RuntimeBusinessCapability[]>([]);
  const [approvals, setApprovals] = useState<ControlPanelApprovalRecord[]>([]);
  const [pendingApprovalCount, setPendingApprovalCount] = useState(0);
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<SuiteFilter>("all");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadSuitePosture() {
    if (!canRead) return;
    setLoading(true);
    setError(null);
    try {
      const [modulesResponse, registryResponse, capabilitiesResponse, approvalsResponse] = await Promise.all([
        apiGet<ControlPanelModulesResponse>("/api/control-panel/modules"),
        loadProjectDataConnectionRegistry(projectId),
        apiGet<RuntimeCapabilitiesResponse>(withProjectIdQuery("/api/runtime/capabilities", projectId)),
        loadCompleteControlPanelApprovalDirectory({ status: "pending" })
      ]);
      setModules(modulesResponse.modules);
      setRegistry(registryResponse);
      setCapabilities(capabilitiesResponse.businessCapabilities ?? []);
      setApprovals(approvalsResponse.items);
      setPendingApprovalCount(approvalsResponse.summary.byStatus.pending);
      setGeneratedAt(newestTimestamp([
        modulesResponse.generatedAt,
        registryResponse?.generatedAt,
        approvalsResponse.generatedAt,
        capabilitiesResponse.businessCapabilityValidation?.generatedAt
      ]));
    } catch (loadError) {
      setError(serviceAccountErrorMessage(loadError, i18n.t("aipControl.suite.loadFailed")));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadSuitePosture();
  }, [canRead, projectId]);

  const moduleRows = useMemo(() => modules.map((module) => moduleSuiteRow(module, i18n)), [i18n, modules]);
  const capabilityRows = useMemo(() => capabilities.map((capability) => capabilitySuiteRow(capability, i18n.locale, i18n)), [capabilities, i18n]);
  const dataRows = useMemo(() => registry ? [
    ...registry.sources.map((source) => dataSuiteRow({
      id: `source-${source.id}`,
      title: source.name,
      description: source.description,
      status: source.status,
      icon: source.agentIds.length ? "console" : "database",
      tags: [source.system, source.runtime, source.authMode],
      details: [source.owner, source.endpoint ?? source.kind, ...source.agentIds, ...source.webhookIds]
    }, i18n)),
    ...registry.syncs.map((sync) => dataSuiteRow({
      id: `sync-${sync.id}`,
      title: sync.name,
      description: sync.description,
      status: sync.status,
      icon: "git-branch",
      tags: [sync.mode, sync.schedule],
      details: [sync.sourceId, sync.target, ...sync.tools, ...sync.blockers]
    }, i18n)),
    ...registry.agents.map((agent) => dataSuiteRow({
      id: `agent-${agent.id}`,
      title: agent.name,
      description: agent.host,
      status: agent.status,
      icon: "console",
      tags: [agent.runtime, agent.sourceId],
      details: [...agent.capabilities, ...agent.diagnostics]
    }, i18n)),
    ...registry.webhooks.map((webhook) => dataSuiteRow({
      id: `webhook-${webhook.id}`,
      title: webhook.name,
      description: webhook.description,
      status: webhook.status,
      icon: "exchange",
      tags: [webhook.direction, webhook.endpointPolicy],
      details: [webhook.sourceId, ...webhook.actionTypes, ...webhook.guardrails]
    }, i18n))
  ] : [], [i18n, registry]);

  const suiteRows = useMemo(() => [...moduleRows, ...capabilityRows, ...dataRows]
    .sort((left, right) => stateRank(left.state) - stateRank(right.state) || left.title.localeCompare(right.title)), [
    capabilityRows,
    dataRows,
    moduleRows
  ]);

  const visibleRows = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return suiteRows.filter((row) => {
      if (filter === "needsAttention" && row.state === "ready") return false;
      if (filter === "modules" && row.kind !== "module") return false;
      if (filter === "capabilities" && row.kind !== "capability") return false;
      if (filter === "data" && row.kind !== "data") return false;
      return !normalizedQuery || row.searchText.toLowerCase().includes(normalizedQuery);
    });
  }, [filter, query, suiteRows]);

  const readyModules = modules.filter((module) => module.status === "ready").length;
  const readyCapabilities = capabilities.filter((capability) => capability.status === "ready").length;
  const attentionRows = suiteRows.filter((row) => row.state !== "ready").length;
  const blockedRows = suiteRows.filter((row) => row.state === "blocked").length;
  const pendingApprovals = pendingApprovalCount;
  const filterOptions: Array<{ id: SuiteFilter; label: string; count: number }> = [
    { id: "all", label: i18n.t("aipControl.suite.filter.all"), count: suiteRows.length },
    { id: "needsAttention", label: i18n.t("aipControl.suite.filter.needsAttention"), count: attentionRows },
    { id: "modules", label: i18n.t("aipControl.suite.filter.modules"), count: moduleRows.length },
    { id: "capabilities", label: i18n.t("aipControl.suite.filter.capabilities"), count: capabilityRows.length },
    { id: "data", label: i18n.t("aipControl.suite.filter.data"), count: dataRows.length }
  ];

  function exportSuiteCsv() {
    const blob = new Blob([buildSuiteRowsCsv(visibleRows)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `control-panel-foundry-suite-${dateSlug(new Date())}.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <header className="control-panel-home-header">
        <div className="control-panel-home-heading">
          <div>
            <h1>{i18n.t("aipControl.suite.title")}</h1>
            <p>{i18n.t("aipControl.suite.subtitle")}</p>
          </div>
          <Button icon="refresh" loading={loading} disabled={!canRead} onClick={() => void loadSuitePosture()}>
            {i18n.t("common.refresh")}
          </Button>
        </div>
      </header>
      <div className="control-panel-home-body">
        {!canRead ? (
          <Callout intent={Intent.WARNING} title={i18n.t("aipControl.suite.permissionTitle")}>
            {i18n.t("aipControl.suite.permissionDescription")}
          </Callout>
        ) : null}
        {error ? <Callout intent={Intent.DANGER} title={i18n.t("aipControl.suite.errorTitle")}>{error}</Callout> : null}

        <section className="control-panel-service-metrics" aria-label={i18n.t("aipControl.suite.metrics")}>
          <div><strong>{modules.length}</strong><span>{i18n.t("aipControl.suite.modules")}</span></div>
          <div><strong>{capabilities.length}</strong><span>{i18n.t("aipControl.suite.capabilities")}</span></div>
          <div><strong>{registry?.summary.sources ?? 0}</strong><span>{i18n.t("aipControl.suite.dataSources")}</span></div>
          <div><strong>{pendingApprovals}</strong><span>{i18n.t("aipControl.suite.pendingApprovals")}</span></div>
        </section>

        <section className="control-panel-home-panel">
          <header>
            <div>
              <h2>{i18n.t("aipControl.suite.posture")}</h2>
              <p>{i18n.t("aipControl.suite.postureDescription")}</p>
            </div>
            <span>{generatedAt ? compactDateTimeLabel(generatedAt) : i18n.t("common.notAvailable")}</span>
          </header>
          <div className="aip-control-suite-posture-grid">
            <SuitePostureCard icon="applications" label={i18n.t("aipControl.suite.readyModules")} value={`${readyModules}/${modules.length}`} intent={readyModules === modules.length ? Intent.SUCCESS : Intent.WARNING} />
            <SuitePostureCard icon="projects" label={i18n.t("aipControl.suite.readyCapabilities")} value={`${readyCapabilities}/${capabilities.length}`} intent={readyCapabilities === capabilities.length ? Intent.SUCCESS : Intent.WARNING} />
            <SuitePostureCard icon="database" label={i18n.t("aipControl.suite.readyData")} value={`${registry?.summary.ready ?? 0}/${registry?.summary.sources ?? 0}`} intent={(registry?.summary.blocked ?? 0) ? Intent.DANGER : Intent.SUCCESS} />
            <SuitePostureCard icon="shield" label={i18n.t("aipControl.suite.attention")} value={attentionRows} intent={attentionRows ? Intent.WARNING : Intent.SUCCESS} />
            <SuitePostureCard icon="disable" label={i18n.t("aipControl.suite.blocked")} value={blockedRows} intent={blockedRows ? Intent.DANGER : Intent.SUCCESS} />
            <SuitePostureCard icon="endorsed" label={i18n.t("aipControl.suite.pendingApprovals")} value={pendingApprovals} intent={pendingApprovals ? Intent.WARNING : Intent.SUCCESS} />
          </div>
        </section>

        {registry ? (
          <section className="aip-control-suite-data-grid" aria-label={i18n.t("aipControl.suite.dataPlane")}>
            <SuiteDataCard label={i18n.t("aipControl.suite.syncs")} value={registry.summary.syncs} intent={registry.summary.blocked ? Intent.WARNING : Intent.SUCCESS} />
            <SuiteDataCard label={i18n.t("aipControl.suite.agents")} value={registry.summary.agents} intent={registry.summary.agents ? Intent.SUCCESS : Intent.NONE} />
            <SuiteDataCard label={i18n.t("aipControl.suite.webhooks")} value={registry.summary.webhooks} intent={registry.summary.webhooks ? Intent.WARNING : Intent.NONE} />
            <SuiteDataCard label={i18n.t("aipControl.suite.configuration")} value={registry.configuration.mode} intent={registry.configuration.validation.ok ? Intent.SUCCESS : Intent.WARNING} />
          </section>
        ) : null}

        <Card className="aip-control-suite-toolbar">
          <FormGroup label={i18n.t("common.search")} labelFor="control-panel-suite-search">
            <InputGroup
              id="control-panel-suite-search"
              leftIcon="search"
              placeholder={i18n.t("aipControl.suite.searchPlaceholder")}
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
            />
          </FormGroup>
          <FormGroup label={i18n.t("aipControl.suite.filterLabel")} labelFor="control-panel-suite-filter">
            <HTMLSelect id="control-panel-suite-filter" fill value={filter} onChange={(event) => setFilter(event.currentTarget.value as SuiteFilter)}>
              {filterOptions.map((option) => (
                <option key={option.id} value={option.id}>{option.label} ({option.count})</option>
              ))}
            </HTMLSelect>
          </FormGroup>
          <Button icon="download" disabled={!visibleRows.length} onClick={exportSuiteCsv}>
            {i18n.t("aipControl.suite.download")}
          </Button>
        </Card>

        <section className="control-panel-home-panel">
          <header>
            <h2>{i18n.t("aipControl.suite.map")}</h2>
            <span>{i18n.t("aipControl.suite.visibleCount", { count: visibleRows.length })}</span>
          </header>
          {loading ? (
            <div className="aip-control-suite-loading"><Spinner size={24} />{i18n.t("common.loading")}</div>
          ) : visibleRows.length ? (
            <div className="aip-control-suite-list">
              {visibleRows.map((row) => (
                <Card className="aip-control-suite-row" key={row.id}>
                  <span className="control-panel-task-card-icon"><Icon icon={row.icon} /></span>
                  <span>
                    <strong>{row.title}</strong>
                    <em>{row.description}</em>
                    <small>{row.kind} / {row.status}</small>
                  </span>
                  <Tag minimal intent={suiteStateIntent(row.state)}>{suiteStateLabel(row.state, i18n)}</Tag>
                  <div className="aip-control-suite-tags">
                    {row.details.slice(0, 3).map((detail) => <Tag key={detail} minimal>{detail}</Tag>)}
                    {row.tags.slice(0, 4).map((tag) => <Tag key={tag} minimal intent={Intent.PRIMARY}>{tag}</Tag>)}
                  </div>
                </Card>
              ))}
            </div>
          ) : (
            <NonIdealState icon="applications" title={i18n.t("aipControl.suite.empty")} description={i18n.t("aipControl.suite.emptyDescription")} />
          )}
        </section>
      </div>
    </>
  );
}

function dateSlug(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return `"${text.replace(/"/g, '""')}"`;
}

function buildSuiteRowsCsv(rows: SuiteRow[]): string {
  const csvRows = [
    ["id", "kind", "title", "description", "status", "state", "details", "tags"],
    ...rows.map((row) => [
      row.id,
      row.kind,
      row.title,
      row.description,
      row.status,
      row.state,
      row.details.join("; "),
      row.tags.join("; ")
    ])
  ];
  return `${csvRows.map((row) => row.map(csvCell).join(",")).join("\n")}\n`;
}

function moduleSuiteRow(module: ControlPanelModuleDescriptor, i18n: ReturnType<typeof useI18n>): SuiteRow {
  const state: SuiteRowState = module.status === "disabled" ? "blocked" : module.status === "ready" ? "ready" : "attention";
  return {
    id: `module-${module.moduleId}`,
    description: module.description,
    details: [module.route, ...module.capabilityIds],
    icon: categoryIcon(module.category),
    kind: "module",
    searchText: `${module.moduleId} ${module.title} ${module.description} ${module.category} ${module.status} ${module.route} ${module.tags.join(" ")}`,
    state,
    status: module.status,
    tags: [module.category, ...module.tags],
    title: module.title || i18n.t("aipControl.suite.module")
  };
}

function capabilitySuiteRow(capability: RuntimeBusinessCapability, locale: string, i18n: ReturnType<typeof useI18n>): SuiteRow {
  const title = localizedText(capability.title, locale) ?? capability.id;
  const description = localizedText(capability.summary, locale) ?? capability.id;
  const state: SuiteRowState = capability.status === "blocked"
    ? "blocked"
    : capability.status === "ready" && !capability.gaps.length ? "ready" : "attention";
  return {
    id: `capability-${capability.id}`,
    description,
    details: [...capability.gaps, ...capability.nextActions, ...capability.objectTypes],
    icon: "projects",
    kind: "capability",
    searchText: `${capability.id} ${title} ${description} ${capability.domain} ${capability.status} ${capability.demoFit} ${capability.tools.join(" ")} ${capability.dataSources.join(" ")} ${capability.gaps.join(" ")}`,
    state,
    status: capability.status,
    tags: [capability.domain, capability.demoFit, ...capability.frontendSections.slice(0, 2)],
    title: title || i18n.t("aipControl.suite.capability")
  };
}

function dataSuiteRow(input: {
  id: string;
  description: string;
  details: string[];
  icon: IconName;
  status: string;
  tags: string[];
  title: string;
}, i18n: ReturnType<typeof useI18n>): SuiteRow {
  const state: SuiteRowState = input.status === "blocked"
    ? "blocked"
    : input.status === "ready" ? "ready" : "attention";
  return {
    id: input.id,
    description: input.description,
    details: input.details.filter(Boolean),
    icon: input.icon,
    kind: "data",
    searchText: `${input.id} ${input.title} ${input.description} ${input.status} ${input.tags.join(" ")} ${input.details.join(" ")}`,
    state,
    status: input.status,
    tags: input.tags.filter(Boolean),
    title: input.title || i18n.t("aipControl.suite.dataSurface")
  };
}

function SuitePostureCard({
  icon,
  intent,
  label,
  value
}: {
  icon: IconName;
  intent: Intent;
  label: string;
  value: number | string;
}) {
  return (
    <Card className={`aip-control-suite-posture-card is-${intent}`}>
      <Icon icon={icon} />
      <span>{label}</span>
      <strong>{value}</strong>
    </Card>
  );
}

function SuiteDataCard({
  intent,
  label,
  value
}: {
  intent: Intent;
  label: string;
  value: number | string;
}) {
  return (
    <Card className={`aip-control-suite-data-card is-${intent}`}>
      <span>{label}</span>
      <strong>{value}</strong>
    </Card>
  );
}

function categoryIcon(category: ControlPanelModuleDescriptor["category"]): IconName {
  if (category === "ai") return "predictive-analysis";
  if (category === "identity") return "key";
  if (category === "runtime") return "pulse";
  if (category === "data") return "database";
  if (category === "governance") return "shield";
  if (category === "plugins") return "layers";
  if (category === "system") return "cog";
  return "applications";
}

function suiteStateIntent(state: SuiteRowState): Intent {
  if (state === "blocked") return Intent.DANGER;
  if (state === "attention") return Intent.WARNING;
  return Intent.SUCCESS;
}

function suiteStateLabel(state: SuiteRowState, i18n: ReturnType<typeof useI18n>): string {
  if (state === "blocked") return i18n.t("aipControl.suite.state.blocked");
  if (state === "attention") return i18n.t("aipControl.suite.state.attention");
  return i18n.t("aipControl.suite.state.ready");
}

function stateRank(state: SuiteRowState): number {
  if (state === "blocked") return 0;
  if (state === "attention") return 1;
  return 2;
}

function newestTimestamp(values: Array<string | undefined>): string | null {
  const timestamps = values
    .filter((value): value is string => Boolean(value))
    .map((value) => ({ value, time: new Date(value).getTime() }))
    .filter((item) => Number.isFinite(item.time))
    .sort((left, right) => right.time - left.time);
  return timestamps[0]?.value ?? null;
}
