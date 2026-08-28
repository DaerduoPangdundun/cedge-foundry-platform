import { describe, expect, it } from "vitest";
import { createI18n, type Locale, type MessageKey } from "../../../i18n";

const editorKeys = [
  "actionDetail.forms.addParameter",
  "actionDetail.forms.inputMode.userInput",
  "actionDetail.forms.defaultValueSource",
  "actionDetail.forms.dropdown.fromObjectSet",
  "actionDetail.rules.addOntologyRule",
  "actionDetail.rules.propertyMappings",
  "actionDetail.rules.mappingSource.currentUser",
  "actionDetail.rules.schedule.add",
  "actionDetail.rules.schedule.unavailable",
  "actionDetail.rules.schedule.unavailableOption",
  "cleanup.createDeletionProposal",
  "cleanup.deleteRequiresMultiple",
  "cleanup.deletionPreflightBlocked",
  "cleanup.usageCoverage.pendingTitle",
  "cleanup.usageCoverage.pendingDescription",
  "cleanup.usageCoverage.truncatedTitle",
  "cleanup.usageCoverage.truncatedDescription"
] as const satisfies readonly MessageKey[];

describe("Ontology Action editor localization", () => {
  it.each<Locale>(["en-US", "zh-CN", "ja-JP", "de-DE"])(
    "provides every deep editor message in %s",
    (locale) => {
      const i18n = createI18n(locale);
      for (const key of editorKeys) {
        expect(i18n.t(key)).not.toBe(key);
        expect(i18n.t(key).trim()).not.toBe("");
      }
    }
  );

  it("uses Chinese labels for the visible parameter and rule workflows", () => {
    const i18n = createI18n("zh-CN");
    expect(i18n.t("actionDetail.forms.addParameter")).toBe("添加参数");
    expect(i18n.t("actionDetail.forms.defaultValueSource")).toBe("默认值来源");
    expect(i18n.t("actionDetail.forms.dropdown.fromObjectSet")).toBe("从对象集合获取选项");
    expect(i18n.t("actionDetail.rules.propertyMappings")).toBe("属性映射");
    expect(i18n.t("actionDetail.rules.schedule.add")).toBe("添加计划任务规则");
    expect(i18n.t("cleanup.createDeletionProposal")).toBe("创建删除提案");
  });
});
