import { lazy, Suspense, useRef } from "react";
import type { OnMount } from "@monaco-editor/react";
import type { FileExplorerRecord, FoundryCodeFile, FoundryCodeProjectContext, ThemeMode } from "../../../../shared/types";
import type { OpenFileBuffer } from "../../domain/codeTypes";
import type { CodeEditorSourceAction } from "./CodeEditorToolbar";
import { CodeEditorWorkspaceSurface } from "./CodeEditorWorkspaceSurface";
import { CodeWorkspaceLoadingFallback } from "../../workspace/CodeWorkspaceLoadingFallback";
import { useCodeSourceModels, type CodeSourceLibrary } from "./useCodeSourceModels";
import "./CodeEditorWorkspace.css";

const CodeRepositoryDebugWorkspace = lazy(() => import("./CodeRepositoryDebugWorkspace"));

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
    : <Suspense fallback={<CodeWorkspaceLoadingFallback compact />}><CodeRepositoryDebugWorkspace {...props} /></Suspense>;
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
