import { lazy, Suspense, useRef, type ReactNode } from "react";
import type { OnMount } from "@monaco-editor/react";
import type { FileExplorerRecord, FoundryCodeFile, FoundryCodeProjectContext, ThemeMode } from "../../../../shared/types";
import type { OpenFileBuffer } from "../../domain/codeTypes";
import type { CodeEditorSourceAction } from "./CodeEditorToolbar";
import { CodeEditorWorkspaceSurface } from "./CodeEditorWorkspaceSurface";
import { useCodeMonacoRuntime } from "./useCodeMonacoRuntime";
import { useCodeDebugger } from "../../controllers/debugger/useCodeDebugger";
import { useCodeSourceModels, type CodeSourceLibrary } from "./useCodeSourceModels";
import "./CodeEditorWorkspace.css";

const LazyCodeDebuggerPanel = lazy(() => import("./CodeDebuggerPanel").then(module => ({ default: module.CodeDebuggerPanel })));

export type CodeEditorWorkspaceProps = {
  activeFile: FoundryCodeFile | null;
  activeFileChanged: boolean;
  deleting: boolean;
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
  /** Resource adapters without the repository debugger never initialize its API/runtime. */
  capabilities?: { debugger?: boolean };
  readOnly?: boolean;
  modelRoot?: string;
  sourceLibraries?: CodeSourceLibrary[];
  onCloseTab: (path: string) => void;
  onDeleteFile: () => void;
  onDiscardFile: () => void;
  onEditorChange: (value: string) => void;
  onOpenTab: (path: string) => void;
  onRenameFile: () => void;
  onRunTest: (path: string, testName: string) => void;
  onSaveFile: () => void;
};

export function CodeEditorWorkspace(props: CodeEditorWorkspaceProps) {
  return props.capabilities?.debugger === false
    ? <CodeResourceEditorWorkspace {...props} />
    : <CodeRepositoryDebugWorkspace {...props} />;
}

function CodeResourceEditorWorkspace(props: CodeEditorWorkspaceProps) {
  const current = useRef(props);
  current.current = props;
  const attachModels = useCodeSourceModels({ modelRoot: props.modelRoot, files: props.fileBuffers, libraries: props.sourceLibraries });
  const onMount: OnMount = (editor, monaco) => {
    attachModels(editor, monaco);
    editor.addAction({
      id: "foundry.source.save",
      label: "Save",
      keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS],
      run: () => {
        if (!current.current.readOnly && current.current.editorDirty) current.current.onSaveFile();
      }
    });
  };
  return <CodeEditorWorkspaceSurface {...props} onMount={onMount} />;
}

function CodeRepositoryDebugWorkspace(props: CodeEditorWorkspaceProps) {
  const debuggerRuntime = useCodeDebugger({ projectContext: props.projectContext, repoId: props.repoId });
  const { handleEditorMount } = useCodeMonacoRuntime({
    activeFile: props.activeFile,
    breakpoints: debuggerRuntime.breakpoints,
    editorContent: props.editorContent,
    activeDebugPath: debuggerRuntime.session?.activePath,
    activeDebugLine: debuggerRuntime.session?.activeLine,
    onRunTest: (path, testName) => {
      if (debuggerRuntime.breakpoints.length && debuggerRuntime.debugEnabled) void debuggerRuntime.start(path, testName);
      else props.onRunTest(path, testName);
    },
    onToggleBreakpoint: debuggerRuntime.toggleBreakpoint
  });
  const debuggerPanel: ReactNode = <Suspense fallback={null}>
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
      onCommand={command => void debuggerRuntime.command(command)}
      onConsoleExpressionChange={debuggerRuntime.setConsoleExpression}
      onDebugEnabledChange={debuggerRuntime.setDebugEnabled}
      onEvaluate={() => void debuggerRuntime.evaluate()}
      onFrameChange={debuggerRuntime.setSelectedFrameId}
      onFunctionInputChange={debuggerRuntime.setFunctionInput}
      onFunctionNameChange={debuggerRuntime.setFunctionName}
      onStartFunction={() => void debuggerRuntime.startFunction()}
    />
  </Suspense>;
  return <CodeEditorWorkspaceSurface {...props} onMount={handleEditorMount} debuggerPanel={debuggerPanel}
    onRunDebug={() => { if (props.activeFile) debuggerRuntime.openFunctionLauncher(props.activeFile.path); }} />;
}
