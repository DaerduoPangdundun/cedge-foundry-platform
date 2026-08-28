import { describe, expect, it } from "vitest";
import type { I18nApi } from "../../../../i18n/core";
import type { ObjectType } from "../../../../shared/types";
import { mapSearchAroundMeasureSeries } from "./mapSearchAroundMeasures";

const i18n = { locale: "en-US", t: (key: string) => key } as I18nApi;
const vesselType = {
  id: "Vessel",
  displayField: "name",
  properties: [{ id: "speed", label: { default: "Speed" } }],
  timeSeriesProperties: [{ propertyId: "speed" }]
} as ObjectType;

describe("Map Search Around measures", () => {
  it("materializes published returned measures as timeline series", () => {
    const series = mapSearchAroundMeasureSeries([{
      measureId: "speed",
      objects: [{ objectTypeId: "Vessel", objectId: "v-1" }]
    }], [{
      objectTypeId: "Vessel",
      objectId: "v-1",
      properties: { name: "Shrimp supply vessel" },
      timeSeries: { properties: { speed: [
        { timestamp: "2026-08-03T00:00:00.000Z", value: 8.5 }
      ] } }
    }], [vesselType], i18n);
    expect(series).toHaveLength(1);
    expect(series[0]).toMatchObject({
      objectTypeId: "Vessel", objectId: "v-1", propertyId: "speed",
      label: "Speed", objectLabel: "Shrimp supply vessel", visible: true
    });
  });

  it("omits ungoverned measures and missing samples", () => {
    const records = [{
      objectTypeId: "Vessel", objectId: "v-1", properties: { name: "Vessel" },
      timeSeries: { properties: { speed: [] } }
    }];
    expect(mapSearchAroundMeasureSeries([{
      measureId: "unpublished", objects: [{ objectTypeId: "Vessel", objectId: "v-1" }]
    }], records, [vesselType], i18n)).toEqual([]);
    expect(mapSearchAroundMeasureSeries([{
      measureId: "speed", objects: [{ objectTypeId: "Vessel", objectId: "v-1" }]
    }], records, [vesselType], i18n)).toEqual([]);
  });
});
