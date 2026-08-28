import type { ReactNode } from "react";

export type ControlPanelView =
  | "home"
  | "actionRegistry"
  | "allSettings"
  | "approvals"
  | "auditLog"
  | "contentSecurityPolicy"
  | "contactInformation"
  | "codeWorkbook"
  | "dataConnection"
  | "emailSettings"
  | "foundrySuite"
  | "governance"
  | "logicGovernance"
  | "longTurnMemory"
  | "networkEgress"
  | "search"
  | "simulationPlanning"
  | "aipSettings"
  | "authentication"
  | "modelingObjective"
  | "organizationPermissions"
  | "objectDatabases"
  | "platformExperience"
  | "persistence"
  | "pluginRegistry"
  | "resourceManagement"
  | "remoteMarketplaceStores"
  | "foundryProducts"
  | "connectedHubs"
  | "runtimeCapabilities"
  | "sessionManagement"
  | "serviceAccounts"
  | "toolboxRegistry"
  | "userActivityMetrics"
  | "moduleSettings";

export type ControlPanelFavoriteView =
  | "aipSettings"
  | "authentication"
  | "organizationPermissions"
  | "pluginRegistry"
  | "sessionManagement"
  | "serviceAccounts"
  | "userActivityMetrics";

export type ControlPanelTask = {
  description: string;
  icon: ReactNode;
  id: string;
  moduleStatus?: string;
  status?: string;
  title: string;
  onOpen?: () => void;
};

export type ControlPanelTaskGroup = {
  id: string;
  label: string;
  tasks: ControlPanelTask[];
};
