import { Button, Callout, Card, FormGroup, HTMLSelect, Icon, InputGroup, Intent, NonIdealState, Spinner, Tag } from "@blueprintjs/core";
import type { IconName } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import { apiGet } from "../../../shared/api";
import { useI18n } from "../../../i18n/context";
import { localizedText } from "../../../shared/localized-text";
import type {
  ControlPanelApprovalRecord,
  ControlPanelModuleDescriptor,
  ControlPanelModulesResponse,
  PlatformAuthAdminSessionsResponse,
  PlatformAuthUsersResponse,
  PlatformRuntimeResponse,
  PlatformAuthSessionResponse
} from "../../../shared/types";
import { PLATFORM_ADMIN_PERMISSION, sessionHasPlatformPermission } from "../shared/access";
import { loadCompleteControlPanelApprovalDirectory } from "../shared/approvals";
import { compactDateTimeLabel, serviceAccountErrorMessage } from "../shared/utils";

type PlatformExperienceFilter = "all" | "navigation" | "applications" | "actions" | "governance";
type PlatformExperienceRowState = "ready" | "attention" | "blocked";

type PlatformExperienceRow = {
  id: string;
  description: string;
  details: string[];
  icon: IconName;
  kind: "navigation" | "application" | "action" | "scenario" | "module" | "approval";
  searchText: string;
  state: PlatformExperienceRowState;
  status: string;
  tags: string[];
  title: string;
};

