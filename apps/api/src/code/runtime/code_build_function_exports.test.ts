import assert from "node:assert/strict";
import { it } from "node:test";
import type { CodeFile } from "#shared/code";
import { extractCodeBuildFunctionExports } from "./code_build_function_exports.js";

it("discovers only public decorated methods on exported TypeScript v1 classes", () => {
  const result = extractCodeBuildFunctionExports([file([
    "export class Functions {",
    "  @Function() public increment(value: number) { return value + 1; }",
    "  @Edits(Employee) @OntologyEditFunction() public updateName() {}",
    '  @Query({ apiName: "findEmployee" }) public findEmployee() {}',
    "  private helper() {}",
    "}"
  ].join("\n"))]);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.functions, [{
    kind: "query",
    entrypoint: "src/index.js",
    functionName: "Functions.findEmployee",
    runtime: "typescript_v1"
  }, {
    kind: "function",
    entrypoint: "src/index.js",
    functionName: "Functions.increment",
    runtime: "typescript_v1"
  }, {
    kind: "ontology_edit",
    entrypoint: "src/index.js",
    functionName: "Functions.updateName",
    runtime: "typescript_v1",
    editedObjectTypes: ["Employee"]
  }]);
});

it("publishes an unambiguous versioned function interface implementation", () => {
  const result = extractCodeBuildFunctionExports([file([
    "export class Models {",
    "  @ChatCompletion()",
    "  public async complete(messages: Messages, params: Params): Promise<Response> {",
    "    return {} as Response;",
    "  }",
    "}"
  ].join("\n"))], {
    formatVersion: 1,
    objectTypes: [],
    linkTypes: [],
    sources: [],
    functions: [],
    valueTypes: [],
    functionInterfaces: [{
      rid: "ri.function-interface.main.chat-completion",
      version: "1.2.3"
    }]
  });
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.functions[0]?.functionInterface, {
    rid: "ri.function-interface.main.chat-completion",
    version: "1.2.3",
    decorator: "ChatCompletion",
    inputs: ["messages", "params"],
    outputType: "Promise<Response>"
  });
});

it("fails closed when a function interface import is ambiguous or its signature is invalid", () => {
  const source = [file([
    "export class Models {",
    "  @ChatCompletion()",
    "  public complete(prompt: string): string { return prompt; }",
    "}"
  ].join("\n"))];
  const result = extractCodeBuildFunctionExports(source, {
    formatVersion: 1,
    objectTypes: [],
    linkTypes: [],
    sources: [],
    functions: [],
    valueTypes: [],
    functionInterfaces: [{
      rid: "ri.function-interface.main.chat-completion",
      version: "1"
    }]
  });
  assert.match(result.diagnostics[0]?.message ?? "", /messages and params in that order/);
  assert.deepEqual(result.functions, []);
});

it("uses an index re-export entrypoint and infers Ontology edit provenance", () => {
  const result = extractCodeBuildFunctionExports([
    file([
      "export class EmployeeEdits {",
      "  @OntologyEditFunction()",
      "  public update(employee: Employee) {",
      "    employee.name = 'Ada';",
      "    Objects.create().department('engineering');",
      "  }",
      "}"
    ].join("\n"), "src/edits.ts"),
    file('export { EmployeeEdits } from "./edits";', "src/index.ts")
  ]);

  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.functions, [{
    kind: "ontology_edit",
    entrypoint: "src/index.js",
    functionName: "EmployeeEdits.update",
    runtime: "typescript_v1",
    editedObjectTypes: ["Department", "Employee"]
  }]);
});

function file(content: string, path = "src/index.ts"): CodeFile {
  return {
    repoId: "decorator-repository",
    path,
    language: "typescript",
    content,
    size: Buffer.byteLength(content),
    modifiedAt: "2026-07-28T00:00:00.000Z"
  };
}
