import { describe, expect, it } from "vitest";
import { createI18n } from "../../../i18n";
import {
  createObjectTypePropertyTypeOptions,
  createObjectTypePropertySourceDisplay,
  createObjectTypePropertyTypeIcon,
  formatCreateObjectTypePropertyTypeLabel
} from "./CreateObjectTypePropertiesTable";

describe("createObjectTypePropertySourceDisplay", () => {
  it("shows datasource fields for non-required properties when sourceField is present", () => {
    const i18n = createI18n("en-US");

    expect(createObjectTypePropertySourceDisplay({ sourceField: "order_date" }, i18n)).toEqual({
      hasSourceField: true,
      label: "order_date"
    });
    expect(createObjectTypePropertySourceDisplay({}, i18n)).toEqual({
      hasSourceField: false,
      label: "User input / actions"
    });
  });
});

describe("createObjectTypePropertyTypeIcon", () => {
  it("uses type-specific icons for generated property rows", () => {
    expect(createObjectTypePropertyTypeIcon("string")).toBe("citation");
    expect(createObjectTypePropertyTypeIcon("enum")).toBe("tag");
    expect(createObjectTypePropertyTypeIcon("boolean")).toBe("tick-circle");
    expect(createObjectTypePropertyTypeIcon("number")).toBe("numerical");
    expect(createObjectTypePropertyTypeIcon("datetime")).toBe("time");
    expect(createObjectTypePropertyTypeIcon("object")).toBe("cube");
    expect(createObjectTypePropertyTypeIcon("array")).toBe("array");
    expect(createObjectTypePropertyTypeIcon("vector")).toBe("vector");
    expect(createObjectTypePropertyTypeIcon("unknown")).toBe("citation");
  });

  it("offers the official advanced property types in the creation wizard", () => {
    expect(createObjectTypePropertyTypeOptions).toEqual([
      "string",
      "integer",
      "short",
      "date",
      "timestamp",
      "boolean",
      "byte",
      "long",
      "float",
      "double",
      "decimal",
      "vector",
      "array",
      "struct",
      "media_reference",
      "time_series",
      "geotemporal_series",
      "attachment",
      "geopoint",
      "geoshape",
      "marking",
      "cipher"
    ]);
    expect(createObjectTypePropertyTypeOptions).toContain("array");
    expect(createObjectTypePropertyTypeOptions).toContain("struct");
    expect(createObjectTypePropertyTypeOptions).toContain("media_reference");
    expect(formatCreateObjectTypePropertyTypeLabel("vector")).toBe("Vector");
    expect(formatCreateObjectTypePropertyTypeLabel("boolean")).toBe("Boolean");
    expect(formatCreateObjectTypePropertyTypeLabel("media_reference")).toBe("Media Reference");
  });
});