export function ControlPanelPlatformExperience({ authSession }: { authSession: PlatformAuthSessionResponse | null }) {
  const i18n = useI18n();
  const canRead = sessionHasPlatformPermission(authSession, PLATFORM_ADMIN_PERMISSION);
  const [runtime, setRuntime] = useState<PlatformRuntimeResponse | null>(null);
  const [modules, setModules] = useState<ControlPanelModuleDescriptor[]>([]);
  const [approvals, setApprovals] = useState<ControlPanelApprovalRecord[]>([]);
  const [pendingApprovalCount, setPendingApprovalCount] = useState(0);
  const [userSummary, setUserSummary] = useState<PlatformAuthUsersResponse["summary"]>({ active: 0, disabled: 0, total: 0, withEmail: 0, withExternalIdentity: 0 });
  const [activeSessionCount, setActiveSessionCount] = useState(0);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<PlatformExperienceFilter>("all");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadPlatformExperience() {
    if (!canRead) return;
    setLoading(true);
    setError(null);
    try {
      const [runtimeResponse, modulesResponse, approvalsResponse, usersResponse, sessionsResponse] = await Promise.all([
        apiGet<PlatformRuntimeResponse>("/api/runtime"),
        apiGet<ControlPanelModulesResponse>("/api/control-panel/modules"),
        loadCompleteControlPanelApprovalDirectory({ status: "pending" }),
        apiGet<PlatformAuthUsersResponse>("/api/auth/users?limit=100"),
        apiGet<PlatformAuthAdminSessionsResponse>("/api/auth/admin/sessions?limit=100&status=all")
      ]);
      setRuntime(runtimeResponse);
      setModules(modulesResponse.modules);
      setApprovals(approvalsResponse.items);
      setPendingApprovalCount(approvalsResponse.summary.byStatus.pending);
      setUserSummary(usersResponse.summary);
      setActiveSessionCount(sessionsResponse.summary.active);
    } catch (loadError) {
      setError(serviceAccountErrorMessage(loadError, i18n.t("aipControl.experience.loadFailed")));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadPlatformExperience();
  }, [canRead]);

  const rows = useMemo(() => {
    if (!runtime) return [];
    const runtimeRows: PlatformExperienceRow[] = [
      ...runtime.sections.map((section) => runtimeAssetRow({
        description: localizedText(section.description, i18n.locale) ?? section.section ?? section.category ?? section.id,
        icon: iconForRuntimeAsset(section.icon, "layout"),
        id: `section-${section.id}`,
        kind: "navigation",
        status: i18n.t("aipControl.experience.state.ready"),
        tags: [section.section ?? "", section.category ?? "", section.tone ?? ""],
        title: localizedText(section.label, i18n.locale) ?? section.id
      })),
      ...runtime.applications.map((application) => runtimeAssetRow({
        description: localizedText(application.description, i18n.locale) ?? application.section ?? application.category ?? application.id,
        icon: iconForRuntimeAsset(application.icon, "application"),
        id: `application-${application.id}`,
        kind: "application",
        status: i18n.t("aipControl.experience.state.ready"),
        tags: [application.section ?? "", application.category ?? "", application.tone ?? ""],
        title: localizedText(application.label, i18n.locale) ?? application.id
      })),
      ...runtime.homeActions.map((action) => runtimeAssetRow({
        description: localizedText(action.description, i18n.locale) ?? localizedText(action.buttonLabel, i18n.locale) ?? action.id,
        icon: iconForRuntimeAsset(action.icon, "play"),
        id: `action-${action.id}`,
        kind: "action",
        status: i18n.t("aipControl.experience.state.ready"),
        tags: [action.section ?? "", action.tone ?? "", action.action ?? ""],
        title: localizedText(action.title, i18n.locale) ?? action.id
      })),
      ...runtime.scenarioAssets.map((scenario) => runtimeAssetRow({
        description: localizedText(scenario.description, i18n.locale) ?? scenario.scenarioId,
        icon: "timeline-line-chart",
        id: `scenario-${scenario.id}`,
        kind: "scenario",
        status: i18n.t("aipControl.experience.state.ready"),
        tags: [scenario.category ?? "", scenario.section ?? "", ...(scenario.requiredToolboxes ?? [])],
        title: localizedText(scenario.name, i18n.locale) ?? scenario.id
      })),
      ...modules.map((module) => moduleExperienceRow(module, i18n)),
      ...approvals.filter((approval) => approval.status === "pending").map((approval) => approvalExperienceRow(approval, i18n))
    ];
    return runtimeRows.sort((left, right) => experienceStateRank(left.state) - experienceStateRank(right.state) || left.title.localeCompare(right.title));
  }, [approvals, i18n, modules, runtime]);

  const visibleRows = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (filter === "navigation" && row.kind !== "navigation") return false;
      if (filter === "applications" && row.kind !== "application" && row.kind !== "scenario") return false;
      if (filter === "actions" && row.kind !== "action") return false;
      if (filter === "governance" && row.kind !== "module" && row.kind !== "approval") return false;
      return !normalizedQuery || row.searchText.toLowerCase().includes(normalizedQuery);
    });
  }, [filter, query, rows]);

  const activeUsers = userSummary.active;
  const activeSessions = activeSessionCount;
  const pendingApprovals = pendingApprovalCount;
  const attentionRows = rows.filter((row) => row.state !== "ready").length;
  const filterOptions: Array<{ id: PlatformExperienceFilter; label: string; count: number }> = [
    { id: "all", label: i18n.t("aipControl.experience.filter.all"), count: rows.length },
    { id: "navigation", label: i18n.t("aipControl.experience.filter.navigation"), count: rows.filter((row) => row.kind === "navigation").length },
    { id: "applications", label: i18n.t("aipControl.experience.filter.applications"), count: rows.filter((row) => row.kind === "application" || row.kind === "scenario").length },
    { id: "actions", label: i18n.t("aipControl.experience.filter.actions"), count: rows.filter((row) => row.kind === "action").length },
    { id: "governance", label: i18n.t("aipControl.experience.filter.governance"), count: rows.filter((row) => row.kind === "module" || row.kind === "approval").length }
  ];

  function exportExperienceCsv() {
    const blob = new Blob([buildExperienceRowsCsv(visibleRows)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `control-panel-platform-experience-${dateSlug(new Date())}.csv`;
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
            <h1>{i18n.t("aipControl.experience.title")}</h1>
            <p>{i18n.t("aipControl.experience.subtitle")}</p>
          </div>
          <Button icon="refresh" loading={loading} disabled={!canRead} onClick={() => void loadPlatformExperience()}>
            {i18n.t("common.refresh")}
          </Button>
        </div>
      </header>
      <div className="control-panel-home-body">
        {!canRead ? (
          <Callout intent={Intent.WARNING} title={i18n.t("aipControl.experience.permissionTitle")}>
            {i18n.t("aipControl.experience.permissionDescription")}
          </Callout>
        ) : null}
        {error ? <Callout intent={Intent.DANGER} title={i18n.t("aipControl.experience.errorTitle")}>{error}</Callout> : null}

        <section className="control-panel-service-metrics" aria-label={i18n.t("aipControl.experience.metrics")}>
          <div><strong>{runtime?.sections.length ?? 0}</strong><span>{i18n.t("aipControl.experience.navigation")}</span></div>
          <div><strong>{runtime?.applications.length ?? 0}</strong><span>{i18n.t("aipControl.experience.applications")}</span></div>
          <div><strong>{activeUsers}</strong><span>{i18n.t("aipControl.experience.activeUsers")}</span></div>
          <div><strong>{activeSessions}</strong><span>{i18n.t("aipControl.experience.activeSessions")}</span></div>
        </section>

        <section className="control-panel-home-panel">
          <header>
            <div>
              <h2>{i18n.t("aipControl.experience.posture")}</h2>
              <p>{i18n.t("aipControl.experience.postureDescription")}</p>
            </div>
            <span>{runtime?.generatedAt ? compactDateTimeLabel(runtime.generatedAt) : i18n.t("common.notAvailable")}</span>
          </header>
          <div className="aip-control-experience-posture-grid">
            <ExperiencePostureCard icon="layout" label={i18n.t("aipControl.experience.workspace")} value={runtime ? localizedText(runtime.shell.workspaceName, i18n.locale) ?? runtime.id : i18n.t("common.notAvailable")} intent={runtime ? Intent.SUCCESS : Intent.NONE} />
            <ExperiencePostureCard icon="application" label={i18n.t("aipControl.experience.assetPacks")} value={runtime?.assetPacks.length ?? 0} intent={runtime?.assetPacks.length ? Intent.SUCCESS : Intent.NONE} />
            <ExperiencePostureCard icon="play" label={i18n.t("aipControl.experience.homeActions")} value={runtime?.homeActions.length ?? 0} intent={runtime?.homeActions.length ? Intent.SUCCESS : Intent.WARNING} />
            <ExperiencePostureCard icon="timeline-line-chart" label={i18n.t("aipControl.experience.scenarios")} value={runtime?.scenarioAssets.length ?? 0} intent={runtime?.scenarioAssets.length ? Intent.SUCCESS : Intent.NONE} />
            <ExperiencePostureCard icon="shield" label={i18n.t("aipControl.experience.attention")} value={attentionRows} intent={attentionRows ? Intent.WARNING : Intent.SUCCESS} />
            <ExperiencePostureCard icon="endorsed" label={i18n.t("aipControl.experience.pendingApprovals")} value={pendingApprovals} intent={pendingApprovals ? Intent.WARNING : Intent.SUCCESS} />
          </div>
        </section>

        <Card className="aip-control-experience-toolbar">
          <FormGroup label={i18n.t("common.search")} labelFor="control-panel-experience-search">
            <InputGroup
              id="control-panel-experience-search"
              leftIcon="search"
              placeholder={i18n.t("aipControl.experience.searchPlaceholder")}
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
            />
          </FormGroup>
          <FormGroup label={i18n.t("aipControl.experience.filterLabel")} labelFor="control-panel-experience-filter">
            <HTMLSelect id="control-panel-experience-filter" fill value={filter} onChange={(event) => setFilter(event.currentTarget.value as PlatformExperienceFilter)}>
              {filterOptions.map((option) => (
                <option key={option.id} value={option.id}>{option.label} ({option.count})</option>
              ))}
            </HTMLSelect>
          </FormGroup>
          <Button icon="download" disabled={!visibleRows.length} onClick={exportExperienceCsv}>
            {i18n.t("aipControl.experience.download")}
          </Button>
        </Card>

        <section className="control-panel-home-panel">
          <header>
            <h2>{i18n.t("aipControl.experience.surfaceMap")}</h2>
            <span>{i18n.t("aipControl.experience.visibleCount", { count: visibleRows.length })}</span>
          </header>
          {loading ? (
            <div className="aip-control-experience-loading"><Spinner size={24} />{i18n.t("common.loading")}</div>
          ) : visibleRows.length ? (
            <div className="aip-control-experience-list">
              {visibleRows.map((row) => (
                <Card className="aip-control-experience-row" key={row.id}>
                  <span className="control-panel-task-card-icon"><Icon icon={row.icon} /></span>
                  <span>
                    <strong>{row.title}</strong>
                    <em>{row.description}</em>
                    <small>{row.kind} / {row.status}</small>
                  </span>
                  <Tag minimal intent={experienceStateIntent(row.state)}>{experienceStateLabel(row.state, i18n)}</Tag>
                  <div className="aip-control-experience-tags">
                    {row.details.slice(0, 3).map((detail) => <Tag key={detail} minimal>{detail}</Tag>)}
                    {row.tags.slice(0, 4).map((tag) => <Tag key={tag} minimal intent={Intent.PRIMARY}>{tag}</Tag>)}
                  </div>
                </Card>
              ))}
            </div>
          ) : (
            <NonIdealState icon="layout-grid" title={i18n.t("aipControl.experience.empty")} description={i18n.t("aipControl.experience.emptyDescription")} />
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

function buildExperienceRowsCsv(rows: PlatformExperienceRow[]): string {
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

function runtimeAssetRow(input: {
  description: string;
  icon: IconName;
  id: string;
  kind: PlatformExperienceRow["kind"];
  status: string;
  tags: string[];
  title: string;
}): PlatformExperienceRow {
  return {
    id: input.id,
    description: input.description,
    details: input.tags.filter(Boolean),
    icon: input.icon,
    kind: input.kind,
    searchText: `${input.id} ${input.title} ${input.description} ${input.kind} ${input.status} ${input.tags.join(" ")}`,
    state: "ready",
    status: input.status,
    tags: input.tags.filter(Boolean),
    title: input.title
  };
}

function moduleExperienceRow(module: ControlPanelModuleDescriptor, i18n: ReturnType<typeof useI18n>): PlatformExperienceRow {
  const state: PlatformExperienceRowState = module.status === "disabled" ? "blocked" : module.status === "ready" ? "ready" : "attention";
  return {
    id: `module-${module.moduleId}`,
    description: module.description,
    details: [module.route, ...module.capabilityIds],
    icon: "control",
    kind: "module",
    searchText: `${module.moduleId} ${module.title} ${module.description} ${module.category} ${module.status} ${module.route} ${module.tags.join(" ")}`,
    state,
    status: module.status,
    tags: [module.category, ...module.tags],
    title: module.title || i18n.t("aipControl.experience.module")
  };
}

function approvalExperienceRow(approval: ControlPanelApprovalRecord, i18n: ReturnType<typeof useI18n>): PlatformExperienceRow {
  return {
    id: `approval-${approval.approvalId}`,
    description: approval.summary || approval.moduleId,
    details: [approval.moduleId, ...(approval.notes ?? [])],
    icon: "endorsed",
    kind: "approval",
    searchText: `${approval.approvalId} ${approval.moduleId} ${approval.title} ${approval.status} ${approval.summary ?? ""} ${(approval.notes ?? []).join(" ")}`,
    state: approval.status === "rejected" ? "blocked" : "attention",
    status: approval.status,
    tags: ["approval", approval.moduleId, approval.requestedBy ?? i18n.t("status.unknown")],
    title: approval.title
  };
}

function ExperiencePostureCard({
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
    <Card className={`aip-control-experience-posture-card is-${intent}`}>
      <Icon icon={icon} />
      <span>{label}</span>
      <strong>{value}</strong>
    </Card>
  );
}

function iconForRuntimeAsset(icon: string, fallback: IconName): IconName {
  if (icon === "applications") return "applications";
  if (icon === "database") return "database";
  if (icon === "diagram-tree") return "diagram-tree";
  if (icon === "folder-open") return "folder-open";
  if (icon === "grid") return "grid";
  if (icon === "layout-grid") return "layout-grid";
  if (icon === "learning") return "learning";
  if (icon === "play") return "play";
  if (icon === "shield") return "shield";
  if (icon === "timeline-line-chart") return "timeline-line-chart";
  return fallback;
}

function experienceStateIntent(state: PlatformExperienceRowState): Intent {
  if (state === "blocked") return Intent.DANGER;
  if (state === "attention") return Intent.WARNING;
  return Intent.SUCCESS;
}

function experienceStateLabel(state: PlatformExperienceRowState, i18n: ReturnType<typeof useI18n>): string {
  if (state === "blocked") return i18n.t("aipControl.experience.state.blocked");
  if (state === "attention") return i18n.t("aipControl.experience.state.attention");
  return i18n.t("aipControl.experience.state.ready");
}

function experienceStateRank(state: PlatformExperienceRowState): number {
  if (state === "blocked") return 0;
  if (state === "attention") return 1;
  return 2;
}
