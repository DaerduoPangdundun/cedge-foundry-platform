import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import type { CodeBuildRecord, CodeDebugSession, CodeFile } from "#shared/code";
import { publishCodeBuildArtifact } from "../build/code_build_artifact.js";
import {
  commandCodeBuildDebugSession,
  evaluateCodeBuildDebugSession,
  getCodeBuildDebugSession,
  startCodeBuildDebugSession
} from "./code_build_debugger.js";

const tenant = { organizationId: "org-debug", spaceId: "space-debug" };

it("pauses an immutable Function test at a source-mapped breakpoint and inspects variables", async () => {
  const appRoot = await mkdtemp(join(tmpdir(), "function-debugger-"));
  const storage = { namespace: "function-debugger-test" };
  let sessionId: string | undefined;
  try {
    const files = [
      codeFile("src/index.ts", [
        "export function addOne(value: number): number {",
        "  const next = value + 1;",
        "  return next;",
        "}",
        ""
      ].join("\n")),
      codeFile("src/index.test.ts", [
        'import { addOne } from "./index";',
        "",
        'test("debug addOne", () => {',
        "  const input = 41;",
        "  const result = addOne(input);",
        "  expect(result).toBe(42);",
        "});",
        ""
      ].join("\n"))
    ];
    const published = await publishCodeBuildArtifact(
      appRoot,
      storage,
      "debug-repo",
      "main",
      files
    );
    assert(published.artifact, JSON.stringify(published.diagnostics));
    const build = {
      buildId: "debug-build",
      repoId: "debug-repo",
      status: "succeeded",
      artifact: published.artifact
    } as unknown as CodeBuildRecord;
    const started = await startCodeBuildDebugSession(
      appRoot,
      storage,
      tenant,
      "debug-author",
      "debug-repo",
      build,
      {
        testPath: "src/index.test.ts",
        testName: "debug addOne",
        breakpoints: [{ path: "src/index.ts", line: 2 }]
      }
    );
    sessionId = started.sessionId;
    const paused = await waitForStatus(started.sessionId, "paused");
    assert.equal(paused.activePath, "src/index.ts");
    assert.equal(paused.activeLine, 2);
    assert(paused.frames[0]?.variables.some((value) => value.name === "value" && value.value === 41));

    const evaluated = await evaluateCodeBuildDebugSession(
      tenant,
      "debug-author",
      started.sessionId,
      "value + 1",
      paused.frames[0]?.frameId
    );
    assert.equal(evaluated.result.value, 42);

    await commandCodeBuildDebugSession(tenant, "debug-author", started.sessionId, "resume");
    const completed = await waitForStatus(started.sessionId, "completed");
    assert.equal(completed.result?.passed, 1);
    assert.equal(completed.result?.failed, 0);
  } finally {
    if (sessionId) {
      const session = getCodeBuildDebugSession(tenant, "debug-author", sessionId);
      if (!["completed", "failed", "stopped"].includes(session.status)) {
        await commandCodeBuildDebugSession(tenant, "debug-author", sessionId, "stop");
      }
    }
    await rm(appRoot, { recursive: true, force: true });
  }
});

it("runs and debugs a Function live preview from the immutable entrypoint", async () => {
  const appRoot = await mkdtemp(join(tmpdir(), "function-live-debugger-"));
  const storage = { namespace: "function-live-debugger-test" };
  let sessionId: string | undefined;
  try {
    const source = [
      "export default function main(input: { value: number }) {",
      "  const value = Number(input.value);",
      '  console.log("live value", value);',
      "  return { doubled: value * 2 };",
      "}",
      ""
    ].join("\n");
    const published = await publishCodeBuildArtifact(
      appRoot,
      storage,
      "live-debug-repo",
      "main",
      [codeFile("src/index.ts", source)]
    );
    assert(published.artifact, JSON.stringify(published.diagnostics));
    const started = await startCodeBuildDebugSession(
      appRoot,
      storage,
      tenant,
      "debug-author",
      "live-debug-repo",
      {
        buildId: "live-debug-build",
        repoId: "live-debug-repo",
        status: "succeeded",
        artifact: published.artifact
      } as unknown as CodeBuildRecord,
      {
        mode: "function",
        entrypoint: "src/index.ts",
        functionName: "default",
        input: { value: 21 },
        breakpoints: [{ path: "src/index.ts", line: 2 }]
      }
    );
    sessionId = started.sessionId;
    const paused = await waitForStatus(sessionId, "paused");
    assert.equal(paused.activePath, "src/index.ts");
    assert.equal(paused.activeLine, 2);
    assert(paused.frames[0]?.variables.some((item) => item.name === "input"));
    await commandCodeBuildDebugSession(tenant, "debug-author", sessionId, "resume");
    const completed = await waitForStatus(sessionId, "completed");
    assert.deepEqual(completed.result?.output, { doubled: 42 });
    assert.equal(completed.logs[0]?.level, "log");
    assert.equal(completed.logs[0]?.message, "live value 21");
    assert.match(completed.logs[0]?.timestamp ?? "", /^20\d\d-/);
  } finally {
    if (sessionId) {
      const session = getCodeBuildDebugSession(tenant, "debug-author", sessionId);
      if (!["completed", "failed", "stopped"].includes(session.status)) {
        await commandCodeBuildDebugSession(tenant, "debug-author", sessionId, "stop");
      }
    }
    await rm(appRoot, { recursive: true, force: true });
  }
});

async function waitForStatus(
  sessionId: string,
  status: CodeDebugSession["status"]
): Promise<CodeDebugSession> {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const session = getCodeBuildDebugSession(tenant, "debug-author", sessionId);
    if (session.status === status) return session;
    if (session.status === "failed") throw new Error(session.error || "debugger failed");
    if (["completed", "stopped"].includes(session.status)) {
      throw new Error(`debugger reached ${session.status} before ${status}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`debugger did not reach ${status}`);
}

function codeFile(path: string, content: string): CodeFile {
  return {
    repoId: "debug-repo",
    path,
    language: "typescript",
    content,
    size: Buffer.byteLength(content),
    modifiedAt: "2026-07-28T00:00:00.000Z"
  };
}
