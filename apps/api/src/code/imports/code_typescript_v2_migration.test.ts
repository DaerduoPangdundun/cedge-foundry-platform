import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { previewTypescriptV2Migration } from "./code_typescript_v2_migration.js";

describe("TypeScript v1 to v2 migration preview", () => {
  it("generates standalone TypeScript v2 source for a compatible decorated Function", () => {
    const preview = previewTypescriptV2Migration("functions-repo", [{
      path: "functions-typescript/src/index.ts",
      content: [
        'import { Function, Integer } from "@foundry/functions-api";',
        'import { Uuid } from "@foundry/functions-utils";',
        "export class MathFunctions {",
        "  @Function()",
        "  public increment(value: Integer): Integer {",
        "    const id = Uuid.random();",
        "    return value + id.length;",
        "  }",
        "}"
      ].join("\n")
    }]);

    assert.deepEqual(preview.summary, { discovered: 1, generated: 1, manual: 0 });
    const candidate = preview.candidates[0]!;
    assert.equal(candidate.status, "generated");
    assert.match(candidate.generatedSource ?? "", /from "@osdk\/functions"/);
    assert.match(candidate.generatedSource ?? "", /randomUUID/);
    assert.match(candidate.generatedSource ?? "", /export default function increment/);
    assert.doesNotMatch(candidate.generatedSource ?? "", /@Function/);
  });

  it("reports explicit blockers instead of fabricating an Ontology edit conversion", () => {
    const preview = previewTypescriptV2Migration("functions-repo", [{
      path: "functions-typescript/src/index.ts",
      content: [
        'import { OntologyEditFunction } from "@foundry/functions-api";',
        'import { Objects } from "@foundry/ontology-api";',
        "export class EditFunctions {",
        "  @OntologyEditFunction()",
        "  public create(id: string): void { Objects.create().employee(id); }",
        "}"
      ].join("\n")
    }]);

    assert.deepEqual(preview.summary, { discovered: 1, generated: 0, manual: 1 });
    assert.equal(preview.candidates[0]?.generatedSource, undefined);
    assert.ok(preview.candidates[0]?.issues.some((item) =>
      item.code === "ontology_edit_requires_explicit_batch"
    ));
  });
});
