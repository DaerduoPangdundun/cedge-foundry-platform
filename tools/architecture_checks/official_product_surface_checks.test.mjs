import assert from "node:assert/strict";
import test from "node:test";
import { checkOfficialProductSurfaceBoundary } from "./official_product_surface_checks.mjs";

function errorsFor(file, text = "") {
  const errors = [];
  checkOfficialProductSurfaceBoundary(file, text, errors);
  return errors;
}

test("rejects standalone Scenario sections and aliases", () => {
  assert.equal(errorsFor("apps/foundry-web/src/features/scenarios/Scenarios.tsx", "export function Scenarios() {}").length, 1);
  assert.equal(errorsFor("apps/foundry-web/src/shared/types.ts", 'export type SectionId = "overview" | "scenarios";').length, 1);
  assert.equal(errorsFor("apps/foundry-web/src/shared/section-registry.ts", 'aliases: ["scenarios"]').length, 1);
});

test("rejects flat Dataset Preview source and cross-product domain behavior", () => {
  assert.equal(errorsFor("apps/foundry-web/src/features/dataset-preview/DatasetPreview.tsx", "").length, 1);
  assert.ok(errorsFor(
    "apps/foundry-web/src/features/dataset-preview/domain/datasetPreviewModel.ts",
    "export function buildDatasetObjectCreateRequest() {}"
  ).length > 0);
});

test("accepts layered Dataset Preview and Vertex Scenario sources", () => {
  assert.deepEqual(errorsFor("apps/foundry-web/src/features/dataset-preview/app/DatasetPreviewApp.tsx", "export function DatasetPreview() {}"), []);
  assert.deepEqual(errorsFor("apps/foundry-web/src/features/vertex/panels/VertexScenarioPanel.tsx", "export function VertexScenarioPanel() {}"), []);
});
