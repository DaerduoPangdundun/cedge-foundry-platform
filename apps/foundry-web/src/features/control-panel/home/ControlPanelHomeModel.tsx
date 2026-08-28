import { Icon } from "@blueprintjs/core";
import type { SectionId, ControlPanelModuleDescriptor } from "../../../shared/types";
import type { useI18n } from "../../../i18n/context";
import { controlPanelModuleGroups, decorateControlPanelTasksWithModules } from "../modules/ModuleSettings";
import type { ControlPanelTaskGroup } from "../shared/types";

export type ControlPanelDirectoryInput = {
  aipEnabled: boolean;
  canReadModules: boolean;
  defaultModelName: string;
  enabledModelCount: number;
  i18n: ReturnType<typeof useI18n>;
  modules: ControlPanelModuleDescriptor[];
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
  onOpenModule: (moduleId: string) => void;
  onOpenObjectDatabases: () => void;
  onOpenOrganizationPermissions: () => void;
  onOpenPlatformExperience: () => void;
  onOpenResourceManagement: () => void;
  onOpenRegisteredModels: () => void;
  onOpenServiceAccounts: () => void;
  onOpenSimulationPlanning: () => void;
  onOpenToolboxRegistry: () => void;
  onOpenUserActivityMetrics: () => void;
};

