import { Button, Callout, Card, FormGroup, HTMLSelect, Icon, InputGroup, Intent, NonIdealState, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import { apiGet, apiPost } from "../../../shared/api";
import { useI18n } from "../../../i18n/context";
import { localizedText } from "../../../shared/localized-text";
import type {
  ControlPanelApprovalCreateRequest,
  ControlPanelApprovalRecord,
  ControlPanelApprovalResponse,
  ControlPanelSettingsResponse,
  PlatformAuthSessionResponse,
  RuntimePluginRegistryDiagnostic,
  RuntimePluginsResponse,
  RuntimePluginState,
  RuntimePluginSummary
} from "../../../shared/types";
import { PLATFORM_ADMIN_PERMISSION, sessionHasPlatformPermission } from "../shared/access";
import { loadCompleteControlPanelApprovalDirectory } from "../shared/approvals";
import { compactDateTimeLabel, serviceAccountErrorMessage, upsertApproval } from "../shared/utils";

type PluginRegistryFilter = "all" | "active" | "inactive" | "diagnostics";

type PluginRegistrySettings = {
  status?: string;
  surface?: string;
  summary?: RuntimePluginsResponse;
};

function pluginTitle(plugin: RuntimePluginSummary, locale: string): string {
  return localizedText(plugin.title, locale) ?? plugin.id;
}

function pluginDescription(plugin: RuntimePluginSummary, locale: string): string {
  return localizedText(plugin.description, locale) ?? plugin.id;
}

function pluginSource(plugin: RuntimePluginSummary, locale: string): string | null {
  return localizedText(plugin.sourceSystem?.name, locale);
}

function diagnosticIntent(level: RuntimePluginRegistryDiagnostic["level"]): Intent {
  if (level === "error") return Intent.DANGER;
  if (level === "warning") return Intent.WARNING;
  return Intent.PRIMARY;
}

function stateForPlugin(pluginId: string, states: RuntimePluginState[]): RuntimePluginState | null {
  return states.find((state) => state.id === pluginId) ?? null;
}

export function ControlPanelPluginRegistry({ authSession }: { authSession: PlatformAuthSessionResponse | null }) {
  const i18n = useI18n();
  const canRead = sessionHasPlatformPermission(authSession, PLATFORM_ADMIN_PERMISSION);
  const [settings, setSettings] = useState<PluginRegistrySettings | null>(null);
  const [approvals, setApprovals] = useState<ControlPanelApprovalRecord[]>([]);
  const [selectedPluginId, setSelectedPluginId] = useState<string | null>(null);
  const [filter, setFilter] = useState<PluginRegistryFilter>("all");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [creatingApprovalPluginId, setCreatingApprovalPluginId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const summary = settings?.summary ?? null;
  const diagnostics = summary?.registry.diagnostics ?? [];
  const pluginDiagnostics = useMemo(() => {
    const byPlugin = new Map<string, RuntimePluginRegistryDiagnostic[]>();
    for (const diagnostic of diagnostics) {
      if (!diagnostic.pluginId) continue;
      const existing = byPlugin.get(diagnostic.pluginId) ?? [];
      existing.push(diagnostic);
      byPlugin.set(diagnostic.pluginId, existing);
    }
    return byPlugin;
  }, [diagnostics]);

  const filteredPlugins = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    const plugins = summary?.plugins ?? [];
    return plugins.filter((plugin) => {
      const state = stateForPlugin(plugin.id, summary?.pluginStates ?? []);
      if (filter === "active" && !plugin.active) return false;
      if (filter === "inactive" && plugin.active) return false;
      if (filter === "diagnostics" && !pluginDiagnostics.has(plugin.id)) return false;
      if (!normalizedQuery) return true;
      return [
        plugin.id,
        pluginTitle(plugin, i18n.locale),
        pluginDescription(plugin, i18n.locale),
        pluginSource(plugin, i18n.locale),
        state?.reason,
        ...plugin.capabilityIds,
        ...plugin.routeIds,
        ...plugin.businessCapabilityIds
      ].filter(Boolean).join(" ").toLowerCase().includes(normalizedQuery);
    });
  }, [filter, i18n.locale, pluginDiagnostics, query, summary]);

  const selectedPlugin = filteredPlugins.find((plugin) => plugin.id === selectedPluginId)
    ?? filteredPlugins[0]
    ?? null;
  const selectedState = selectedPlugin ? stateForPlugin(selectedPlugin.id, summary?.pluginStates ?? []) : null;
  const selectedDiagnostics = selectedPlugin ? pluginDiagnostics.get(selectedPlugin.id) ?? [] : [];
  const activePluginCount = summary?.plugins.filter((plugin) => plugin.active).length ?? 0;
  const inactivePluginCount = Math.max((summary?.plugins.length ?? 0) - activePluginCount, 0);
  const pluginsWithDiagnostics = pluginDiagnostics.size;
  const pendingApprovalsByPluginId = useMemo(() => new Set(approvals
    .filter((approval) => approval.status === "pending")
    .map((approval) => approval.payload?.pluginRegistryPluginId)
    .filter((pluginRegistryPluginId): pluginRegistryPluginId is string => typeof pluginRegistryPluginId === "string")), [approvals]);

  async function loadPluginRegistry() {
    if (!canRead) return;
    setLoading(true);
    setError(null);
    try {
      const [response, approvalsResponse] = await Promise.all([
        apiGet<ControlPanelSettingsResponse<PluginRegistrySettings>>(
          "/api/control-panel/modules/plugin-registry/settings"
        ),
        loadCompleteControlPanelApprovalDirectory({ status: "pending", moduleId: "plugin-registry" })
      ]);
      setSettings(response.settings);
      setApprovals(approvalsResponse.items);
      const plugins = response.settings.summary?.plugins ?? [];
      setSelectedPluginId((current) =>
        current && plugins.some((plugin) => plugin.id === current)
          ? current
          : plugins[0]?.id ?? null
      );
    } catch (loadError) {
      setError(serviceAccountErrorMessage(loadError, i18n.t("aipControl.plugins.loadFailed")));
    } finally {
      setLoading(false);
    }
  }

  async function requestPluginApproval(plugin: RuntimePluginSummary, state: RuntimePluginState | null, diagnosticsForPlugin: RuntimePluginRegistryDiagnostic[]) {
    if (!canRead || pendingApprovalsByPluginId.has(plugin.id)) return;
    setCreatingApprovalPluginId(plugin.id);
    setError(null);
    setMessage(null);
    try {
      const body: ControlPanelApprovalCreateRequest = {
        moduleId: "plugin-registry",
        title: i18n.t("aipControl.plugins.approvalTitle", { title: pluginTitle(plugin, i18n.locale) }),
        requestedBy: authSession?.user?.username ?? authSession?.principal?.id,
        summary: pluginDescription(plugin, i18n.locale),
        notes: [i18n.t("aipControl.plugins.approvalNotes")],
        payload: {
          pluginRegistryPluginId: plugin.id,
          active: plugin.active,
          sourceSystem: pluginSource(plugin, i18n.locale),
          capabilityIds: plugin.capabilityIds,
          routeIds: plugin.routeIds,
          businessCapabilityIds: plugin.businessCapabilityIds,
          stateReason: state?.reason,
          diagnostics: diagnosticsForPlugin.map((diagnostic) => ({
            code: diagnostic.code,
            level: diagnostic.level,
            message: diagnostic.message,
            module: diagnostic.module
          }))
        }
      };
      const response = await apiPost<ControlPanelApprovalResponse>("/api/control-panel/approvals", body);
      setApprovals((current) => upsertApproval(current, response.approval));
      setMessage(i18n.t("aipControl.plugins.approvalRequested"));
    } catch (approvalError) {
      setError(serviceAccountErrorMessage(approvalError, i18n.t("aipControl.plugins.approvalRequestFailed")));
    } finally {
      setCreatingApprovalPluginId(null);
    }
  }

  function downloadPluginRegistryCsv() {
    const csv = buildPluginRegistryCsv(filteredPlugins, summary?.pluginStates ?? [], pluginDiagnostics, i18n.locale);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `plugin-registry-${dateSlug(new Date())}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  useEffect(() => {
    void loadPluginRegistry();
  }, [canRead]);

  return (
    <>
      <header className="control-panel-home-header">
        <div className="control-panel-home-heading">
          <div>
            <h1>{i18n.t("aipControl.plugins.title")}</h1>
            <p>{i18n.t("aipControl.plugins.subtitle")}</p>
          </div>
          <Button icon="refresh" loading={loading} disabled={!canRead} onClick={() => void loadPluginRegistry()}>
            {i18n.t("common.refresh")}
          </Button>
        </div>
      </header>
      <div className="control-panel-home-body">
        {!canRead ? (
          <Callout intent={Intent.WARNING} title={i18n.t("aipControl.plugins.permissionTitle")}>
            {i18n.t("aipControl.plugins.permissionDescription")}
          </Callout>
        ) : null}
        {error ? <Callout intent={Intent.DANGER} title={i18n.t("aipControl.plugins.errorTitle")}>{error}</Callout> : null}
        {message ? <Callout intent={Intent.SUCCESS}>{message}</Callout> : null}

        <section className="control-panel-service-metrics" aria-label={i18n.t("aipControl.plugins.metrics")}>
          <div><strong>{summary?.plugins.length ?? 0}</strong><span>{i18n.t("aipControl.plugins.installed")}</span></div>
          <div><strong>{activePluginCount}</strong><span>{i18n.t("aipControl.plugins.active")}</span></div>
          <div><strong>{summary?.registry.loadedPluginIds.length ?? 0}</strong><span>{i18n.t("aipControl.plugins.loaded")}</span></div>
          <div><strong>{diagnostics.length}</strong><span>{i18n.t("aipControl.plugins.diagnostics")}</span></div>
        </section>

        <Card className="aip-control-plugin-toolbar">
          <FormGroup label={i18n.t("common.search")} labelFor="control-panel-plugin-search">
            <InputGroup
              id="control-panel-plugin-search"
              leftIcon="search"
              placeholder={i18n.t("aipControl.plugins.searchPlaceholder")}
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
            />
          </FormGroup>
          <FormGroup label={i18n.t("aipControl.plugins.filter")} labelFor="control-panel-plugin-filter">
            <HTMLSelect
              id="control-panel-plugin-filter"
              fill
              value={filter}
              onChange={(event) => setFilter(event.currentTarget.value as PluginRegistryFilter)}
            >
              <option value="all">{i18n.t("common.all")} ({summary?.plugins.length ?? 0})</option>
              <option value="active">{i18n.t("aipControl.plugins.active")} ({activePluginCount})</option>
              <option value="inactive">{i18n.t("aipControl.plugins.inactive")} ({inactivePluginCount})</option>
              <option value="diagnostics">{i18n.t("aipControl.plugins.withDiagnostics")} ({pluginsWithDiagnostics})</option>
            </HTMLSelect>
          </FormGroup>
          <Button icon="download" disabled={!filteredPlugins.length} onClick={downloadPluginRegistryCsv}>
            {i18n.t("aipControl.plugins.download")}
          </Button>
        </Card>

        <section className="control-panel-home-panel">
          <header>
            <h2>{i18n.t("aipControl.plugins.registry")}</h2>
            <span>{summary?.registry.loadedAt ? compactDateTimeLabel(summary.registry.loadedAt) : i18n.t("common.notAvailable")}</span>
          </header>
          {loading ? (
            <div className="aip-control-plugin-loading"><Spinner size={24} />{i18n.t("common.loading")}</div>
          ) : summary ? (
            <div className="aip-control-plugin-registry-grid">
              <Card className="aip-control-plugin-registry-card">
                <span>{i18n.t("aipControl.modules.registryHealth")}</span>
                <strong>{summary.registry.ok ? i18n.t("common.yes") : i18n.t("common.no")}</strong>
              </Card>
              <Card className="aip-control-plugin-registry-card">
                <span>{i18n.t("aipControl.modules.registrySource")}</span>
                <strong>{summary.registry.source}</strong>
              </Card>
              <Card className="aip-control-plugin-registry-card">
                <span>{i18n.t("aipControl.modules.registryVersion")}</span>
                <strong>{summary.registry.version}</strong>
              </Card>
              <Card className="aip-control-plugin-registry-card">
                <span>{i18n.t("aipControl.plugins.runtimeId")}</span>
                <strong>{summary.runtimeId}</strong>
              </Card>
            </div>
          ) : (
            <NonIdealState icon="layers" title={i18n.t("aipControl.plugins.empty")} description={i18n.t("aipControl.plugins.emptyDescription")} />
          )}
        </section>

        <section className="control-panel-home-panel">
          <header>
            <h2>{i18n.t("aipControl.plugins.plugins")}</h2>
            <span>{i18n.t("aipControl.plugins.visibleCount", { count: filteredPlugins.length })}</span>
          </header>
          <div className="aip-control-plugin-workspace">
            <div className="aip-control-plugin-list">
              {filteredPlugins.length ? filteredPlugins.map((plugin) => {
                const state = stateForPlugin(plugin.id, summary?.pluginStates ?? []);
                const rowDiagnostics = pluginDiagnostics.get(plugin.id) ?? [];
                return (
                  <Card
                    className={`aip-control-plugin-row${selectedPlugin?.id === plugin.id ? " is-selected" : ""}`}
                    interactive
                    key={plugin.id}
                    onClick={() => setSelectedPluginId(plugin.id)}
                  >
                    <span className="control-panel-task-card-icon"><Icon icon="layers" /></span>
                    <span>
                      <strong>{pluginTitle(plugin, i18n.locale)}</strong>
                      <em>{plugin.id}</em>
                      <small>{pluginSource(plugin, i18n.locale) ?? i18n.t("common.notAvailable")}</small>
                    </span>
                    <span className="aip-control-plugin-row-tags">
                      <Tag minimal intent={plugin.active ? Intent.SUCCESS : Intent.WARNING}>
                        {plugin.active ? i18n.t("aipControl.plugins.active") : i18n.t("aipControl.plugins.inactive")}
                      </Tag>
                      {state?.reason ? <Tag minimal>{state.reason}</Tag> : null}
                      {rowDiagnostics.length ? <Tag minimal intent={Intent.WARNING}>{rowDiagnostics.length}</Tag> : null}
                      {pendingApprovalsByPluginId.has(plugin.id) ? <Tag minimal icon="time">{i18n.t("aipControl.plugins.approvalPending")}</Tag> : null}
                    </span>
                  </Card>
                );
              }) : (
                <NonIdealState icon="search" title={i18n.t("aipControl.plugins.noPlugins")} description={i18n.t("aipControl.plugins.noPluginsDescription")} />
              )}
            </div>

            <div className="aip-control-plugin-detail">
              {selectedPlugin ? (
                <>
                  <header>
                    <div>
                      <h3>{pluginTitle(selectedPlugin, i18n.locale)}</h3>
                      <span>{pluginDescription(selectedPlugin, i18n.locale)}</span>
                    </div>
                    <div className="aip-control-plugin-detail-actions">
                      <Tag intent={selectedPlugin.active ? Intent.SUCCESS : Intent.WARNING}>
                        {selectedPlugin.active ? i18n.t("aipControl.plugins.active") : i18n.t("aipControl.plugins.inactive")}
                      </Tag>
                      {!selectedPlugin.active || selectedDiagnostics.length ? (
                        <Button
                          icon={pendingApprovalsByPluginId.has(selectedPlugin.id) ? "time" : "endorsed"}
                          minimal={pendingApprovalsByPluginId.has(selectedPlugin.id)}
                          disabled={pendingApprovalsByPluginId.has(selectedPlugin.id) || !canRead}
                          loading={creatingApprovalPluginId === selectedPlugin.id}
                          onClick={() => void requestPluginApproval(selectedPlugin, selectedState, selectedDiagnostics)}
                        >
                          {pendingApprovalsByPluginId.has(selectedPlugin.id)
                            ? i18n.t("aipControl.plugins.approvalPending")
                            : i18n.t("aipControl.plugins.requestApproval")}
                        </Button>
                      ) : null}
                    </div>
                  </header>
                  <dl className="aip-control-plugin-detail-grid">
                    <div><dt>{i18n.t("aipControl.plugins.pluginId")}</dt><dd>{selectedPlugin.id}</dd></div>
                    <div><dt>{i18n.t("aipControl.plugins.sourceSystem")}</dt><dd>{pluginSource(selectedPlugin, i18n.locale) ?? i18n.t("common.notAvailable")}</dd></div>
                    <div><dt>{i18n.t("aipControl.plugins.capabilities")}</dt><dd>{selectedPlugin.capabilityIds.length}</dd></div>
                    <div><dt>{i18n.t("aipControl.plugins.routes")}</dt><dd>{selectedPlugin.routeIds.length}</dd></div>
                    <div><dt>{i18n.t("aipControl.plugins.businessCapabilities")}</dt><dd>{selectedPlugin.businessCapabilityIds.length}</dd></div>
                    <div><dt>{i18n.t("aipControl.plugins.stateReason")}</dt><dd>{selectedState?.reason ?? i18n.t("common.notAvailable")}</dd></div>
                  </dl>

                  <div className="aip-control-plugin-detail-columns">
                    <PluginValueList title={i18n.t("aipControl.plugins.capabilities")} values={selectedPlugin.capabilityIds} />
                    <PluginValueList title={i18n.t("aipControl.plugins.routes")} values={selectedPlugin.routeIds} />
                    <PluginValueList title={i18n.t("aipControl.plugins.businessCapabilities")} values={selectedPlugin.businessCapabilityIds} />
                  </div>

                  <section className="aip-control-plugin-diagnostics">
                    <h3>{i18n.t("aipControl.plugins.diagnostics")}</h3>
                    {selectedDiagnostics.length ? selectedDiagnostics.map((diagnostic) => (
                      <Callout intent={diagnosticIntent(diagnostic.level)} key={`${diagnostic.code}-${diagnostic.message}`} title={diagnostic.code}>
                        <span>{diagnostic.message}</span>
                        {diagnostic.module ? <small>{diagnostic.module}</small> : null}
                      </Callout>
                    )) : (
                      <p className="control-panel-home-empty">{i18n.t("aipControl.plugins.noDiagnostics")}</p>
                    )}
                  </section>
                </>
              ) : (
                <NonIdealState icon="selection" title={i18n.t("aipControl.plugins.noSelection")} />
              )}
            </div>
          </div>
        </section>
      </div>
    </>
  );
}

function PluginValueList({ title, values }: { title: string; values: string[] }) {
  const i18n = useI18n();
  return (
    <section>
      <h3>{title}</h3>
      {values.length ? (
        <div>
          {values.map((value) => <Tag key={value} minimal>{value}</Tag>)}
        </div>
      ) : (
        <p className="control-panel-home-empty">{i18n.t("aipControl.plugins.noneReported")}</p>
      )}
    </section>
  );
}

function buildPluginRegistryCsv(
  plugins: RuntimePluginSummary[],
  states: RuntimePluginState[],
  diagnosticsByPlugin: Map<string, RuntimePluginRegistryDiagnostic[]>,
  locale: string
): string {
  const header = ["id", "title", "active", "sourceSystem", "stateReason", "capabilities", "routes", "businessCapabilities", "diagnostics"];
  const lines = plugins.map((plugin) => {
    const state = stateForPlugin(plugin.id, states);
    const diagnostics = diagnosticsByPlugin.get(plugin.id) ?? [];
    return [
      plugin.id,
      pluginTitle(plugin, locale),
      plugin.active ? "yes" : "no",
      pluginSource(plugin, locale) ?? "",
      state?.reason ?? "",
      plugin.capabilityIds.join("; "),
      plugin.routeIds.join("; "),
      plugin.businessCapabilityIds.join("; "),
      diagnostics.map((diagnostic) => `${diagnostic.level}:${diagnostic.code}`).join("; ")
    ].map(csvCell).join(",");
  });
  return [header.join(","), ...lines].join("\n");
}

function dateSlug(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return `"${text.replace(/"/g, '""')}"`;
}
