import { loader } from "@monaco-editor/react";
import * as monaco from "monaco-editor/editor/editor.api.js";
import editorWorker from "monaco-editor/editor/editor.worker?worker";
import cssWorker from "monaco-editor/language/css/css.worker?worker";
import jsonWorker from "monaco-editor/language/json/json.worker?worker";
import typescriptWorker from "monaco-editor/language/typescript/ts.worker?worker";

type MonacoWorkerConstructor = new () => Worker;

const workerByLabel: Record<string, MonacoWorkerConstructor> = {
  css: cssWorker,
  javascript: typescriptWorker,
  json: jsonWorker,
  typescript: typescriptWorker
};

globalThis.MonacoEnvironment = {
  getWorker(_moduleId: string, label: string): Worker {
    const WorkerConstructor = workerByLabel[label] ?? editorWorker;
    return new WorkerConstructor();
  }
};

let configurePromise: Promise<void> | undefined;

export function configureMonacoLocalRuntime(): Promise<void> {
  configurePromise ??= Promise.all([
    import("./monaco-local-editor-core-features"),
    import("./monaco-local-editor-assistance-features"),
    import("./monaco-local-language-support")
  ]).then(() => {
    // Supplying the installed, curated ESM runtime prevents the React loader
    // from falling back to jsDelivr. The two dynamic feature boundaries keep
    // Monaco's optional UI, assistance, and language registrations out of its
    // core chunk.
    loader.config({ monaco });
  });
  return configurePromise;
}
