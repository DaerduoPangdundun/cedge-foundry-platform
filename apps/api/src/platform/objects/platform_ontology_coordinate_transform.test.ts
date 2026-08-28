import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { OntologyCoordinateTransformDefinition } from "#shared/ontology";
import {
  ontologyCoordinateTransformValidationIssues,
  projectOntologyCoordinateTransforms
} from "./platform_ontology_coordinate_transform.js";

const HK1980_GRID_TO_WGS84: OntologyCoordinateTransformDefinition = {
  id: "hk1980-grid-to-wgs84",
  kind: "projected_point",
  source: {
    srid: 2326,
    proj4Definition: "+proj=tmerc +lat_0=22.31213333333334 +lon_0=114.1785555555556 +k=1 +x_0=836694.05 +y_0=819069.8 +ellps=intl +towgs84=-162.619,-276.959,-161.764,0.067753,-2.243649,-1.158827,-1.094246 +units=m +no_defs",
    eastingPropertyId: "easting",
    northingPropertyId: "northing",
    axisOrder: "easting_northing"
  },
  target: {
    srid: 4326,
    longitudePropertyId: "longitude",
    latitudePropertyId: "latitude",
    axisOrder: "longitude_latitude"
  }
};

describe("Ontology coordinate transform projection", () => {
  it("projects Hong Kong 1980 Grid coordinates to the PostGIS WGS84 result", () => {
    const projected = projectOntologyCoordinateTransforms({
      easting: 835_892,
      northing: 819_518
    }, [HK1980_GRID_TO_WGS84]);

    assert.ok(Math.abs(Number(projected.longitude) - 114.17322503824217) < 1e-9);
    assert.ok(Math.abs(Number(projected.latitude) - 22.31464996348084) < 1e-9);
  });

  it("does not manufacture a target point from missing or invalid source coordinates", () => {
    assert.deepEqual(
      projectOntologyCoordinateTransforms({ easting: 835_892 }, [HK1980_GRID_TO_WGS84]),
      { easting: 835_892 }
    );
    assert.deepEqual(
      projectOntologyCoordinateTransforms({ easting: "invalid", northing: 819_518 }, [HK1980_GRID_TO_WGS84]),
      { easting: "invalid", northing: 819_518 }
    );
  });

  it("fails closed for unsafe definitions, wrong targets, and duplicate target pairs", () => {
    const unsafe = structuredClone(HK1980_GRID_TO_WGS84);
    unsafe.source.proj4Definition = "+init=epsg:2326";
    assert.ok(ontologyCoordinateTransformValidationIssues([unsafe]).some((issue) => issue.includes("bounded proj4")));

    const wrongTarget = structuredClone(HK1980_GRID_TO_WGS84);
    (wrongTarget.target.srid as number) = 3857;
    assert.ok(ontologyCoordinateTransformValidationIssues([wrongTarget]).some((issue) => issue.includes("target must be WGS84")));

    const duplicate = structuredClone(HK1980_GRID_TO_WGS84);
    duplicate.id = "duplicate-target";
    assert.ok(ontologyCoordinateTransformValidationIssues([HK1980_GRID_TO_WGS84, duplicate])
      .some((issue) => issue.includes("duplicates a target property pair")));
  });
});
