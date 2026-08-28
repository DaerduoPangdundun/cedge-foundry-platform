import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CodeFile } from "#shared/code";
import type { DataConnectionRegistryResponse } from "#shared/data-connection";
import type { LogicRegistryResponse } from "#shared/logic";
import type { PlatformModelResourceRegistryResponse } from "#shared/model-resources";
import type { OntologyRegistryResponse } from "#shared/ontology";
import {
  buildCodeResourceImportsResponse,
  updateCodeResourceImports
} from "./code_resource_import_catalog.js";

describe("Code Repository Resource Imports", () => {
  it("builds a scoped catalog and adds link dependencies atomically", () => {
    const current = buildCodeResourceImportsResponse({
      repoId: "functions-repo",
      files: [resourcesFile()],
      ontology: ontology(),
      dataConnections: dataConnections(),
      logic: logic()
    });
    assert.deepEqual(current.availableOntologies, [{
      id: current.ontology?.id,
      name: current.ontology?.name,
      version: current.ontology?.version
    }]);
    const link = current.resources.find((resource) => resource.kind === "link_type");
    assert.equal(link?.importable, true);
    assert.deepEqual(link?.dependencies.map((dependency) => dependency.rid), [
      "ri.ontology.object.employee",
      "ri.ontology.object.team"
    ]);

    const updated = updateCodeResourceImports(current, {
      ontologyId: current.ontology?.id,
      changes: [{
        action: "add",
        collection: "linkTypes",
        rid: "ri.ontology.link.employee-team"
      }]
    });
    assert.deepEqual(updated.imports.linkTypes, [{ rid: "ri.ontology.link.employee-team" }]);
    assert.deepEqual(updated.imports.objectTypes, [
      { rid: "ri.ontology.object.employee" },
      { rid: "ri.ontology.object.team" }
    ]);
    assert.deepEqual(updated.imports.valueTypes, [
      { rid: "ri.value.status", version: "1.0.0" }
    ]);
    assert.match(updated.content, /Managed by the Code Repository Resource Imports sidebar/);
  });

  it("cascades removal of imported dependents and warns for disabled feature flags", () => {
    const current = buildCodeResourceImportsResponse({
      repoId: "functions-repo",
      files: [resourcesFile({
        objectTypes: [
          { rid: "ri.ontology.object.employee" },
          { rid: "ri.ontology.object.team" }
        ],
        linkTypes: [{ rid: "ri.ontology.link.employee-team" }],
        sources: [{ rid: "ri.data-connection.source.hr" }],
        functions: [{ rid: "ri.function.lookup-team", version: "1.0.0" }]
      })],
      ontology: ontology(),
      dataConnections: dataConnections(),
      logic: logic()
    });
    const updated = updateCodeResourceImports(current, {
      changes: [{
        action: "remove",
        collection: "objectTypes",
        rid: "ri.ontology.object.employee"
      }]
    });
    assert.deepEqual(updated.imports.linkTypes, []);
    assert.ok(updated.diagnostics.some((diagnostic) => diagnostic.message.includes("enableExternalSystems")));
    assert.ok(updated.diagnostics.some((diagnostic) => diagnostic.message.includes("enableQueries")));
    assert.match(current.codeAssist?.declarations ?? "", /lookupTeam/);
  });

  it("blocks resources without API names and rejects stale or conflicting versions", () => {
    const registry = ontology();
    registry.objectTypes[0]!.apiName = undefined;
    const current = buildCodeResourceImportsResponse({
      repoId: "functions-repo",
      files: [resourcesFile()],
      ontology: registry
    });
    const employee = current.resources.find((resource) => resource.name === "Employee");
    assert.equal(employee?.status, "blocked");
    assert.throws(() => updateCodeResourceImports(current, {
      changes: [{
        action: "add",
        collection: "objectTypes",
        rid: "ri.ontology.object.employee"
      }]
    }), /not importable/);

    const conflicting = buildCodeResourceImportsResponse({
      repoId: "functions-repo",
      files: [resourcesFile({
        valueTypes: [
          { rid: "ri.value.status", version: "1.0.0" },
          { rid: "ri.value.status", version: "2.0.0" }
        ]
      })]
    });
    assert.ok(conflicting.diagnostics.some((diagnostic) => diagnostic.message.includes("conflicting versions")));
  });

  it("keeps imported Function interfaces visible and removable without inventing schema metadata", () => {
    const current = buildCodeResourceImportsResponse({
      repoId: "functions-repo",
      files: [resourcesFile({
        functionInterfaces: [{
          rid: "ri.function-interface.chat",
          version: "1.2.3"
        }]
      })]
    });
    const resource = current.resources.find((candidate) => candidate.kind === "function_interface");
    assert.equal(resource?.imported, true);
    assert.equal(resource?.status, "warning");
    const updated = updateCodeResourceImports(current, {
      changes: [{
        action: "remove",
        collection: "functionInterfaces",
        rid: "ri.function-interface.chat",
        version: "1.2.3"
      }]
    });
    assert.deepEqual(updated.imports.functionInterfaces, []);
  });

  it("imports scoped TypeScript v1 language models and discovers published live-deployment Functions", () => {
    const liveLogic = logic();
    liveLogic.functions[0]!.source = {
      kind: "generated",
      resourceId: "model.chat:primary"
    };
    const current = buildCodeResourceImportsResponse({
      repoId: "functions-repo",
      files: [resourcesFile()],
      logic: liveLogic,
      models: modelResources()
    });
    const model = current.resources.find((candidate) =>
      candidate.kind === "model" && candidate.rid === "model.chat"
    );
    const deploymentFunction = current.resources.find((candidate) =>
      candidate.kind === "live_deployment" && candidate.collection === "functions"
    );
    assert.equal(model?.importable, true);
    assert.equal(model?.modelImport?.apiName, "ChatModel");
    assert.equal(deploymentFunction?.rid, "ri.function.lookup-team");

    const updated = updateCodeResourceImports(current, {
      changes: [{
        action: "add",
        model: true,
        rid: "model.chat",
        apiName: "ChatModel"
      }]
    });
    assert.deepEqual(updated.aliases.models, [{
      key: "ChatModel",
      rid: "model.chat",
      description: "Chat model"
    }]);
    assert.match(updated.modelImportsContent, /"ChatModel"/);

    const imported = buildCodeResourceImportsResponse({
      repoId: "functions-repo",
      files: [
        resourcesFile(),
        aliasesFile(updated.modelImportsContent)
      ],
      models: modelResources()
    });
    assert.equal(imported.resources.find((candidate) => candidate.rid === "model.chat")?.imported, true);
    assert.match(imported.codeAssist?.declarations ?? "", /ChatModel/);
  });

  it("selects the registered ChatCompletion interface and generates its authoring contracts", () => {
    const registry = logic();
    registry.functionInterfaces = [chatCompletionInterface()];
    const current = buildCodeResourceImportsResponse({
      repoId: "functions-repo",
      files: [resourcesFile()],
      logic: registry
    });
    const contract = current.resources.find((candidate) =>
      candidate.kind === "function_interface" && candidate.apiName === "ChatCompletion"
    );
    assert.equal(contract?.importable, true);
    const updated = updateCodeResourceImports(current, {
      changes: [{
        action: "add",
        collection: "functionInterfaces",
        rid: contract!.rid,
        version: contract!.version
      }]
    });
    const imported = buildCodeResourceImportsResponse({
      repoId: "functions-repo",
      files: [resourcesFile({
        functionInterfaces: updated.imports.functionInterfaces
      })],
      logic: registry
    });
    assert.match(imported.codeAssist?.declarations ?? "", /languagemodelservice\/contracts/);
    assert.match(imported.codeAssist?.declarations ?? "", /GenericCompletionParams/);
  });

  it("creates, edits, and removes custom aliases for Platform SDK repositories", () => {
    const source: CodeFile = {
      repoId: "functions-repo",
      path: "src/index.ts",
      language: "typescript",
      content: "export default function main() { return true; }",
      size: 48,
      modifiedAt: "2026-07-28T10:02:00.000Z"
    };
    const current = buildCodeResourceImportsResponse({
      repoId: "functions-repo",
      files: [resourcesFile(), source]
    });
    assert.equal(current.repositoryRuntime, "typescript_v2");

    const created = updateCodeResourceImports(current, {
      changes: [{
        action: "create",
        customAlias: true,
        key: "featureFlag",
        value: "enabled",
        description: "Feature flag",
        presets: ["enabled", "disabled", "enabled"]
      }]
    });
    assert.deepEqual(created.aliases.custom, [{
      key: "featureFlag",
      value: "enabled",
      description: "Feature flag",
      presets: ["enabled", "disabled"]
    }]);

    const withAlias = buildCodeResourceImportsResponse({
      repoId: "functions-repo",
      files: [resourcesFile(), source, aliasesFile(created.modelImportsContent)]
    });
    const edited = updateCodeResourceImports(withAlias, {
      changes: [{
        action: "upsert",
        customAlias: true,
        key: "featureFlag",
        newKey: "releaseChannel",
        value: "stable"
      }]
    });
    assert.deepEqual(edited.aliases.custom, [{
      key: "releaseChannel",
      value: "stable"
    }]);

    const withEditedAlias = buildCodeResourceImportsResponse({
      repoId: "functions-repo",
      files: [resourcesFile(), source, aliasesFile(edited.modelImportsContent)]
    });
    const removed = updateCodeResourceImports(withEditedAlias, {
      changes: [{
        action: "remove",
        customAlias: true,
        key: "releaseChannel"
      }]
    });
    assert.deepEqual(removed.aliases.custom, []);
  });

});

