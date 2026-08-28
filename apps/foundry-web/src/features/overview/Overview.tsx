import { Button, Icon, Tag } from "@blueprintjs/core";
import type { WriteProposalApprovalTask } from "#shared/actions";
import type { PlatformApplicationSummary } from "#shared/applications";
import type { I18nApi, MessageKey } from "../../i18n";
import { useI18n } from "../../i18n/context";
import { localizedRuntimeText, runtimeWorkspaceName, sectionFromRuntime, toneFromRuntime } from "../../shared/runtime-ui";
import { sectionDefinition } from "../../shared/section-registry";
import type { FileExplorerRecord, FoundryData, PlatformAuthSessionResponse, RuntimeNavigationAsset, SectionId, Selection } from "../../shared/types";
import { count, matchesQuery } from "../../shared/utils";
import { ProductRailIcon } from "../../components/layout/ProductRailIcon";
import { objectTypeDisplayName, scenarioDisplayName, sourceDescription, sourceDisplayName } from "../../shared/foundry-model";
import { operationalWorkshopBinding } from "../operational-app/model/operationalApplication";
import "./Overview.css";

type HomeTab = "recent" | "files" | "projects";

type HomeRow = {
  id: string;
  icon: string;
  name: string;
  detail?: string;
  updated: string;
  tab: HomeTab;
  section: SectionId;
  payload: unknown;
  selectionType?: string;
};

type RecommendedApp = {
  icon: string;
  labelKey: MessageKey;
  tone: HomeTone;
  section: SectionId;
};

type HomeRecommendedApp = {
  id: string;
  icon: string;
  label: string;
  tone: HomeTone;
  section: SectionId;
};

type HomeTone = "blue" | "teal" | "orange" | "green" | "amber" | "purple" | "indigo" | "cyan";
const homeTones: readonly HomeTone[] = ["blue", "teal", "orange", "green", "amber", "purple", "indigo", "cyan"];

const fallbackRecommendedApps: RecommendedApp[] = [
  { icon: "folder-open", labelKey: "home.appProjectsFiles", tone: "blue", section: "files" },
  { icon: "database", labelKey: "section.dataConnection.label", tone: "orange", section: "dataConnection" },
  { icon: "flow-linear", labelKey: "home.appPipelineBuilder", tone: "teal", section: "pipeline" },
  { icon: "timeline-line-chart", labelKey: "home.appContour", tone: "amber", section: "analysis" },
  { icon: "cube", labelKey: "home.appOntologyManager", tone: "cyan", section: "ontology" },
  { icon: "layout", labelKey: "home.appWorkshop", tone: "purple", section: "workshop" },
  { icon: "robot", labelKey: "section.agentStudio.label", tone: "indigo", section: "agentStudio" },
  { icon: "data-lineage", labelKey: "home.appAipLogic", tone: "indigo", section: "aipLogic" },
  { icon: "code", labelKey: "section.code.label", tone: "green", section: "code" }
];

