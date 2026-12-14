import { lazy, Suspense, type ReactNode } from "react";
import { useCodeDebugger } from "../../controllers/debugger/useCodeDebugger";
import type { CodeEditorWorkspaceProps } from "./CodeEditorWorkspace";
import { CodeEditorWorkspaceSurface } from "./CodeEditorWorkspaceSurface";
import { useCodeMonacoRuntime } from "./useCodeMonacoRuntime";

const LazyCodeDebuggerPanel = lazy(() => import("./CodeDebuggerPanel").then(module => ({ default: module.CodeDebuggerPanel })));

export default function CodeRepositoryDebugWorkspace(props: CodeEditorWorkspaceProps) {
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
