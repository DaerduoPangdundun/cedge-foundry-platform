import { useEffect, useRef, useState } from "react";
import type { Monaco, OnMount } from "@monaco-editor/react";
import type { editor as MonacoEditor } from "monaco-editor";
import { loadStaticTextAsset } from "../../../../shared/api";
import type { OpenFileBuffer } from "../../domain/codeTypes";
import { monacoLanguage } from "../../domain/codeUtils";

export type CodeSourceLibrary =
  | { path: string; content: string }
  | { path: string; url: string }
  | { path: string; loadText: () => Promise<string> };

export async function loadCodeSourceLibrary(library: CodeSourceLibrary, signal: AbortSignal) {
  if ("content" in library) return library;
  if ("loadText" in library) return { path: library.path, content: await library.loadText() };
  return { path: library.path, content: await loadStaticTextAsset(library.url, signal) };
}

/** Populate the complete stored source tree, including modules never opened as tabs. */
export function useCodeSourceModels(input: { modelRoot?: string; files: Record<string, OpenFileBuffer>; libraries?: CodeSourceLibrary[] }) {
  const [runtime, setRuntime] = useState<{ editor: MonacoEditor.IStandaloneCodeEditor; monaco: Monaco } | null>(null);
  const owned = useRef(new Map<string, MonacoEditor.ITextModel>());
  const attach: OnMount = (editor, monaco) => { setRuntime({ editor, monaco }); };
  useEffect(() => {
    if (!runtime || !input.modelRoot) return;
    const { monaco } = runtime;
    for (const [path, buffer] of Object.entries(input.files)) {
      const uri = monaco.Uri.parse(input.modelRoot + "/" + path);
      let model = monaco.editor.getModel(uri);
      if (!model) { model = monaco.editor.createModel(buffer.content, monacoLanguage(buffer.file), uri); owned.current.set(uri.toString(), model); }
      else if (model.getValue().replace(/\r\n?/g, "\n") !== buffer.content.replace(/\r\n?/g, "\n")) model.setValue(buffer.content);
    }
    const active = new Set(Object.keys(input.files).map(path => monaco.Uri.parse(input.modelRoot + "/" + path).toString()));
    for (const [uri, model] of owned.current) {
      if (!active.has(uri) && !model.isAttachedToEditor()) { model.dispose(); owned.current.delete(uri); }
    }
  }, [runtime, input.modelRoot, input.files]);
  useEffect(() => {
    if (!runtime || !input.libraries) return;
    const controller = new AbortController();
    const { signal } = controller;
    let dispose: () => void = () => undefined;
    // Monaco's modular ESM API exports TypeScript defaults separately from editor.api.
    void Promise.all([
      import("monaco-editor/languages/features/typescript/register.js"),
      Promise.allSettled(input.libraries.map(library => loadCodeSourceLibrary(library, signal)))
    ]).then(([ts, loaded]) => {
      if (signal.aborted) return;
      const defaults = ts.typescriptDefaults, prior = defaults.getCompilerOptions();
      defaults.setCompilerOptions({ ...prior, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.NodeJs, jsx: ts.JsxEmit.ReactJSX, allowSyntheticDefaultImports: true,
        resolveJsonModule: true, esModuleInterop: true, strict: true, skipLibCheck: true });
      defaults.setEagerModelSync(true);
      const libraries = loaded.flatMap(result => result.status === "fulfilled"
        ? [defaults.addExtraLib(result.value.content, result.value.path)] : []);
      dispose = () => { libraries.forEach(library => library.dispose()); defaults.setCompilerOptions(prior); };
    });
    return () => { controller.abort(); dispose(); };
  }, [runtime, input.libraries]);
  useEffect(() => () => {
    for (const model of owned.current.values()) if (!model.isDisposed() && !model.isAttachedToEditor()) model.dispose();
    owned.current.clear();
  }, []);
  return attach;
}