export function Overview({
  authSession,
  data,
  projectContext,
  query,
  onAssistOpen,
  onNavigate,
  onSelect
}: {
  authSession: PlatformAuthSessionResponse | null;
  data: FoundryData;
  projectContext: FileExplorerRecord | null;
  query: string;
  onAssistOpen: () => void;
  onNavigate: (section: SectionId) => void;
  onSelect: (selection: Selection) => void;
}) {
  const i18n = useI18n();
  const rows = projectContext ? buildHomeRows(data, i18n, projectContext) : [];
  const workspaceName = runtimeWorkspaceName(data.runtime, i18n);
  const accountName = authSessionDisplayName(authSession) ?? workspaceName;
  const homeRecommendedApps = buildRecommendedApps(data.runtime?.applications ?? [], i18n);
  const filteredRows = rows
    .filter((row) => matchesQuery(query, row.name, row.detail ?? ""))
    .slice(0, 8);
  const workItems = filteredRows.length ? filteredRows : rows.slice(0, 8);

  function openRow(row: HomeRow) {
    onSelect({ type: row.selectionType ?? (row.tab === "projects" ? "workspaceProject" : "homeResource"), id: row.id, payload: row.payload });
    onNavigate(row.section);
  }

  return (
    <div className="overview-page">
      <section className="overview-hero" aria-label={i18n.t("home.ariaHome")}>
        <div className="overview-hero__copy">
          <span>{i18n.t("home.notionalStrip")}</span>
          <h1>{i18n.t("home.welcomeNamed", { name: accountName })}</h1>
          <p>{i18n.t("section.overview.description")}</p>
        </div>
        <PlatformFlowIllustration />
      </section>

      <section className="overview-command-grid" aria-label={i18n.t("home.gettingStartedAria")}>
        <button className="overview-command overview-command--primary" type="button" onClick={() => onNavigate("files")}>
          <span>{i18n.t("home.gettingStartedAria")}</span>
          <strong>{i18n.t("home.actionGetStartedTitle")}</strong>
          <small>{i18n.t("home.actionGetStartedHint")}</small>
          <span className="overview-command__footer">
            <CarbonPictogram kind="folder" />
            <Icon icon="arrow-right" />
          </span>
        </button>
        <button className="overview-command overview-command--install" type="button" onClick={() => onNavigate("marketplace")}>
          <span>{i18n.t("section.marketplace.label")}</span>
          <strong>{i18n.t("home.actionInstallTitle")}</strong>
          <small>{i18n.t("home.actionInstallHint")}</small>
          <span className="overview-command__footer">
            <CarbonPictogram kind="data" />
            <Icon icon="arrow-right" />
          </span>
        </button>
        <button className="overview-command overview-command--community" type="button" onClick={onAssistOpen}>
          <span>{i18n.t("home.assistTitle")}</span>
          <strong>{i18n.t("home.actionHelpTitle")}</strong>
          <small>{i18n.t("home.actionHelpHint")}</small>
          <span className="overview-command__footer">
            <CarbonPictogram kind="ai" />
            <Icon icon="arrow-right" />
          </span>
        </button>
      </section>

      <section className="overview-workbench">
        <div className="overview-section-heading overview-section-heading--files">
          <span>{i18n.t("primary.recent")}</span>
          <h2>{i18n.t("home.tableFileName")}</h2>
        </div>
        <div className="overview-section-heading overview-section-heading--apps">
          <span>{i18n.t("home.recommendedApplications")}</span>
          <h2>{i18n.t("home.viewAll")}</h2>
        </div>

        <div className="overview-table" role="table" aria-label={i18n.t("primary.recent")}>
          {projectContext ? (
            <>
              <div className="overview-table__head" role="row">
                <span role="columnheader">{i18n.t("home.tableFileName")}</span>
                <span role="columnheader">{i18n.t("section.overview.label")}</span>
                <span role="columnheader">{i18n.t("home.tableLastUpdated")}</span>
              </div>
              {workItems.map((row) => (
                <button className="overview-row" key={row.id} type="button" role="row" onClick={() => openRow(row)}>
                  <span className="overview-row__name" role="cell">
                    <Icon icon={row.icon as never} />
                    <span>
                      <strong>{row.name}</strong>
                      {row.detail ? <small>{row.detail}</small> : null}
                    </span>
                  </span>
                  <span role="cell"><Tag minimal>{row.section}</Tag></span>
                  <span role="cell">{row.updated}</span>
                </button>
              ))}
              {workItems.length ? null : (
                <div className="overview-table__empty" role="row">
                  <Icon icon="search" />
                  <strong>{i18n.t("home.noMatchingResources")}</strong>
                </div>
              )}
            </>
          ) : (
            <div className="overview-table__empty overview-table__empty--project" role="row">
              <Icon icon="folder-open" />
              <strong>{i18n.t("sqlStudio.noProjectSelected")}</strong>
              <p>{i18n.t("home.projectRequiredDescription")}</p>
              <Button icon="folder-open" minimal onClick={() => onNavigate("files")}>{i18n.t("sqlStudio.selectProject")}</Button>
            </div>
          )}
        </div>

        <div className="overview-apps">
          {homeRecommendedApps.slice(0, 8).map((app) => (
            <button key={app.id} className={`overview-app tone-${app.tone}`} type="button" onClick={() => onNavigate(app.section)}>
              <span className="overview-app__label">{app.label}</span>
              <span className="overview-app__icon" aria-hidden="true">
                <HomeApplicationIcon section={app.section} />
              </span>
              <span className="overview-app__footer" aria-hidden="true">
                <Icon icon="arrow-right" />
              </span>
            </button>
          ))}
        </div>
        <div className="overview-support">
          <span>{i18n.t("home.assistTitle")}</span>
          <p>{i18n.t("home.assistDescription")}</p>
          <Button icon="chat" onClick={onAssistOpen}>{i18n.t("home.openAssist")}</Button>
        </div>
      </section>
    </div>
  );
}

