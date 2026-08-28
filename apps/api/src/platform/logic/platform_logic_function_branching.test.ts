import assert from "node:assert/strict";
import test from "node:test";
import type { LogicFunctionDefinition, LogicFunctionVersionRecord } from "#shared/logic";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createStaticLogicService } from "./platform_logic.js";
import {
  normalizeFunctionBranchContext,
  resolveFunctionBranchVersion,
  visibleFunctionVersions
} from "./platform_logic_function_branching.js";

test("accepts only AIP Logic and TypeScript v1 prereleases matching a stable target", () => {
  assert.deepEqual(
    normalizeFunctionBranchContext(
      { branchName: "feature/new-score", versionTarget: "2.0.0", baseMainVersion: "1.3.0" },
      definition("2.0.0-branch.1", "aip_logic")
    ),
    { branchName: "feature/new-score", versionTarget: "2.0.0", baseMainVersion: "1.3.0" }
  );
  assert.equal(
    normalizeFunctionBranchContext(
      { branchName: "a", versionTarget: "2.0.0" },
      definition("2.0.0-branch.1", "typescript_v1")
    )?.branchName,
    "a"
  );
  assert.throws(
    () => normalizeFunctionBranchContext(
      { branchName: "feature/python", versionTarget: "2.0.0" },
      definition("2.0.0-branch.1", "python")
    ),
    /not supported for runtime python/
  );
  assert.throws(
    () => normalizeFunctionBranchContext(
      { branchName: "feature/wrong-target", versionTarget: "2.1.0" },
      definition("2.0.0-branch.1", "typescript_v1")
    ),
    /must target 2.1.0/
  );
});

test("isolates branch versions and freezes main visibility at the branch base", () => {
  const versions = [
    record("1.0.0"),
    record("1.1.0"),
    record("1.2.0"),
    record("2.0.0-branch.1", "feature/a", "2.0.0", "1.1.0"),
    record("2.0.0-branch.2", "feature/a", "2.0.0", "1.1.0"),
    record("2.0.0-branch.1.other", "feature/b", "2.0.0", "1.2.0")
  ];

  assert.deepEqual(visibleFunctionVersions(versions).map((item) => item.version), ["1.0.0", "1.1.0", "1.2.0"]);
  const branchA = visibleFunctionVersions(versions, "feature/a");
  assert.deepEqual(branchA.map((item) => item.version), [
    "1.0.0",
    "1.1.0",
    "2.0.0-branch.1",
    "2.0.0-branch.2"
  ]);
  assert.equal(branchA.at(-1)?.branch?.rebaseRequired, true);
  assert.deepEqual(branchA.at(-1)?.branch?.newerMainVersions, ["1.2.0"]);
  assert.equal(
    resolveFunctionBranchVersion(versions, {
      branchName: "feature/a",
      versionTarget: "2.0.0"
    })?.version,
    "2.0.0-branch.2"
  );
  assert.equal(
    resolveFunctionBranchVersion(versions, {
      branchName: "feature/a",
      requestedVersion: "2.0.0-branch.1.other"
    }),
    null
  );

  const targetConflict = visibleFunctionVersions([...versions, record("2.0.0")], "feature/a")
    .find((item) => item.version === "2.0.0-branch.2");
  assert.equal(targetConflict?.branch?.mergeReady, false);
  assert.deepEqual(
    targetConflict?.branch?.mergeBlockedReasons,
    ["rebase_required", "version_target_published"]
  );
});

