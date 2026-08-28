import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { CodeBuildRecord, CodeBuildResourceImports, CodeFile } from "#shared/code";
import type { OntologyRegistryResponse } from "#shared/ontology";
import { publishCodeBuildArtifact } from "../build/code_build_artifact.js";
import { runCodeBuildTests } from "../runtime/code_build_test_runner.js";
import { resolveCodeBuildOntologyImports } from "./code_build_ontology_imports.js";

describe("Code build Ontology imports", () => {
  it("resolves RID and Project imports into deterministic @foundry/ontology-api bindings", () => {
    const result = resolveCodeBuildOntologyImports(
      "functions-repo",
      "main",
      resources(),
      registry()
    );

    assert.deepEqual(result.diagnostics, []);
    assert.deepEqual(result.imports?.objectTypes.map((item) => item.apiName), ["Employee"]);
    assert.deepEqual(result.imports?.linkTypes.map((item) => item.apiName), ["manager"]);
    assert.deepEqual(result.imports?.interfaces.map((item) => item.apiName), ["Asset"]);
    assert.equal(result.files[0]?.path, "node_modules/@foundry/ontology-api/index.js");
    assert.match(result.files[0]?.content ?? "", /Employee/);
  });

  it("fails closed when an imported RID is absent from the scoped Ontology", () => {
    const requested = resources();
    requested.objectTypes = [{ rid: "ri.ontology.main.object-type.missing" }];
    const result = resolveCodeBuildOntologyImports("functions-repo", "main", requested, registry());

    assert.equal(result.imports, undefined);
    assert.equal(result.files.length, 0);
    assert.match(result.diagnostics[0]?.message ?? "", /was not found/);
  });

  it("creates typed Ontology stubs inside an immutable Function unit test", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "function-object-stub-"));
    const storage = { namespace: "function-object-stub-test" };
    try {
      const files = [
        codeFile("resources.json", JSON.stringify({
          version: 1,
          objectTypes: resources().objectTypes,
          linkTypes: resources().linkTypes,
          sources: [],
          functions: [],
          valueTypes: [],
          functionInterfaces: []
        })),
        codeFile("src/index.ts", [
          'import { Employee } from "@foundry/ontology-api";',
          "export function displayName(employee: Employee): string {",
          "  return employee.displayName;",
          "}",
          ""
        ].join("\n")),
        codeFile("src/index.test.ts", [
          'import { Objects } from "@foundry/ontology-api";',
          'import { displayName } from "./index";',
          "",
          'test("uses a created Employee stub", () => {',
          '  const employee = Objects.create().employee("employee-one");',
          '  employee.displayName = "Ada Lovelace";',
          '  expect(displayName(employee)).toBe("Ada Lovelace");',
          "});",
          ""
        ].join("\n"))
      ];
      const published = await publishCodeBuildArtifact(
        appRoot,
        storage,
        "functions-repo",
        "main",
        files,
        undefined,
        registry()
      );
      assert(published.artifact, JSON.stringify(published.diagnostics));
      const check = await runCodeBuildTests(appRoot, storage, {
        status: "succeeded",
        artifact: published.artifact
      } as CodeBuildRecord);
      assert.equal(check?.status, "passing", JSON.stringify(check?.diagnostics));
      assert.match(check?.description ?? "", /1 passed, 0 failed/);
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("verifies created, modified, deleted, linked, unlinked, and async Ontology edits", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "function-edit-verification-"));
    const storage = { namespace: "function-edit-verification-test" };
    try {
      const resourceFile = codeFile("resources.json", JSON.stringify({
        version: 1,
        objectTypes: resources().objectTypes,
        linkTypes: resources().linkTypes,
        sources: [],
        functions: [],
        valueTypes: [],
        functionInterfaces: []
      }));
      const files = [
        resourceFile,
        codeFile("src/index.ts", [
          'import { Objects } from "@foundry/ontology-api";',
          "export class EditFunctions {",
          '  create(id: string) { const value = Objects.create().employee(id); value.displayName = "Created"; }',
          '  modify(value: any) { value.displayName = "Modified"; }',
          "  delete(value: any) { value.delete(); }",
          "  link(value: any, manager: any) { value.manager.add(manager); }",
          "  unlink(value: any, manager: any) { value.manager.remove(manager); }",
          '  async modifyAsync(value: any) { await Promise.resolve(); value.displayName = "Async"; }',
          "}",
          ""
        ].join("\n")),
        codeFile("src/index.test.ts", [
          'import { Employee, Objects } from "@foundry/ontology-api";',
          'import { verifyOntologyEditFunction } from "@foundry/functions-testing-lib";',
          'import { EditFunctions } from "./index";',
          "const functions = new EditFunctions();",
          "",
          'test("verifies create", () => {',
          '  verifyOntologyEditFunction(() => functions.create("created"))',
          '    .createsObject({ objectType: Employee, properties: { displayName: "Created" } })',
          "    .hasNoMoreEdits();",
          "});",
          'test("verifies modify", () => {',
          '  const value = Objects.create().employee("modified");',
          '  verifyOntologyEditFunction(() => functions.modify(value))',
          '    .modifiesObject({ object: value, properties: { displayName: "Modified" } })',
          "    .hasNoMoreEdits();",
          "});",
          'test("verifies links", () => {',
          '  const value = Objects.create().employee("linked");',
          '  const manager = Objects.create().employee("manager");',
          "  verifyOntologyEditFunction(() => functions.link(value, manager))",
          "    .addsLink({ link: value.manager, linkedObject: manager })",
          "    .hasNoMoreEdits();",
          "  verifyOntologyEditFunction(() => functions.unlink(value, manager))",
          "    .removesLink({ link: value.manager, unlinkedObject: manager })",
          "    .hasNoMoreEdits();",
          "});",
          'test("verifies delete", () => {',
          '  const value = Objects.create().employee("deleted");',
          "  verifyOntologyEditFunction(() => functions.delete(value)).deletesObject(value).hasNoMoreEdits();",
          "});",
          'test("verifies async edits", async () => {',
          '  const value = Objects.create().employee("async");',
          "  (await verifyOntologyEditFunction(() => functions.modifyAsync(value)))",
          '    .modifiesObject({ object: value, properties: { displayName: "Async" } })',
          "    .hasNoMoreEdits();",
          "});",
          ""
        ].join("\n"))
      ];
      const published = await publishCodeBuildArtifact(
        appRoot,
        storage,
        "functions-repo",
        "main",
        files,
        undefined,
        registry()
      );
      assert(published.artifact, JSON.stringify(published.diagnostics));
      const check = await runCodeBuildTests(appRoot, storage, {
        status: "succeeded",
        artifact: published.artifact
      } as CodeBuildRecord);
      assert.equal(check?.status, "passing", JSON.stringify(check?.diagnostics));
      assert.match(check?.description ?? "", /5 passed, 0 failed/);
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("stubs ObjectSet searches and aggregations by deterministic expression", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "function-objectset-stub-"));
    const storage = { namespace: "function-objectset-stub-test" };
    try {
      const files = [
        codeFile("resources.json", JSON.stringify({
          version: 1,
          objectTypes: resources().objectTypes,
          linkTypes: resources().linkTypes,
          sources: [],
          functions: [],
          valueTypes: [],
          functionInterfaces: []
        })),
        codeFile("src/index.ts", [
          'import { Objects } from "@foundry/ontology-api";',
          "export async function totalScore() {",
          "  return Objects.search().employee().sum(s => s.score);",
          "}",
          "export async function firstTen(seed: any[]) {",
          '  return Objects.search().employee(seed).orderBy(s => s.score, "desc").takeAsync(10);',
          "}",
          "export function activeEmployees() {",
          '  return Objects.search().employee().filter(s => s.status === "active");',
          "}",
          ""
        ].join("\n")),
        codeFile("src/index.test.ts", [
          'import { Objects } from "@foundry/ontology-api";',
          'import { whenObjectSet } from "@foundry/functions-testing-lib";',
          'import { activeEmployees, firstTen, totalScore } from "./index";',
          "",
          'test("stubs an aggregation", async () => {',
          "  whenObjectSet(Objects.search().employee().sum(s => s.score)).thenReturn(55);",
          "  expect(await totalScore()).toBe(55);",
          "});",
          'test("stubs seeded searches independently", async () => {',
          '  const a = Objects.create().employee("a");',
          '  const b = Objects.create().employee("b");',
          '  whenObjectSet(Objects.search().employee([a]).orderBy(s => s.score, "desc").takeAsync(10)).thenReturn([a]);',
          '  whenObjectSet(Objects.search().employee([b]).orderBy(s => s.score, "desc").takeAsync(10)).thenReturn([b, a]);',
          "  expect(await firstTen([a])).toEqual([a]);",
          "  expect(await firstTen([b])).toEqual([b, a]);",
          "});",
          'test("builds deterministic filter expressions", () => {',
          '  expect(activeEmployees()).toEqual(Objects.search().employee().filter(s => s.status === "active"));',
          "});",
          ""
        ].join("\n"))
      ];
      const published = await publishCodeBuildArtifact(
        appRoot,
        storage,
        "functions-repo",
        "main",
        files,
        undefined,
        registry()
      );
      assert(published.artifact, JSON.stringify(published.diagnostics));
      const check = await runCodeBuildTests(appRoot, storage, {
        status: "succeeded",
        artifact: published.artifact
      } as CodeBuildRecord);
      assert.equal(check?.status, "passing", JSON.stringify(check?.diagnostics));
      assert.match(check?.description ?? "", /3 passed, 0 failed/);
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });
});

