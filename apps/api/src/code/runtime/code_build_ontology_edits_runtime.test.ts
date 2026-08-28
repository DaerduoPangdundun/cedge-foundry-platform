import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { OntologyRegistryResponse } from "#shared/ontology";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { executeCodeBuildArtifact } from "../build/code_build_worker.js";
import { createFoundryCodeBuild, saveFoundryCodeFile } from "../core/foundry_code.js";

describe("Code Repository Ontology edit runtimes", () => {
  it("captures TypeScript v1 edits through generated Ontology bindings", async () => {
    await withTempAppRoot(async (appRoot) => {
      const persistence = createMemoryPlatformPersistence();
      const storage = { namespace: "code-artifact-functions-v1-edits" };
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "edit.ts",
        content: [
          'import { Edits, OntologyEditFunction } from "@foundry/functions-api";',
          'import { Employee, Objects } from "@foundry/ontology-api";',
          "export class EmployeeFunctions {",
          "  @Edits(Employee)",
          "  @OntologyEditFunction()",
          "  public createEmployee(input: { employeeId: string; lastName: string }): void {",
          "    const employee = Objects.create().employee(input.employeeId);",
          "    employee.lastName = input.lastName;",
          "  }",
          "}"
        ].join("\n"),
        actor: "builder"
      }, storage, persistence);
      await saveResources(appRoot, storage, persistence);
      const build = (await createFoundryCodeBuild(
        appRoot, "runtime-config", { actor: "builder" }, storage, persistence, {}, ontologyImportRegistry()
      )).build;
      assert.ok(build.artifact);
      const execution = await executeCodeBuildArtifact(
        appRoot, storage, persistence, {}, build,
        {
          entrypoint: "edit.js",
          functionName: "EmployeeFunctions.createEmployee",
          input: { employeeId: "employee-1", lastName: "Lovelace" },
          timeoutMs: 5_000
        },
        "operator"
      );
      assert.equal(execution.status, "succeeded", execution.error ?? "");
      assert.deepEqual(execution.output, {
        version: "1",
        edits: [{
          id: "edit-1",
          kind: "create_object",
          objectTypeId: "employee",
          objectId: "employee-1",
          properties: { lastName: "Lovelace" }
        }]
      });
    });
  });

  it("stages TypeScript v2 edits without applying writes in the worker", async () => {
    await withTempAppRoot(async (appRoot) => {
      const persistence = createMemoryPlatformPersistence();
      const storage = { namespace: "code-artifact-typescript-v2-edits" };
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "edit.ts",
        content: [
          'import { createEditBatch } from "@osdk/functions";',
          "export function main(input: { aircraft: { objectTypeId: string; objectId: string }; arrived: boolean }) {",
          "  const batch = createEditBatch(undefined);",
          "  batch.update(input.aircraft, { arrived: input.arrived });",
          "  return batch.getEdits();",
          "}"
        ].join("\n"),
        actor: "builder"
      }, storage, persistence);
      const build = (await createFoundryCodeBuild(
        appRoot, "runtime-config", { actor: "builder" }, storage, persistence
      )).build;
      assert.ok(build.artifact);
      const execution = await executeCodeBuildArtifact(
        appRoot, storage, persistence, {}, build,
        {
          entrypoint: "edit.js",
          input: {
            aircraft: { objectTypeId: "Aircraft", objectId: "aircraft-1" },
            arrived: true
          },
          timeoutMs: 5_000
        },
        "operator"
      );
      assert.equal(execution.status, "succeeded", execution.error ?? "");
      assert.deepEqual(execution.output, [{
        id: "edit-1",
        kind: "update_object",
        objectTypeId: "Aircraft",
        objectId: "aircraft-1",
        properties: { arrived: true }
      }]);
    });
  });

  it("stages Python edits in the hardened runtime without applying writes", {
    skip: process.env.FOUNDRY_FUNCTIONS_CONTAINER_RUNTIME_TEST?.trim().toLowerCase() !== "true"
  }, async () => {
    await withTempAppRoot(async (appRoot) => {
      const persistence = createMemoryPlatformPersistence();
      const storage = { namespace: "code-artifact-python-edits" };
      await saveFoundryCodeFile(appRoot, "runtime-config", {
        path: "edit.py",
        content: [
          "from ontology_sdk import FoundryClient",
          "def main(input_value):",
          "    edits = FoundryClient().ontology.edits()",
          "    employee = edits.objects.Employee.edit(input_value['employee'])",
          "    employee.last_name = input_value['last_name']",
          "    return edits.get_edits()"
        ].join("\n"),
        actor: "builder"
      }, storage, persistence);
      await saveResources(appRoot, storage, persistence);
      const build = (await createFoundryCodeBuild(
        appRoot, "runtime-config", { actor: "builder" }, storage, persistence, {}, ontologyImportRegistry()
      )).build;
      assert.ok(build.artifact);
      const execution = await executeCodeBuildArtifact(
        appRoot, storage, persistence, {}, build,
        {
          entrypoint: "edit.py",
          input: { employee: "employee-1", last_name: "Lovelace" },
          timeoutMs: 60_000
        },
        "operator",
        {
          expectedArtifactSha256: build.artifact.sha256,
          functionRuntime: {
            isolation: "container",
            runtimeKind: "python",
            deployment: "serverless",
            memoryMb: 512,
            snapshotMode: "default"
          }
        }
      );
      assert.equal(execution.status, "succeeded", execution.error ?? "");
      assert.deepEqual(execution.output, [{
        id: "edit-1",
        kind: "update_object",
        objectTypeId: "Employee",
        objectId: "employee-1",
        properties: { last_name: "Lovelace" }
      }]);
    });
  });
});

async function withTempAppRoot(run: (appRoot: string) => Promise<void>): Promise<void> {
  const appRoot = await mkdtemp(join(tmpdir(), "foundry-code-ontology-edits-"));
  try {
    await run(appRoot);
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
}

async function saveResources(
  appRoot: string,
  storage: { namespace: string },
  persistence: ReturnType<typeof createMemoryPlatformPersistence>
): Promise<void> {
  await saveFoundryCodeFile(appRoot, "runtime-config", {
    path: "resources.json",
    content: JSON.stringify({
      version: 1,
      objectTypes: [{ rid: "ri.ontology.main.object-type.employee" }]
    }),
    actor: "builder"
  }, storage, persistence);
}

function ontologyImportRegistry(): OntologyRegistryResponse {
  return {
    objectTypes: [{
      id: "employee",
      rid: "ri.ontology.main.object-type.employee",
      apiName: "Employee",
      primaryKey: "employeeId",
      properties: [{
        id: "employeeId",
        apiName: "employeeId",
        type: "string"
      }],
      interfaces: []
    }],
    links: [],
    interfaces: [],
    ontologyCodeRepositories: []
  } as unknown as OntologyRegistryResponse;
}
