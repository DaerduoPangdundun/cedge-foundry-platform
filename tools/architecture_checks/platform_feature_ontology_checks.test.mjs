import assert from "node:assert/strict";
import test from "node:test";
import { checkOntologyFrontendModelBoundary } from "./platform_feature_ontology_checks.mjs";

test("checkOntologyFrontendModelBoundary accepts ReviewChangesDialog direct shared review helper imports", () => {
  const errors = [];
  checkOntologyFrontendModelBoundary(
    "apps/foundry-web/src/features/ontology/review-changes/ReviewChangesDialog.tsx",
    [
      'import { pendingReviewDrafts, countFoundryReviewEdits } from "../../../shared/ontology-review-model";',
      'import { deletionImpactRows } from "./ReviewChangesModel";',
      "pendingReviewDrafts(drafts);",
      "countFoundryReviewEdits(drafts);"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkOntologyFrontendModelBoundary rejects ReviewChangesModel shared helper bridges", () => {
  const errors = [];
  checkOntologyFrontendModelBoundary(
    "apps/foundry-web/src/features/ontology/review-changes/ReviewChangesModel.ts",
    [
      'import { pendingReviewDrafts as sharedPendingReviewDrafts } from "../../../shared/ontology-review-model";',
      "export function pendingReviewDrafts(drafts) {",
      "  return sharedPendingReviewDrafts(drafts);",
      "}"
    ].join("\n"),
    errors
  );

  assert(errors.some((error) =>
    error.includes("Review changes model must not bridge shared review helpers")
  ));
});

test("checkOntologyFrontendModelBoundary rejects OntologyModel selection helper bridges", () => {
  const errors = [];
  checkOntologyFrontendModelBoundary(
    "apps/foundry-web/src/features/ontology/app/OntologyModel.ts",
    [
      'import { selectedObjectTypeForSelection } from "../../../shared/selection-model";',
      "export { selectedObjectTypeForSelection };"
    ].join("\n"),
    errors
  );

  assert(errors.some((error) =>
    error.includes("Ontology app model must not bridge shared selection helpers")
  ));
});

test("checkOntologyFrontendModelBoundary rejects auxiliary resource shared type bridges", () => {
  const errors = [];
  checkOntologyFrontendModelBoundary(
    "apps/foundry-web/src/features/ontology/auxiliary-resource-editor/OntologyAuxiliaryResourceModel.ts",
    [
      'import type { OntologyAuxiliaryResourceDraft } from "../../../shared/ontology-auxiliary-resource-model";',
      "export type { OntologyAuxiliaryResourceDraft };"
    ].join("\n"),
    errors
  );

  assert(errors.some((error) =>
    error.includes("Ontology auxiliary resource model must not re-export shared draft/editor types")
  ));
});

test("Ontology route surfaces remain lazy and reject eager detail imports", () => {
  const errors = [];
  checkOntologyFrontendModelBoundary(
    "apps/foundry-web/src/features/ontology/app/Ontology.tsx",
    [
      'import { ObjectTypeDetail } from "../object-detail/ObjectTypeDetail";',
      'import("../action-detail/ActionTypeDetail")',
      'import("../auxiliary-resource-editor/OntologyAuxiliaryResourceEditor")',
      'import("../function-detail/OntologyFunctionDetail")',
      'import("../interface-manager/OntologyInterfacesWorkspace")',
      'import("../link-detail/LinkTypeDetail")',
      'import("../overview/OntologyOverview")',
      'import("./OntologyModel")',
      "buildOntologyViewState();",
      "buildOntologyCatalogRowModel();"
    ].join("\n"),
    errors
  );

  assert(errors.some((error) => error.includes("../object-detail/ObjectTypeDetail") && error.includes("interaction-gated")));
  assert(errors.some((error) => error.includes("must not return to eager value imports")));
});
