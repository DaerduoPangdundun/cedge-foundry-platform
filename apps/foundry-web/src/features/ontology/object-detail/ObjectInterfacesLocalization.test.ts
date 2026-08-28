import { describe, expect, it } from "vitest";
import { createI18n } from "../../../i18n";

describe("object interface tab localization", () => {
  it("uses native interface terminology in every supported locale", () => {
    expect(createI18n("zh-CN").t("detail.interfaces")).toBe("接口");
    expect(createI18n("zh-CN").t("detail.objectInterfacesMappingCount", { mapped: 1, total: 2 }))
      .toBe("1/2 个属性映射");
    expect(createI18n("ja-JP").t("detail.objectInterfacesComplete")).toBe("完了");
    expect(createI18n("de-DE").t("detail.objectInterfacesIncomplete")).toBe("Unvollständig");
    expect(createI18n("en-US").t("detail.objectInterfacesSelect")).toBe("Select an interface to implement");
  });
});
