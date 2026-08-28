import assert from "node:assert/strict";
import test from "node:test";
import { ontologyGeoPointText, parseOntologyGeoPoint } from "./pipeline_ontology_geopoint.js";

test("Ontology GeoPoint uses canonical latitude,longitude WGS84 text", () => {
  assert.deepEqual(parseOntologyGeoPoint(" 1.375 , 103.839 "), { latitude: 1.375, longitude: 103.839 });
  assert.equal(ontologyGeoPointText("1.375", "103.839"), "1.375,103.839");
});

test("Ontology GeoPoint rejects missing, nonnumeric, and out-of-range coordinates", () => {
  assert.equal(parseOntologyGeoPoint(""), null);
  assert.equal(parseOntologyGeoPoint("north,east"), null);
  assert.equal(parseOntologyGeoPoint("103.839,1.375"), null);
  assert.equal(ontologyGeoPointText("", ""), null);
  assert.equal(ontologyGeoPointText(" ", "103.839"), null);
  assert.equal(ontologyGeoPointText(null, "103.839"), null);
  assert.equal(ontologyGeoPointText("1.375", undefined), null);
  assert.equal(ontologyGeoPointText("1.375", "220"), null);
});

test("Ontology GeoPoint preserves valid zero coordinates", () => {
  assert.equal(ontologyGeoPointText(0, 0), "0,0");
  assert.equal(ontologyGeoPointText("0", "0"), "0,0");
});
