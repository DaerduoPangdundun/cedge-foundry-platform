import { describe, expect, it } from "vitest";
import { objectInterfaceDialogCopy, objectInterfaceEditorCopy } from "./ObjectInterfaceCopy";

describe("object interface workflow copy", () => {
  it("uses native ontology terminology in Chinese", () => {
    const dialog = objectInterfaceDialogCopy("zh-CN");
    const editor = objectInterfaceEditorCopy("zh-CN");

    expect(dialog.linkTypes).toBe("关系类型");
    expect(dialog.actionConstraints).toBe("动作类型约束");
    expect(dialog.implementationOverviewDescription).not.toMatch(/Link|Action/);
    expect(editor.linkMappings).toBe("关系类型映射");
    expect(editor.actionConstraints).toBe("动作类型约束");
    expect(editor.requiredAction).toBe("选择必需动作…");
    expect(editor.actionParameter).toBe("动作参数");
  });

  it("does not fall back to English for Japanese or German", () => {
    expect(objectInterfaceDialogCopy("ja-JP").implementInterface).toBe("インターフェースを実装");
    expect(objectInterfaceEditorCopy("ja-JP").interfaces).toBe("インターフェース");
    expect(objectInterfaceEditorCopy("ja-JP").requiredParameter).toBe("必須パラメーターを選択…");
    expect(objectInterfaceDialogCopy("de-DE").implementInterface).toBe("Schnittstelle implementieren");
    expect(objectInterfaceEditorCopy("de-DE").interfaces).toBe("Schnittstellen");
    expect(objectInterfaceEditorCopy("de-DE").optionalAction).toBe("Optionale Aktion überspringen");
  });

  it("falls back to English for an unknown locale", () => {
    expect(objectInterfaceDialogCopy("fr-FR").implementInterface).toBe("Implement an interface");
    expect(objectInterfaceEditorCopy("fr-FR").interfaces).toBe("Interfaces");
  });
});
