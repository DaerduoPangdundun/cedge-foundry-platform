import assert from "node:assert/strict";
import test from "node:test";
import type { PipelineDeploymentArtifact } from "#shared/pipeline";
import {
  applyPipelineJobGroupSecurityInheritance,
  type PipelineDeploymentJobGroup
} from "./deployment.js";

function artifact(
  targetId: string,
  markings: string[],
  policyId?: string
): PipelineDeploymentArtifact {
  return {
    targetId,
    nodeKind: "output",
    datasetName: targetId,
    materializedAt: "2026-08-01T00:00:00.000Z",
    rowCount: 0,
    columns: [],
    rows: [],
    provenance: {
      provider: "test",
      sourceIds: [],
      syncIds: [],
      security: { ...(policyId ? { policyId } : {}), markings },
      diagnostics: []
    }
  };
}

const sharedGroup: PipelineDeploymentJobGroup = {
  id: "shared",
  name: "Shared outputs",
  outputIds: ["output-a", "output-b"],
  computeProfile: "medium"
};

test("inherits every input marking across outputs in one job group", () => {
  const result = applyPipelineJobGroupSecurityInheritance([
    artifact("output-a", ["licensed"], "licensed-policy"),
    artifact("output-b", ["restricted"], "restricted-policy"),
    artifact("outside", ["public"])
  ], sharedGroup);

  assert.deepEqual(result.find((candidate) => candidate.targetId === "output-a")?.provenance.security, {
    policyId: "licensed-policy",
    markings: ["licensed", "restricted"]
  });
  assert.deepEqual(result.find((candidate) => candidate.targetId === "output-b")?.provenance.security, {
    policyId: "restricted-policy",
    markings: ["licensed", "restricted"]
  });
  assert.deepEqual(result.find((candidate) => candidate.targetId === "outside")?.provenance.security, {
    markings: ["public"]
  });
  assert.match(
    result.find((candidate) => candidate.targetId === "output-a")?.provenance.diagnostics[0] ?? "",
    /Shared outputs inherited security markings across outputs: restricted/
  );
});

test("does not rewrite a single-output group", () => {
  const only = artifact("output-a", ["licensed"], "licensed-policy");
  const result = applyPipelineJobGroupSecurityInheritance([only], {
    ...sharedGroup,
    outputIds: ["output-a"]
  });

  assert.deepEqual(result, [only]);
});
