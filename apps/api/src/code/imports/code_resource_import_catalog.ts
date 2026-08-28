import type {
  CodeBuildAliases,
  CodeBuildFunctionsConfiguration,
  CodeBuildResourceImport,
  CodeBuildResourceImports,
  CodeDiagnostic,
  CodeFile,
  CodeResourceImportCatalogItem,
  CodeResourceImportCollection,
  CodeResourceImportsResponse,
  CodeResourceImportsUpdateRequest
} from "#shared/code";
import type { DataConnectionRegistryResponse } from "#shared/data-connection";
import type { LogicRegistryResponse } from "#shared/logic";
import type { PlatformModelResourceRegistryResponse } from "#shared/model-resources";
import type { OntologyRegistryResponse } from "#shared/ontology";
import { extractCodeBuildResourceImports } from "./code_build_resource_imports.js";
import { extractCodeBuildAliases } from "../build/code_build_aliases.js";
import { resolveCodeBuildOntologyImports } from "./code_build_ontology_imports.js";
import { resolveCodeBuildQueryImports } from "./code_build_query_imports.js";

const COLLECTIONS: CodeResourceImportCollection[] = [
  "objectTypes",
  "linkTypes",
  "sources",
  "functions",
  "valueTypes",
  "functionInterfaces"
];

export interface CodeResourceCatalogInput {
  repoId: string;
  files: CodeFile[];
  ontology?: OntologyRegistryResponse;
  dataConnections?: DataConnectionRegistryResponse;
  logic?: LogicRegistryResponse;
  models?: PlatformModelResourceRegistryResponse;
}

export function buildCodeResourceImportsResponse(
  input: CodeResourceCatalogInput
): CodeResourceImportsResponse {
  const parsed = extractCodeBuildResourceImports(input.files);
  const imports = parsed.imports;
  const parsedAliases = extractCodeBuildAliases(input.files, imports);
  const file = input.files.find((candidate) =>
    candidate.path.replaceAll("\\", "/").toLowerCase() === "resources.json"
  );
  const modelImportsFile = input.files.find((candidate) =>
    candidate.path.replaceAll("\\", "/").toLowerCase() === "aliases.json"
  );
  const ontologyId = input.ontology ? ontologyIdentity(input.ontology) : undefined;
  const resources = [
    ...ontologyCatalog(input.ontology, ontologyId, imports),
    ...sourceCatalog(input.dataConnections, imports),
    ...functionCatalog(input.logic, imports, input.models),
    ...valueTypeCatalog(input.ontology, ontologyId, imports),
    ...functionInterfaceCatalog(input.logic, imports),
    ...modelCatalog(input.models, parsedAliases.aliases)
  ].sort((left, right) =>
    left.kind.localeCompare(right.kind)
    || left.name.localeCompare(right.name)
    || left.rid.localeCompare(right.rid)
  );
  const selectedOntologyId = resources.some((resource) =>
    resource.imported && Boolean(resource.ontologyId)
  )
    ? ontologyId
    : undefined;
  const queryBindings = resolveCodeBuildQueryImports(imports, input.logic);
  const ontologyBindings = resolveCodeBuildOntologyImports(
    input.repoId,
    "",
    imports,
    input.ontology,
    queryBindings.imports
  );
  const ontologyDeclarations = ontologyBindings.files.find((candidate) =>
    candidate.path === "node_modules/@foundry/ontology-api/index.d.ts"
  )?.content;
  const declarations = [
    ontologyDeclarations,
    modelCodeAssistDeclarations(resources),
    functionInterfaceCodeAssistDeclarations(resources)
  ].filter(Boolean).join("\n");
  return {
    ok: true,
    repoId: input.repoId,
    generatedAt: new Date().toISOString(),
    ...(repositoryRuntime(input.files) ? { repositoryRuntime: repositoryRuntime(input.files) } : {}),
    ...(input.ontology && ontologyId ? {
      availableOntologies: [{
        id: ontologyId,
        name: input.ontology.configuration.root || ontologyId,
        version: input.ontology.version
      }],
      ontology: {
        id: ontologyId,
        name: input.ontology.configuration.root || ontologyId,
        version: input.ontology.version
      }
    } : {}),
    ...(selectedOntologyId ? { selectedOntologyId } : {}),
    ...(file ? { file: { path: "resources.json", modifiedAt: file.modifiedAt } } : {}),
    ...(modelImportsFile ? {
      modelImportsFile: {
        path: "aliases.json",
        modifiedAt: modelImportsFile.modifiedAt
      }
    } : {}),
    ...(imports ? { imports } : {}),
    ...(parsedAliases.aliases ? { aliases: parsedAliases.aliases } : {}),
    ...(parsed.configuration ? { configuration: parsed.configuration } : {}),
    diagnostics: [
      ...parsed.diagnostics,
      ...parsedAliases.diagnostics,
      ...queryBindings.diagnostics,
      ...ontologyBindings.diagnostics
    ],
    resources,
    ...(declarations ? {
      codeAssist: {
        revision: [
          file?.modifiedAt,
          modelImportsFile?.modifiedAt,
          input.ontology?.version,
          input.logic?.version
        ].filter(Boolean).join(":") || "empty",
        declarations
      }
    } : {})
  };
}

