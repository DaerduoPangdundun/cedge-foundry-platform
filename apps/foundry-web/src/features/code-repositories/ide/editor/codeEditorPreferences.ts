export type CodeEditorPreferences = {
  fontSize: number;
  minimap: boolean;
  wordWrap: boolean;
};

export const DEFAULT_CODE_EDITOR_PREFERENCES: CodeEditorPreferences = {
  fontSize: 13,
  minimap: false,
  wordWrap: false
};

const STORAGE_KEY = "foundry.code-repositories.editor-preferences";
export const CODE_EDITOR_PREFERENCES_EVENT = "foundry:code-editor-preferences";

export function readCodeEditorPreferences(): CodeEditorPreferences {
  if (typeof window === "undefined") return DEFAULT_CODE_EDITOR_PREFERENCES;
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}") as Partial<CodeEditorPreferences>;
    return {
      fontSize: Number.isInteger(parsed.fontSize) && Number(parsed.fontSize) >= 10 && Number(parsed.fontSize) <= 24
        ? Number(parsed.fontSize)
        : DEFAULT_CODE_EDITOR_PREFERENCES.fontSize,
      minimap: typeof parsed.minimap === "boolean" ? parsed.minimap : DEFAULT_CODE_EDITOR_PREFERENCES.minimap,
      wordWrap: typeof parsed.wordWrap === "boolean" ? parsed.wordWrap : DEFAULT_CODE_EDITOR_PREFERENCES.wordWrap
    };
  } catch {
    return DEFAULT_CODE_EDITOR_PREFERENCES;
  }
}

export function writeCodeEditorPreferences(preferences: CodeEditorPreferences): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
  window.dispatchEvent(new CustomEvent<CodeEditorPreferences>(CODE_EDITOR_PREFERENCES_EVENT, {
    detail: preferences
  }));
}
