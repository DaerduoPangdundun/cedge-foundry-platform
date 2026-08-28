import type { EditorProps } from "@monaco-editor/react";
import type { Dispatch, SetStateAction } from "react";
import type {
  SqlStudioAiModelSelection,
  SqlStudioBuildRecord,
  SqlStudioExecution,
  SqlStudioTable,
  SqlStudioWorksheet,
  SqlStudioWorkspaceResponse as SqlStudioWorkspace
} from "#shared/sql-studio";
import type { I18nApi } from "../../../i18n/core";
import type { FileExplorerRecord, SectionId, Selection } from "../../../shared/types";
import type { SqlAiExchange } from "../SqlStudioPanels";
import type {
  SqlStudioDatasetTab,
  SqlStudioRouteView,
  SqlStudioRunPhase,
  SqlStudioRunRowLimit,
  SqlStudioSourceMode,
  SqlStudioTool,
  SqlStudioWorksheetScope
} from "../model/sqlStudioTypes";

type Setter<T> = Dispatch<SetStateAction<T>>;
type Ref<T> = { current: T };
export type SqlStudioEditorInstance = Parameters<NonNullable<EditorProps["onMount"]>>[0];
type NoticeSetter = (message: string | null, intent?: "info" | "danger") => void;

export interface SqlStudioActionsContext {
  activeBuild: SqlStudioBuildRecord | null; activeDatasetTable: SqlStudioTable | null;
  activeWorksheetId: string | null; aiExchanges: SqlAiExchange[]; aiLoading: boolean; aiQuestion: string;
  datasetConsoleOpen: boolean; datasetTab: SqlStudioDatasetTab; editorDocumentPath: string;
  editorDocumentPathRef: Ref<string>; editorRef: Ref<SqlStudioEditorInstance | null>; editorSessionId: string;
  expandedFolders: Set<string>; hasEditorSelection: boolean; i18n: I18nApi;
  projectContextId: string | null; projectSelected: boolean; runPhase: SqlStudioRunPhase;
  runRowLimit: SqlStudioRunRowLimit; running: boolean; saveLocation: string; saveName: string;
  saveScope: SqlStudioWorksheetScope; saveWorksheetId: string | null; savedAnalyticsTable: SqlStudioTable | null;
  savingWorksheet: boolean; scopedSqlStudioPath: (path: string) => string; selectedWorksheet: SqlStudioWorksheet | null;
  sourceMode: SqlStudioSourceMode; sql: string; visibleResultTable: SqlStudioTable | null;
  visibleWorksheets: SqlStudioWorksheet[]; worksheetDirty: boolean; worksheetDrafts: Record<string, string>;
  worksheetScope: SqlStudioWorksheetScope; workspace: SqlStudioWorkspace | null;
  datasetTableLoadSerialRef: Ref<number>; runSerialRef: Ref<number>;
  runAbortControllerRef: Ref<AbortController | null>; runFromEditorRef: Ref<() => void>;
  saveFromEditorRef: Ref<() => void>; scratchpadDocumentSerialRef: Ref<number>;
  onNavigate: (section: SectionId) => void;
  onProjectContextChange: (projectContext: FileExplorerRecord | null) => void;
  onSelect: (selection: Selection) => void; setNotice: NoticeSetter;
  setActiveTool: Setter<SqlStudioTool>; setActiveWorksheetId: Setter<string | null>;
  setAiExchanges: Setter<SqlAiExchange[]>; setAiLoading: Setter<boolean>;
  setAiModel: Setter<SqlStudioAiModelSelection | null>; setAiQuestion: Setter<string>;
  setDatasetConsoleFocusTick: Setter<number>; setDatasetConsoleOpen: Setter<boolean>;
  setDatasetTab: Setter<SqlStudioDatasetTab>; setDatasetTableId: Setter<string | null>;
  setDatasetTableLoadingId: Setter<string | null>; setEditorDocumentPath: Setter<string>;
  setExecution: Setter<SqlStudioExecution | null>; setExpandedFolders: Setter<Set<string>>;
  setHasEditorSelection: Setter<boolean>; setHiddenSelectedWorksheetId: Setter<string | null>;
  setLastAiModel: Setter<SqlStudioAiModelSelection | null>; setProjectPickerOpen: Setter<boolean>;
  setProjectSelected: Setter<boolean>; setRowMenuTableId: Setter<string | null>;
  setRunPhase: Setter<SqlStudioRunPhase>; setRunRowLimit: Setter<SqlStudioRunRowLimit>;
  setSaveLocation: Setter<string>; setSaveName: Setter<string>; setSaveOpen: Setter<boolean>;
  setSaveScope: Setter<SqlStudioWorksheetScope>; setSaveWorksheetId: Setter<string | null>;
  setSavingWorksheet: Setter<boolean>; setSearch: Setter<string>; setSelectedEditorSql: Setter<string>;
  setSelectedExplorerTableId: Setter<string | null>; setSourceMenuOpen: Setter<boolean>;
  setSourceMode: Setter<SqlStudioSourceMode>; setSql: Setter<string>; setSqlAiFocusTick: Setter<number>;
  setToast: Setter<string | null>; setView: Setter<SqlStudioRouteView>;
  setVisibleWorksheetIds: Setter<Set<string>>; setWorksheetDirty: Setter<boolean>;
  setWorksheetDrafts: Setter<Record<string, string>>; setWorksheetScope: Setter<SqlStudioWorksheetScope>;
  setWorkspace: Setter<SqlStudioWorkspace | null>;
}
