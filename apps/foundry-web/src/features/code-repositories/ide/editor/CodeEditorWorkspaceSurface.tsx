import { lazy, Suspense, type ReactNode } from "react";
import type { OnMount } from "@monaco-editor/react";
import { useI18n } from "../../../../i18n/context";
import type { CodeEditorWorkspaceProps } from "./CodeEditorWorkspace";
import { CodeMonacoSurface } from "./CodeMonacoSurface";

const LazyEditorTabs = lazy(() => import("./EditorTabs").then(module => ({ default: module.EditorTabs })));
const LazyCodeEditorToolbar = lazy(() => import("./CodeEditorToolbar").then(module => ({ default: module.CodeEditorToolbar })));

/** One editor surface for repository files and project-owned source resources. */
export function CodeEditorWorkspaceSurface(props: CodeEditorWorkspaceProps & {
  onMount: OnMount; debuggerPanel?: ReactNode; onRunDebug?: () => void;
}) {
  const i18n = useI18n();
  const busy = props.saving || props.discarding || props.renaming || props.deleting || Boolean(props.readOnly);
  return <section className="code-editor-workspace">
    <Suspense fallback={null}><LazyEditorTabs activeFile={props.activeFile} editorDirty={props.editorDirty}
      fileBuffers={props.fileBuffers} openTabs={props.openTabs} onClose={props.onCloseTab} onOpen={props.onOpenTab} /></Suspense>
    <Suspense fallback={null}><LazyCodeEditorToolbar activeFile={props.activeFile} activeFileChanged={props.activeFileChanged}
      busy={busy} deleting={props.deleting} discarding={props.discarding} editorDirty={props.editorDirty} i18n={i18n}
      renaming={props.renaming} saving={props.saving} sourceAction={props.sourceAction}
      allowDebug={props.capabilities?.debugger !== false} onDeleteFile={props.onDeleteFile} onDiscardFile={props.onDiscardFile}
      onRenameFile={props.onRenameFile} onRunDebug={props.onRunDebug ?? (() => undefined)} onSaveFile={props.onSaveFile} /></Suspense>
    <CodeMonacoSurface activeFile={props.activeFile} editorContent={props.editorContent} i18n={i18n} repoId={props.repoId}
      theme={props.theme} modelRoot={props.modelRoot} readOnly={props.readOnly} onEditorChange={props.onEditorChange} onMount={props.onMount} />
    {props.debuggerPanel}
  </section>;
}
