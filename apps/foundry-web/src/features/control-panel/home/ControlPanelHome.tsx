import { Button, Callout, Card, Icon, InputGroup, Intent, Tag } from "@blueprintjs/core";
import type { KeyboardEvent, ReactNode } from "react";
import { useEffect, useState } from "react";
import type { SectionId, ControlPanelModuleDescriptor } from "../../../shared/types";
import { useI18n } from "../../../i18n/context";
import { ControlPanelModuleRegistryStatus, decorateControlPanelTasksWithModules } from "../modules/ModuleSettings";
import { compactDateTimeLabel } from "../shared/utils";
import type { ControlPanelFavoriteView, ControlPanelTask, ControlPanelTaskGroup, ControlPanelView } from "../shared/types";
import {
  controlPanelDirectoryGroups,
  controlPanelSettingGroups,
  filterControlPanelDirectoryGroups
} from "./ControlPanelHomeModel";
import { ControlPanelNav } from "./ControlPanelNav";

export { controlPanelSettingGroups } from "./ControlPanelHomeModel";

function activateInteractiveCard(event: KeyboardEvent<HTMLElement>, onOpen?: () => void) {
  if (!onOpen || (event.key !== "Enter" && event.key !== " ")) return;
  event.preventDefault();
  onOpen();
}

export function ControlPanelHome({
  aipEnabled,
  defaultModelName,
  enabledModelCount,
  modules,
  modulesGeneratedAt,
  onNavigate,
  onOpenActionRegistry,
  onOpenAllSettings,
  onOpenAipSettings,
  onOpenAuditLog,
  onOpenAuthentication,
  onOpenSessionManagement,
  onOpenCodeWorkbook,
  onOpenContentSecurityPolicy,
  onOpenContactInformation,
  onOpenDataConnection,
  onOpenEmailSettings,
  onOpenFoundrySuite,
  onOpenGovernance,
  onOpenLogicGovernance,
  onOpenLongTurnMemory,
  onOpenModelingObjective,
  onOpenNetworkEgress,
  onOpenObjectDatabases,
  onOpenOrganizationPermissions,
  onOpenPlatformExperience,
  onOpenResourceManagement,
  onOpenRegisteredModels,
  onOpenServiceAccounts,
  onOpenSimulationPlanning,
  onOpenToolboxRegistry,
  onOpenUserActivityMetrics
}: {
  aipEnabled: boolean;
  defaultModelName: string;
  enabledModelCount: number;
  modules: ControlPanelModuleDescriptor[];
  modulesGeneratedAt: string | null;
  onNavigate: (section: SectionId) => void;
  onOpenActionRegistry: () => void;
  onOpenAllSettings: () => void;
  onOpenAipSettings: () => void;
  onOpenAuditLog: () => void;
  onOpenAuthentication: () => void;
  onOpenSessionManagement: () => void;
  onOpenCodeWorkbook: () => void;
  onOpenContentSecurityPolicy: () => void;
  onOpenContactInformation: () => void;
  onOpenDataConnection: () => void;
  onOpenEmailSettings: () => void;
  onOpenFoundrySuite: () => void;
  onOpenGovernance: () => void;
  onOpenLogicGovernance: () => void;
  onOpenLongTurnMemory: () => void;
  onOpenModelingObjective: () => void;
  onOpenNetworkEgress: () => void;
  onOpenObjectDatabases: () => void;
  onOpenOrganizationPermissions: () => void;
  onOpenPlatformExperience: () => void;
  onOpenResourceManagement: () => void;
  onOpenRegisteredModels: () => void;
  onOpenServiceAccounts: () => void;
  onOpenSimulationPlanning: () => void;
  onOpenToolboxRegistry: () => void;
  onOpenUserActivityMetrics: () => void;
}) {
  const i18n = useI18n();
  const settingGroups = controlPanelSettingGroups({
    aipEnabled,
    defaultModelName,
    enabledModelCount,
    i18n,
    modules,
    onNavigate,
    onOpenActionRegistry,
    onOpenAipSettings,
    onOpenAuditLog,
    onOpenAuthentication,
    onOpenSessionManagement,
    onOpenCodeWorkbook,
    onOpenContentSecurityPolicy,
    onOpenContactInformation,
    onOpenDataConnection,
    onOpenEmailSettings,
    onOpenFoundrySuite,
    onOpenGovernance,
    onOpenLogicGovernance,
    onOpenLongTurnMemory,
    onOpenModelingObjective,
    onOpenNetworkEgress,
    onOpenObjectDatabases,
    onOpenOrganizationPermissions,
    onOpenPlatformExperience,
    onOpenResourceManagement,
    onOpenRegisteredModels,
    onOpenServiceAccounts,
    onOpenSimulationPlanning,
    onOpenToolboxRegistry,
    onOpenUserActivityMetrics
  });

  return (
    <>
      <div className="control-panel-home-body">
        <ControlPanelGettingStartedPanel
          onOpenAllSettings={onOpenAllSettings}
          onOpenAuthentication={onOpenAuthentication}
          onOpenOrganizationPermissions={onOpenOrganizationPermissions}
        />

        <ControlPanelOverviewPanel
          aipEnabled={aipEnabled}
          defaultModelName={defaultModelName}
          enabledModelCount={enabledModelCount}
          modulesGeneratedAt={modulesGeneratedAt}
          registeredModuleCount={modules.length}
        />

        <ControlPanelManagingPanel groups={settingGroups} onOpenAllSettings={onOpenAllSettings} />
      </div>
    </>
  );
}

