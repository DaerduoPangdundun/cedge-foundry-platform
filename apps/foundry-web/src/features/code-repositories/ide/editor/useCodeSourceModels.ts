import { useEffect, useRef, useState } from "react";
import type { Monaco, OnMount } from "@monaco-editor/react";
import type { editor as MonacoEditor } from "monaco-editor";
import type { OpenFileBuffer } from "../../domain/codeTypes";
import { monacoLanguage } from "../../domain/codeUtils";

export type CodeSourceLibrary = { path: string; content: string };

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
    let active = true;
    let dispose: () => void = () => undefined;
    // Monaco's modular ESM API exports TypeScript defaults separately from editor.api.
    void import("monaco-editor/languages/features/typescript/register.js").then(ts => {
      if (!active) return;
      const defaults = ts.typescriptDefaults, prior = defaults.getCompilerOptions();
      defaults.setCompilerOptions({ ...prior, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.NodeJs, jsx: ts.JsxEmit.ReactJSX, allowSyntheticDefaultImports: true,
        resolveJsonModule: true, esModuleInterop: true, strict: true, skipLibCheck: true });
      defaults.setEagerModelSync(true);
      const libraries = input.libraries!.map(library => defaults.addExtraLib(library.content, library.path));
      dispose = () => { libraries.forEach(library => library.dispose()); defaults.setCompilerOptions(prior); };
    });
    return () => { active = false; dispose(); };
  }, [runtime, input.libraries]);
  useEffect(() => () => {
    for (const model of owned.current.values()) if (!model.isDisposed() && !model.isAttachedToEditor()) model.dispose();
    owned.current.clear();
  }, []);
  return attach;
}