function buildRecommendedApps(
  runtimeApps: RuntimeNavigationAsset[],
  i18n: I18nApi
): HomeRecommendedApp[] {
  const apps = runtimeApps
    .slice()
    .sort((left, right) => (left.order ?? 0) - (right.order ?? 0))
    .map((app) => {
      const section = sectionFromRuntime(app.section);
      if (!section) return null;
      const label = i18n.t(sectionDefinition(section).labelKey) ?? localizedRuntimeText(app.label, i18n.locale);
      return {
        id: app.id,
        icon: app.icon,
        label,
        tone: toneFromRuntime(app.tone, homeTones, "blue"),
        section
      };
    })
    .filter((app): app is HomeRecommendedApp => Boolean(app));

  if (apps.length) return apps;
  return fallbackRecommendedApps.map((app) => ({
    id: app.labelKey,
    icon: app.icon,
    label: i18n.t(app.labelKey),
    tone: app.tone,
    section: app.section
  }));
}

function authSessionDisplayName(authSession: PlatformAuthSessionResponse | null): string | null {
  const user = authSession?.user;
  return user?.displayName?.trim() || user?.username?.trim() || user?.email?.trim() || authSession?.principal?.displayName?.trim() || null;
}

export function buildRecentOperationalApplications(
  applications: PlatformApplicationSummary[],
  preferredApplicationId?: string | null
): PlatformApplicationSummary[] {
  const operationalApplications = applications
    .filter((application) => Boolean(operationalWorkshopBinding(application)))
    .sort((left, right) => Date.parse(right.updatedAt ?? right.publishedAt) - Date.parse(left.updatedAt ?? left.publishedAt));
  const preferredApplication = preferredApplicationId
    ? operationalApplications.find((application) => application.applicationId === preferredApplicationId)
    : undefined;
  return preferredApplication ? [preferredApplication] : operationalApplications.slice(0, 1);
}

export function operationalApplicationForApprovalTask(
  applications: PlatformApplicationSummary[],
  task: Pick<WriteProposalApprovalTask, "projectId" | "resourceId" | "resourceType" | "actionTypeId">
): PlatformApplicationSummary | null {
  const candidates = applications.filter((application) => {
    const binding = operationalWorkshopBinding(application);
    return Boolean(
      binding
      && (!task.projectId || binding.projectId === task.projectId)
      && (!task.actionTypeId || application.references.actionTypes.includes(task.actionTypeId))
    );
  });
  const scopedMatch = task.resourceId || task.resourceType
    ? candidates.find((application) => {
        const binding = operationalWorkshopBinding(application)!;
        return (!task.resourceId || binding.resourceId === task.resourceId)
          && (!task.resourceType || binding.resourceType === task.resourceType);
      })
    : undefined;
  return scopedMatch ?? (candidates.length === 1 ? candidates[0]! : null);
}

export type HomeOperationalApplicationsState = "project_required" | "loading" | "empty" | "ready";

export function homeOperationalApplicationsState(
  hasProjectContext: boolean,
  applicationRegistry: FoundryData["applicationRegistry"],
  visibleApplicationCount: number
): HomeOperationalApplicationsState {
  if (!hasProjectContext) return "project_required";
  if (!applicationRegistry) return "loading";
  return visibleApplicationCount > 0 ? "ready" : "empty";
}

function HomeApplicationIcon({ section }: { section: SectionId }) {
  if (section === "agentStudio") return <Icon className="home-app-robot-icon" icon="application" />;

  const iconBySection: Partial<Record<SectionId, string>> = {
    controlPanel: "cog",
    aipLogic: "data-lineage",
    analysis: "timeline-line-chart",
    code: "code",
    dataConnection: "database",
    files: "folder-open",
    marketplace: "shop",
    modelStudio: "cube",
    notepad: "document",
    ontology: "graph",
    pipeline: "flow-linear",
    resourceManagement: "timeline-line-chart",
    sqlStudio: "database",
    workshop: "layout"
  };

  return <ProductRailIcon className="overview-app__glyph" icon={iconBySection[section] ?? "applications"} />;
}

