import { describe, expect, it } from "vitest";
import { createInitialI18n, isI18nLoaded, loadI18n, loadMessages } from "./loader";

describe("i18n loader", () => {
  it("keeps only error-boundary bootstrap copy in the eager runtime", () => {
    const i18n = createInitialI18n("de-DE");

    expect(isI18nLoaded("de-DE")).toBe(false);
    expect(i18n.t("app.errorBoundary.reload")).toBe("Neu laden");
    expect(i18n.t("section.overview.label")).toBe("section.overview.label");
  });

  it("deduplicates concurrent loads and retains the resolved dictionary", async () => {
    const first = loadMessages("en-US");
    const second = loadMessages("en-US");

    expect(first).toBe(second);
    const resolved = await first;
    expect(isI18nLoaded("en-US")).toBe(true);
    await expect(loadMessages("en-US")).resolves.toBe(resolved);
  });

  it("loads every full locale dictionary on demand", async () => {
    const locales = ["zh-CN", "en-US", "ja-JP", "de-DE"] as const;
    const dictionaries = await Promise.all(locales.map((locale) => loadI18n(locale)));

    for (const [index, i18n] of dictionaries.entries()) {
      expect(i18n.locale).toBe(locales[index]);
      expect(i18n.t("section.overview.label")).not.toBe("section.overview.label");
    }
    expect(dictionaries[1].t("section.overview.label")).toBe("Overview");
  });

  it("uses the current AIP Chatbot Studio product name and localizes the Lite runtime", async () => {
    const [zh, en, ja] = await Promise.all([
      loadI18n("zh-CN"),
      loadI18n("en-US"),
      loadI18n("ja-JP")
    ]);

    expect(en.t("agentStudio.productTitle")).toBe("AIP Chatbot Studio");
    expect(en.t("agentStudio.agentConfiguration")).toBe("Chatbot configuration");
    expect(zh.t("agentStudio.productTitle")).toBe("AIP 对话机器人工作室");
    expect(zh.t("agentStudio.agentConfiguration")).toBe("对话机器人配置");
    expect(zh.t("agentStudio.lite.askChatbot")).toBe("询问对话机器人");
    expect(ja.t("agentStudio.lite.askChatbot")).toBe("チャットボットに質問");
  });

  it("keeps Workflow Lineage distinct from Data Lineage in navigation labels", async () => {
    const [zh, en] = await Promise.all([loadI18n("zh-CN"), loadI18n("en-US")]);

    expect(en.t("section.workflowLineage.label")).toBe("Workflow Lineage");
    expect(zh.t("section.workflowLineage.label")).toBe("工作流血缘");
    expect(en.t("section.workflowLineage.label")).not.toBe("Data Lineage");
    expect(en.t("section.dataConnection.label")).toBe("Data Connection");
    expect(en.t("section.dataConnection.label")).not.toBe("Data Connectors");
    expect(en.t("dataConnection.title")).toBe("Data Connection");
    expect(en.t("dataConnection.homeTitle")).toBe("Data Connection");
    expect(zh.t("dataConnection.title")).toBe("数据连接");
    expect(zh.t("dataConnection.homeTitle")).toBe("数据连接");
  });
});