export function updateCodeResourceImports(
  current: CodeResourceImportsResponse,
  request: CodeResourceImportsUpdateRequest
): {
  imports: CodeBuildResourceImports;
  content: string;
  aliases: CodeBuildAliases;
  modelImportsContent: string;
  diagnostics: CodeDiagnostic[];
} {
  if (current.diagnostics.some((diagnostic) => diagnostic.severity === "error")) {
    throw new Error("resources.json must be repaired before Resource Imports can update it.");
  }
  if (
    request.ontologyId
    && (!current.ontology || request.ontologyId !== current.ontology.id)
  ) {
    throw new Error("Selected Ontology is not available in the current project scope.");
  }
  const imports = cloneImports(current.imports);
  const aliases = cloneAliases(current.aliases);
  if (
    request.ontologyId
    && current.selectedOntologyId
    && request.ontologyId !== current.selectedOntologyId
  ) {
    imports.objectTypes = [];
    imports.linkTypes = [];
  }
  const catalog = new Map(current.resources.flatMap((resource) =>
    resource.collection
      ? [[resourceKey(resource.collection, resource.rid, resource.version), resource] as const]
      : []
  ));
  const addWithDependencies = (
    collection: CodeResourceImportCollection,
    rid: string,
    version: string | undefined,
    visited = new Set<string>()
  ): void => {
    const key = resourceKey(collection, rid, version);
    if (visited.has(key)) return;
    visited.add(key);
    const resource = catalog.get(key);
    if (!resource || !resource.importable || resource.status === "blocked") {
      throw new Error(`Resource ${rid} is not importable in the current project scope.`);
    }
    addImport(imports, collection, { rid, ...(version ? { version } : {}) });
    for (const dependency of resource.dependencies) {
      addWithDependencies(
        dependency.collection,
        dependency.rid,
        dependency.version,
        visited
      );
    }
  };
  for (const change of request.changes ?? []) {
    if ("customAlias" in change) {
      const key = change.key.trim();
      const nextKey = change.newKey?.trim() || key;
      if (!/^[A-Za-z][A-Za-z0-9_]{0,127}$/.test(key)
        || !/^[A-Za-z][A-Za-z0-9_]{0,127}$/.test(nextKey)) {
        throw new Error("Custom alias key must be a portable identifier.");
      }
      const existing = aliases.custom.find((candidate) => candidate.key === key);
      if (change.action === "remove") {
        if (!existing) throw new Error(`Custom alias ${key} does not exist.`);
        aliases.custom = aliases.custom.filter((candidate) => candidate.key !== key);
        continue;
      }
      if (change.action === "create" && existing) {
        throw new Error(`Alias key ${key} is already used in this repository.`);
      }
      if (change.action === "upsert" && !existing) {
        throw new Error(`Custom alias ${key} does not exist.`);
      }
      if (typeof change.value !== "string") {
        throw new Error("Custom alias value must be a string.");
      }
      const collision = [...aliases.custom, ...aliases.sources, ...aliases.models]
        .find((candidate) => candidate.key === nextKey && candidate.key !== key);
      if (collision) throw new Error(`Alias key ${nextKey} is already used in this repository.`);
      aliases.custom = aliases.custom.filter((candidate) => candidate.key !== key);
      aliases.custom.push({
        key: nextKey,
        value: change.value,
        ...(change.description?.trim() ? { description: change.description.trim() } : {}),
        ...(change.presets?.length ? {
          presets: [...new Set(change.presets.map((preset) => preset.trim()).filter(Boolean))]
        } : {})
      });
      continue;
    }
    const rid = change.rid.trim();
    if (!rid) throw new Error("Resource import RID is required.");
    if ("model" in change) {
      const resource = current.resources.find((candidate) =>
        candidate.modelImport?.rid === rid
      );
      if (!resource?.modelImport || !resource.importable || resource.status === "blocked") {
        throw new Error(`Model ${rid} is not importable in the current project scope.`);
      }
      if (change.action === "remove") {
        aliases.models = aliases.models.filter((candidate) => candidate.rid !== rid);
      } else {
        const apiName = change.apiName?.trim() || resource.modelImport.apiName;
        if (!/^[A-Za-z][A-Za-z0-9_]{0,127}$/.test(apiName)) {
          throw new Error("Model API name must be a portable TypeScript identifier.");
        }
        const collision = [...aliases.custom, ...aliases.sources, ...aliases.models]
          .find((candidate) => candidate.key === apiName && !("rid" in candidate && candidate.rid === rid));
        if (collision) throw new Error(`Model API name ${apiName} is already used in this repository.`);
        aliases.models = aliases.models.filter((candidate) => candidate.rid !== rid);
        aliases.models.push({
          key: apiName,
          rid,
          ...(resource.description ? { description: resource.description } : {})
        });
      }
      continue;
    }
    const version = change.version?.trim();
    if (change.action === "add") {
      addWithDependencies(change.collection, rid, version);
    } else {
      removeImport(imports, change.collection, rid, version);
      removeDependents(imports, current.resources, change.collection, rid, version);
    }
  }
  aliases.custom.sort((left, right) => left.key.localeCompare(right.key));
  aliases.models.sort((left, right) => left.key.localeCompare(right.key));
  for (const collection of COLLECTIONS) {
    imports[collection].sort((left, right) =>
      left.rid.localeCompare(right.rid)
      || (left.version ?? "").localeCompare(right.version ?? "")
    );
    assertOneVersionPerRid(collection, imports[collection]);
  }
  const content = `${JSON.stringify({
    version: 1,
    objectTypes: imports.objectTypes,
    linkTypes: imports.linkTypes,
    sources: imports.sources,
    functions: imports.functions,
    valueTypes: imports.valueTypes,
    functionInterfaces: imports.functionInterfaces,
    _comment: "Managed by the Code Repository Resource Imports sidebar."
  }, null, 2)}\n`;
  const modelImportsContent = `${JSON.stringify({
    version: 1,
    custom: aliases.custom,
    models: aliases.models,
    sources: aliases.sources,
    _comment: "Aliases are managed by the Resource imports sidebar."
  }, null, 2)}\n`;
  return {
    imports,
    content,
    aliases,
    modelImportsContent,
    diagnostics: configurationDiagnostics(imports, current.configuration)
  };
}

