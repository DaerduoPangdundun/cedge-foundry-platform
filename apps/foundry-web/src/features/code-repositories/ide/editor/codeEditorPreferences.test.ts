// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  CODE_EDITOR_PREFERENCES_EVENT,
  DEFAULT_CODE_EDITOR_PREFERENCES,
  readCodeEditorPreferences,
  writeCodeEditorPreferences
} from "./codeEditorPreferences";

describe("code editor preferences", () => {
  beforeEach(() => window.localStorage.clear());

  it("uses safe defaults for missing or invalid browser values", () => {
    expect(readCodeEditorPreferences()).toEqual(DEFAULT_CODE_EDITOR_PREFERENCES);
    window.localStorage.setItem("foundry.code-repositories.editor-preferences", JSON.stringify({
      fontSize: 99,
      minimap: "yes",
      wordWrap: true
    }));
    expect(readCodeEditorPreferences()).toEqual({
      fontSize: 13,
      minimap: false,
      wordWrap: true
    });
  });

  it("persists changes and notifies the mounted Monaco editor", () => {
    const listener = vi.fn();
    window.addEventListener(CODE_EDITOR_PREFERENCES_EVENT, listener);
    writeCodeEditorPreferences({ fontSize: 16, minimap: true, wordWrap: true });

    expect(readCodeEditorPreferences()).toEqual({ fontSize: 16, minimap: true, wordWrap: true });
    expect(listener).toHaveBeenCalledOnce();
    window.removeEventListener(CODE_EDITOR_PREFERENCES_EVENT, listener);
  });
});
