import { Button, Callout, Icon, Intent, Tag } from "@blueprintjs/core";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { apiGet } from "../../../shared/api";
import type { MessageKey } from "../../../i18n";
import { useI18n } from "../../../i18n/context";
import type {
  ControlPanelModuleDescriptor,
  ControlPanelSettingsResponse,
  PlatformAuthSessionResponse
} from "../../../shared/types";
import { PLATFORM_ADMIN_PERMISSION, sessionHasPlatformPermission } from "../shared/access";
import { compactDateTimeLabel, serviceAccountErrorMessage } from "../shared/utils";
import type { ControlPanelTaskGroup, ControlPanelView } from "../shared/types";
import { ControlPanelMapSettings } from "./MapModuleSettings";

const controlPanelModuleCopyKeys: Partial<Record<string, { title: MessageKey; description: MessageKey }>> = {
  "aip-settings": {
    title: "aipControl.modules.registry.aipSettings.title",
    description: "aipControl.modules.registry.aipSettings.description"
  },
  authentication: {
    title: "controlPanel.modules.registry.authentication.title",
    description: "controlPanel.modules.registry.authentication.description"
  },
  "session-management": {
    title: "controlPanel.sessions.title",
    description: "controlPanel.navigation.sessionManagementDescription"
  },
  "organization-permissions": {
    title: "controlPanel.modules.registry.organizationPermissions.title",
    description: "controlPanel.modules.registry.organizationPermissions.description"
  },
  "service-accounts": {
    title: "controlPanel.modules.registry.serviceAccounts.title",
    description: "controlPanel.modules.registry.serviceAccounts.description"
  },
  "audit-log": {
    title: "controlPanel.modules.registry.auditLog.title",
    description: "controlPanel.modules.registry.auditLog.description"
  },
  "runtime-capabilities": {
    title: "aipControl.modules.registry.runtimeCapabilities.title",
    description: "aipControl.modules.registry.runtimeCapabilities.description"
  },
  persistence: {
    title: "aipControl.modules.registry.persistence.title",
    description: "aipControl.modules.registry.persistence.description"
  },
  "plugin-registry": {
    title: "aipControl.modules.registry.pluginRegistry.title",
    description: "aipControl.modules.registry.pluginRegistry.description"
  },
  approvals: {
    title: "aipControl.modules.registry.approvals.title",
    description: "aipControl.modules.registry.approvals.description"
  },
  "data-connection-retention": {
    title: "controlPanel.modules.registry.dataConnectionRetention.title",
    description: "controlPanel.modules.registry.dataConnectionRetention.description"
  },
  map: {
    title: "controlPanel.map.title",
    description: "controlPanel.map.subtitle"
  }
};

export const nativeControlPanelModuleViews: Partial<Record<string, ControlPanelView>> = {
  "actions": "actionRegistry",
  "aip-logic": "logicGovernance",
  "aip-settings": "aipSettings",
  "approvals": "approvals",
  "audit-log": "auditLog",
  "authentication": "authentication",
  "session-management": "sessionManagement",
  "code-workbook": "codeWorkbook",
  "contact-information": "contactInformation",
  "content-security-policy": "contentSecurityPolicy",
  "data-connection": "dataConnection",
  "email-settings": "emailSettings",
  "foundry-suite": "foundrySuite",
  "governance": "governance",
  "modeling-objective": "modelingObjective",
  "network-egress": "networkEgress",
  "object-databases": "objectDatabases",
  "organization-permissions": "organizationPermissions",
  "persistence": "persistence",
  "platform-experience": "platformExperience",
  "plugin-registry": "pluginRegistry",
  "resource-management": "resourceManagement",
  "runtime-capabilities": "runtimeCapabilities",
  "service-accounts": "serviceAccounts",
  "simulation": "simulationPlanning",
  "toolboxes": "toolboxRegistry",
  "user-activity-metrics": "userActivityMetrics"
};

export function decorateControlPanelTasksWithModules(
  groups: ControlPanelTaskGroup[],
  modules: ControlPanelModuleDescriptor[],
  i18n: ReturnType<typeof useI18n>
): ControlPanelTaskGroup[] {
  const moduleById = new Map(modules.map((module) => [module.moduleId, module]));
  return groups.map((group) => ({
    ...group,
    tasks: group.tasks.map((task) => {
      const module = moduleById.get(task.id);
      return module
        ? { ...task, moduleStatus: controlPanelModuleStatusLabel(module.status, i18n) }
        : task;
    })
  }));
}

function controlPanelModuleCategoryLabel(
  category: ControlPanelModuleDescriptor["category"],
  i18n: ReturnType<typeof useI18n>
): string {
  if (category === "ai") return i18n.t("aipControl.modules.category.ai");
  if (category === "identity") return i18n.t("aipControl.modules.category.identity");
  if (category === "runtime") return i18n.t("aipControl.modules.category.runtime");
  if (category === "data") return i18n.t("aipControl.modules.category.data");
  if (category === "governance") return i18n.t("aipControl.modules.category.governance");
  if (category === "plugins") return i18n.t("aipControl.modules.category.plugins");
  return i18n.t("aipControl.modules.category.system");
}

function controlPanelModuleStatusLabel(
  status: ControlPanelModuleDescriptor["status"],
  i18n: ReturnType<typeof useI18n>
): string {
  if (status === "ready") return i18n.t("aipControl.modules.status.ready");
  if (status === "preview") return i18n.t("aipControl.modules.status.preview");
  return i18n.t("aipControl.modules.status.disabled");
}

function controlPanelModuleDisplayTitle(
  module: ControlPanelModuleDescriptor,
  i18n: ReturnType<typeof useI18n>
): string {
  const copy = controlPanelModuleCopyKeys[module.moduleId];
  return copy ? i18n.t(copy.title) : module.title;
}