export function controlPanelSettingGroups({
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
}: {
  aipEnabled: boolean;
  defaultModelName: string;
  enabledModelCount: number;
  i18n: ReturnType<typeof useI18n>;
  modules: ControlPanelModuleDescriptor[];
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
  onOpenOrganizationPermissions: () => void;
  onOpenPlatformExperience: () => void;
  onOpenResourceManagement: () => void;
  onOpenRegisteredModels: () => void;
  onOpenServiceAccounts: () => void;
  onOpenSimulationPlanning: () => void;
  onOpenToolboxRegistry: () => void;
  onOpenUserActivityMetrics: () => void;
}): ControlPanelTaskGroup[] {
  const aipStatus = `${aipEnabled ? i18n.t("aipControl.enabled") : i18n.t("aipControl.disabled")} · ${defaultModelName}`;
  const modelStatus = i18n.t("aipControl.effectiveModels", { count: enabledModelCount });
  const groups: ControlPanelTaskGroup[] = [
    {
      id: "enrollment",
      label: i18n.t("aipControl.home.categoryEnrollment"),
      tasks: [
        {
          description: i18n.t("controlPanel.navigation.authenticationDescription"),
          icon: <Icon icon="key" />,
          id: "authentication",
          status: i18n.t("aipControl.home.statusConfigured"),
          title: i18n.t("controlPanel.navigation.authentication"),
          onOpen: onOpenAuthentication
        },
        {
          description: i18n.t("controlPanel.navigation.sessionManagementDescription"),
          icon: <Icon icon="desktop" />,
          id: "session-management",
          status: i18n.t("aipControl.home.statusRuntime"),
          title: i18n.t("controlPanel.sessions.title"),
          onOpen: onOpenSessionManagement
        },
        {
          description: i18n.t("section.controlPanel.description"),
          icon: <Icon icon="cog" />,
          id: "aip-settings",
          status: aipStatus,
          title: i18n.t("aipControl.title"),
          onOpen: onOpenAipSettings
        },
        {
          description: i18n.t("section.resourceManagement.description"),
          icon: <Icon icon="pulse" />,
          id: "resource-management",
          status: modelStatus,
          title: i18n.t("section.resourceManagement.label"),
          onOpen: onOpenResourceManagement
        },
        {
          description: i18n.t("aipControl.home.codeWorkbookProfilesDescription"),
          icon: <Icon icon="code" />,
          id: "code-workbook",
          status: i18n.t("aipControl.home.statusConfigured"),
          title: i18n.t("aipControl.home.codeWorkbookProfiles"),
          onOpen: onOpenCodeWorkbook
        },
        {
          description: i18n.t("aipControl.home.contactInformationDescription"),
          icon: <Icon icon="envelope" />,
          id: "contact-information",
          status: i18n.t("aipControl.home.statusConfigured"),
          title: i18n.t("aipControl.home.contactInformation"),
          onOpen: onOpenContactInformation
        },
        {
          description: i18n.t("aipControl.home.modelingObjectiveDescription"),
          icon: <Icon icon="learning" />,
          id: "modeling-objective",
          status: i18n.t("aipControl.home.statusConfigured"),
          title: i18n.t("aipControl.home.modelingObjective"),
          onOpen: onOpenModelingObjective
        },
        {
          description: i18n.t("aipControl.home.networkEgressDescription"),
          icon: <Icon icon="exchange" />,
          id: "network-egress",
          status: i18n.t("aipControl.home.statusPolicies"),
          title: i18n.t("aipControl.home.networkEgress"),
          onOpen: onOpenNetworkEgress
        }
      ]
    },
    {
      id: "ai-models",
      label: i18n.t("aipControl.home.categoryAiModels"),
      tasks: [
        {
          description: i18n.t("aipControl.modelRegistryDescription"),
          icon: <Icon icon="grid" />,
          id: "registered-models",
          status: modelStatus,
          title: i18n.t("aipControl.modelRegistry"),
          onOpen: onOpenRegisteredModels
        },
        {
          description: i18n.t("section.aipLogic.description"),
          icon: <Icon icon="data-lineage" />,
          id: "aip-logic",
          status: i18n.t("aipControl.home.statusBuilder"),
          title: i18n.t("section.aipLogic.label"),
          onOpen: onOpenLogicGovernance
        },
        {
          description: i18n.t("aipControl.longTurnMemory.homeDescription"),
          icon: <Icon icon="database" />,
          id: "long-turn-memory",
          status: i18n.t("aipControl.home.statusRuntime"),
          title: i18n.t("aipControl.longTurnMemory.title"),
          onOpen: onOpenLongTurnMemory
        }
      ]
    },
    {
      id: "data",
      label: i18n.t("aipControl.home.categoryData"),
      tasks: [
        {
          description: i18n.t("section.dataConnection.description"),
          icon: <Icon icon="folder-open" />,
          id: "data-connection",
          status: i18n.t("aipControl.home.statusConfigured"),
          title: i18n.t("section.dataConnection.label"),
          onOpen: onOpenDataConnection
        },
        {
          description: i18n.t("section.ontology.description"),
          icon: <Icon icon="diagram-tree" />,
          id: "ontology",
          status: i18n.t("aipControl.home.statusRegistry"),
          title: i18n.t("section.ontology.label"),
          onOpen: onOpenObjectDatabases
        },
        {
          description: i18n.t("aipControl.home.objectDatabasesDescription"),
          icon: <Icon icon="database" />,
          id: "object-databases",
          status: i18n.t("aipControl.home.statusRegistry"),
          title: i18n.t("aipControl.home.objectDatabases"),
          onOpen: onOpenObjectDatabases
        },
        {
          description: i18n.t("controlPanel.simulationPlanning.homeDescription"),
          icon: <Icon icon="flow-review" />,
          id: "simulation-planning",
          status: i18n.t("aipControl.home.statusRuntime"),
          title: i18n.t("controlPanel.simulationPlanning.title"),
          onOpen: onOpenSimulationPlanning
        }
      ]
    },
    {
      id: "developer",
      label: i18n.t("aipControl.home.categoryDeveloper"),
      tasks: [
        {
          description: i18n.t("actions.subtitle"),
          icon: <Icon icon="tick" />,
          id: "actions",
          status: i18n.t("aipControl.home.statusRegistry"),
          title: i18n.t("actions.title"),
          onOpen: onOpenActionRegistry
        },
        {
          description: i18n.t("aipControl.toolboxRegistry.subtitle"),
          icon: <Icon icon="box" />,
          id: "toolboxes",
          status: i18n.t("aipControl.home.statusRuntime"),
          title: i18n.t("aipControl.toolboxRegistry.navLabel"),
          onOpen: onOpenToolboxRegistry
        }
      ]
    },
    {
      id: "governance",
      label: i18n.t("aipControl.home.categoryGovernance"),
      tasks: [
        {
          description: i18n.t("aipControl.home.contentSecurityPolicyDescription"),
          icon: <Icon icon="shield" />,
          id: "content-security-policy",
          status: i18n.t("aipControl.home.statusPolicies"),
          title: i18n.t("aipControl.home.contentSecurityPolicy"),
          onOpen: onOpenContentSecurityPolicy
        },
        {
          description: i18n.t("aipControl.home.emailSettingsDescription"),
          icon: <Icon icon="envelope" />,
          id: "email-settings",
          status: i18n.t("aipControl.home.statusConfigured"),
          title: i18n.t("aipControl.home.emailSettings"),
          onOpen: onOpenEmailSettings
        },
        {
          description: i18n.t("aipControl.home.foundrySuiteDescription"),
          icon: <Icon icon="applications" />,
          id: "foundry-suite",
          status: i18n.t("aipControl.home.statusConfigured"),
          title: i18n.t("aipControl.home.foundrySuite"),
          onOpen: onOpenFoundrySuite
        },
        {
          description: i18n.t("controlPanel.navigation.organizationPermissionsDescription"),
          icon: <Icon icon="people" />,
          id: "organization-permissions",
          status: i18n.t("aipControl.home.statusPolicies"),
          title: i18n.t("controlPanel.navigation.organizationPermissions"),
          onOpen: onOpenOrganizationPermissions
        },
        {
          description: i18n.t("controlPanel.navigation.serviceAccountsDescription"),
          icon: <Icon icon="id-number" />,
          id: "service-accounts",
          status: i18n.t("aipControl.home.statusRegistry"),
          title: i18n.t("controlPanel.navigation.serviceAccounts"),
          onOpen: onOpenServiceAccounts
        },
        {
          description: i18n.t("section.governance.description"),
          icon: <Icon icon="shield" />,
          id: "governance",
          status: i18n.t("aipControl.home.statusPolicies"),
          title: i18n.t("section.governance.label"),
          onOpen: onOpenGovernance
        },
        {
          description: i18n.t("controlPanel.audit.homeDescription"),
          icon: <Icon icon="timeline-events" />,
          id: "audit-log",
          status: i18n.t("aipControl.home.statusRuntime"),
          title: i18n.t("controlPanel.audit.title"),
          onOpen: onOpenAuditLog
        },
        {
          description: i18n.t("aipControl.home.platformExperienceDescription"),
          icon: <Icon icon="layout-grid" />,
          id: "platform-experience",
          status: i18n.t("aipControl.home.statusPolicies"),
          title: i18n.t("aipControl.home.platformExperience"),
          onOpen: onOpenPlatformExperience
        },
        {
          description: i18n.t("aipControl.home.userActivityDescription"),
          icon: <Icon icon="timeline-line-chart" />,
          id: "user-activity-metrics",
          status: i18n.t("aipControl.home.statusRuntime"),
          title: i18n.t("aipControl.home.userActivityMetrics"),
          onOpen: onOpenUserActivityMetrics
        }
      ]
    }
  ];
  return decorateControlPanelTasksWithModules(groups, modules, i18n);
}

