import { describe, expect, it } from "vitest";
import type { ObjectType } from "../../../shared/types";
import {
  canDeleteEditableProperty,
  editablePropertiesForObjectType,
  objectTypePropertiesChanged,
  updateEditableProperty
} from "./useObjectTypeDetailState";

describe("ontology object detail property drafts", () => {
  it("preserves configured property metadata for editing", () => {
    const objectType = weatherObservation({
      properties: [
        { id: "weatherObservationId", label: "Weather observation ID", type: "string", required: true, sourceField: "primary-key" },
        { id: "riskLevel", label: "Risk level", type: "string", required: false }
      ]
    });

    const properties = editablePropertiesForObjectType(objectType);

    expect(properties).toEqual(objectType.properties);
    expect(properties).not.toBe(objectType.properties);
    expect(objectTypePropertiesChanged(objectType, properties)).toBe(false);
  });

  it("detects an added property as a draft change", () => {
    const objectType = weatherObservation({
      properties: [
        { id: "weatherObservationId", label: "Weather observation ID", type: "string", required: true }
      ]
    });
    const properties = [
      ...editablePropertiesForObjectType(objectType),
      { id: "windSpeedKnots", label: "Wind speed knots", type: "number", required: false }
    ];

    expect(objectTypePropertiesChanged(objectType, properties)).toBe(true);
  });

  it("materializes legacy key properties before adding new fields", () => {
    const objectType = weatherObservation({
      properties: undefined,
      keyProperties: ["weatherObservationId", "areaName"]
    });

    expect(editablePropertiesForObjectType(objectType)).toEqual([
      { id: "weatherObservationId", label: "weatherObservationId", type: "string", required: true },
      { id: "areaName", label: "areaName", type: "string", required: true }
    ]);
  });

  it("enforces active and key property deletion rules", () => {
    const properties = editablePropertiesForObjectType(weatherObservation({
      properties: [
        { id: "weatherObservationId", label: "ID", type: "string", required: true, developmentStatus: "experimental" },
        { id: "areaName", label: "Area", type: "string", required: false, developmentStatus: "experimental" },
        { id: "status", label: "Status", type: "string", required: false, developmentStatus: "active" },
        { id: "notes", label: "Notes", type: "string", required: false, developmentStatus: "experimental" }
      ]
    }));
    const keys = { primaryKey: "weatherObservationId", displayField: "areaName" };

    expect(canDeleteEditableProperty(properties, "weatherObservationId", keys)).toBe(false);
    expect(canDeleteEditableProperty(properties, "areaName", keys)).toBe(false);
    expect(canDeleteEditableProperty(properties, "status", keys)).toBe(false);
    expect(canDeleteEditableProperty(properties, "notes", keys)).toBe(true);
  });

  it("clears stale advanced configuration when a property type changes", () => {
    const properties = editablePropertiesForObjectType(weatherObservation({
      properties: [{
        id: "payload",
        label: "Payload",
        type: "struct",
        structFields: [{ id: "code", apiName: "code", label: "Code", type: "string" }],
        sharedPropertyId: "shared-property:payload",
        valueTypeId: "value-type:payload",
        valueFormatting: { kind: "foundry_id" },
        required: false
      }]
    }));

    expect(updateEditableProperty(properties, "payload", { type: "string" })[0]).toEqual({
      id: "payload",
      label: "Payload",
      type: "string",
      required: false
    });
  });
});

function weatherObservation(patch: Partial<ObjectType>): ObjectType {
  return {
    id: "WeatherObservation",
    name: "Weather observation",
    primaryKey: "weatherObservationId",
    displayField: "areaName",
    keyProperties: ["weatherObservationId", "areaName"],
    ...patch
  } as ObjectType;
}