function ontologyCatalog(
  ontology: OntologyRegistryResponse | undefined,
  ontologyId: string | undefined,
  imports: CodeBuildResourceImports | undefined
): CodeResourceImportCatalogItem[] {
  if (!ontology || !ontologyId) return [];
  const objectById = new Map(ontology.objectTypes.map((objectType) => [objectType.id, objectType]));
  const valueTypeById = new Map((ontology.valueTypes ?? []).map((valueType) => [valueType.id, valueType]));
  const valueTypeDependencies = (ids: Array<string | undefined>) => ids.flatMap((id) => {
    if (!id) return [];
    const valueType = valueTypeById.get(id);
    if (!valueType?.rid) return [];
    return [{
      collection: "valueTypes" as const,
      rid: valueType.rid,
      version: valueType.version ?? ontology.version,
      name: label(valueType.label, valueType.id)
    }];
  });
  const objects = ontology.objectTypes.map((objectType) => {
    const referencedValueTypeIds = objectType.properties.map((property) => property.valueTypeId).filter(Boolean);
    const dependencies = valueTypeDependencies(referencedValueTypeIds);
    const warnings = [
      ...missingIdentityWarnings(objectType.rid, objectType.apiName),
      ...(dependencies.length < new Set(referencedValueTypeIds).size
        ? ["Object properties reference value types without importable RIDs."]
        : [])
    ];
    return item({
      kind: "object_type",
      collection: "objectTypes",
      rid: objectType.rid ?? objectType.id,
      apiName: objectType.apiName,
      name: label(objectType.label, objectType.id),
      description: label(objectType.description, ""),
      ontologyId,
      warnings,
      imports,
      dependencies,
      details: {
        objectTypeId: objectType.id,
        primaryKey: objectType.primaryKey,
        properties: objectType.properties.length
      }
    });
  });
  const interfaces = (ontology.interfaces ?? []).map((interfaceType) => {
    const referencedValueTypeIds = (interfaceType.propertyRequirements ?? [])
      .map((property) => property.valueTypeId)
      .filter(Boolean);
    const dependencies = valueTypeDependencies(referencedValueTypeIds);
    const warnings = [
      ...missingIdentityWarnings(interfaceType.rid, interfaceType.apiName),
      ...(dependencies.length < new Set(referencedValueTypeIds).size
        ? ["Interface properties reference value types without importable RIDs."]
        : [])
    ];
    return item({
      kind: "interface",
      collection: "objectTypes",
      rid: interfaceType.rid ?? interfaceType.id,
      apiName: interfaceType.apiName,
      name: label(interfaceType.label, interfaceType.id),
      description: label(interfaceType.description, ""),
      ontologyId,
      warnings,
      imports,
      dependencies,
      details: {
        interfaceId: interfaceType.id,
        implementations: interfaceType.implementedBy.length
      }
    });
  });
  const links = ontology.links.map((link) => {
    const apiName = link.fromSide?.apiName || link.toSide?.apiName;
    const dependencies = [link.from, link.to].flatMap((objectTypeId) => {
      const objectType = objectById.get(objectTypeId);
      return objectType?.rid
        ? [{ collection: "objectTypes" as const, rid: objectType.rid, name: label(objectType.label, objectType.id) }]
        : [];
    });
    const warnings = [
      ...missingIdentityWarnings(link.rid, apiName),
      ...(dependencies.length < new Set([link.from, link.to]).size
        ? ["Link dependencies do not all have importable RIDs."]
        : [])
    ];
    return item({
      kind: "link_type",
      collection: "linkTypes",
      rid: link.rid ?? link.id,
      apiName,
      name: label(link.label, link.id),
      description: label(link.description, ""),
      ontologyId,
      warnings,
      imports,
      dependencies,
      details: { from: link.from, to: link.to, cardinality: link.cardinality }
    });
  });
  return [...objects, ...interfaces, ...links];
}

