import { useI18n } from "../../../../i18n/context";
import type { FileExplorerRecord, FoundryCodeFile, FoundryCodeProjectContext, ThemeMode } from "../../../../shared/types";
import { lazy, Suspense } from "react";
import type { OpenFileBuffer } from "../../domain/codeTypes";
import type { CodeEditorSourceAction } from "./CodeEditorToolbar";
import { CodeMonacoSurface } from "./CodeMonacoSurface";
import { useCodeMonacoRuntime } from "./useCodeMonacoRuntime";
import { useCodeDebugger } from "../../controllers/debugger/useCodeDebugger";
import "./CodeEditorWorkspace.css";

const LazyEditorTabs = lazy(() => import("./EditorTabs").then((module) => ({ default: module.EditorTabs })));
const LazyCodeEditorToolbar = lazy(() => import("./CodeEditorToolbar").then((module) => ({ default: module.CodeEditorToolbar })));
const LazyCodeDebuggerPanel = lazy(() => import("./CodeDebuggerPanel").then((module) => ({ default: module.CodeDebuggerPanel })));

export type CodeEditorWorkspaceProps = {
  activeFile: FoundryCodeFile | null;
  activeFileChanged: boolean;
  deleting: boolean;
  defaultPortfolio: string;
  discarding: boolean;
  editorContent: string;
  editorDirty: boolean;
  fileBuffers: Record<string, OpenFileBuffer>;
  openTabs: string[];
  projectContext: FileExplorerRecord | FoundryCodeProjectContext | null;
  repoId: string;
  renaming: boolean;
  saving: boolean;
  sourceAction?: CodeEditorSourceAction | null;
  theme: ThemeMode;
  onCloseTab: (path: string) => void;
  onDeleteFile: () => void;
  onDiscardFile: () => void;
  onEditorChange: (value: string) => void;
  onOpenTab: (path: string) => void;
  onRenameFile: () => void;
  onRunTest: (path: string, testName: string) => void;
  onSaveFile: () => void;
};

export function CodeEditorWorkspace({
  activeFile,
  activeFileChanged,
  deleting,
  defaultPortfolio,
  discarding,
  editorContent,
  editorDirty,
  fileBuffers,
  openTabs,
  projectContext,
  repoId,
  renaming,
  saving,
  sourceAction,
  theme,
  onCloseTab,
  onDeleteFile,
  onDiscardFile,
  onEditorChange,
  onOpenTab,
  onRenameFile,
  onRunTest,
  onSaveFile
}: CodeEditorWorkspaceProps) {
  const i18n = useI18n();
  const busy = saving || discarding || renaming || deleting;
  const debuggerRuntime = useCodeDebugger({ defaultPortfolio, projectContext, repoId });
  const { handleEditorMount } = useCodeMonacoRuntime({
    activeFile,
    breakpoints: debuggerRuntime.breakpoints,
    editorContent,
    activeDebugPath: debuggerRuntime.session?.activePath,
    activeDebugLine: debuggerRuntime.session?.activeLine,
    onRunTest: (path, testName) => {
      if (debuggerRuntime.breakpoints.length && debuggerRuntime.debugEnabled) void debuggerRuntime.start(path, testName);
      else onRunTest(path, testName);
    },
    onToggleBreakpoint: debuggerRuntime.toggleBreakpoint
  });

  return (
    <section className="code-editor-workspace">
      <Suspense fallback={null}>
        <LazyEditorTabs
          activeFile={activeFile}
          editorDirty={editorDirty}
          fileBuffers={fileBuffers}
          openTabs={openTabs}
          onClose={onCloseTab}
          onOpen={onOpenTab}
        />
      </Suspense>

      <Suspense fallback={null}>
      <LazyCodeEditorToolbar
        activeFile={activeFile}
        activeFileChanged={activeFileChanged}
        busy={busy}
        deleting={deleting}
        discarding={discarding}
        editorDirty={editorDirty}
        i18n={i18n}
        renaming={renaming}
        saving={saving}
        sourceAction={sourceAction}
        onDeleteFile={onDeleteFile}
        onDiscardFile={onDiscardFile}
        onRenameFile={onRenameFile}
        onRunDebug={() => {
          if (activeFile) debuggerRuntime.openFunctionLauncher(activeFile.path);
        }}
        onSaveFile={onSaveFile}
      />
      </Suspense>

      <CodeMonacoSurface
        activeFile={activeFile}
        editorContent={editorContent}
        i18n={i18n}
        repoId={repoId}
        theme={theme}
        onEditorChange={onEditorChange}
        onMount={handleEditorMount}
      />
      <Suspense fallback={null}>
      <LazyCodeDebuggerPanel
        busy={debuggerRuntime.busy}
        consoleExpression={debuggerRuntime.consoleExpression}
        consoleResults={debuggerRuntime.consoleResults}
        debugEnabled={debuggerRuntime.debugEnabled}
        error={debuggerRuntime.error}
        functionEntrypoint={debuggerRuntime.functionEntrypoint}
        functionInput={debuggerRuntime.functionInput}
        functionName={debuggerRuntime.functionName}
        selectedFrameId={debuggerRuntime.selectedFrameId}
        session={debuggerRuntime.session}
        onCommand={(command) => void debuggerRuntime.command(command)}
        onConsoleExpressionChange={debuggerRuntime.setConsoleExpression}
        onDebugEnabledChange={debuggerRuntime.setDebugEnabled}
        onEvaluate={() => void debuggerRuntime.evaluate()}
        onFrameChange={debuggerRuntime.setSelectedFrameId}
        onFunctionInputChange={debuggerRuntime.setFunctionInput}
        onFunctionNameChange={debuggerRuntime.setFunctionName}
        onStartFunction={() => void debuggerRuntime.startFunction()}
      />
      </Suspense>
    </section>
  );
}
