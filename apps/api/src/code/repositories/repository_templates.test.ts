import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { CodeBuildRecord } from "#shared/code";
import { publishCodeBuildArtifact } from "../build/code_build_artifact.js";
import { runCodeBuildTests } from "../runtime/code_build_test_runner.js";
import { codeRepositoryTemplates } from "./repository_templates.js";

describe("Function Code Repository templates", () => {
  it("provides buildable TypeScript v1, TypeScript v2, and Python Function starters", async () => {
    const root = await mkdtemp(join(tmpdir(), "function-template-test-"));
    try {
      for (const templateId of ["function-typescript-v1", "function-typescript", "function-python"]) {
        const template = codeRepositoryTemplates.find((candidate) => candidate.templateId === templateId);
        assert(template, `template ${templateId} should exist`);
        assert.equal(template.kind, "function");
        const files = template.files({
          repoId: `repo-${templateId}`,
          repoName: `${template.name} test`
        });
        const entrypoint = template.entrypoint!;
        assert(files.some((file) => file.path === entrypoint));
        const result = await publishCodeBuildArtifact(
          root,
          { namespace: templateId },
          `repo-${templateId}`,
          "main",
          files.map((file) => ({
            repoId: `repo-${templateId}`,
            path: file.path,
            content: file.content,
            language: file.path.split(".").pop() ?? "text",
            size: Buffer.byteLength(file.content),
            modifiedAt: "2026-07-28T00:00:00.000Z"
          }))
        );
        assert.equal(
          result.diagnostics.some((diagnostic) => diagnostic.severity === "error"),
          false,
          JSON.stringify(result.diagnostics)
        );
        assert(result.artifact?.entrypoints.includes(
          entrypoint.replace(/\.ts$/, ".js")
        ));
        const testCheck = await runCodeBuildTests(root, { namespace: templateId }, {
          status: "succeeded",
          artifact: result.artifact
        } as CodeBuildRecord);
        assert(testCheck, `template ${templateId} should publish a test artifact`);
        assert.equal(testCheck.status, "passing", JSON.stringify(testCheck.diagnostics));
        assert.match(testCheck.description, /1 passed, 0 failed/);
        if (templateId === "function-typescript") {
          const selectedCheck = await runCodeBuildTests(root, { namespace: templateId }, {
            status: "succeeded",
            artifact: result.artifact
          } as CodeBuildRecord, {
            testPath: "src/index.test.ts",
            testName: "summarizes records"
          });
          assert.equal(selectedCheck?.status, "passing", JSON.stringify(selectedCheck?.diagnostics));
          assert.match(selectedCheck?.description ?? "", /1 passed, 0 failed/);
        }
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
