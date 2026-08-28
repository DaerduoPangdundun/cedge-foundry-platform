import { Button } from "@blueprintjs/core";
import type { IconName } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { PlatformAuthSessionResponse } from "../../../shared/types";
import { sessionCanOpenControlPanelView } from "../shared/access";
import type { ControlPanelFavoriteView, ControlPanelView } from "../shared/types";

export function ControlPanelNav({
  activeView,
  authSession,
  favoriteViews,
  onActionRegistry,
  onAllSettings,
  onApprovals,
  onAuditLog,
  onAipSettings,
  onAuthentication,
  onCodeWorkbook,
  onContentSecurityPolicy,
  onContactInformation,
  onDataConnection,
  onEmailSettings,
  onFoundrySuite,
  onGovernance,
  onLogicGovernance,
  onLongTurnMemory,
  onHome,
  onModelingObjective,
  onNetworkEgress,
  onObjectDatabases,
  onOrganizationPermissions,
  onPlatformExperience,
  onPersistence,
  onPluginRegistry,
  onRemoteMarketplaceStores,
  onFoundryProducts,
  onConnectedHubs,
  onResourceManagement,
  onRuntimeCapabilities,
  onSearch,
  onSearchSetting,
  onSessionManagement,
  onServiceAccounts,
  onSimulationPlanning,
  onToolboxRegistry,
  onUserActivityMetrics
}: {
  activeView: ControlPanelView;
  authSession: PlatformAuthSessionResponse | null;
  favoriteViews: ControlPanelFavoriteView[];
  onActionRegistry: () => void;
  onAllSettings: () => void;
  onApprovals: () => void;
  onAuditLog: () => void;
  onAipSettings: () => void;
  onAuthentication: () => void;
  onCodeWorkbook: () => void;
  onContentSecurityPolicy: () => void;
  onContactInformation: () => void;
  onDataConnection: () => void;
  onEmailSettings: () => void;
  onFoundrySuite: () => void;
  onGovernance: () => void;
  onLogicGovernance: () => void;
  onLongTurnMemory: () => void;
  onHome: () => void;
  onModelingObjective: () => void;
  onNetworkEgress: () => void;
  onObjectDatabases: () => void;
  onOrganizationPermissions: () => void;
  onPlatformExperience: () => void;
  onPersistence: () => void;
  onPluginRegistry: () => void;
  onRemoteMarketplaceStores: () => void;
  onFoundryProducts: () => void;
  onConnectedHubs: () => void;
  onResourceManagement: () => void;
  onRuntimeCapabilities: () => void;
  onSearch: () => void;
  onSearchSetting: (query: string) => void;
  onSessionManagement: () => void;
  onServiceAccounts: () => void;
  onSimulationPlanning: () => void;
  onToolboxRegistry: () => void;
  onUserActivityMetrics: () => void;
}) {
  const i18n = useI18n();
  const canOpen = (view: ControlPanelView) => sessionCanOpenControlPanelView(authSession, view);
  const favoriteItemByView: Record<ControlPanelFavoriteView, { icon: IconName; label: string; onClick: () => void }> = {
    aipSettings: { icon: "cog", label: i18n.t("aipControl.title"), onClick: onAipSettings },
    authentication: { icon: "key", label: i18n.t("controlPanel.navigation.authentication"), onClick: onAuthentication },
    organizationPermissions: {
      icon: "people",
      label: i18n.t("controlPanel.navigation.organizationPermissions"),
      onClick: onOrganizationPermissions
    },
    serviceAccounts: { icon: "id-number", label: i18n.t("controlPanel.navigation.serviceAccounts"), onClick: onServiceAccounts },
    pluginRegistry: { icon: "layers", label: i18n.t("aipControl.plugins.navLabel"), onClick: onPluginRegistry },
    sessionManagement: { icon: "desktop", label: i18n.t("controlPanel.sessions.title"), onClick: onSessionManagement },
    userActivityMetrics: {
      icon: "timeline-line-chart",
      label: i18n.t("controlPanel.activity.navLabel"),
      onClick: onUserActivityMetrics
    }
  };
  const enrollmentItems: ControlPanelNavItem[] = [
    { active: activeView === "authentication", favoriteView: "authentication", icon: "key", id: "authentication", label: i18n.t("controlPanel.navigation.authentication"), onClick: onAuthentication, view: "authentication" },
    { active: activeView === "sessionManagement", favoriteView: "sessionManagement", icon: "desktop", id: "session-management", label: i18n.t("controlPanel.sessions.title"), onClick: onSessionManagement, view: "sessionManagement" },
    { active: activeView === "codeWorkbook", icon: "code", id: "code-workbook", label: i18n.t("aipControl.home.codeWorkbookProfiles"), onClick: onCodeWorkbook, view: "codeWorkbook" },
    { active: activeView === "contactInformation", icon: "envelope", id: "contact", label: i18n.t("aipControl.home.contactInformation"), onClick: onContactInformation, view: "contactInformation" },
    { active: activeView === "modelingObjective", icon: "learning", id: "modeling-objective", label: i18n.t("aipControl.home.modelingObjective"), onClick: onModelingObjective, view: "modelingObjective" },
    { active: activeView === "logicGovernance", icon: "data-lineage", id: "logic-governance", label: i18n.t("section.aipLogic.label"), onClick: onLogicGovernance, view: "logicGovernance" },
    { active: activeView === "longTurnMemory", icon: "database", id: "long-turn-memory", label: i18n.t("aipControl.longTurnMemory.title"), onClick: onLongTurnMemory, view: "longTurnMemory" },
    { active: activeView === "dataConnection", icon: "folder-open", id: "data-connection", label: i18n.t("section.dataConnection.label"), onClick: onDataConnection, view: "dataConnection" },
    { active: activeView === "resourceManagement", icon: "pulse", id: "resource-management", label: i18n.t("section.resourceManagement.label"), onClick: onResourceManagement, view: "resourceManagement" },
    { active: activeView === "networkEgress", icon: "exchange", id: "network-egress", label: i18n.t("aipControl.home.networkEgress"), onClick: onNetworkEgress, view: "networkEgress" },
    { active: activeView === "objectDatabases", icon: "database", id: "object-databases", label: i18n.t("aipControl.home.objectDatabases"), onClick: onObjectDatabases, view: "objectDatabases" }
  ];
  const organizationItems: ControlPanelNavItem[] = [
    { active: activeView === "aipSettings", favoriteView: "aipSettings", icon: "cog", id: "aip-settings", label: i18n.t("aipControl.title"), onClick: onAipSettings, view: "aipSettings" },
    { active: activeView === "organizationPermissions", favoriteView: "organizationPermissions", icon: "people", id: "organization-permissions", label: i18n.t("controlPanel.navigation.organizationPermissions"), onClick: onOrganizationPermissions, view: "organizationPermissions" },
    { active: activeView === "governance", icon: "shield", id: "governance-overview", label: i18n.t("section.governance.label"), onClick: onGovernance, view: "governance" },
    { active: activeView === "contentSecurityPolicy", icon: "shield", id: "content-security-policy", label: i18n.t("aipControl.home.contentSecurityPolicy"), onClick: onContentSecurityPolicy, view: "contentSecurityPolicy" },
    { active: activeView === "emailSettings", icon: "envelope", id: "email-settings", label: i18n.t("aipControl.home.emailSettings"), onClick: onEmailSettings, view: "emailSettings" },
    { active: activeView === "foundrySuite", icon: "applications", id: "foundry-suite", label: i18n.t("aipControl.home.foundrySuite"), onClick: onFoundrySuite, view: "foundrySuite" },
    { active: activeView === "platformExperience", icon: "layout-grid", id: "platform-experience", label: i18n.t("aipControl.home.platformExperience"), onClick: onPlatformExperience, view: "platformExperience" },
    { active: activeView === "remoteMarketplaceStores", icon: "cloud", id: "remote-marketplace-stores", label: i18n.t("aipControl.marketplaceStores.navLabel"), onClick: onRemoteMarketplaceStores, view: "remoteMarketplaceStores" },
    { active: activeView === "foundryProducts", icon: "cube", id: "foundry-products", label: i18n.t("controlPanel.foundryProducts.navLabel"), onClick: onFoundryProducts, view: "foundryProducts" },
    { active: activeView === "connectedHubs", icon: "exchange", id: "connected-hubs", label: i18n.t("controlPanel.connectedHubs.navLabel"), onClick: onConnectedHubs, view: "connectedHubs" },
    { active: activeView === "runtimeCapabilities", icon: "applications", id: "runtime-capabilities", label: i18n.t("aipControl.runtime.navLabel"), onClick: onRuntimeCapabilities, view: "runtimeCapabilities" },
    { active: activeView === "simulationPlanning", icon: "flow-review", id: "simulation-planning", label: i18n.t("controlPanel.simulationPlanning.title"), onClick: onSimulationPlanning, view: "simulationPlanning" },
    { active: activeView === "persistence", icon: "database", id: "persistence", label: i18n.t("aipControl.persistence.navLabel"), onClick: onPersistence, view: "persistence" },
    { active: activeView === "toolboxRegistry", icon: "box", id: "toolbox-registry", label: i18n.t("aipControl.toolboxRegistry.navLabel"), onClick: onToolboxRegistry, view: "toolboxRegistry" },
    { active: activeView === "pluginRegistry", favoriteView: "pluginRegistry", icon: "layers", id: "plugin-registry", label: i18n.t("aipControl.plugins.navLabel"), onClick: onPluginRegistry, view: "pluginRegistry" },
    { active: activeView === "actionRegistry", icon: "tick", id: "action-registry", label: i18n.t("aipControl.actionRegistry.navLabel"), onClick: onActionRegistry, view: "actionRegistry" },
    { active: activeView === "userActivityMetrics", favoriteView: "userActivityMetrics", icon: "timeline-line-chart", id: "user-activity", label: i18n.t("aipControl.home.userActivityMetrics"), onClick: onUserActivityMetrics, view: "userActivityMetrics" },
    { active: activeView === "serviceAccounts", favoriteView: "serviceAccounts", icon: "id-number", id: "service-accounts", label: i18n.t("controlPanel.navigation.serviceAccounts"), onClick: onServiceAccounts, view: "serviceAccounts" }
  ];
  const visibleFavorites = favoriteViews.filter((view) => canOpen(view));
  const visibleEnrollmentItems = enrollmentItems.filter((item) => canOpen(item.view) && (!item.favoriteView || !visibleFavorites.includes(item.favoriteView)));
  const visibleOrganizationItems = organizationItems.filter((item) => canOpen(item.view) && (!item.favoriteView || !visibleFavorites.includes(item.favoriteView)));
  return (
    <aside className="control-panel-side" aria-label={i18n.t("controlPanel.shell.navigation")}>
      <nav className="control-panel-side-nav">
        {canOpen("home") ? <Button className={activeView === "home" ? "is-active" : ""} icon="home" minimal onClick={onHome}>{i18n.t("primary.home")}</Button> : null}
        {canOpen("allSettings") ? <Button className={activeView === "allSettings" || activeView === "moduleSettings" ? "is-active" : ""} icon="grid" minimal onClick={onAllSettings}>{i18n.t("controlPanel.shell.allSettings")}</Button> : null}
        {canOpen("approvals") ? <Button className={activeView === "approvals" ? "is-active" : ""} icon="tick" minimal onClick={onApprovals}>{i18n.t("controlPanel.shell.approvals")}</Button> : null}
        {canOpen("auditLog") ? <Button className={activeView === "auditLog" ? "is-active" : ""} icon="timeline-events" minimal onClick={onAuditLog}>{i18n.t("controlPanel.audit.navLabel")}</Button> : null}
        {canOpen("search") ? <Button className={activeView === "search" ? "is-active" : ""} icon="search" minimal onClick={onSearch}>{i18n.t("common.search")}</Button> : null}
      </nav>
      <div className="control-panel-side-section">
        <span>{i18n.t("controlPanel.shell.favoriteSettings")}</span>
        {visibleFavorites.length ? visibleFavorites.map((view) => {
          const item = favoriteItemByView[view];
          return <Button className={activeView === view ? "is-active" : ""} icon={item.icon} key={view} minimal onClick={item.onClick}>{item.label}</Button>;
        }) : <p className="control-panel-side-empty">{i18n.t("controlPanel.shell.noFavoriteSettings")}</p>}
      </div>
      <ControlPanelNavSection items={visibleOrganizationItems} label={i18n.t("controlPanel.shell.organization")} onSearchSetting={onSearchSetting} />
      <ControlPanelNavSection items={visibleEnrollmentItems} label={i18n.t("controlPanel.shell.enrollment")} onSearchSetting={onSearchSetting} />
      <p className="control-panel-side-hint">{i18n.t("controlPanel.shell.suggestedFavorites")}</p>
    </aside>
  );
}

type ControlPanelNavItem = {
  active?: boolean;
  favoriteView?: ControlPanelFavoriteView;
  icon: IconName;
  id: string;
  label: string;
  onClick?: () => void;
  view: ControlPanelView;
};

function ControlPanelNavSection({
  items,
  label,
  onSearchSetting
}: {
  items: ControlPanelNavItem[];
  label: string;
  onSearchSetting: (query: string) => void;
}) {
  if (items.length === 0) return null;
  return (
    <div className="control-panel-side-section">
      <span>{label}</span>
      {items.map((item) => (
        <Button className={item.active ? "is-active" : ""} icon={item.icon} key={item.id} minimal onClick={item.onClick ?? (() => onSearchSetting(item.label))}>
          {item.label}
        </Button>
      ))}
    </div>
  );
}