function resources(): CodeBuildResourceImports {
  return {
    formatVersion: 1,
    objectTypes: [{ rid: "ri.ontology.main.object-type.employee" }],
    linkTypes: [{ rid: "ri.ontology.main.link-type.manager" }],
    sources: [],
    functions: [],
    valueTypes: [],
    functionInterfaces: []
  };
}

function registry(): OntologyRegistryResponse {
  return {
    objectTypes: [{
      id: "employee",
      rid: "ri.ontology.main.object-type.employee",
      apiName: "Employee",
      primaryKey: "employeeId",
      properties: [
        { id: "employeeId", apiName: "employeeId", type: "string" },
        { id: "displayName", apiName: "displayName", type: "string" },
        { id: "score", apiName: "score", type: "double" },
        { id: "status", apiName: "status", type: "string" }
      ],
      interfaces: ["asset"]
    }],
    links: [{
      id: "manager",
      rid: "ri.ontology.main.link-type.manager",
      from: "employee",
      to: "employee",
      fromSide: { apiName: "manager" },
      cardinality: "many_to_one"
    }],
    interfaces: [{
      id: "asset",
      rid: "ri.ontology.main.interface.asset",
      apiName: "Asset",
      propertyIds: ["employeeId"],
      implementedBy: ["employee"]
    }],
    ontologyCodeRepositories: [{
      id: "functions-repo-imports",
      repositoryId: "functions-repo",
      branch: "main",
      ontologyImports: {
        objectTypeIds: ["employee"],
        linkTypeIds: ["manager"],
        interfaceIds: ["asset"]
      }
    }]
  } as unknown as OntologyRegistryResponse;
}

function codeFile(path: string, content: string): CodeFile {
  return {
    repoId: "functions-repo",
    path,
    language: path.endsWith(".ts") ? "typescript" : "json",
    content,
    size: Buffer.byteLength(content),
    modifiedAt: "2026-07-28T00:00:00.000Z"
  };
}
