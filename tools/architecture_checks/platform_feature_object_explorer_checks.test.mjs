import assert from "node:assert/strict";
import test from "node:test";
import { checkObjectExplorerBoundary } from "./platform_feature_object_explorer_checks.mjs";

const check = (file, source) => {
  const errors = [];
  checkObjectExplorerBoundary(file, source, errors);
  return errors;
};

test("accepts the thin Object Explorer runtime entrypoint", () => {
  assert.deepEqual(check(
    "apps/foundry-web/src/features/object-explorer/ObjectExplorerApp.tsx",
    'export { ObjectExplorerAppView as ObjectExplorerApp } from "./app/ObjectExplorerAppView";'
  ), []);
});

test("rejects flat implementation files at the Object Explorer root", () => {
  assert.equal(check(
    "apps/foundry-web/src/features/object-explorer/ObjectResultsTable.tsx",
    "export function ObjectResultsTable() {}"
  ).length, 1);
});

test("rejects transport folded into presentation", () => {
  assert.equal(check(
    "apps/foundry-web/src/features/object-explorer/records/ObjectResultsTable.tsx",
    'apiPost("/api/proposals", request);'
  ).length, 1);
});

test("rejects browser state folded into the pure domain", () => {
  assert.equal(check(
    "apps/foundry-web/src/features/object-explorer/domain/objectExplorerModel.ts",
    'const saved = window.localStorage.getItem("explorer");'
  ).length, 1);
});

test("accepts the governed Object Explorer client contract", () => {
  assert.deepEqual(check(
    "apps/foundry-web/src/features/object-explorer/client/objectExplorerClient.ts",
    `
      withProjectIdQuery("/api/action-types", projectId);
      withProjectResourceQuery(path, projectId, resourceId, resourceType);
      \`/api/search?\${params.toString()}\`;
      \`/api/objects/search?\${params.toString()}\`;
      \`/api/objects/query\${params.size}\`;
      \`/api/objects/aggregate\${params.size}\`;
    `
  ), []);
});

test("rejects cross-feature imports that pierce Object Explorer internals", () => {
  assert.equal(check(
    "apps/foundry-web/src/features/map/Map.tsx",
    'import { useObjectExplorerQuery } from "../object-explorer/controllers/useObjectExplorerQuery";'
  ).length, 1);
  assert.deepEqual(check(
    "apps/foundry-web/src/features/map/Map.tsx",
    'import { useObjectExplorerQuery } from "../object-explorer/public/objectExplorerPublic";'
  ), []);
});