function sourceCatalog(
  registry: DataConnectionRegistryResponse | undefined,
  imports: CodeBuildResourceImports | undefined
): CodeResourceImportCatalogItem[] {
  return (registry?.sources ?? []).map((source) => {
    const warnings = [
      ...missingIdentityWarnings(source.rid, source.codeImport?.apiName),
      ...(!source.codeImport?.allowImport ? ["Source is not enabled for Code import."] : []),
      ...(!source.codeImport?.enableExports ? ["Source exports are disabled."] : [])
    ];
    return item({
      kind: "source",
      collection: "sources",
      rid: source.rid ?? source.id,
      apiName: source.codeImport?.apiName,
      name: source.name,
      description: source.description,
      warnings,
      imports,
      details: { sourceId: source.id, system: source.system, status: source.status }
    });
  });
}

function functionCatalog(
  registry: LogicRegistryResponse | undefined,
  imports: CodeBuildResourceImports | undefined,
  models: PlatformModelResourceRegistryResponse | undefined
): CodeResourceImportCatalogItem[] {
  return (registry?.functions ?? []).flatMap((definition) => {
    const rid = definition.rid ?? definition.id;
    const generatedModelDeployment = definition.tags?.includes("model-deployment-function")
      ? {
          kind: "live_deployment" as const,
          rid: definition.source?.resourceId ?? definition.id,
          name: label(definition.title, definition.id)
        }
      : undefined;
    const modelResource = generatedModelDeployment ?? (definition.source?.kind === "generated"
      ? [
          ...(models?.assets ?? []).map((asset) => ({
            kind: "model" as const,
            rid: asset.assetId,
            name: asset.displayName
          })),
          ...(models?.endpoints ?? []).map((endpoint) => ({
            kind: "live_deployment" as const,
            rid: endpoint.endpointId,
            name: endpoint.displayName
          }))
        ].find((candidate) => candidate.rid === definition.source?.resourceId)
      : undefined);
    const warnings = [
      ...missingIdentityWarnings(rid, definition.apiName),
      ...(!definition.publication?.surfaces.includes("api") ? ["Function is not published as an API query."] : []),
      ...(definition.actionBindings.length ? ["Write-capable Functions cannot be imported as queries."] : [])
    ];
    return [item({
      kind: modelResource?.kind ?? "function",
      collection: "functions",
      rid,
      version: definition.version,
      apiName: definition.apiName,
      name: label(definition.title, definition.id),
      description: label(definition.description, ""),
      warnings,
      imports,
      details: {
        functionId: definition.id,
        ...(modelResource ? {
          modelResourceRid: modelResource.rid,
          modelResourceName: modelResource.name
        } : {}),
        status: definition.status,
        ontologyId: definition.publication?.ontologySpaceId,
        inputs: (definition.inputs ?? []).map((parameter) => ({
          id: parameter.id,
          type: parameter.type,
          required: parameter.required
        })),
        outputs: (definition.outputs ?? []).map((parameter) => ({
          id: parameter.id,
          type: parameter.type,
          required: parameter.required
        }))
      }
    })];
  });
}

