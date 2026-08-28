import { describe, expect, it } from "vitest";
import { createI18n, type Locale, type MessageKey } from "../../../i18n";

const functionDetailKeys = [
  "ontology.functionMonitoringLoadWarning",
  "ontology.functionMetricsLoadFailed",
  "ontology.functionMonitorsLoadFailed",
  "ontology.functionRunsLoadFailed"
] as const satisfies readonly MessageKey[];

describe("Ontology Function detail localization", () => {
  it.each<Locale>(["en-US", "zh-CN", "ja-JP", "de-DE"])(
    "provides every observability warning in %s",
    (locale) => {
      const i18n = createI18n(locale);
      for (const key of functionDetailKeys) {
        expect(i18n.t(key)).not.toBe(key);
        expect(i18n.t(key).trim()).not.toBe("");
      }
    }
  );

  it("uses clear Chinese observability warnings", () => {
    const i18n = createI18n("zh-CN");
    expect(i18n.t("ontology.functionMonitoringLoadWarning")).toBe("部分可观测性数据暂时不可用");
    expect(i18n.t("ontology.functionMetricsLoadFailed")).toBe("暂时无法加载函数指标。");
    expect(i18n.t("ontology.functionMonitorsLoadFailed")).toBe("暂时无法加载监控规则。");
    expect(i18n.t("ontology.functionRunsLoadFailed")).toBe("暂时无法加载运行历史。");
  });
});
