import { describe, expect, it } from "vitest";
import type { ActionType } from "../../../../shared/types";
import type { MapDrawing } from "../tools/mapTools";
import {
  mapApplicableGeometryActions,
  mapGeometryActionBinding,
  mapGeometryActionSubmission
} from "./mapGeometryActions";

describe("Map geometry Actions", () => {
  it("binds an official geo/geopoint parameter using latitude,longitude order", () => {
    const action = geometryAction("locate", [{
      id: "location",
      label: "Location",
      type: "string",
      required: true,
      typeClasses: [{ kind: "geo", name: "geopoint" }]
    }]);
    expect(mapGeometryActionBinding(action, pointDrawing)).toEqual({
      kind: "geopoint",
      parameterId: "location"
    });
    expect(mapGeometryActionSubmission(action, pointDrawing, {})).toEqual({
      submission: {
        parameters: { location: "1.3,103.8" },
        rationale: ""
      }
    });
  });

  it("binds official latitude and longitude number parameters", () => {
    const action = geometryAction("coordinate-pair", [{
      id: "lat",
      label: "Latitude",
      type: "number",
      required: true,
      typeClasses: [{ kind: "geo", name: "latitude" }]
    }, {
      id: "lon",
      label: "Longitude",
      type: "number",
      required: true,
      typeClasses: [{ kind: "geo", name: "longitude" }]
    }]);
    expect(mapGeometryActionSubmission(action, pointDrawing, {}))
      .toEqual({
        submission: {
          parameters: { lat: 1.3, lon: 103.8 },
          rationale: ""
        }
      });
  });

  it("serializes lines and polygons as a GeoJSON geometry string", () => {
    const action = geometryAction("create-zone", [{
      id: "geometry",
      label: "Geometry",
      type: "string",
      required: true,
      typeClasses: [{ kind: "geo", name: "geojson" }]
    }, {
      id: "rationale",
      label: "Rationale",
      type: "string",
      required: true
    }]);
    expect(mapGeometryActionSubmission(action, polygonDrawing, {
      rationale: "Safety exclusion"
    })).toEqual({
      submission: {
        parameters: {
          geometry: JSON.stringify({
            type: "Polygon",
            coordinates: [[
              [103.8, 1.3],
              [103.9, 1.3],
              [103.9, 1.4],
              [103.8, 1.3]
            ]]
          }),
          rationale: "Safety exclusion"
        },
        rationale: "Safety exclusion"
      }
    });
  });

  it("fails closed for ambiguous or non-project geometry bindings", () => {
    const ambiguous = geometryAction("ambiguous", [{
      id: "first",
      type: "string",
      required: true,
      typeClasses: [{ kind: "geo", name: "geojson" }]
    }, {
      id: "second",
      type: "string",
      required: true,
      typeClasses: [{ kind: "geo", name: "geojson" }]
    }]);
    expect(mapGeometryActionBinding(ambiguous, polygonDrawing)).toBeNull();
    expect(mapApplicableGeometryActions([
      ambiguous,
      { ...geometryAction("other-project", ambiguous.parameters ?? []), projectId: "other" }
    ], polygonDrawing, "project-one")).toEqual([]);

    const ambiguousPoint = geometryAction("ambiguous-point", [{
      id: "point",
      type: "string",
      required: true,
      typeClasses: [{ kind: "geo", name: "geopoint" }]
    }, {
      id: "latitude",
      type: "number",
      required: true,
      typeClasses: [{ kind: "geo", name: "latitude" }]
    }, {
      id: "longitude",
      type: "number",
      required: true,
      typeClasses: [{ kind: "geo", name: "longitude" }]
    }]);
    expect(mapGeometryActionBinding(ambiguousPoint, pointDrawing)).toBeNull();
  });
});

const pointDrawing: MapDrawing = {
  id: "point-one",
  shape: "point",
  coordinates: [[103.8, 1.3]]
};

const polygonDrawing: MapDrawing = {
  id: "polygon-one",
  shape: "polygon",
  coordinates: [[103.8, 1.3], [103.9, 1.3], [103.9, 1.4]]
};

function geometryAction(
  id: string,
  parameters: NonNullable<ActionType["parameters"]>
): ActionType {
  return {
    id,
    version: "1.0.0",
    title: id,
    description: "",
    projectId: "project-one",
    operation: "create",
    objectTypes: ["Zone"],
    ontology: {
      primaryObjectType: "Zone",
      affectedObjectTypes: ["Zone"],
      effectObjectTypes: ["Zone"]
    },
    riskLevel: "medium",
    executionMode: "proposal_only",
    approvalRequired: true,
    realWriteEnvironmentFlag: "ACTION_WRITE_ENABLED",
    parameters,
    validationRules: [],
    effects: [],
    requiredToolboxes: [],
    guardrails: []
  };
}