function valueTypeCatalog(
  ontology: OntologyRegistryResponse | undefined,
  ontologyId: string | undefined,
  imports: CodeBuildResourceImports | undefined
): CodeResourceImportCatalogItem[] {
  return (ontology?.valueTypes ?? []).map((valueType) => {
    const rid = valueType.rid ?? valueType.id;
    const version = valueType.version ?? ontology?.version ?? "1.0.0";
    return item({
      kind: "value_type",
      collection: "valueTypes",
      rid,
      version,
      apiName: valueType.apiName,
      name: label(valueType.label, valueType.id),
      description: label(valueType.description, ""),
      ontologyId,
      warnings: missingIdentityWarnings(valueType.rid, valueType.apiName),
      imports,
      details: { valueTypeId: valueType.id, baseType: valueType.baseType }
    });
  });
}

function modelCatalog(
  registry: PlatformModelResourceRegistryResponse | undefined,
  aliases: CodeBuildAliases | undefined
): CodeResourceImportCatalogItem[] {
  const usedApiNames = new Set([
    ...(aliases?.custom ?? []),
    ...(aliases?.sources ?? []),
    ...(aliases?.models ?? [])
  ].map((alias) => alias.key));
  const languageModels = (registry?.assets ?? []).map((asset) => {
    const importedAlias = aliases?.models.find((candidate) => candidate.rid === asset.assetId);
    const apiName = importedAlias?.key
      ?? uniqueModelApiName(asset.displayName, asset.assetId, usedApiNames);
    usedApiNames.add(apiName);
    const enabled = asset.status === "enabled";
    return {
      kind: "model" as const,
      rid: asset.assetId,
      apiName,
      name: asset.displayName,
      description: asset.notes,
      status: enabled ? "ready" as const : "blocked" as const,
      importable: enabled,
      imported: Boolean(importedAlias),
      dependencies: [],
      warnings: enabled ? [] : ["The language model is not enabled for Function execution."],
      details: {
        capabilities: asset.capabilities,
        provider: asset.provider,
        providerModel: asset.providerModel
      },
      modelImport: { rid: asset.assetId, apiName }
    };
  });
  const warning = "Publish a versioned Function for this live deployment before importing it.";
  return [
    ...languageModels,
    ...(registry?.endpoints ?? []).map((endpoint) => ({
      kind: "live_deployment" as const,
      rid: endpoint.endpointId,
      name: endpoint.displayName,
      status: "blocked" as const,
      importable: false,
      imported: false,
      dependencies: [],
      warnings: [warning],
      details: {
        assetId: endpoint.assetId,
        protocol: endpoint.protocol,
        provider: endpoint.provider
      }
    }))
  ];
}