export function controlPanelDirectoryGroups(input: ControlPanelDirectoryInput): ControlPanelTaskGroup[] {
  const settingGroups = controlPanelSettingGroups({
    aipEnabled: input.aipEnabled,
    defaultModelName: input.defaultModelName,
    enabledModelCount: input.enabledModelCount,
    i18n: input.i18n,
    modules: input.modules,
    onNavigate: input.onNavigate,
    onOpenActionRegistry: input.onOpenActionRegistry,
    onOpenAipSettings: input.onOpenAipSettings,
    onOpenAuditLog: input.onOpenAuditLog,
    onOpenAuthentication: input.onOpenAuthentication,
    onOpenSessionManagement: input.onOpenSessionManagement,
    onOpenCodeWorkbook: input.onOpenCodeWorkbook,
    onOpenContentSecurityPolicy: input.onOpenContentSecurityPolicy,
    onOpenContactInformation: input.onOpenContactInformation,
    onOpenDataConnection: input.onOpenDataConnection,
    onOpenEmailSettings: input.onOpenEmailSettings,
    onOpenFoundrySuite: input.onOpenFoundrySuite,
    onOpenGovernance: input.onOpenGovernance,
    onOpenLogicGovernance: input.onOpenLogicGovernance,
    onOpenLongTurnMemory: input.onOpenLongTurnMemory,
    onOpenModelingObjective: input.onOpenModelingObjective,
    onOpenNetworkEgress: input.onOpenNetworkEgress,
    onOpenObjectDatabases: input.onOpenObjectDatabases,
    onOpenOrganizationPermissions: input.onOpenOrganizationPermissions,
    onOpenPlatformExperience: input.onOpenPlatformExperience,
    onOpenResourceManagement: input.onOpenResourceManagement,
    onOpenRegisteredModels: input.onOpenRegisteredModels,
    onOpenServiceAccounts: input.onOpenServiceAccounts,
    onOpenSimulationPlanning: input.onOpenSimulationPlanning,
    onOpenToolboxRegistry: input.onOpenToolboxRegistry,
    onOpenUserActivityMetrics: input.onOpenUserActivityMetrics
  });
  const staticTaskIds = new Set(settingGroups.flatMap((group) => group.tasks.map((task) => task.id)));
  const supplementalModules = input.modules.filter((module) => !staticTaskIds.has(module.moduleId));
  const registeredModuleGroups = input.canReadModules
    ? controlPanelModuleGroups({ i18n: input.i18n, modules: supplementalModules, onOpenModule: input.onOpenModule })
    : [];
  const staticSettingGroups = settingGroups.filter((group) => group.tasks.length > 0);
  return [...registeredModuleGroups, ...staticSettingGroups];
}

export function filterControlPanelDirectoryGroups(groups: ControlPanelTaskGroup[], query: string): ControlPanelTaskGroup[] {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) return groups;
  return groups
    .map((group) => ({
      ...group,
      tasks: group.tasks.filter((task) => `${group.label} ${task.title} ${task.description} ${task.status ?? ""}`.toLowerCase().includes(normalizedQuery))
    }))
    .filter((group) => group.tasks.length > 0);
}