function controlPanelModuleDisplayDescription(
  module: ControlPanelModuleDescriptor,
  i18n: ReturnType<typeof useI18n>
): string {
  const copy = controlPanelModuleCopyKeys[module.moduleId];
  return copy ? i18n.t(copy.description) : module.description;
}

function controlPanelModuleIcon(module: ControlPanelModuleDescriptor): ReactNode {
  if (module.icon === "key") return <Icon icon="key" />;
  if (module.icon === "people") return <Icon icon="people" />;
  if (module.icon === "applications") return <Icon icon="applications" />;
  if (module.icon === "database") return <Icon icon="database" />;
  if (module.icon === "layers") return <Icon icon="layers" />;
  if (module.icon === "id-number") return <Icon icon="id-number" />;
  if (module.icon === "timeline-events") return <Icon icon="timeline-events" />;
  if (module.icon === "endorsed") return <Icon icon="tick" />;
  if (module.icon === "cog") return <Icon icon="cog" />;
  return <Icon icon="control" />;
}

export function controlPanelModuleGroups({
  i18n,
  modules,
  onOpenModule
}: {
  i18n: ReturnType<typeof useI18n>;
  modules: ControlPanelModuleDescriptor[];
  onOpenModule: (moduleId: string) => void;
}): ControlPanelTaskGroup[] {
  const categoryOrder: ControlPanelModuleDescriptor["category"][] = [
    "ai",
    "identity",
    "runtime",
    "data",
    "governance",
    "plugins",
    "system"
  ];
  const sortedModules = [...modules].sort(
    (left, right) => left.order - right.order || controlPanelModuleDisplayTitle(left, i18n).localeCompare(controlPanelModuleDisplayTitle(right, i18n))
  );
  return categoryOrder
    .map((category) => {
      const categoryModules = sortedModules.filter((module) => module.category === category);
      return {
        id: `control-panel-${category}`,
        label: controlPanelModuleCategoryLabel(category, i18n),
        tasks: categoryModules.map((module) => ({
          description: controlPanelModuleDisplayDescription(module, i18n),
          icon: controlPanelModuleIcon(module),
          id: `control-panel-module-${module.moduleId}`,
          status: controlPanelModuleStatusLabel(module.status, i18n),
          title: controlPanelModuleDisplayTitle(module, i18n),
          onOpen: () => onOpenModule(module.moduleId)
        }))
      };
    })
    .filter((group) => group.tasks.length > 0);
}