function functionInterfaceCatalog(
  registry: LogicRegistryResponse | undefined,
  imports: CodeBuildResourceImports | undefined
): CodeResourceImportCatalogItem[] {
  const definitions = registry?.functionInterfaces ?? [];
  const available = definitions.map((definition) => item({
    kind: "function_interface",
    collection: "functionInterfaces",
    rid: definition.rid,
    version: definition.version,
    apiName: definition.apiName,
    name: label(definition.title, definition.id),
    description: label(definition.description, ""),
    warnings: missingIdentityWarnings(definition.rid, definition.apiName),
    imports,
    dependencies: definition.valueTypeDependencies.map((dependency) => ({
      collection: "valueTypes",
      rid: dependency.rid,
      version: dependency.version,
      name: dependency.name
    })),
    details: {
      decorator: definition.decorator,
      contractPackage: definition.contractPackage,
      apiPackage: definition.apiPackage,
      inputs: definition.inputs,
      output: definition.output,
      errors: definition.errors
    }
  }));
  const known = new Set(definitions.map((definition) =>
    `${definition.rid}\0${definition.version}`
  ));
  const unresolved = (imports?.functionInterfaces ?? [])
    .filter((entry) => !known.has(`${entry.rid}\0${entry.version ?? ""}`))
    .map((entry): CodeResourceImportCatalogItem => ({
      kind: "function_interface",
      collection: "functionInterfaces",
      rid: entry.rid,
      ...(entry.version ? { version: entry.version } : {}),
      name: entry.rid,
      status: "warning",
      importable: true,
      imported: true,
      dependencies: [],
      warnings: [
        "The imported Function interface is preserved, but its scoped schema is not available for preview."
      ]
    }));
  return [...available, ...unresolved];
}

