import { Icon, Spinner } from "@blueprintjs/core";
import type { OnMount } from "@monaco-editor/react";
import { useEffect, useState } from "react";
import type { I18nApi } from "../../../../i18n";
import type { FoundryCodeFile, ThemeMode } from "../../../../shared/types";
import { FoundryMonacoEditor } from "../../../../vendor/FoundryMonacoEditor";
import { monacoLanguage } from "../../domain/codeUtils";
import {
  CODE_EDITOR_PREFERENCES_EVENT,
  readCodeEditorPreferences,
  type CodeEditorPreferences
} from "./codeEditorPreferences";

export type CodeMonacoSurfaceProps = {
  activeFile: FoundryCodeFile | null;
  editorContent: string;
  i18n: I18nApi;
  repoId: string;
  theme: ThemeMode;
  onEditorChange: (value: string) => void;
  onMount: OnMount;
};

export function CodeMonacoSurface({
  activeFile,
  editorContent,
  i18n,
  repoId,
  theme,
  onEditorChange,
  onMount
}: CodeMonacoSurfaceProps) {
  const [preferences, setPreferences] = useState(readCodeEditorPreferences);

  useEffect(() => {
    const onPreferences = (event: Event) => {
      setPreferences((event as CustomEvent<CodeEditorPreferences>).detail ?? readCodeEditorPreferences());
    };
    const onStorage = () => setPreferences(readCodeEditorPreferences());
    window.addEventListener(CODE_EDITOR_PREFERENCES_EVENT, onPreferences);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(CODE_EDITOR_PREFERENCES_EVENT, onPreferences);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  return (
    <div className="code-editor-shell">
      {activeFile ? (
        <FoundryMonacoEditor
          className="code-monaco-editor"
          height="100%"
          language={monacoLanguage(activeFile)}
          loading={<div className="loading-state"><Spinner size={20} /></div>}
          path={`${repoId}/${activeFile.path}`}
          theme={theme === "dark" ? "vs-dark" : "vs"}
          value={editorContent}
          onChange={(value) => onEditorChange(value ?? "")}
          onMount={(editor, monaco) => {
            onMount(editor, monaco);
          }}
          options={{
            automaticLayout: true,
            cursorBlinking: "smooth",
            fontFamily: "\"IBM Plex Mono\", Consolas, \"Courier New\", monospace",
            fontSize: preferences.fontSize,
            glyphMargin: true,
            lineHeight: 21,
            minimap: { enabled: preferences.minimap },
            renderLineHighlight: "all",
            scrollBeyondLastLine: false,
            quickSuggestions: { other: true, comments: false, strings: true },
            smoothScrolling: true,
            suggestOnTriggerCharacters: true,
            tabSize: 4,
            wordWrap: preferences.wordWrap ? "on" : "off"
          }}
        />
      ) : (
        <div className="code-editor-placeholder">
          <Icon icon="code" />
          <span>{i18n.t("code.noFileSelected")}</span>
        </div>
      )}
    </div>
  );
}