function PlatformFlowIllustration() {
  return (
    <svg className="overview-illustration" viewBox="0 0 520 260" aria-hidden="true" focusable="false">
      <path className="overview-illustration__grid" d="M48 210h420M48 150h420M48 90h420M110 36v190M230 36v190M350 36v190M468 36v190" />
      <g className="overview-illustration__tile overview-illustration__tile--blue">
        <rect className="overview-illustration__shape overview-illustration__shape--square" x="78" y="118" width="96" height="96" />
      </g>
      <g className="overview-illustration__tile overview-illustration__tile--teal">
        <rect className="overview-illustration__shape overview-illustration__shape--rectangle" x="246" y="62" width="154" height="94" />
      </g>
      <g className="overview-illustration__tile overview-illustration__tile--gray">
        <circle className="overview-illustration__shape overview-illustration__shape--circle" cx="404" cy="190" r="48" />
      </g>
      <path className="overview-illustration__flow" d="M62 178c54-82 107-98 160-48c62 60 122 51 182-27c25-32 53-48 86-50" />
    </svg>
  );
}

function CarbonPictogram({ kind }: { kind: string }) {
  return (
    <svg className="carbon-pictogram" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      {kind === "folder" ? (
        <>
          <path d="M6 15h14l4 5h18v20H6z" />
          <path d="M6 20h36" />
          <path d="M14 30h20" />
        </>
      ) : kind === "data" ? (
        <>
          <ellipse cx="24" cy="12" rx="15" ry="6" />
          <path d="M9 12v22c0 3.3 6.7 6 15 6s15-2.7 15-6V12" />
          <path d="M9 23c0 3.3 6.7 6 15 6s15-2.7 15-6" />
          <path d="M9 34c0 3.3 6.7 6 15 6s15-2.7 15-6" />
        </>
      ) : (
        <>
          <rect x="13" y="13" width="22" height="22" rx="2" />
          <path d="M18 8v5M24 8v5M30 8v5M18 35v5M24 35v5M30 35v5M8 18h5M8 24h5M8 30h5M35 18h5M35 24h5M35 30h5" />
          <path d="M19 26l3-7 3 7M20 24h4M29 19v7" />
        </>
      )}
    </svg>
  );
}