function item(input: {
  kind: CodeResourceImportCatalogItem["kind"];
  collection: CodeResourceImportCollection;
  rid: string;
  version?: string;
  apiName?: string;
  name: string;
  description?: string;
  ontologyId?: string;
  warnings: string[];
  imports: CodeBuildResourceImports | undefined;
  dependencies?: CodeResourceImportCatalogItem["dependencies"];
  details?: Record<string, unknown>;
}): CodeResourceImportCatalogItem {
  const imported = Boolean(input.imports?.[input.collection].some((entry) =>
    entry.rid === input.rid && (!input.version || entry.version === input.version)
  ));
  const importable = Boolean(input.rid) && !input.warnings.some((warning) =>
    /RID|API name|not enabled|disabled|cannot be imported/i.test(warning)
  );
  return {
    kind: input.kind,
    collection: input.collection,
    rid: input.rid,
    ...(input.version ? { version: input.version } : {}),
    ...(input.apiName ? { apiName: input.apiName } : {}),
    name: input.name,
    ...(input.description ? { description: input.description } : {}),
    ...(input.ontologyId ? { ontologyId: input.ontologyId } : {}),
    status: importable ? (input.warnings.length ? "warning" : "ready") : "blocked",
    importable,
    imported,
    dependencies: input.dependencies ?? [],
    warnings: input.warnings,
    ...(input.details ? { details: input.details } : {})
  };
}

function missingIdentityWarnings(rid: string | undefined, apiName: string | undefined): string[] {
  return [
    ...(!rid ? ["Resource has no RID."] : []),
    ...(!apiName ? ["Resource has no API name and cannot be referenced from code."] : [])
  ];
}

function cloneImports(imports: CodeBuildResourceImports | undefined): CodeBuildResourceImports {
  return {
    formatVersion: 1,
    objectTypes: [...(imports?.objectTypes ?? [])],
    linkTypes: [...(imports?.linkTypes ?? [])],
    sources: [...(imports?.sources ?? [])],
    functions: [...(imports?.functions ?? [])],
    valueTypes: [...(imports?.valueTypes ?? [])],
    functionInterfaces: [...(imports?.functionInterfaces ?? [])]
  };
}

function cloneAliases(aliases: CodeBuildAliases | undefined): CodeBuildAliases {
  return {
    formatVersion: 1,
    custom: [...(aliases?.custom ?? [])],
    models: [...(aliases?.models ?? [])],
    sources: [...(aliases?.sources ?? [])]
  };
}

function repositoryRuntime(
  files: readonly CodeFile[]
): CodeResourceImportsResponse["repositoryRuntime"] {
  const paths = files.map((file) => file.path.replaceAll("\\", "/").toLowerCase());
  if (paths.some((path) => path.endsWith(".py") || path === "pyproject.toml")) return "python";
  if (paths.includes("functions.json")) return "typescript_v1";
  if (paths.some((path) => path.endsWith(".ts") || path.endsWith(".tsx"))) return "typescript_v2";
  return undefined;
}

function uniqueModelApiName(name: string, rid: string, used: Set<string>): string {
  let apiName = name
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => `${part.slice(0, 1).toUpperCase()}${part.slice(1)}`)
    .join("")
    .replace(/^([^A-Za-z])/, "Model$1")
    .slice(0, 96);
  if (!apiName) apiName = "Model";
  if (!used.has(apiName)) return apiName;
  const suffix = rid.replace(/[^A-Za-z0-9]/g, "").slice(-12) || "Resource";
  return `${apiName.slice(0, Math.max(1, 127 - suffix.length))}${suffix}`;
}

function modelCodeAssistDeclarations(resources: CodeResourceImportCatalogItem[]): string {
  const models = resources.filter((resource) =>
    resource.kind === "model"
    && resource.imported
    && resource.modelImport
  );
  if (!models.length) return "";
  const declarations = models.map((resource) => {
    const apiName = resource.modelImport!.apiName;
    return [
      `  export const ${apiName}: {`,
      "    createChatCompletion(request: { messages: unknown[]; params?: Record<string, unknown> }): Promise<ModelResult<{ completion?: string }>>;",
      "    createChatVisionCompletion(request: { messages: unknown[]; params?: Record<string, unknown> }): Promise<ModelResult<{ completion?: string }>>;",
      "    createEmbeddings(request: { inputs: string[] }): Promise<ModelResult<{ embeddings: number[][] }>>;",
      "  };"
    ].join("\n");
  }).join("\n");
  return [
    'declare module "@foundry/languagemodelservice/models" {',
    '  export type ModelResult<T> = { type: "ok"; value: T } | { type: "err"; error: { name: string; message: string } };',
    declarations,
    "}"
  ].join("\n");
}