function formatJson(value: unknown): string {
  return JSON.stringify(value ?? null, null, 2);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function formatPayloadSummaryValue(value: unknown): string {
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return `${value.length} items`;
  if (isPlainRecord(value)) return `${Object.keys(value).length} keys`;
  if (value === null || value === undefined) return "-";
  return String(value);
}

function recordProperty(value: unknown, key: string): unknown {
  return isPlainRecord(value) ? value[key] : undefined;
}

function nestedRecord(value: unknown, key: string): Record<string, unknown> | null {
  const property = recordProperty(value, key);
  return isPlainRecord(property) ? property : null;
}

function nestedArray(value: unknown, recordKey: string, arrayKey: string): unknown[] {
  const record = nestedRecord(value, recordKey);
  const array = record ? record[arrayKey] : undefined;
  return Array.isArray(array) ? array : [];
}

function nestedNumber(value: unknown, recordKey: string, numberKey: string): number {
  const record = nestedRecord(value, recordKey);
  const number = record ? record[numberKey] : undefined;
  return typeof number === "number" ? number : 0;
}

function recordString(value: unknown, key: string): string | undefined {
  const property = recordProperty(value, key);
  return typeof property === "string" ? property : undefined;
}

function recordNumber(value: unknown, key: string): number {
  const property = recordProperty(value, key);
  return typeof property === "number" ? property : 0;
}

function recordBoolean(value: unknown, key: string): boolean | undefined {
  const property = recordProperty(value, key);
  return typeof property === "boolean" ? property : undefined;
}

function booleanLabel(value: boolean | undefined, i18n: ReturnType<typeof useI18n>): string {
  if (value === undefined) return i18n.t("common.notAvailable");
  return value ? i18n.t("common.yes") : i18n.t("common.no");
}

function formatByteCount(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let amount = value;
  let unitIndex = 0;
  while (amount >= 1024 && unitIndex < units.length - 1) {
    amount /= 1024;
    unitIndex += 1;
  }
  const digits = amount >= 10 || unitIndex === 0 ? 0 : 1;
  return `${amount.toFixed(digits)} ${units[unitIndex]}`;
}

function statusEquals(value: unknown, status: string): boolean {
  return isPlainRecord(value) && value.status === status;
}

function scaleEvidenceRecord(value: Record<string, unknown>): Record<string, unknown> | null {
  const summary = nestedRecord(value, "summary");
  return nestedRecord(summary, "scaleEvidence") ?? nestedRecord(value, "scaleEvidence");
}

function scaleEvidenceLatestRecord(scaleEvidence: Record<string, unknown> | null): Record<string, unknown> | null {
  return scaleEvidence ? nestedRecord(scaleEvidence, "latest") : null;
}

function scaleEvidenceProfileLabel(scaleEvidence: Record<string, unknown> | null, fallback: string): string {
  const runProfile = recordString(scaleEvidence, "requiredCompletedRunProfile");
  const requiredProfile = recordString(scaleEvidence, "requiredProfile");
  if (!runProfile && !requiredProfile) return fallback;
  if (!requiredProfile || runProfile === requiredProfile) return runProfile ?? requiredProfile ?? fallback;
  return `${runProfile ?? fallback} / ${requiredProfile}`;
}

function archiveProofLabel(scaleEvidence: Record<string, unknown> | null, fallback: string): string {
  const latest = scaleEvidenceLatestRecord(scaleEvidence);
  if (!latest) return fallback;
  return `${recordNumber(latest, "archiveProbeFamilies")} / ${recordNumber(latest, "archiveProbeExportedRows")} / ${recordNumber(latest, "archiveProbeResidualRows")}`;
}

function windowEvidenceLabel(latest: Record<string, unknown> | null, prefix: "queryPlan" | "benchmark", fallback: string): string {
  if (!latest) return fallback;
  return `${recordNumber(latest, `${prefix}OkSnapshots`)} / ${recordNumber(latest, `${prefix}AttentionSnapshots`)} / ${recordNumber(latest, `${prefix}CriticalSnapshots`)}`;
}

function controlPanelPayloadSummary(
  value: unknown,
  i18n: ReturnType<typeof useI18n>
): Array<{ label: string; value: string }> {
  if (!isPlainRecord(value)) {
    return [
      {
        label: i18n.t("aipControl.modules.payloadType"),
        value: value === null ? "null" : typeof value
      }
    ];
  }

  const surface = value.surface;
  if (surface === "runtime_summary") {
    const health = nestedRecord(value, "health");
    const summary = nestedRecord(value, "summary");
    const persistence = nestedRecord(health, "persistence");
    return [
      {
        label: i18n.t("aipControl.modules.runtimeId"),
        value: recordString(summary, "runtime") ?? recordString(health, "runtime") ?? i18n.t("common.notAvailable")
      },
      {
        label: i18n.t("aipControl.modules.health"),
        value: booleanLabel(recordBoolean(health, "ok"), i18n)
      },
      {
        label: i18n.t("aipControl.modules.llmConfigured"),
        value: booleanLabel(recordBoolean(health, "llmConfigured"), i18n)
      },
      {
        label: i18n.t("aipControl.modules.realWrites"),
        value: booleanLabel(recordBoolean(health, "realWritesEnabled"), i18n)
      },
      {
        label: i18n.t("aipControl.modules.persistenceState"),
        value: recordString(persistence, "state") ?? i18n.t("common.notAvailable")
      },
      {
        label: i18n.t("aipControl.modules.scenarioRuns"),
        value: String(recordNumber(summary, "scenarioRuns"))
      }
    ];
  }

  if (surface === "persistence_summary") {
    const persistence = nestedRecord(value, "persistence");
    const summary = nestedRecord(value, "summary");
    const totals = nestedRecord(summary, "totals");
    const scaleEvidence = scaleEvidenceRecord(value);
    return [
      {
        label: i18n.t("aipControl.modules.backend"),
        value: recordString(persistence, "backend") ?? i18n.t("common.notAvailable")
      },
      {
        label: i18n.t("aipControl.modules.persistenceState"),
        value: recordString(persistence, "state") ?? i18n.t("common.notAvailable")
      },
      {
        label: i18n.t("aipControl.modules.records"),
        value: String(recordNumber(totals, "records"))
      },
      {
        label: i18n.t("aipControl.modules.events"),
        value: String(recordNumber(totals, "events"))
      },
      {
        label: i18n.t("aipControl.modules.schemaBaseline"),
        value: String(recordNumber(totals, "schemaBaselineModules"))
      },
      {
        label: i18n.t("aipControl.persistence.scaleEvidence"),
        value: recordString(scaleEvidence, "status") ?? i18n.t("common.notAvailable")
      },
      {
        label: i18n.t("aipControl.persistence.evidenceFreshness"),
        value: recordString(scaleEvidence, "requiredCompletedFreshnessStatus") ?? i18n.t("common.notAvailable")
      },
      {
        label: i18n.t("aipControl.modules.fileBytes"),
        value: formatByteCount(recordNumber(totals, "projectResourceFileBytes"))
      }
    ];
  }

  if (surface === "plugin_registry_summary") {
    const summary = nestedRecord(value, "summary");
    const registry = nestedRecord(summary, "registry");
    const plugins = Array.isArray(summary?.plugins) ? summary.plugins : [];
    const diagnostics = Array.isArray(registry?.diagnostics) ? registry.diagnostics : [];
    const activePluginIds = Array.isArray(summary?.activePluginIds) ? summary.activePluginIds : [];
    const loadedPluginIds = Array.isArray(registry?.loadedPluginIds) ? registry.loadedPluginIds : [];
    const configuredPluginIds = Array.isArray(registry?.configuredPluginIds) ? registry.configuredPluginIds : [];
    return [
      {
        label: i18n.t("aipControl.modules.registryHealth"),
        value: booleanLabel(recordBoolean(registry, "ok"), i18n)
      },
      {
        label: i18n.t("aipControl.modules.plugins"),
        value: String(plugins.length)
      },
      {
        label: i18n.t("aipControl.modules.activePlugins"),
        value: String(activePluginIds.length)
      },
      {
        label: i18n.t("aipControl.modules.loadedPlugins"),
        value: String(loadedPluginIds.length)
      },
      {
        label: i18n.t("aipControl.modules.configuredPlugins"),
        value: String(configuredPluginIds.length)
      },
      {
        label: i18n.t("aipControl.modules.diagnostics"),
        value: String(diagnostics.length)
      }
    ];
  }

  if (surface === "authentication_summary") {
    const sources = nestedArray(value, "identitySources", "sources");
    return [
      {
        label: i18n.t("controlPanel.authentication.identitySources"),
        value: String(sources.length)
      },
      {
        label: i18n.t("controlPanel.authentication.loginEnabled"),
        value: String(sources.filter((source) => isPlainRecord(source) && source.loginEnabled === true).length)
      },
      {
        label: i18n.t("controlPanel.authentication.externalSources"),
        value: String(sources.filter((source) => isPlainRecord(source) && source.type !== "internal").length)
      }
    ];
  }

  if (surface === "session_management_summary") {
    const sessions = nestedArray(value, "sessions", "sessions");
    const active = sessions.filter((session) => isPlainRecord(session) && session.active === true).length;
    return [
      { label: i18n.t("controlPanel.sessions.active"), value: String(active) },
      { label: i18n.t("controlPanel.sessions.inactive"), value: String(sessions.length - active) },
      { label: i18n.t("controlPanel.sessions.total"), value: String(sessions.length) }
    ];
  }

  if (surface === "organization_permissions_summary") {
    const users = nestedArray(value, "users", "users");
    const groups = nestedArray(value, "groups", "groups");
    const authorizationModel = nestedRecord(value, "authorizationModel");
    const roles = Array.isArray(authorizationModel?.roles) ? authorizationModel.roles : [];
    const permissions = Array.isArray(authorizationModel?.permissions) ? authorizationModel.permissions : [];
    return [
      {
        label: i18n.t("controlPanel.permissions.users"),
        value: String(users.length)
      },
      {
        label: i18n.t("controlPanel.permissions.activeUsers"),
        value: String(users.filter((user) => statusEquals(user, "active")).length)
      },
      {
        label: i18n.t("controlPanel.permissions.groups"),
        value: String(groups.length)
      },
      {
        label: i18n.t("controlPanel.permissions.activeGroups"),
        value: String(groups.filter((group) => statusEquals(group, "active")).length)
      },
      {
        label: i18n.t("controlPanel.permissions.roles"),
        value: String(roles.length)
      },
      {
        label: i18n.t("controlPanel.permissions.permissions"),
        value: String(permissions.length)
      }
    ];
  }

  if (surface === "service_accounts_summary") {
    const accounts = nestedArray(value, "serviceAccounts", "serviceAccounts");
    const apiKeys = nestedRecord(value, "apiKeys");
    return [
      {
        label: i18n.t("controlPanel.serviceAccounts.totalAccounts"),
        value: String(accounts.length)
      },
      {
        label: i18n.t("controlPanel.serviceAccounts.activeAccounts"),
        value: String(accounts.filter((account) => statusEquals(account, "active")).length)
      },
      {
        label: i18n.t("controlPanel.serviceAccounts.totalKeys"),
        value: String(typeof apiKeys?.total === "number" ? apiKeys.total : 0)
      },
      {
        label: i18n.t("controlPanel.serviceAccounts.activeKeys"),
        value: String(typeof apiKeys?.active === "number" ? apiKeys.active : 0)
      },
      {
        label: i18n.t("controlPanel.authentication.revoked"),
        value: String(typeof apiKeys?.revoked === "number" ? apiKeys.revoked : 0)
      },
      {
        label: i18n.t("controlPanel.serviceAccounts.disabled"),
        value: String(accounts.filter((account) => statusEquals(account, "disabled")).length)
      }
    ];
  }

  if (surface === "audit_log_summary") {
    const summary = nestedRecord(value, "summary");
    return [
      {
        label: i18n.t("controlPanel.audit.total"),
        value: String(recordNumber(summary, "totalEvents"))
      },
      {
        label: i18n.t("controlPanel.audit.filter.users"),
        value: String(recordNumber(summary, "userEvents") + recordNumber(summary, "groupEvents"))
      },
      {
        label: i18n.t("controlPanel.audit.serviceAccounts"),
        value: String(recordNumber(summary, "serviceAccountEvents"))
      },
      {
        label: i18n.t("controlPanel.audit.filter.sessions"),
        value: String(recordNumber(summary, "sessionEvents"))
      }
    ];
  }

  const preferredKeys = [
    "status",
    "surface",
    "message",
    "aipEnabled",
    "defaultChatModelId",
    "defaultEmbeddingModelId",
    "registeredModels",
    "updatedAt"
  ];
  const rows = preferredKeys
    .filter((key) => key in value)
    .map((key) => ({ label: key, value: formatPayloadSummaryValue(value[key]) }));
  return [
    {
      label: i18n.t("aipControl.modules.payloadKeys"),
      value: String(Object.keys(value).length)
    },
    ...rows
  ].slice(0, 8);
}

function joinModuleList(values: readonly string[] | undefined, i18n: ReturnType<typeof useI18n>): string {
  return values?.length ? values.join(", ") : i18n.t("aipControl.modules.none");
}

export function ControlPanelModuleRegistryStatus({
  canReadModules,
  error,
  generatedAt,
  loading,
  moduleCount,
  onRefresh
}: {
  canReadModules: boolean;
  error: string | null;
  generatedAt: string | null;
  loading: boolean;
  moduleCount: number;
  onRefresh: () => void;
}) {
  const i18n = useI18n();
  return (
    <section className="aip-control-module-status-strip">
      <span>
        <Icon icon={canReadModules && !error ? "tick-circle" : "warning-sign"} />
        {canReadModules
          ? generatedAt
            ? i18n.t("aipControl.modules.statusLine", { count: moduleCount, time: compactDateTimeLabel(generatedAt) })
            : i18n.t("aipControl.modules.subtitle")
          : i18n.t("aipControl.modules.permissionDescription")}
      </span>
      {error ? <strong>{error}</strong> : null}
      <Button icon="refresh" minimal small loading={loading} onClick={onRefresh}>
        {i18n.t("aipControl.modules.refresh")}
      </Button>
    </section>
  );
}

function ControlPanelModuleMetricCards({ metrics }: { metrics: ControlPanelModuleMetric[] }) {
  return (
    <div className="aip-control-module-structured-grid">
      {metrics.map((metric) => (
        <div className="aip-control-module-structured-card" key={metric.label}>
          <span>{metric.label}</span>
          <strong>{metric.value}</strong>
        </div>
      ))}
    </div>
  );
}

function ControlPanelModuleDetailGrid({ rows }: { rows: ControlPanelModuleDetailRow[] }) {
  return (
    <dl className="aip-control-module-structured-details">
      {rows.map((row) => (
        <div key={row.label}>
          <dt>{row.label}</dt>
          <dd>{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function ControlPanelModuleCompactList({
  emptyLabel,
  rows
}: {
  emptyLabel: string;
  rows: ControlPanelModuleDetailRow[];
}) {
  return rows.length ? (
    <div className="aip-control-module-structured-list">
      {rows.map((row) => (
        <div key={`${row.label}-${row.value}`}>
          <strong>{row.label}</strong>
          <span>{row.value}</span>
        </div>
      ))}
    </div>
  ) : (
    <p className="control-panel-home-empty">{emptyLabel}</p>
  );
}

function topRecordUsageRows(records: unknown[], i18n: ReturnType<typeof useI18n>): ControlPanelModuleDetailRow[] {
  return records
    .filter(isPlainRecord)
    .slice(0, 6)
    .map((record) => {
      const namespace = recordString(record, "namespace") ?? "default";
      const area = recordString(record, "area") ?? i18n.t("common.notAvailable");
      const recordType = recordString(record, "recordType") ?? i18n.t("common.notAvailable");
      const count = recordNumber(record, "records");
      const latest = recordString(record, "latestUpdatedAt");
      return {
        label: `${namespace} / ${area} / ${recordType}`,
        value: latest
          ? i18n.t("aipControl.modules.recordUsageWithTime", { count, time: compactDateTimeLabel(latest) })
          : i18n.t("aipControl.modules.recordUsage", { count })
      };
    });
}

function optionalCapabilityRows(value: unknown, i18n: ReturnType<typeof useI18n>): ControlPanelModuleDetailRow[] {
  if (!isPlainRecord(value)) return [];
  return Object.entries(value).map(([key, enabled]) => ({
    label: key,
    value: booleanLabel(typeof enabled === "boolean" ? enabled : undefined, i18n)
  }));
}

function pluginDiagnosticRows(value: unknown, i18n: ReturnType<typeof useI18n>): ControlPanelModuleDetailRow[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(isPlainRecord)
    .slice(0, 6)
    .map((diagnostic) => ({
      label: `${recordString(diagnostic, "level") ?? "info"} / ${recordString(diagnostic, "code") ?? i18n.t("common.notAvailable")}`,
      value: recordString(diagnostic, "message") ?? i18n.t("common.notAvailable")
    }));
}

function ControlPanelModuleStructuredSummary({
  settings
}: {
  settings: unknown;
}) {
  const i18n = useI18n();
  if (!isPlainRecord(settings)) return null;

  if (settings.surface === "pipeline_event_replay_governance") {
    const summary = nestedRecord(settings, "summary");
    const alerts = Array.isArray(settings.alerts) ? settings.alerts.filter(isPlainRecord) : [];
    const background = nestedRecord(settings, "backgroundGovernance");
    const scheduler = nestedRecord(background, "scheduler");
    const recentRuns = background && Array.isArray(background.recentRuns) ? background.recentRuns.filter(isPlainRecord) : [];
    const recentAlerts = background && Array.isArray(background.recentAlerts) ? background.recentAlerts.filter(isPlainRecord) : [];
    return (
      <section className="control-panel-home-panel">
        <header>
          <h2>{i18n.t("controlPanel.modules.pipelineReplay.title")}</h2>
          <span>{i18n.t("controlPanel.modules.pipelineReplay.subtitle")}</span>
        </header>
        <ControlPanelModuleMetricCards
          metrics={[
            { label: i18n.t("controlPanel.modules.pipelineReplay.active"), value: String(recordNumber(summary, "activeSources")) },
            { label: i18n.t("controlPanel.modules.pipelineReplay.expiring"), value: String(recordNumber(summary, "expiringSources")) },
            { label: i18n.t("controlPanel.modules.pipelineReplay.expired"), value: String(recordNumber(summary, "expiredSources")) },
            { label: i18n.t("controlPanel.modules.pipelineReplay.unconsumed"), value: String(recordNumber(summary, "approvedUnconsumed")) }
          ]}
        />
        <ControlPanelModuleDetailGrid
          rows={[
            {
              label: i18n.t("controlPanel.modules.pipelineReplay.scheduler"),
              value: recordBoolean(scheduler, "started")
                ? i18n.t("controlPanel.modules.pipelineReplay.schedulerRunning")
                : i18n.t("controlPanel.modules.pipelineReplay.schedulerStopped")
            },
            { label: i18n.t("controlPanel.modules.pipelineReplay.interval"), value: `${recordNumber(scheduler, "intervalMs")} ms` },
            { label: i18n.t("controlPanel.modules.pipelineReplay.completedRuns"), value: String(recordNumber(scheduler, "completedTicks")) },
            { label: i18n.t("controlPanel.modules.pipelineReplay.lastRun"), value: recordString(scheduler, "lastFinishedAt") ?? i18n.t("common.notAvailable") }
          ]}
        />
        {alerts.length ? alerts.map((alert, index) => (
          <Callout
            key={`${recordString(alert, "code") ?? "alert"}-${index}`}
            intent={recordString(alert, "severity") === "critical" ? Intent.DANGER : Intent.WARNING}
            title={recordString(alert, "code") ?? i18n.t("controlPanel.modules.pipelineReplay.alert")}
          >
            {recordString(alert, "message") ?? i18n.t("common.notAvailable")}
          </Callout>
        )) : (
          <Callout intent={Intent.SUCCESS} icon="tick-circle">
            {i18n.t("controlPanel.modules.pipelineReplay.noAlerts")}
          </Callout>
        )}
        {recentAlerts.length ? (
          <div className="aip-control-module-structured-list">
            {recentAlerts.slice(0, 10).map((alert, index) => (
              <div key={`${recordString(alert, "eventId") ?? "governance-event"}-${index}`}>
                <strong>{`${recordString(alert, "action") ?? "changed"} · ${recordString(alert, "status") ?? "invalid"}`}</strong>
                <span>{`${recordString(alert, "projectId") ?? "-"} / ${recordString(alert, "resourceId") ?? "-"} / ${recordString(alert, "outputId") ?? "-"}`}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="control-panel-home-empty">{i18n.t("controlPanel.modules.pipelineReplay.noBackgroundAlerts")}</p>
        )}
        <small>{i18n.t("controlPanel.modules.pipelineReplay.persistedRuns", { count: recentRuns.length })}</small>
      </section>
    );
  }

  if (settings.surface === "runtime_summary") {
    const health = nestedRecord(settings, "health");
    const summary = nestedRecord(settings, "summary");
    const persistence = nestedRecord(health, "persistence");
    const optionalCapabilities = nestedRecord(summary, "optionalCapabilities");
    return (
      <section className="control-panel-home-panel">
        <header>
          <h2>{i18n.t("aipControl.modules.structuredSummary")}</h2>
          <span>{i18n.t("aipControl.modules.runtimeSummary")}</span>
        </header>
        <ControlPanelModuleMetricCards
          metrics={[
            { label: i18n.t("aipControl.modules.runtimeId"), value: recordString(summary, "runtime") ?? recordString(health, "runtime") ?? i18n.t("common.notAvailable") },
            { label: i18n.t("aipControl.modules.health"), value: booleanLabel(recordBoolean(health, "ok"), i18n) },
            { label: i18n.t("aipControl.modules.llmConfigured"), value: booleanLabel(recordBoolean(health, "llmConfigured"), i18n) },
            { label: i18n.t("aipControl.modules.realWrites"), value: booleanLabel(recordBoolean(health, "realWritesEnabled"), i18n) }
          ]}
        />
        <ControlPanelModuleDetailGrid
          rows={[
            { label: i18n.t("aipControl.modules.sourceConnector"), value: recordString(health, "sourceConnector") ?? i18n.t("common.notAvailable") },
            { label: i18n.t("aipControl.modules.persistenceState"), value: recordString(persistence, "state") ?? i18n.t("common.notAvailable") },
            { label: i18n.t("aipControl.modules.backend"), value: recordString(persistence, "backend") ?? i18n.t("common.notAvailable") },
            { label: i18n.t("aipControl.modules.database"), value: recordString(persistence, "database") ?? i18n.t("common.notAvailable") },
            { label: i18n.t("aipControl.modules.host"), value: recordString(persistence, "host") ?? i18n.t("common.notAvailable") },
            { label: i18n.t("aipControl.modules.scenarioRuns"), value: String(recordNumber(summary, "scenarioRuns")) }
          ]}
        />
        <div className="aip-control-module-structured-subsection">
          <h3>{i18n.t("aipControl.modules.optionalCapabilities")}</h3>
          <ControlPanelModuleCompactList
            emptyLabel={i18n.t("aipControl.modules.noOptionalCapabilities")}
            rows={optionalCapabilityRows(optionalCapabilities, i18n)}
          />
        </div>
      </section>
    );
  }

  if (settings.surface === "persistence_summary") {
    const persistence = nestedRecord(settings, "persistence");
    const summary = nestedRecord(settings, "summary");
    const totals = nestedRecord(summary, "totals");
    const records = Array.isArray(summary?.records) ? summary.records : [];
    const scaleEvidence = scaleEvidenceRecord(settings);
    const scaleEvidenceLatest = scaleEvidenceLatestRecord(scaleEvidence);
    return (
      <section className="control-panel-home-panel">
        <header>
          <h2>{i18n.t("aipControl.modules.structuredSummary")}</h2>
          <span>{i18n.t("aipControl.modules.persistenceSummary")}</span>
        </header>
        <ControlPanelModuleMetricCards
          metrics={[
            { label: i18n.t("aipControl.modules.records"), value: String(recordNumber(totals, "records")) },
            { label: i18n.t("aipControl.modules.events"), value: String(recordNumber(totals, "events")) },
            { label: i18n.t("aipControl.modules.schemaBaseline"), value: String(recordNumber(totals, "schemaBaselineModules")) },
            { label: i18n.t("aipControl.modules.fileBytes"), value: formatByteCount(recordNumber(totals, "projectResourceFileBytes")) },
            { label: i18n.t("aipControl.persistence.scaleEvidence"), value: recordString(scaleEvidence, "status") ?? i18n.t("common.notAvailable") },
            { label: i18n.t("aipControl.persistence.evidenceFreshness"), value: recordString(scaleEvidence, "requiredCompletedFreshnessStatus") ?? i18n.t("common.notAvailable") }
          ]}
        />
        <ControlPanelModuleDetailGrid
          rows={[
            { label: i18n.t("aipControl.modules.backend"), value: recordString(persistence, "backend") ?? i18n.t("common.notAvailable") },
            { label: i18n.t("aipControl.modules.persistenceState"), value: recordString(persistence, "state") ?? i18n.t("common.notAvailable") },
            { label: i18n.t("aipControl.modules.database"), value: recordString(persistence, "database") ?? i18n.t("common.notAvailable") },
            { label: i18n.t("aipControl.modules.host"), value: recordString(persistence, "host") ?? i18n.t("common.notAvailable") },
            { label: i18n.t("aipControl.modules.projectResources"), value: String(recordNumber(totals, "projectResources")) },
            { label: i18n.t("aipControl.modules.logicDrafts"), value: String(recordNumber(totals, "logicDrafts")) },
            { label: i18n.t("aipControl.persistence.evidenceProfile"), value: scaleEvidenceProfileLabel(scaleEvidence, i18n.t("common.notAvailable")) },
            { label: i18n.t("aipControl.persistence.queryPlanWindows"), value: windowEvidenceLabel(scaleEvidenceLatest, "queryPlan", i18n.t("common.notAvailable")) },
            { label: i18n.t("aipControl.persistence.benchmarkWindows"), value: windowEvidenceLabel(scaleEvidenceLatest, "benchmark", i18n.t("common.notAvailable")) },
            { label: i18n.t("aipControl.persistence.archiveProof"), value: archiveProofLabel(scaleEvidence, i18n.t("common.notAvailable")) }
          ]}
        />
        <div className="aip-control-module-structured-subsection">
          <h3>{i18n.t("aipControl.modules.recentRecords")}</h3>
          <ControlPanelModuleCompactList
            emptyLabel={i18n.t("aipControl.modules.noRecordUsage")}
            rows={topRecordUsageRows(records, i18n)}
          />
        </div>
      </section>
    );
  }

  if (settings.surface === "plugin_registry_summary") {
    const summary = nestedRecord(settings, "summary");
    const registry = nestedRecord(summary, "registry");
    const plugins = Array.isArray(summary?.plugins) ? summary.plugins : [];
    const pluginStates = Array.isArray(summary?.pluginStates) ? summary.pluginStates : [];
    const activePluginIds = Array.isArray(summary?.activePluginIds) ? summary.activePluginIds : [];
    const loadedPluginIds = Array.isArray(registry?.loadedPluginIds) ? registry.loadedPluginIds : [];
    const configuredPluginIds = Array.isArray(registry?.configuredPluginIds) ? registry.configuredPluginIds : [];
    const diagnostics = Array.isArray(registry?.diagnostics) ? registry.diagnostics : [];
    return (
      <section className="control-panel-home-panel">
        <header>
          <h2>{i18n.t("aipControl.modules.structuredSummary")}</h2>
          <span>{i18n.t("aipControl.modules.pluginSummary")}</span>
        </header>
        <ControlPanelModuleMetricCards
          metrics={[
            { label: i18n.t("aipControl.modules.plugins"), value: String(plugins.length) },
            { label: i18n.t("aipControl.modules.activePlugins"), value: String(activePluginIds.length) },
            { label: i18n.t("aipControl.modules.loadedPlugins"), value: String(loadedPluginIds.length) },
            { label: i18n.t("aipControl.modules.diagnostics"), value: String(diagnostics.length) }
          ]}
        />
        <ControlPanelModuleDetailGrid
          rows={[
            { label: i18n.t("aipControl.modules.registryHealth"), value: booleanLabel(recordBoolean(registry, "ok"), i18n) },
            { label: i18n.t("aipControl.modules.configuredPlugins"), value: String(configuredPluginIds.length) },
            { label: i18n.t("aipControl.modules.pluginStates"), value: String(pluginStates.length) },
            { label: i18n.t("aipControl.modules.registrySource"), value: recordString(registry, "source") ?? i18n.t("common.notAvailable") },
            { label: i18n.t("aipControl.modules.registryVersion"), value: recordString(registry, "version") ?? i18n.t("common.notAvailable") },
            { label: i18n.t("aipControl.modules.loadedAt"), value: compactDateTimeLabel(recordString(registry, "loadedAt")) }
          ]}
        />
        <div className="aip-control-module-structured-subsection">
          <h3>{i18n.t("aipControl.modules.diagnostics")}</h3>
          <ControlPanelModuleCompactList
            emptyLabel={i18n.t("aipControl.modules.noDiagnostics")}
            rows={pluginDiagnosticRows(diagnostics, i18n)}
          />
        </div>
      </section>
    );
  }

  if (settings.surface === "audit_log_summary") {
    const summary = nestedRecord(settings, "summary");
    const events = nestedArray(settings, "authEvents", "events");
    return (
      <section className="control-panel-home-panel">
        <header>
          <h2>{i18n.t("aipControl.modules.structuredSummary")}</h2>
          <span>{i18n.t("controlPanel.modules.auditSummary")}</span>
        </header>
        <ControlPanelModuleMetricCards
          metrics={[
            { label: i18n.t("controlPanel.audit.total"), value: String(recordNumber(summary, "totalEvents")) },
            { label: i18n.t("controlPanel.audit.serviceAccounts"), value: String(recordNumber(summary, "serviceAccountEvents")) },
            { label: i18n.t("controlPanel.audit.filter.users"), value: String(recordNumber(summary, "userEvents") + recordNumber(summary, "groupEvents")) },
            { label: i18n.t("controlPanel.audit.filter.sessions"), value: String(recordNumber(summary, "sessionEvents")) }
          ]}
        />
        <ControlPanelModuleDetailGrid
          rows={[
            { label: i18n.t("controlPanel.audit.filter.users"), value: String(recordNumber(summary, "userEvents") + recordNumber(summary, "groupEvents")) },
            { label: i18n.t("controlPanel.audit.filter.sessions"), value: String(recordNumber(summary, "sessionEvents")) },
            { label: i18n.t("controlPanel.audit.events"), value: String(events.length) }
          ]}
        />
      </section>
    );
  }

  return null;
}

function GenericControlPanelModuleSettings({
  authSession,
  moduleId,
  modules,
  onBack,
  onOpenControlPanelView
}: {
  authSession: PlatformAuthSessionResponse | null;
  moduleId: string | null;
  modules: ControlPanelModuleDescriptor[];
  onBack: () => void;
  onOpenControlPanelView: (view: ControlPanelView) => void;
}) {
  const i18n = useI18n();
  const canRead = sessionHasPlatformPermission(authSession, PLATFORM_ADMIN_PERMISSION);
  const registryModule = modules.find((module) => module.moduleId === moduleId) ?? null;
  const [settings, setSettings] = useState<ControlPanelSettingsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const module = settings?.module ?? registryModule;
  const payloadSummary = settings ? controlPanelPayloadSummary(settings.settings, i18n) : [];
  const nativeView = moduleId ? nativeControlPanelModuleViews[moduleId] : undefined;
  const canOpenNative = Boolean(nativeView);

  async function loadSettings() {
    if (!canRead || !moduleId) return;
    setLoading(true);
    setError(null);
    try {
      const response = await apiGet<ControlPanelSettingsResponse>(
        `/api/control-panel/modules/${encodeURIComponent(moduleId)}/settings`
      );
      setSettings(response);
    } catch (loadError) {
      setError(serviceAccountErrorMessage(loadError, i18n.t("aipControl.modules.settingsLoadFailed")));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setSettings(null);
    setError(null);
    void loadSettings();
  }, [canRead, moduleId]);

  function openNativeView() {
    if (nativeView) onOpenControlPanelView(nativeView);
  }

  return (
    <>
      <header className="control-panel-home-header">
        <div className="control-panel-home-heading">
          <div>
            <h1>{module ? controlPanelModuleDisplayTitle(module, i18n) : i18n.t("aipControl.modules.detailTitle")}</h1>
            <p>{module ? controlPanelModuleDisplayDescription(module, i18n) : i18n.t("aipControl.modules.detailSubtitle")}</p>
          </div>
          <div className="aip-control-module-actions">
            <Button icon="arrow-left" onClick={onBack}>{i18n.t("aipControl.modules.backToSettings")}</Button>
            <Button icon="refresh" loading={loading} disabled={!canRead || !moduleId} onClick={() => void loadSettings()}>
              {i18n.t("aipControl.modules.refresh")}
            </Button>
            {canOpenNative ? (
              <Button icon="open-application" intent={Intent.PRIMARY} onClick={openNativeView}>
                {i18n.t("aipControl.modules.openNative")}
              </Button>
            ) : null}
          </div>
        </div>
      </header>
      <div className="control-panel-home-body">
        {!moduleId ? (
          <Callout intent={Intent.WARNING} title={i18n.t("aipControl.modules.noSelection")}>
            {i18n.t("aipControl.modules.noSelectionDescription")}
          </Callout>
        ) : !canRead ? (
          <Callout intent={Intent.WARNING} title={i18n.t("aipControl.modules.permissionTitle")}>
            {i18n.t("aipControl.modules.permissionDescription")}
          </Callout>
        ) : error ? (
          <Callout intent={Intent.DANGER} title={i18n.t("aipControl.modules.settingsLoadFailed")}>
            {error}
          </Callout>
        ) : null}

        <section className="control-panel-home-panel">
          <header>
            <h2>{i18n.t("aipControl.modules.detailMetadata")}</h2>
            {module ? <Tag>{controlPanelModuleStatusLabel(module.status, i18n)}</Tag> : null}
          </header>
          {module ? (
            <dl className="aip-control-module-details">
              <div>
                <dt>{i18n.t("aipControl.modules.moduleId")}</dt>
                <dd>{module.moduleId}</dd>
              </div>
              <div>
                <dt>{i18n.t("aipControl.modules.category")}</dt>
                <dd>{controlPanelModuleCategoryLabel(module.category, i18n)}</dd>
              </div>
              <div>
                <dt>{i18n.t("aipControl.modules.apiRoute")}</dt>
                <dd>{module.route}</dd>
              </div>
              <div>
                <dt>{i18n.t("aipControl.modules.capabilities")}</dt>
                <dd>{joinModuleList(module.capabilityIds, i18n)}</dd>
              </div>
              <div>
                <dt>{i18n.t("aipControl.modules.tags")}</dt>
                <dd>{joinModuleList(module.tags, i18n)}</dd>
              </div>
              <div>
                <dt>{i18n.t("aipControl.modules.readPermission")}</dt>
                <dd>{module.readPermission ?? i18n.t("aipControl.modules.none")}</dd>
              </div>
              <div>
                <dt>{i18n.t("aipControl.modules.managePermission")}</dt>
                <dd>{module.managePermission ?? i18n.t("aipControl.modules.none")}</dd>
              </div>
            </dl>
          ) : (
            <p className="control-panel-home-empty">{i18n.t("aipControl.modules.noSelectionDescription")}</p>
          )}
        </section>

        {settings ? (
          <section className="control-panel-home-panel">
            <header>
              <h2>{i18n.t("aipControl.modules.payloadSummary")}</h2>
              <span>{compactDateTimeLabel(settings.generatedAt)}</span>
            </header>
            <dl className="aip-control-module-summary">
              {payloadSummary.map((row) => (
                <div key={row.label}>
                  <dt>{row.label}</dt>
                  <dd>{row.value}</dd>
                </div>
              ))}
            </dl>
          </section>
        ) : null}

        {settings ? <ControlPanelModuleStructuredSummary settings={settings.settings} /> : null}

        <section className="control-panel-home-panel">
          <header>
            <h2>{i18n.t("aipControl.modules.settingsPayload")}</h2>
            <span>{settings?.generatedAt ? compactDateTimeLabel(settings.generatedAt) : i18n.t("aipControl.modules.readOnly")}</span>
          </header>
          {loading && !settings ? (
            <p className="control-panel-home-empty">{i18n.t("aipControl.modules.loading")}</p>
          ) : (
            <pre className="aip-control-module-json">{formatJson(settings?.settings ?? null)}</pre>
          )}
        </section>

        {settings?.effective !== undefined ? (
          <section className="control-panel-home-panel">
            <header>
              <h2>{i18n.t("aipControl.modules.effectivePayload")}</h2>
            </header>
            <pre className="aip-control-module-json">{formatJson(settings.effective)}</pre>
          </section>
        ) : null}
      </div>
    </>
  );
}

export function ControlPanelModuleSettings(props: {
  authSession: PlatformAuthSessionResponse | null;
  moduleId: string | null;
  modules: ControlPanelModuleDescriptor[];
  onBack: () => void;
  onOpenControlPanelView: (view: ControlPanelView) => void;
}) {
  if (props.moduleId === "map") {
    return (
      <ControlPanelMapSettings
        authSession={props.authSession}
        module={props.modules.find((module) => module.moduleId === "map") ?? null}
        onBack={props.onBack}
      />
    );
  }
  return <GenericControlPanelModuleSettings {...props} />;
}

type ControlPanelModuleMetric = {
  label: string;
  value: string;
};

type ControlPanelModuleDetailRow = {
  label: string;
  value: string;
};