function ControlPanelManagingPanel({
  groups,
  onOpenAllSettings
}: {
  groups: ControlPanelTaskGroup[];
  onOpenAllSettings: () => void;
}) {
  const i18n = useI18n();
  return (
    <section className="control-panel-home-panel">
      <header>
        <h2>{i18n.t("aipControl.home.managingTitle")}</h2>
        <Button className="aip-control-home-panel-link" minimal rightIcon="arrow-right" onClick={onOpenAllSettings}>
          {i18n.t("controlPanel.shell.allSettings")}
        </Button>
      </header>
      <div className="aip-control-managing-groups">
        {groups.map((group) => (
          <section className="aip-control-managing-group" key={group.id}>
            <h3>{group.label}</h3>
            <div className="aip-control-home-card-grid">
              {group.tasks.map((task) => (
                <ControlPanelTaskCard card={task} compact key={task.id} />
              ))}
            </div>
          </section>
        ))}
      </div>
    </section>
  );
}

function ControlPanelGettingStartedPanel({
  onOpenAllSettings,
  onOpenAuthentication,
  onOpenOrganizationPermissions
}: {
  onOpenAllSettings: () => void;
  onOpenAuthentication: () => void;
  onOpenOrganizationPermissions: () => void;
}) {
  const i18n = useI18n();
  const enrollmentTasks: ControlPanelTask[] = [
    {
      description: i18n.t("aipControl.home.learnFundamentalsDescription"),
      icon: <Icon icon="learning" />,
      id: "learn-fundamentals",
      status: i18n.t("aipControl.home.statusConfigured"),
      title: i18n.t("aipControl.home.learnFundamentals"),
      onOpen: onOpenAllSettings
    }
  ];
  const organizationTasks: ControlPanelTask[] = [
    {
      description: i18n.t("aipControl.home.manageSuiteDescription"),
      icon: <Icon icon="applications" />,
      id: "manage-suite",
      status: i18n.t("aipControl.home.statusConfigured"),
      title: i18n.t("aipControl.home.manageSuite"),
      onOpen: onOpenAllSettings
    },
    {
      description: i18n.t("aipControl.home.manageUsersPermissionsDescription"),
      icon: <Icon icon="key" />,
      id: "manage-users-permissions",
      status: i18n.t("aipControl.home.statusPolicies"),
      title: i18n.t("aipControl.home.manageUsersPermissions"),
      onOpen: onOpenOrganizationPermissions
    }
  ];

  return (
    <section className="control-panel-home-panel">
      <header>
        <h2>{i18n.t("aipControl.home.gettingStarted")}</h2>
        <span>{i18n.t("aipControl.home.settingUpEnrollment")}</span>
      </header>
      <div className="aip-control-managing-groups">
        <section className="aip-control-managing-group">
          <h3>{i18n.t("aipControl.home.settingUpEnrollment")}</h3>
          <div className="aip-control-home-card-grid">
            {enrollmentTasks.map((task) => (
              <ControlPanelTaskCard card={task} compact key={task.id} />
            ))}
          </div>
        </section>
        <section className="aip-control-managing-group">
          <h3>{i18n.t("aipControl.home.settingUpOrganization")}</h3>
          <div className="aip-control-home-card-grid">
            {organizationTasks.map((task) => (
              <ControlPanelTaskCard card={task} compact key={task.id} />
            ))}
          </div>
        </section>
      </div>
      <Button className="aip-control-home-tour" icon="clean" rightIcon="arrow-right" onClick={onOpenAllSettings}>
        {i18n.t("aipControl.home.takeTour")}
      </Button>
    </section>
  );
}

