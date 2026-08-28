export type SqlStudioView = "studio" | "dataset" | "build" | "lineage";
export type SqlStudioRouteView = SqlStudioView;
export type SqlStudioTool = "datasources" | "history" | "sqlAi";
export type SqlStudioSourceMode = "datasources" | "objectTypes";
export type SqlStudioWorksheetScope = "private" | "project";
export type SqlStudioRunRowLimit = 100 | 1000 | 10000;
export type SqlStudioRunPhase = "idle" | "preparing" | "executing";
export type SqlStudioDatasetTab = "preview" | "history" | "details" | "compare";
export type SqlStudioDatasetDetailsTab = "about" | "schema";
export type SqlStudioHistoryMode = "summary" | "details";

export type SqlStudioPersistedSession = {
  activeTool?: SqlStudioTool;
  activeWorksheetId?: string | null;
  expandedFolders?: string[];
  hiddenSelectedWorksheetId?: string | null;
  projectSelected?: boolean;
  saveLocation?: string;
  saveName?: string;
  runRowLimit?: SqlStudioRunRowLimit;
  sourceMode?: SqlStudioSourceMode;
  visibleWorksheetIds?: string[];
  worksheetScope?: SqlStudioWorksheetScope;
};

export interface SqlStudioRunningBuild {
  buildRid: string;
  durationSeconds: number;
  showDetails: boolean;
  startedAtLabel: string;
}

export const DEFAULT_SQL = "";