function resourcesFile(
  overrides: Partial<Record<
    "objectTypes" | "linkTypes" | "sources" | "functions" | "valueTypes" | "functionInterfaces",
    Array<{ rid: string; version?: string }>
  >> = {}
): CodeFile {
  return {
    repoId: "functions-repo",
    path: "resources.json",
    language: "json",
    content: JSON.stringify({
      version: 1,
      objectTypes: overrides.objectTypes ?? [],
      linkTypes: overrides.linkTypes ?? [],
      sources: overrides.sources ?? [],
      functions: overrides.functions ?? [],
      valueTypes: overrides.valueTypes ?? [],
      functionInterfaces: overrides.functionInterfaces ?? []
    }),
    size: 0,
    modifiedAt: "2026-07-28T10:00:00.000Z"
  };
}

function aliasesFile(content: string): CodeFile {
  return {
    repoId: "functions-repo",
    path: "aliases.json",
    language: "json",
    content,
    size: content.length,
    modifiedAt: "2026-07-28T10:01:00.000Z"
  };
}

function ontology(): OntologyRegistryResponse {
  const objectType = (id: string, apiName: string, rid: string) => ({
    id,
    apiName,
    rid,
    label: { default: apiName },
    description: { default: `${apiName} type` },
    category: "operations",
    primaryKey: "id",
    displayField: "id",
    dataSources: [],
    properties: [
      { id: "id", apiName: "id", label: { default: "ID" }, type: "string", required: true },
      { id: "status", apiName: "status", label: { default: "Status" }, type: "string", valueTypeId: "Status" }
    ],
    tools: []
  });
  return {
    ok: true,
    kind: "ontology_registry",
    generatedAt: "2026-07-28T10:00:00.000Z",
    version: "ontology-main",
    summary: {},
    objectTypes: [
      objectType("Employee", "Employee", "ri.ontology.object.employee"),
      objectType("Team", "Team", "ri.ontology.object.team")
    ],
    links: [{
      id: "EmployeeTeam",
      rid: "ri.ontology.link.employee-team",
      label: { default: "Employee team" },
      description: { default: "Employee belongs to team" },
      from: "Employee",
      to: "Team",
      fromSide: { apiName: "team", displayName: { default: "Team" } },
      cardinality: "many_to_one",
      dataSources: [],
      resolverTools: [],
      implemented: true
    }],
    dataSources: [],
    queryPatterns: [],
    sourceMappings: [],
    valueTypes: [{
      id: "Status",
      rid: "ri.value.status",
      apiName: "Status",
      version: "1.0.0",
      label: { default: "Status" },
      description: { default: "Employment status" },
      baseType: "string",
      constraints: [],
      usedByProperties: []
    }],
    configuration: {
      configured: true,
      root: "Main Ontology",
      mode: "configured_overlay",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: {
      configurable: true,
      graphDatabase: true,
      versionedDefinitions: true,
      approvalRequiredForChanges: true,
      notes: []
    },
    gaps: [],
    nextActions: []
  } as unknown as OntologyRegistryResponse;
}

function dataConnections(): DataConnectionRegistryResponse {
  return {
    sources: [{
      id: "hr",
      rid: "ri.data-connection.source.hr",
      name: "HR REST API",
      description: "HR source",
      status: "ready",
      system: "hr",
      codeImport: {
        apiName: "HrApi",
        allowImport: true,
        enableExports: true,
        certificateChainConfigured: true
      }
    }]
  } as unknown as DataConnectionRegistryResponse;
}

function logic(): LogicRegistryResponse {
  return {
    functions: [{
      id: "lookup-team",
      rid: "ri.function.lookup-team",
      apiName: "lookupTeam",
      version: "1.0.0",
      status: "stable",
      title: { default: "Lookup team" },
      description: { default: "Lookup team" },
      actionBindings: [],
      publication: {
        ontologySpaceId: "ontology-main",
        objectTypeIds: [],
        surfaces: ["api"]
      }
    }]
  } as unknown as LogicRegistryResponse;
}

function modelResources(): PlatformModelResourceRegistryResponse {
  return {
    ok: true,
    kind: "model_resource_registry",
    generatedAt: "2026-07-28T10:00:00.000Z",
    assets: [{
      assetId: "model.chat",
      displayName: "Chat model",
      notes: "Chat model",
      kind: "chat",
      provider: "openai_compatible",
      providerModel: "chat-model",
      capabilities: [],
      status: "enabled",
      scope: { type: "project", id: "project" },
      source: { kind: "aip_control", id: "model.chat" },
      updatedAt: "2026-07-28T10:00:00.000Z"
    }],
    endpoints: [{
      endpointId: "model.chat:primary",
      assetId: "model.chat",
      displayName: "Chat deployment",
      protocol: "openai_chat",
      provider: "openai_compatible",
      authMode: "none",
      status: "enabled",
      source: { kind: "aip_control", id: "model.chat" },
      updatedAt: "2026-07-28T10:00:00.000Z"
    }],
    bindings: [],
    vectorIndexes: [],
    objectProjection: {
      generatedAt: "2026-07-28T10:00:00.000Z",
      records: []
    }
  } as unknown as PlatformModelResourceRegistryResponse;
}

function chatCompletionInterface(): NonNullable<LogicRegistryResponse["functionInterfaces"]>[number] {
  return {
    id: "platform.chat-completion",
    rid: "ri.function-interface.platform.chat-completion",
    apiName: "ChatCompletion",
    version: "1.0.0",
    title: { default: "Chat completion" },
    description: { default: "Chat completion contract" },
    decorator: "ChatCompletion",
    contractPackage: "@palantir/languagemodelservice/contracts",
    apiPackage: "@palantir/languagemodelservice/api",
    inputs: [
      { id: "messages", type: "FunctionsGenericChatCompletionRequestMessages", required: true },
      { id: "params", type: "GenericCompletionParams", required: true }
    ],
    output: {
      id: "response",
      type: "FunctionsGenericChatCompletionResponse",
      required: true
    },
    errors: [],
    valueTypeDependencies: []
  };
}