export function buildHomeRows(data: FoundryData, i18n: I18nApi, projectContext?: FileExplorerRecord | null): HomeRow[] {
  const generatedAt = data.foundryConfig?.generatedAt ?? new Date().toISOString();
  const workspaceName = runtimeWorkspaceName(data.runtime, i18n);
  const currentProjectName = projectContext?.name ?? workspaceName;
  const currentProjectDetail = projectContext?.description || projectContext?.portfolio || i18n.t("home.rowOperatingLayerDetail");
  const presetDescription = localizedRuntimeText(data.runtime?.preset.description, i18n.locale) ?? i18n.t("home.rowOperatingLayerDetail");
  const sourceSystemName = localizedRuntimeText(data.runtime?.sourceSystem?.name, i18n.locale) ?? i18n.t("home.rowDataConnectionName");
  const sourceSystemDescription = localizedRuntimeText(data.runtime?.sourceSystem?.description, i18n.locale);
  const rows: HomeRow[] = [
    {
      id: projectContext ? `project-${projectContext.id}` : `project-${data.runtime?.id ?? "workspace"}-operating-layer`,
      icon: projectContext?.icon || "folder-open",
      name: currentProjectName,
      detail: projectContext ? currentProjectDetail : presetDescription,
      updated: relativeTime(projectContext?.lastViewed ?? generatedAt, i18n),
      tab: "projects",
      section: projectContext?.section ?? "files",
      payload: projectContext ?? data.foundryConfig ?? data.health,
      ...(projectContext ? { selectionType: "workspaceProject" } : {})
    },
    {
      id: `file-${data.runtime?.sourceSystem?.id ?? "data"}-connection`,
      icon: "database",
      name: sourceSystemName,
      detail: sourceSystemDescription ?? i18n.t("home.rowSourceMappings", { count: i18n.number(count(data.ontology?.dataSources)) }),
      updated: relativeTime(data.dataConnection?.generatedAt ?? generatedAt, i18n),
      tab: "files",
      section: "sources",
      payload: data.dataConnection ?? data.ontology?.dataSources ?? []
    },
    {
      id: "file-foundry-config-workspace",
      icon: "changes",
      name: i18n.t("home.rowConfigWorkspaceName"),
      detail: i18n.t("home.rowDraftRecords", { count: i18n.number(data.foundryConfig?.summary.total ?? 0) }),
      updated: relativeTime(generatedAt, i18n),
      tab: "files",
      section: "governance",
      payload: data.foundryConfig
    }
  ];

  for (const source of data.ontology?.dataSources?.slice(0, 2) ?? []) {
    rows.push({
      id: `source-${source.id}`,
      icon: "database",
      name: sourceDisplayName(source, i18n),
      detail: sourceDescription(source, i18n) ?? i18n.t("home.rowOntologyDataSource"),
      updated: relativeTime(generatedAt, i18n),
      tab: "files",
      section: "sources",
      payload: source
    });
  }

  for (const objectType of data.ontology?.objectTypes?.slice(0, 3) ?? []) {
    rows.push({
      id: `object-${objectType.id}`,
      icon: "cube",
      name: objectTypeDisplayName(objectType, i18n),
      detail: i18n.t("home.rowProperties", { count: i18n.number(count(objectType.properties)) }),
      updated: relativeTime(generatedAt, i18n),
      tab: "projects",
      section: "ontology",
      payload: objectType
    });
  }

  for (const action of data.actions?.actionTypes?.slice(0, 2) ?? []) {
    rows.push({
      id: `action-${action.id}`,
      icon: "endorsed",
      name: action.title ?? action.name,
      detail: action.description ?? i18n.t("home.rowGovernedActionType"),
      updated: relativeTime(generatedAt, i18n),
      tab: "files",
      section: "ontology",
      payload: action
    });
  }

  for (const app of data.applicationRegistry?.apps?.slice(0, 4) ?? []) {
    rows.push({
      id: app.applicationId,
      icon: app.producer === "agent" ? "chat" : "layout",
      name: app.title,
      detail: i18n.t("home.publishedApplicationDetail", {
        count: i18n.number(app.assetReferences.length)
      }),
      updated: relativeTime(app.publishedAt, i18n),
      tab: "projects",
      section: app.producer === "agent" ? "agentStudio" : "workshop",
      payload: app,
      selectionType: "platformApplication"
    });
  }

  for (const scenario of data.design?.scenarios?.slice(0, 2) ?? []) {
    rows.push({
      id: `scenario-${scenario.id}`,
      icon: "flows",
      name: scenarioDisplayName(scenario),
      detail: scenario.nextAction ?? i18n.t("home.rowConfiguredWorkflow"),
      updated: relativeTime(generatedAt, i18n),
      tab: "projects",
      section: "agentStudio",
      payload: scenario
    });
  }

  for (const toolbox of data.toolboxes?.toolboxes?.slice(0, 2) ?? []) {
    rows.push({
      id: `toolbox-${toolbox.id}`,
      icon: "box",
      name: toolbox.title,
      detail: i18n.t("home.rowRegisteredTools", { count: i18n.number(count(toolbox.toolNames)) }),
      updated: relativeTime(generatedAt, i18n),
      tab: "files",
      section: "agentStudio",
      payload: toolbox
    });
  }

  return rows;
}

function relativeTime(value: string | undefined, i18n: I18nApi): string {
  if (!value) return i18n.t("common.notReported");
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return value;
  const diffMs = Date.now() - time;
  if (diffMs < 60_000) return i18n.t("home.timeJustNow");
  const formatter = new Intl.RelativeTimeFormat(i18n.locale, { numeric: "auto" });
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 60) return formatter.format(-minutes, "minute");
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return formatter.format(-hours, "hour");
  const days = Math.floor(hours / 24);
  if (days < 7) return formatter.format(-days, "day");
  return new Date(time).toLocaleDateString(i18n.locale);
}