test("publishes and executes the latest preview only inside its branch and version target", async () => {
  const persistence = createMemoryPlatformPersistence();
  const logic = createStaticLogicService({
    appRoot: process.cwd(),
    storage: { namespace: "logic-function-branch-integration" },
    version: "logic-function-branch-integration",
    functions: [],
    evalSuites: [],
    gaps: [],
    nextActions: [],
    persistence
  });
  const tenant = { organizationId: "branch-org", spaceId: "branch-space" };
  const main = await logic.upsertDraft({
    draftId: "score",
    status: "publish_ready",
    definition: { ...definition("1.0.0", "aip_logic"), status: "stable" },
    validationProblems: [],
    actor: "publisher",
    ...tenant
  });
  const functionId = main.draft.publishedFunctionId!;
  const branchContext = {
    branchName: "feature/scoring",
    versionTarget: "2.0.0",
    baseMainVersion: "1.0.0"
  };
  await logic.upsertDraft({
    draftId: "score-feature-scoring",
    status: "publish_ready",
    branch: branchContext,
    definition: {
      ...definition("2.0.0-branch.1", "aip_logic"),
      familyId: functionId
    },
    validationProblems: [],
    actor: "branch-author",
    ...tenant
  });
  await logic.upsertDraft({
    draftId: "score-feature-scoring-next",
    status: "publish_ready",
    branch: branchContext,
    definition: {
      ...definition("2.0.0-branch.2", "aip_logic"),
      familyId: functionId
    },
    validationProblems: [],
    actor: "branch-author",
    ...tenant
  });

  assert.equal((await logic.getFunction(functionId, tenant))?.version, "1.0.0");
  assert.deepEqual(
    (await logic.listFunctionVersions!(functionId, tenant)).map((item) => item.version),
    ["1.0.0"]
  );
  const branchScope = { ...tenant, branchName: "feature/scoring", versionTarget: "2.0.0" };
  assert.equal((await logic.getFunction(functionId, branchScope))?.version, "2.0.0-branch.2");
  assert.deepEqual(
    (await logic.listFunctionVersions!(functionId, branchScope)).map((item) => item.version),
    ["2.0.0-branch.2", "2.0.0-branch.1", "1.0.0"]
  );
  const run = await logic.runFunction({
    functionId,
    input: {},
    actor: "branch-user",
    ...branchScope
  });
  assert.equal(run.run.functionVersion, "2.0.0-branch.2");
  await assert.rejects(
    logic.runFunction({
      functionId,
      version: "2.0.0-branch.2",
      input: {},
      actor: "main-user",
      ...tenant
    }),
    /version 2.0.0-branch.2 is not available/
  );

  await logic.upsertDraft({
    draftId: "score",
    status: "publish_ready",
    definition: { ...definition("1.1.0", "aip_logic"), status: "stable" },
    validationProblems: [],
    actor: "main-publisher",
    ...tenant
  });
  const rebased = await logic.rebaseFunctionBranch(
    functionId,
    { branchName: "feature/scoring", versionTarget: "2.0.0" },
    "branch-author",
    tenant
  );
  assert.equal(rebased.draft.definition.version, "2.0.0-branch.3");
  assert.equal(rebased.draft.branch?.baseMainVersion, "1.1.0");

  const merged = await logic.mergeFunctionBranch(
    functionId,
    { branchName: "feature/scoring", versionTarget: "2.0.0" },
    "branch-author",
    tenant
  );
  assert.equal(merged.draft.definition.version, "2.0.0");
  assert.equal(merged.draft.definition.status, "stable");
  assert.equal((await logic.getFunction(functionId, tenant))?.version, "2.0.0");
  await assert.rejects(
    logic.mergeFunctionBranch(
      functionId,
      { branchName: "feature/scoring", versionTarget: "2.0.0" },
      "branch-author",
      tenant
    ),
    /version_target_published/
  );
});

function definition(
  version: string,
  kind: "aip_logic" | "typescript_v1" | "typescript_v2" | "python"
): LogicFunctionDefinition {
  return {
    id: "function.branch",
    title: "Branch Function",
    description: "Branch Function",
    version,
    status: "preview",
    inputs: [],
    outputs: [],
    blocks: [],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: { objectTypeIds: [], readPolicy: "current_user" },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "full"
    },
    runtime: {
      kind,
      deployment: "in_process",
      language: kind === "python" ? "python" : kind === "aip_logic" ? "aip_logic" : "typescript",
      supportsConfiguration: true,
      configurableResources: ["timeout"],
      isolated: false
    },
    evalSuiteIds: [],
    tags: [],
    updatedAt: "2026-07-25T00:00:00.000Z"
  };
}

function record(
  version: string,
  branchName?: string,
  versionTarget?: string,
  baseMainVersion?: string
): LogicFunctionVersionRecord {
  return {
    functionId: "function.branch",
    familyId: "function.branch",
    version,
    definition: definition(version, "aip_logic"),
    ...(branchName && versionTarget ? {
      branch: {
        branchName,
        versionTarget,
        baseMainVersion,
        branchedPrerelease: true
      }
    } : {}),
    publishedAt: "2026-07-25T00:00:00.000Z",
    publishedBy: "author"
  };
}