function ControlPanelOverviewPanel({
  aipEnabled,
  defaultModelName,
  enabledModelCount,
  modulesGeneratedAt,
  registeredModuleCount
}: {
  aipEnabled: boolean;
  defaultModelName: string;
  enabledModelCount: number;
  modulesGeneratedAt: string | null;
  registeredModuleCount: number;
}) {
  const i18n = useI18n();
  return (
    <section className="control-panel-home-panel">
      <header>
        <h2>{i18n.t("aipControl.home.overview")}</h2>
        <span>{modulesGeneratedAt ? i18n.t("aipControl.modules.updatedAt", { time: compactDateTimeLabel(modulesGeneratedAt) }) : i18n.t("aipControl.home.overviewHint")}</span>
      </header>
      <div className="aip-control-overview-grid">
        <div className="aip-control-overview-cell">
          <h3>{i18n.t("aipControl.home.enrollmentDetails")}</h3>
          <strong>{i18n.t("resourceManagement.enrollmentName")}</strong>
          <span>{i18n.t("aipControl.home.enrollmentHost")}</span>
        </div>
        <div className="aip-control-overview-cell">
          <h3>{i18n.t("aipControl.home.organizations")}</h3>
          <strong>{i18n.t("app.title")}</strong>
          <span>{i18n.t("workspace.configuration")}</span>
        </div>
        <div className="aip-control-overview-cell">
          <h3>{i18n.t("aipControl.summaryAipStatus")}</h3>
          <strong>{aipEnabled ? i18n.t("aipControl.enabled") : i18n.t("aipControl.disabled")}</strong>
          <span>{defaultModelName}</span>
        </div>
        <div className="aip-control-overview-cell">
          <h3>{i18n.t("aipControl.home.settingsModules")}</h3>
          <strong>{registeredModuleCount}</strong>
          <span>{i18n.t("aipControl.home.settingsModulesHint", { count: enabledModelCount })}</span>
        </div>
      </div>
    </section>
  );
}

