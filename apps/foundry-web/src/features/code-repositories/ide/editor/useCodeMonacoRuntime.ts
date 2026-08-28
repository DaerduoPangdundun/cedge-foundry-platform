import type { Monaco, OnMount } from "@monaco-editor/react";
import type { editor as MonacoEditor, Position } from "monaco-editor";
import { useEffect, useState } from "react";
import type { CodeDebugBreakpoint, FoundryCodeFile } from "../../../../shared/types";

export function useCodeMonacoRuntime({
  activeFile,
  activeDebugLine,
  activeDebugPath,
  breakpoints,
  editorContent,
  onRunTest,
  onToggleBreakpoint
}: {
  activeFile: FoundryCodeFile | null;
  activeDebugLine?: number;
  activeDebugPath?: string;
  breakpoints?: CodeDebugBreakpoint[];
  editorContent: string;
  onRunTest?: (path: string, testName: string) => void;
  onToggleBreakpoint?: (path: string, line: number) => void;
}) {
  const [runtimeEditor, setRuntimeEditor] = useState<{
    editor: MonacoEditor.IStandaloneCodeEditor;
    monaco: Monaco;
  } | null>(null);

  const handleEditorMount: OnMount = (editor, monaco) => {
    setRuntimeEditor({ editor, monaco });
    const pythonProvider = monaco.languages.registerCompletionItemProvider("python", {
      triggerCharacters: [".", "(", "_"],
      provideCompletionItems: (model: MonacoEditor.ITextModel, position: Position) => {
        const word = model.getWordUntilPosition(position);
        const range = {
          startLineNumber: position.lineNumber,
          endLineNumber: position.lineNumber,
          startColumn: word.startColumn,
          endColumn: word.endColumn
        };
        const snippet = monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet;
        return {
          suggestions: [
            {
              label: "transform_df",
              kind: monaco.languages.CompletionItemKind.Function,
              insertText: "@transform_df(\n    Output(\"${1:/data/source-output}\"),\n)\ndef compute(${2:source}):\n    return ${2:source}",
              insertTextRules: snippet,
              documentation: "Create a dataframe transform.",
              range
            },
            {
              label: "Output",
              kind: monaco.languages.CompletionItemKind.Class,
              insertText: "Output(\"${1:/data/source-output}\")",
              insertTextRules: snippet,
              documentation: "Bind a Foundry dataset output.",
              range
            },
            {
              label: "Source",
              kind: monaco.languages.CompletionItemKind.Class,
              insertText: "Source(\"${1:ri.magritte.source.0}\")",
              insertTextRules: snippet,
              documentation: "An input that binds the Source to the transform runtime. Use it with the @external_systems decorator.",
              range
            },
            {
              label: "@external_systems",
              kind: monaco.languages.CompletionItemKind.Function,
              insertText: "@external_systems(\n    ${1:source}=Source(\"${2:ri.magritte.source.0}\"),\n)",
              insertTextRules: snippet,
              documentation: "Configure an external system source for a transform.",
              range
            },
            {
              label: "external_systems.get_client",
              kind: monaco.languages.CompletionItemKind.Method,
              insertText: "external_systems.get_client(${1:SOURCE})",
              insertTextRules: snippet,
              documentation: "Resolve the external system client for a source.",
              range
            },
            {
              label: "get_https_connection",
              kind: monaco.languages.CompletionItemKind.Method,
              insertText: "get_https_connection()",
              documentation: "Access the configured HTTPS connection for an external system source.",
              range
            },
            {
              label: "get_secret",
              kind: monaco.languages.CompletionItemKind.Method,
              insertText: "get_secret(\"${1:SECRET_NAME}\")",
              insertTextRules: snippet,
              documentation: "Read a secret configured on the external system source.",
              range
            },
            {
              label: "raise_for_status",
              kind: monaco.languages.CompletionItemKind.Method,
              insertText: "raise_for_status()",
              documentation: "Raise an error when the external HTTP response failed.",
              range
            },
            {
              label: "ctx.spark_session.createDataFrame",
              kind: monaco.languages.CompletionItemKind.Method,
              insertText: "ctx.spark_session.createDataFrame([[\"${1:Hello}\", \"${2:World}\"]], schema=[\"${3:phrase}\"])",
              insertTextRules: snippet,
              documentation: "Create a small Spark dataframe for testing.",
              range
            }
          ]
        };
      }
    });
    const hoverProvider = monaco.languages.registerHoverProvider("python", {
      provideHover: (model: MonacoEditor.ITextModel, position: Position) => {
        const word = model.getWordAtPosition(position);
        if (!word || !["Source", "external_systems", "transform_df", "Output"].includes(word.word)) return null;
        const range = {
          startLineNumber: position.lineNumber,
          endLineNumber: position.lineNumber,
          startColumn: word.startColumn,
          endColumn: word.endColumn
        };
        if (word.word === "transform_df") {
          return {
            range,
            contents: [
              {
                value: [
                  "**@transform_df(*outputs, **inputs)**",
                  "",
                  "Declares a dataframe transform. The returned Spark DataFrame is written to the configured output dataset.",
                  "",
                  "```python",
                  "@transform_df(",
                  "    Output(\"/data/source-output\"),",
                  ")",
                  "def compute(source, ctx):",
                  "    return ctx.spark_session.createDataFrame([])",
                  "```"
                ].join("\n")
              }
            ]
          };
        }
        if (word.word === "Output") {
          return {
            range,
            contents: [
              {
                value: [
                  "**Output(path_or_rid)**",
                  "",
                  "Binds a transform output to a Foundry dataset path or RID. Use the final dataset RID before building production code."
                ].join("\n")
              }
            ]
          };
        }
        return {
          range,
          contents: [
            {
              value: [
                "**Source(alias, stop_propagating=None, stop_requiring=None)**",
                "",
                "An input that binds the Source to the transform runtime.",
                "The source parameter is configured with connections and secrets available on the Source.",
                "",
                "```python",
                "@external_systems(",
                "    source=Source(\"SOURCE_ID\"),",
                ")",
                "```"
              ].join("\n")
            }
          ]
        };
      }
    });
    editor.onDidDispose(() => {
      pythonProvider.dispose();
      hoverProvider.dispose();
      setRuntimeEditor(null);
    });
  };

  useEffect(() => {
    if (!runtimeEditor) return;
    let typescriptBindings: { dispose(): void } | undefined;
    let javascriptBindings: { dispose(): void } | undefined;
    const restartCodeAssist = (event: Event) => {
      const detail = (event as CustomEvent<{
        declarations?: unknown;
        revision?: unknown;
      }>).detail;
      if (
        typeof detail?.declarations !== "string"
        || typeof detail.revision !== "string"
      ) return;
      const library = [{
        content: detail.declarations,
        filePath: "file:///node_modules/@foundry/ontology-api/index.d.ts"
      }];
      typescriptBindings?.dispose();
      javascriptBindings?.dispose();
      typescriptBindings = runtimeEditor.monaco.languages.typescript.typescriptDefaults.setExtraLibs(library);
      javascriptBindings = runtimeEditor.monaco.languages.typescript.javascriptDefaults.setExtraLibs(library);
    };
    window.addEventListener("foundry-code-assist-restart", restartCodeAssist);
    return () => {
      window.removeEventListener("foundry-code-assist-restart", restartCodeAssist);
      typescriptBindings?.dispose();
      javascriptBindings?.dispose();
    };
  }, [runtimeEditor]);

  useEffect(() => {
    if (!runtimeEditor) return;
    const model = runtimeEditor.editor.getModel();
    if (!model) return;
    const owner = "foundry-code-external-systems";
    if (!activeFile?.path.endsWith(".py") || !editorContent.includes("transforms.external.systems")) {
      runtimeEditor.monaco.editor.setModelMarkers(model, owner, []);
      return;
    }
    const markers: MonacoEditor.IMarkerData[] = [];
    const lines = editorContent.split(/\r?\n/);
    const pushLineMarker = (predicate: (line: string) => boolean, message: string) => {
      const index = lines.findIndex(predicate);
      if (index < 0) return;
      markers.push({
        severity: runtimeEditor.monaco.MarkerSeverity.Warning,
        message,
        startLineNumber: index + 1,
        endLineNumber: index + 1,
        startColumn: 1,
        endColumn: Math.max(lines[index].length + 1, 2)
      });
    };
    pushLineMarker(
      (line) => line.includes("from transforms.external.systems import"),
      "External systems imports are resolved by the Foundry Worker runtime."
    );
    pushLineMarker(
      (line) => line.includes("Output(\"/data/"),
      "Replace this output path with the production dataset RID before build."
    );
    if (!editorContent.includes("@external_systems(")) {
      pushLineMarker(
        (line) => line.includes("Source(") || line.includes("@transform"),
        "Add @external_systems(...) so the source is bound to the transform runtime."
      );
    }
    runtimeEditor.monaco.editor.setModelMarkers(model, owner, markers);
  }, [activeFile?.path, editorContent, runtimeEditor]);

  useEffect(() => {
    if (!runtimeEditor) return;
    const model = runtimeEditor.editor.getModel();
    const path = activeFile?.path;
    const isTestFile = Boolean(path && /(^|\/)(__tests__|tests?)(\/|$)|\.(test|spec)\.(?:tsx?|py)$/i.test(path));
    if (!model || !path) return;
    const lines = editorContent.split(/\r?\n/);
    const tests = !isTestFile ? [] : lines.flatMap((line, index) => {
      const typescript = line.match(/\b(?:test|it)\s*\(\s*["'`]([^"'`]+)["'`]/);
      const python = line.match(/^\s*def\s+(test_[A-Za-z0-9_]+)\s*\(/);
      const name = typescript?.[1] ?? python?.[1];
      return name ? [{ lineNumber: index + 1, name }] : [];
    });
    const breakpointLines = new Set((breakpoints ?? [])
      .filter((item) => item.path === path)
      .map((item) => item.line));
    const testByLine = new Map(tests.map((item) => [item.lineNumber, item]));
    const glyphDecorations: MonacoEditor.IModelDeltaDecoration[] = lines.flatMap((line, index) => {
      const lineNumber = index + 1;
      const test = testByLine.get(lineNumber);
      const breakpoint = breakpointLines.has(lineNumber);
      if (!line.trim() && !breakpoint) return [];
      return [{
        range: new runtimeEditor.monaco.Range(lineNumber, 1, lineNumber, 1),
        options: {
          glyphMarginClassName: breakpoint
            ? "code-debug-breakpoint-glyph"
            : test
              ? "code-test-play-glyph"
              : "code-debug-breakpoint-candidate",
          glyphMarginHoverMessage: {
            value: test
              ? `Run test: ${test.name}. Alt-click to ${breakpoint ? "remove" : "set"} a breakpoint.`
              : breakpoint
                ? "Breakpoint. Click to remove."
                : "Set breakpoint"
          }
        }
      }];
    });
    if (activeDebugPath === path && activeDebugLine) {
      glyphDecorations.push({
        range: new runtimeEditor.monaco.Range(activeDebugLine, 1, activeDebugLine, 1),
        options: {
          isWholeLine: true,
          className: "code-debug-active-line"
        }
      });
    }
    const decorations = runtimeEditor.editor.createDecorationsCollection(glyphDecorations);
    const click = runtimeEditor.editor.onMouseDown((event) => {
      if (event.target.type !== runtimeEditor.monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN) return;
      const lineNumber = event.target.position?.lineNumber;
      if (!lineNumber) return;
      const selected = testByLine.get(lineNumber);
      if (selected && !event.event.altKey) {
        onRunTest?.(path, selected.name);
      } else {
        onToggleBreakpoint?.(path, lineNumber);
      }
    });
    return () => {
      click.dispose();
      decorations.clear();
    };
  }, [
    activeDebugLine,
    activeDebugPath,
    activeFile?.path,
    breakpoints,
    editorContent,
    onRunTest,
    onToggleBreakpoint,
    runtimeEditor
  ]);

  return { handleEditorMount };
}
