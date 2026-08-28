import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import type { OsdkResourceManifest } from "#shared/developer-applications";
import * as ts from "typescript";
import { generateJavaOsdkPackage, generateOsdkPackage, generatePythonOsdkPackage, osdkManifestSha256 } from "./index.js";

test("generates a deterministic application-specific npm artifact", () => {
  const manifest = fixtureManifest();
  const first = generateOsdkPackage(manifest);
  const second = generateOsdkPackage(structuredClone(manifest));
  assert.equal(first.artifactSha256, second.artifactSha256);
  assert.deepEqual(first.artifact, second.artifact);
  assert.equal(first.manifestSha256, osdkManifestSha256(manifest));
  assert.equal(first.fileName, "foundry-platform-osdk-coffee-0.1.0.tgz");
  assert.deepEqual(first.files.map((file) => file.path), [
    "package/dist/index.d.ts",
    "package/dist/index.js",
    "package/docs/index.md",
    "package/docs/resources.json",
    "package/manifest.json",
    "package/package.json",
    "package/README.md",
    "package/src/index.ts"
  ]);
  const declarations = first.files.find((file) => file.path === "package/dist/index.d.ts")?.content.toString("utf8") ?? "";
  assert.match(declarations, /interface DeliveryLogObjectProperties/);
  assert.match(declarations, /status: "LATE" \| "ON_TIME"/);
  assert.match(declarations, /readonly confirmDelivery/);
  assert.match(declarations, /readonly recalculateSupplierHealth/);
  assert.match(declarations, /readonly getSupportScore/);
  assert.match(
    declarations,
    /PlatformOntologyQueryResponse<FunctionsResult<number, FunctionsError<"InvalidDelivery", \{ readonly "deliveries": ObjectSet<DeliveryLogObject>; \}> \| FunctionsError<"FunctionsTypeScriptExecutorService:CpuTimeoutError", \{\}>/
  );
  assert.match(declarations, /FunctionsTypeScriptExecutorService:WallTimeoutError/);
  assert.match(declarations, /FunctionsTypeScriptExecutorService:OutOfMemoryError/);
  assert.match(declarations, /FunctionsTypeScriptExecutorService:RuntimeError/);
  assert.match(declarations, /readonly streamSupportUpdates/);
  assert.match(declarations, /PlatformOntologyQueryStream<string>/);
  const javascript = first.files.find((file) => file.path === "package/dist/index.js")?.content.toString("utf8") ?? "";
  assert.match(javascript, /executeOntologyQuery\("ontology-coffee", "getSupportScore"/);
  assert.match(javascript, /executeStreamingOntologyQuery\("ontology-coffee", "streamSupportUpdates"/);
  const documentation = first.files.find((file) => file.path === "package/docs/index.md")?.content.toString("utf8") ?? "";
  assert.match(documentation, /Governed resource catalog/);
  assert.match(documentation, /`delivery-log`/);
  const resourceCatalog = JSON.parse(first.files.find((file) => file.path === "package/docs/resources.json")?.content.toString("utf8") ?? "{}");
  assert.equal(resourceCatalog.manifestSha256, first.manifestSha256);
});

test("rejects duplicate manifest resources", () => {
  const manifest = fixtureManifest();
  manifest.objectTypes.push(structuredClone(manifest.objectTypes[0]!));
  assert.throws(() => generateOsdkPackage(manifest), /duplicate object type/);
});

test("generates a deterministic importable Python wheel surface", () => {
  const first = generatePythonOsdkPackage(fixtureManifest());
  const second = generatePythonOsdkPackage(structuredClone(fixtureManifest()));
  assert.equal(first.artifactSha256, second.artifactSha256);
  assert.deepEqual(first.artifact, second.artifact);
  assert.equal(first.manifestSha256, osdkManifestSha256(fixtureManifest()));
  assert.equal(first.fileName, "foundry_platform_osdk_coffee-0.1.0-py3-none-any.whl");
  assert.equal(first.artifact.readUInt32LE(0), 0x04034b50);
  assert.equal(first.files.some((file) => file.path.endsWith(".dist-info/RECORD")), true);
  const client = first.files.find((file) => file.path.endsWith("/client.py"))?.content.toString("utf8") ?? "";
  assert.match(client, /class OsdkCoffeeClient/);
  assert.match(client, /"delivery_log": _ObjectApi/);
  assert.match(client, /"confirm_delivery": _ActionApi/);
  assert.match(client, /"recalculate_supplier_health": _FunctionApi/);
  assert.match(client, /"get_support_score": _QueryApi/);
  assert.match(client, /"stream_support_updates": _StreamingQueryApi/);
  assert.match(client, /executeStreaming/);
  assert.match(client, /\/api\/v1\/v2\/ontologies\//);
  assert.doesNotMatch(client, /["`]\/api\/(?!v1\/|health\b|ready\b)/u);
  assert.match(client, /X-Foundry-Application-Token/);
  assert.doesNotMatch(client, /127\.0\.0\.1|localhost/);
  assert.match(client, /base_url: str,/);
  assert.match(client, /base_url must be an absolute HTTP\(S\) URL/);
});

test("generates a deterministic Java 17 Maven source package", () => {
  const first = generateJavaOsdkPackage(fixtureManifest());
  const second = generateJavaOsdkPackage(structuredClone(fixtureManifest()));
  assert.deepEqual(first.artifact, second.artifact);
  assert.match(first.fileName, /-java\.zip$/);
  assert.equal(first.packageName.startsWith("com.foundry.generated:"), true);
  const source = first.files.find((file) => file.path.endsWith("Client.java"))?.content.toString("utf8") ?? "";
  assert.match(source, /INTERFACE_TYPES/);
  assert.match(source, /X-Foundry-Application-Token/);
  assert.match(source, /\/api\/v1\/objects\/query/);
  assert.doesNotMatch(source, /"\/api\/(?!v1\/|health\b|ready\b)/u);
  assert.match(first.files.find((file) => file.path === "pom.xml")?.content.toString("utf8") ?? "", /maven\.compiler\.release>17/);
});

test("emits TypeScript source that compiles against the platform SDK contracts", () => {
  const generated = generateOsdkPackage(fixtureManifest());
  const source = generated.files.find((file) => file.path === "package/src/index.ts")?.content.toString("utf8");
  assert.ok(source);
  const directory = mkdtempSync(join(tmpdir(), "foundry-osdk-generator-"));
  const entrypoint = join(directory, "index.ts");
  writeFileSync(entrypoint, source, "utf8");
  try {
    const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
    const program = ts.createProgram([entrypoint], {
      baseUrl: repoRoot,
      module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext,
      noEmit: true,
      paths: {
        "#shared": ["packages/shared/src/index.ts"],
        "#shared/*": ["packages/shared/src/*.ts"],
        "#shared/data-connection": ["packages/shared/src/data_connection.ts"],
        "@foundry-platform/sdk": ["packages/sdk/src/index.ts"],
        "@foundry-platform/shared/*": ["packages/shared/src/*.ts"]
      },
      skipLibCheck: true,
      strict: true,
      target: ts.ScriptTarget.ES2022,
      types: ["node"]
    });
    const errors = ts.getPreEmitDiagnostics(program)
      .filter((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error)
      .map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"));
    assert.deepEqual(errors, []);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

function fixtureManifest(): OsdkResourceManifest {
  return {
    schemaVersion: 1,
    applicationId: "developer-app-coffee",
    projectId: "project-coffee",
    packageName: "@foundry-platform/osdk-coffee",
    packageVersion: "0.1.0",
    generatorVersion: "0.1.0",
    generatedAt: "2026-07-17T00:00:00.000Z",
    selection: {
      scope: "project",
      objectTypeIds: ["delivery-log"],
      interfaceTypeIds: [],
      linkTypeIds: [],
      actionTypeIds: ["confirm-delivery"],
      logicFunctionIds: ["recalculate-supplier-health", "stream-support-updates"],
      platformOperations: ["objects.query", "objects.read", "actions.validate", "actions.propose", "logic.run"]
    },
    sourceVersions: {
      ontologyRegistryVersion: "ontology-v1",
      actionRegistryVersion: "actions-v1",
      logicRegistryVersion: "logic-v1"
    },
    objectTypes: [{
      id: "delivery-log",
      label: "Delivery Log",
      description: "Supplier delivery record",
      category: "operations",
      primaryKey: "id",
      displayField: "id",
      dataSources: [],
      tools: [],
      properties: [
        { id: "id", label: "ID", type: "string", required: true },
        { id: "status", label: "Status", type: "enum", required: true, enumValues: ["LATE", "ON_TIME"] }
      ]
    }],
    interfaceTypes: [],
    links: [],
    actionTypes: [{
      id: "confirm-delivery",
      version: "1.0.0",
      title: "Confirm delivery",
      description: "Confirm receipt",
      operation: "confirm-delivery",
      objectTypes: ["delivery-log"],
      ontology: {
        primaryObjectType: "delivery-log",
        affectedObjectTypes: ["delivery-log"],
        effectObjectTypes: ["delivery-log"]
      },
      riskLevel: "medium",
      executionMode: "proposal_only",
      approvalRequired: true,
      realWriteEnvironmentFlag: "REAL_WRITES_ENABLED",
      parameters: [{ id: "deliveryId", label: "Delivery", type: "object_ref", required: true, objectType: "delivery-log" }],
      validationRules: [],
      effects: [{ id: "confirm", kind: "update", target: "delivery-log", description: "Confirm delivery" }],
      requiredToolboxes: [],
      guardrails: []
    }],
    logicFunctions: [{
      id: "recalculate-supplier-health",
      apiName: "getSupportScore",
      title: "Recalculate supplier health",
      description: "Recalculate health",
      version: "1.0.0",
      status: "stable",
      inputs: [{ id: "delivery", label: "Delivery", type: "object", required: true, objectTypeId: "delivery-log" }],
      outputs: [{ id: "score", label: "Score", type: "number", required: true }],
      returnsResult: true,
      errorTypes: [{
        name: "InvalidDelivery",
        valueType: '{ readonly "deliveries": ObjectSet<__ontology("DeliveryLog")>; }'
      }],
      blocks: [],
      toolBindings: [],
      actionBindings: [],
      ontologyBinding: { objectTypeIds: ["delivery-log"], readPolicy: "current_user" },
      publication: {
        ontologySpaceId: "ontology-coffee",
        objectTypeIds: ["delivery-log"],
        surfaces: ["api"]
      },
      execution: { defaultMode: "read_only", allowedModes: ["read_only"], reviewPolicy: "none", auditLevel: "summary" },
      evalSuiteIds: [],
      tags: [],
      updatedAt: "2026-07-17T00:00:00.000Z"
    }, {
      id: "stream-support-updates",
      apiName: "streamSupportUpdates",
      title: "Stream support updates",
      description: "Stream support status as it becomes available",
      version: "1.0.0",
      status: "stable",
      streaming: true,
      inputs: [{ id: "delivery", label: "Delivery", type: "object", required: true, objectTypeId: "delivery-log" }],
      outputs: [{ id: "message", label: "Message", type: "string", required: true }],
      blocks: [],
      toolBindings: [],
      actionBindings: [],
      ontologyBinding: { objectTypeIds: ["delivery-log"], readPolicy: "current_user" },
      publication: {
        ontologySpaceId: "ontology-coffee",
        objectTypeIds: ["delivery-log"],
        surfaces: ["api"]
      },
      execution: { defaultMode: "read_only", allowedModes: ["read_only"], reviewPolicy: "none", auditLevel: "summary" },
      evalSuiteIds: [],
      tags: [],
      updatedAt: "2026-07-17T00:00:00.000Z"
    }]
  };
}