export function ControlPanelAllSettings({
  aipEnabled,
  canReadModules,
  defaultModelName,
  enabledModelCount,
  modules,
  modulesError,
  modulesGeneratedAt,
  modulesLoading,
  onNavigate,
  onOpenActionRegistry,
  onOpenAipSettings,
  onOpenAuditLog,
  onOpenAuthentication,
  onOpenSessionManagement,
  onOpenCodeWorkbook,
  onOpenContentSecurityPolicy,
  onOpenContactInformation,
  onOpenDataConnection,
  onOpenEmailSettings,
  onOpenFoundrySuite,
  onOpenGovernance,
  onOpenLogicGovernance,
  onOpenLongTurnMemory,
  onOpenModelingObjective,
  onOpenNetworkEgress,
  onOpenObjectDatabases,
  onOpenModule,
  onOpenOrganizationPermissions,
  onOpenPlatformExperience,
  onOpenResourceManagement,
  onOpenRegisteredModels,
  onRefreshModules,
  onOpenServiceAccounts,
  onOpenSimulationPlanning,
  onOpenToolboxRegistry,
  onOpenUserActivityMetrics
}: {
  aipEnabled: boolean;
  canReadModules: boolean;
  defaultModelName: string;
  enabledModelCount: number;
  modules: ControlPanelModuleDescriptor[];
  modulesError: string | null;
  modulesGeneratedAt: string | null;
  modulesLoading: boolean;
  onNavigate: (section: SectionId) => void;
  onOpenActionRegistry: () => void;
  onOpenAipSettings: () => void;
  onOpenAuditLog: () => void;
  onOpenAuthentication: () => void;
  onOpenSessionManagement: () => void;
  onOpenCodeWorkbook: () => void;
  onOpenContentSecurityPolicy: () => void;
  onOpenContactInformation: () => void;
  onOpenDataConnection: () => void;
  onOpenEmailSettings: () => void;
  onOpenFoundrySuite: () => void;
  onOpenGovernance: () => void;
  onOpenLogicGovernance: () => void;
  onOpenLongTurnMemory: () => void;
  onOpenModelingObjective: () => void;
  onOpenNetworkEgress: () => void;
  onOpenObjectDatabases: () => void;
  onOpenModule: (moduleId: string) => void;
  onOpenOrganizationPermissions: () => void;
  onOpenPlatformExperience: () => void;
  onOpenResourceManagement: () => void;
  onOpenRegisteredModels: () => void;
  onRefreshModules: () => void;
  onOpenServiceAccounts: () => void;
  onOpenSimulationPlanning: () => void;
  onOpenToolboxRegistry: () => void;
  onOpenUserActivityMetrics: () => void;
}) {
  const i18n = useI18n();
  const [query, setQuery] = useState("");
  const directoryGroups = controlPanelDirectoryGroups({
    aipEnabled,
    canReadModules,
    defaultModelName,
    enabledModelCount,
    i18n,
    modules,
    onNavigate,
    onOpenActionRegistry,
    onOpenAipSettings,
    onOpenAuditLog,
    onOpenAuthentication,
    onOpenSessionManagement,
    onOpenCodeWorkbook,
    onOpenContentSecurityPolicy,
    onOpenContactInformation,
    onOpenDataConnection,
    onOpenEmailSettings,
    onOpenFoundrySuite,
    onOpenGovernance,
    onOpenLogicGovernance,
    onOpenLongTurnMemory,
    onOpenModelingObjective,
    onOpenNetworkEgress,
    onOpenObjectDatabases,
    onOpenOrganizationPermissions,
    onOpenPlatformExperience,
    onOpenResourceManagement,
    onOpenRegisteredModels,
    onOpenModule,
    onOpenServiceAccounts,
    onOpenSimulationPlanning,
    onOpenToolboxRegistry,
    onOpenUserActivityMetrics
  });
  const visibleGroups = filterControlPanelDirectoryGroups(directoryGroups, query);

  return (
    <>
      <header className="control-panel-home-header">
        <div className="control-panel-home-heading">
          <div>
            <h1>{i18n.t("aipControl.home.allSettingsTitle")}</h1>
            <p>{i18n.t("aipControl.home.allSettingsHint")}</p>
          </div>
          <InputGroup
            aria-label={i18n.t("aipControl.home.searchPlaceholder")}
            className="aip-control-directory-search"
            leftIcon="search"
            placeholder={i18n.t("aipControl.home.searchPlaceholder")}
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
          />
        </div>
      </header>
      <div className="control-panel-home-body">
        <ControlPanelModuleRegistryStatus
          canReadModules={canReadModules}
          error={modulesError}
          generatedAt={modulesGeneratedAt}
          loading={modulesLoading}
          moduleCount={modules.length}
          onRefresh={onRefreshModules}
        />
        <section className="control-panel-home-panel aip-control-directory-panel">
          <header>
            <h2>{i18n.t("aipControl.home.allSettingsTitle")}</h2>
            <span>{i18n.t("aipControl.home.allSettingsHint")}</span>
          </header>
          {visibleGroups.length ? (
            <div className="aip-control-directory-groups">
              {visibleGroups.map((group) => (
                <section className="aip-control-directory-group" key={group.id}>
                  <h3>{group.label}</h3>
                  <div className="aip-control-directory-list">
                    {group.tasks.map((task) => (
                      <ControlPanelSettingRow key={task.id} task={task} />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          ) : (
            <p className="control-panel-home-empty">{i18n.t("aipControl.home.noResults")}</p>
          )}
        </section>
      </div>
    </>
  );
}

export function ControlPanelSearch({
  aipEnabled,
  canReadModules,
  defaultModelName,
  enabledModelCount,
  initialQuery,
  modules,
  modulesError,
  modulesGeneratedAt,
  modulesLoading,
  onNavigate,
  onOpenActionRegistry,
  onOpenAipSettings,
  onOpenAuditLog,
  onOpenAuthentication,
  onOpenSessionManagement,
  onOpenCodeWorkbook,
  onOpenContentSecurityPolicy,
  onOpenContactInformation,
  onOpenDataConnection,
  onOpenEmailSettings,
  onOpenFoundrySuite,
  onOpenGovernance,
  onOpenLogicGovernance,
  onOpenLongTurnMemory,
  onOpenModelingObjective,
  onOpenNetworkEgress,
  onOpenObjectDatabases,
  onOpenModule,
  onOpenOrganizationPermissions,
  onOpenPlatformExperience,
  onOpenResourceManagement,
  onOpenRegisteredModels,
  onRefreshModules,
  onOpenServiceAccounts,
  onOpenSimulationPlanning,
  onOpenToolboxRegistry,
  onOpenUserActivityMetrics
}: {
  aipEnabled: boolean;
  canReadModules: boolean;
  defaultModelName: string;
  enabledModelCount: number;
  initialQuery: string;
  modules: ControlPanelModuleDescriptor[];
  modulesError: string | null;
  modulesGeneratedAt: string | null;
  modulesLoading: boolean;
  onNavigate: (section: SectionId) => void;
  onOpenActionRegistry: () => void;
  onOpenAipSettings: () => void;
  onOpenAuditLog: () => void;
  onOpenAuthentication: () => void;
  onOpenSessionManagement: () => void;
  onOpenCodeWorkbook: () => void;
  onOpenContentSecurityPolicy: () => void;
  onOpenContactInformation: () => void;
  onOpenDataConnection: () => void;
  onOpenEmailSettings: () => void;
  onOpenFoundrySuite: () => void;
  onOpenGovernance: () => void;
  onOpenLogicGovernance: () => void;
  onOpenLongTurnMemory: () => void;
  onOpenModelingObjective: () => void;
  onOpenNetworkEgress: () => void;
  onOpenObjectDatabases: () => void;
  onOpenModule: (moduleId: string) => void;
  onOpenOrganizationPermissions: () => void;
  onOpenPlatformExperience: () => void;
  onOpenResourceManagement: () => void;
  onOpenRegisteredModels: () => void;
  onRefreshModules: () => void;
  onOpenServiceAccounts: () => void;
  onOpenSimulationPlanning: () => void;
  onOpenToolboxRegistry: () => void;
  onOpenUserActivityMetrics: () => void;
}) {
  const i18n = useI18n();
  const [query, setQuery] = useState(initialQuery);
  useEffect(() => {
    setQuery(initialQuery);
  }, [initialQuery]);
  const directoryGroups = controlPanelDirectoryGroups({
    aipEnabled,
    canReadModules,
    defaultModelName,
    enabledModelCount,
    i18n,
    modules,
    onNavigate,
    onOpenActionRegistry,
    onOpenAipSettings,
    onOpenAuditLog,
    onOpenAuthentication,
    onOpenSessionManagement,
    onOpenCodeWorkbook,
    onOpenContentSecurityPolicy,
    onOpenContactInformation,
    onOpenDataConnection,
    onOpenEmailSettings,
    onOpenFoundrySuite,
    onOpenGovernance,
    onOpenLogicGovernance,
    onOpenLongTurnMemory,
    onOpenModelingObjective,
    onOpenNetworkEgress,
    onOpenObjectDatabases,
    onOpenOrganizationPermissions,
    onOpenPlatformExperience,
    onOpenResourceManagement,
    onOpenRegisteredModels,
    onOpenModule,
    onOpenServiceAccounts,
    onOpenSimulationPlanning,
    onOpenToolboxRegistry,
    onOpenUserActivityMetrics
  });
  const visibleGroups = filterControlPanelDirectoryGroups(directoryGroups, query);
  const resultCount = visibleGroups.reduce((total, group) => total + group.tasks.length, 0);
  const commonTaskIds = new Set([
    "actions",
    "aip-settings",
    "audit-log",
    "authentication",
    "session-management",
    "code-workbook",
    "content-security-policy",
    "email-settings",
    "foundry-suite",
    "modeling-objective",
    "platform-experience",
    "contact-information",
    "network-egress",
    "control-panel-module-aip-settings",
    "control-panel-module-authentication",
    "control-panel-module-persistence",
    "control-panel-module-runtime-capabilities",
    "control-panel-module-service-accounts",
    "registered-models",
    "service-accounts",
    "simulation-planning",
    "user-activity-metrics"
  ]);
  const commonTasks = directoryGroups
    .flatMap((group) => group.tasks)
    .filter((task) => commonTaskIds.has(task.id))
    .slice(0, 6);

  return (
    <>
      <header className="control-panel-home-header">
        <div className="control-panel-home-heading">
          <div>
            <h1>{i18n.t("aipControl.search.title")}</h1>
            <p>{i18n.t("aipControl.search.subtitle")}</p>
          </div>
          <InputGroup
            aria-label={i18n.t("aipControl.home.searchPlaceholder")}
            autoFocus
            className="aip-control-directory-search"
            leftIcon="search"
            placeholder={i18n.t("aipControl.home.searchPlaceholder")}
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
          />
        </div>
      </header>
      <div className="control-panel-home-body">
        <ControlPanelModuleRegistryStatus
          canReadModules={canReadModules}
          error={modulesError}
          generatedAt={modulesGeneratedAt}
          loading={modulesLoading}
          moduleCount={modules.length}
          onRefresh={onRefreshModules}
        />
        <section className="control-panel-home-panel aip-control-directory-panel">
          <header>
            <h2>{i18n.t("aipControl.search.results")}</h2>
            <span>{i18n.t("aipControl.search.resultCount", { count: resultCount })}</span>
          </header>
          {query.trim() ? (
            visibleGroups.length ? (
              <div className="aip-control-directory-groups">
                {visibleGroups.map((group) => (
                  <section className="aip-control-directory-group" key={group.id}>
                    <h3>{group.label}</h3>
                    <div className="aip-control-directory-list">
                      {group.tasks.map((task) => (
                        <ControlPanelSettingRow key={task.id} task={task} />
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            ) : (
              <p className="control-panel-home-empty">{i18n.t("aipControl.home.noResults")}</p>
            )
          ) : (
            <div className="aip-control-search-empty-state">
              <p>{i18n.t("aipControl.search.emptyPrompt")}</p>
              <section>
                <h3>{i18n.t("aipControl.search.commonSettings")}</h3>
                <div className="aip-control-search-suggestions">
                  {commonTasks.map((task) => (
                    <ControlPanelSettingRow key={task.id} task={task} />
                  ))}
                </div>
              </section>
            </div>
          )}
        </section>
      </div>
    </>
  );
}

function ControlPanelSettingRow({ task }: { task: ControlPanelTask }) {
  const i18n = useI18n();
  const content = (
    <>
      <span className="control-panel-task-card-icon">{task.icon}</span>
      <span className="aip-control-directory-row-text">
        <strong>{task.title}</strong>
        <span>{task.description}</span>
      </span>
      <span className="aip-control-directory-row-status">
        {task.status ? <em>{task.status}</em> : null}
        {task.moduleStatus ? <Tag minimal>{task.moduleStatus}</Tag> : null}
      </span>
      <span className="aip-control-directory-row-action">
        {task.onOpen ? (
          <>
            {i18n.t("aipControl.home.openSetting")}
            <Icon icon="chevron-right" />
          </>
        ) : (
          <Tag minimal>{i18n.t("aipControl.modules.readOnly")}</Tag>
        )}
      </span>
    </>
  );
  if (task.onOpen) {
    return (
      <Card className="aip-control-directory-row" interactive role="button" tabIndex={0} onClick={task.onOpen} onKeyDown={(event) => activateInteractiveCard(event, task.onOpen)}>
        {content}
      </Card>
    );
  }
  return <Card className="aip-control-directory-row">{content}</Card>;
}

function ControlPanelTaskCard({
  card,
  compact = false
}: {
  compact?: boolean;
  card: {
    description: string;
    icon: ReactNode;
    id: string;
    status?: string;
    title: string;
    onOpen?: () => void;
  };
}) {
  const content = (
    <>
      <span className="control-panel-task-card-icon">{card.icon}</span>
      <span className="aip-control-task-card-text">
        <strong>{card.title}</strong>
        <span>{card.description}</span>
        {card.status ? <em>{card.status}</em> : null}
      </span>
      <Icon icon="arrow-right" />
    </>
  );
  if (card.onOpen) {
    return (
      <Card className={`aip-control-task-card${compact ? " is-compact" : ""}`} interactive role="button" tabIndex={0} onClick={card.onOpen} onKeyDown={(event) => activateInteractiveCard(event, card.onOpen)}>
        {content}
      </Card>
    );
  }
  return <Card className={`aip-control-task-card${compact ? " is-compact" : ""}`}>{content}</Card>;
}
