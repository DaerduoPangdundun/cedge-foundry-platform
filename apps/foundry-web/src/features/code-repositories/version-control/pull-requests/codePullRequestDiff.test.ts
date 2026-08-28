import { describe, expect, it } from "vitest";
import { parsePullRequestDiff } from "./codePullRequestDiff";

describe("parsePullRequestDiff", () => {
  it("preserves file boundaries and reviewable old/new line numbers", () => {
    const files = parsePullRequestDiff([
      "diff --foundry a/src/a.py b/src/a.py",
      "--- master/src/a.py",
      "+++ feature/src/a.py",
      "-old one",
      "-old two",
      "+new one",
      "+new two",
      "diff --foundry a/src/b.py b/src/b.py",
      "--- /dev/null",
      "+++ feature/src/b.py",
      "+created"
    ].join("\n"));

    expect(files).toEqual([
      {
        path: "src/a.py",
        lines: [
          { kind: "deletion", content: "old one", oldLine: 1 },
          { kind: "deletion", content: "old two", oldLine: 2 },
          { kind: "addition", content: "new one", newLine: 1 },
          { kind: "addition", content: "new two", newLine: 2 }
        ]
      },
      {
        path: "src/b.py",
        lines: [{ kind: "addition", content: "created", newLine: 1 }]
      }
    ]);
  });
});
