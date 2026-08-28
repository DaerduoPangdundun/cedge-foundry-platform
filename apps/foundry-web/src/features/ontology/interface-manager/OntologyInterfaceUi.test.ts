import { describe, expect, it } from "vitest";
import { createI18n } from "../../../i18n";
import { interfaceLinkConstraintSummary, sharedPropertyOptionLabel } from "./OntologyInterfaceUi";

describe("sharedPropertyOptionLabel", () => {
  it("uses the requested locale and includes the API name", () => {
    expect(sharedPropertyOptionLabel({
      id: "forecast-summary",
      apiName: "forecastSummary",
      label: {
        default: "Forecast",
        translations: {
          "zh-CN": "预报"
        }
      }
    }, "zh-CN")).toBe("预报 · forecastSummary");
  });

  it("does not repeat an identical API name", () => {
    expect(sharedPropertyOptionLabel({
      id: "sourceId",
      apiName: "sourceId",
      label: "sourceId"
    }, "en-US")).toBe("sourceId");
  });
});

describe("interfaceLinkConstraintSummary", () => {
  it("localizes the target kind and cardinality without exposing enum values", () => {
    const constraint = {
      targetKind: "objectType" as const,
      targetId: "Vessel",
      cardinality: "one_to_many" as const
    };

    expect(interfaceLinkConstraintSummary(constraint, createI18n("zh-CN"))).toBe("对象类型: Vessel · 一对多");
    expect(interfaceLinkConstraintSummary(constraint, createI18n("en-US"))).toBe("Object type: Vessel · One-to-many");
  });
});
