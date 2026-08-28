import assert from "node:assert/strict";
import test from "node:test";
import {
  codeBundleBudgetForChunk,
  findMissingCodeBundleChunks,
  resolveCodeBundleBudgets
} from "./foundry_code_bundle_budget.mjs";

test("Code bundle budgets resolve defaults and environment overrides", () => {
  const budgets = resolveCodeBundleBudgets({ FOUNDRY_WEB_MAX_CODE_IDE_JS_CHUNK_KB: "25.5" });
  assert.equal(budgets.find((budget) => budget.prefix === "CodeRepositories-" && budget.kind === "js")?.limitKb, 86);
  assert.equal(budgets.find((budget) => budget.prefix === "CodeDeveloperHome-" && budget.kind === "js")?.limitKb, 20);
  assert.equal(budgets.find((budget) => budget.prefix === "CodeRepositoryDialogs-" && budget.kind === "js")?.limitKb, 10);
  assert.equal(budgets.find((budget) => budget.prefix === "CodeRepositoryWorkspaceView-" && budget.kind === "css")?.limitKb, 46);
  assert.equal(budgets.find((budget) => budget.prefix === "CodeRepositoryWorkspaceModeContent-")?.limitKb, 7);
  assert.equal(budgets.find((budget) => budget.prefix === "CodeRepositoryIdeView-")?.limitKb, 25.5);
});

test("Code bundle budgets match kind and stable pre-hash prefix", () => {
  const budgets = resolveCodeBundleBudgets({});
  assert.equal(
    codeBundleBudgetForChunk({ kind: "js", name: "CodeRepositoryActivityPage-deadbeef.js" }, budgets)?.limitKb,
    10
  );
  assert.equal(
    codeBundleBudgetForChunk({ kind: "css", name: "CodeRepositories-deadbeef.css" }, budgets)?.limitKb,
    24
  );
  assert.equal(
    codeBundleBudgetForChunk({ kind: "js", name: "CodeRepositoryWorkspaceView-deadbeef.js" }, budgets)?.limitKb,
    24
  );
  assert.equal(
    codeBundleBudgetForChunk({ kind: "js", name: "CodeRepositoryWorkspaceModeContent-deadbeef.js" }, budgets)?.limitKb,
    7
  );
});

test("Code bundle budgets fail closed when a deferred chunk disappears", () => {
  const budgets = resolveCodeBundleBudgets({});
  const chunks = budgets
    .filter((budget) => !(budget.prefix === "CodeRepositoryWorkspaceView-" && budget.kind === "css"))
    .map((budget) => ({ kind: budget.kind, name: `${budget.prefix}hash.${budget.kind}` }));
  assert.deepEqual(
    findMissingCodeBundleChunks(chunks, budgets).map((budget) => budget.prefix),
    ["CodeRepositoryWorkspaceView-"]
  );
});
