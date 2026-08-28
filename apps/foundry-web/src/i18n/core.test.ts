import { afterEach, describe, expect, it } from "vitest";
import { createI18nFromMessages, detectLocale } from "./core";
import { zhCN } from "./locales/zh-CN";

const originalNavigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator");
const originalDocumentDescriptor = Object.getOwnPropertyDescriptor(globalThis, "document");

function setNavigatorLanguages(languages: string[], language = languages[0] ?? "") {
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { language, languages }
  });
}

afterEach(() => {
  if (originalNavigatorDescriptor) {
    Object.defineProperty(globalThis, "navigator", originalNavigatorDescriptor);
  } else {
    Reflect.deleteProperty(globalThis, "navigator");
  }

  if (originalDocumentDescriptor) {
    Object.defineProperty(globalThis, "document", originalDocumentDescriptor);
  } else {
    Reflect.deleteProperty(globalThis, "document");
  }
});

describe("detectLocale", () => {
  it("uses browser preferences before the document fallback", () => {
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: { documentElement: { lang: "zh-CN" } }
    });
    setNavigatorLanguages(["de-DE"]);

    expect(detectLocale()).toBe("de-DE");
  });

  it("uses the document locale when browser preferences are not supported", () => {
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: { documentElement: { lang: "ja-JP" } }
    });
    setNavigatorLanguages(["fr-FR"]);

    expect(detectLocale()).toBe("ja-JP");
  });

  it("uses an exact supported browser locale", () => {
    setNavigatorLanguages(["de-DE", "en-US"]);

    expect(detectLocale()).toBe("de-DE");
  });

  it("maps supported language families to the platform locale", () => {
    setNavigatorLanguages(["zh-TW"]);
    expect(detectLocale()).toBe("zh-CN");

    setNavigatorLanguages(["ja"]);
    expect(detectLocale()).toBe("ja-JP");

    setNavigatorLanguages(["en-GB"]);
    expect(detectLocale()).toBe("en-US");
  });

  it("falls back to English when no browser language is supported", () => {
    setNavigatorLanguages(["fr-FR", "es-ES"]);

    expect(detectLocale()).toBe("en-US");
  });
});

describe("runtime scheduler message interpolation", () => {
  it("renders scheduler metrics without leaking template braces", () => {
    const i18n = createI18nFromMessages("zh-CN", zhCN);

    expect(i18n.t("aipControl.runtime.dependencySchedulerMetrics", {
      intervalSeconds: 60,
      ticks: 3,
      drained: 0,
      failures: 0
    })).toBe("每 60 秒 · 3 次轮询 · 已排水 0 · 失败 0");
  });
});

describe("status localization", () => {
  it("does not leak ontology source-mapping enums into the Chinese UI", () => {
    const i18n = createI18nFromMessages("zh-CN", zhCN);

    expect(i18n.status("mapped")).toBe("已映射");
    expect(i18n.status("unmapped")).toBe("未映射");
    expect(i18n.status("stale")).toBe("已过期");
  });
});