function functionInterfaceCodeAssistDeclarations(
  resources: CodeResourceImportCatalogItem[]
): string {
  const chatCompletion = resources.find((resource) =>
    resource.kind === "function_interface"
    && resource.imported
    && resource.apiName === "ChatCompletion"
  );
  if (!chatCompletion) return "";
  return [
    'declare module "@palantir/languagemodelservice/contracts" {',
    "  export function ChatCompletion(): MethodDecorator;",
    "}",
    'declare module "@palantir/languagemodelservice/api" {',
    '  export type FunctionsGenericChatCompletionRequestMessages = Array<{ role: string; content: string | unknown[]; name?: string }>;',
    "  export interface GenericCompletionParams { temperature?: number; maxTokens?: number; stop?: string[]; }",
    '  export interface FunctionsGenericChatCompletionResponse { choices: Array<{ message: { role: string; content: string }; finishReason?: string }>; }',
    "}"
  ].join("\n");
}

function addImport(
  imports: CodeBuildResourceImports,
  collection: CodeResourceImportCollection,
  entry: CodeBuildResourceImport
): void {
  if (!imports[collection].some((candidate) =>
    candidate.rid === entry.rid && candidate.version === entry.version
  )) imports[collection].push(entry);
}

function removeImport(
  imports: CodeBuildResourceImports,
  collection: CodeResourceImportCollection,
  rid: string,
  version?: string
): void {
  imports[collection] = imports[collection].filter((candidate) =>
    candidate.rid !== rid || (version !== undefined && candidate.version !== version)
  );
}

function removeDependents(
  imports: CodeBuildResourceImports,
  catalog: CodeResourceImportCatalogItem[],
  collection: CodeResourceImportCollection,
  rid: string,
  version?: string
): void {
  for (const resource of catalog) {
    if (!resource.collection || !resource.imported) continue;
    if (resource.dependencies.some((dependency) =>
      dependency.collection === collection
      && dependency.rid === rid
      && (version === undefined || dependency.version === version)
    )) {
      removeImport(imports, resource.collection, resource.rid, resource.version);
    }
  }
}

function assertOneVersionPerRid(
  collection: CodeResourceImportCollection,
  imports: CodeBuildResourceImport[]
): void {
  const versions = new Map<string, string | undefined>();
  for (const entry of imports) {
    const prior = versions.get(entry.rid);
    if (prior !== undefined && prior !== entry.version) {
      throw new Error(`${collection} cannot import ${entry.rid} at multiple versions.`);
    }
    versions.set(entry.rid, entry.version);
  }
}

function configurationDiagnostics(
  imports: CodeBuildResourceImports,
  configuration: CodeBuildFunctionsConfiguration | undefined
): CodeDiagnostic[] {
  return [
    ...(imports.sources.length && !configuration?.enableExternalSystems
      ? [{ severity: "warning" as const, path: "functions.json", message: "Enable enableExternalSystems to use imported sources." }]
      : []),
    ...(imports.functions.length && !configuration?.enableQueries
      ? [{ severity: "warning" as const, path: "functions.json", message: "Enable enableQueries to use imported Functions." }]
      : [])
  ];
}

function resourceKey(
  collection: CodeResourceImportCollection,
  rid: string,
  version?: string
): string {
  return `${collection}\0${rid}\0${version ?? ""}`;
}

function ontologyIdentity(ontology: OntologyRegistryResponse): string {
  return ontology.objectTypes.find((objectType) => objectType.resourceId)?.resourceId
    ?? ontology.interfaces?.find((interfaceType) => interfaceType.resourceId)?.resourceId
    ?? ontology.version;
}

function label(value: unknown, fallback: string): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    if (typeof record.default === "string") return record.default;
    const translated = Object.values(record).find((candidate) => typeof candidate === "string");
    if (typeof translated === "string") return translated;
  }
  return fallback;
}
