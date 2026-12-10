import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import type {
  OsdkResourceManifest,
  OsdkSourceVersions
} from "#shared/developer-applications";
import { FUNCTIONS_INFRASTRUCTURE_ERROR_NAMES } from "#shared/logic";

export const OSDK_GENERATOR_VERSION = "0.6.1";
export { generatePythonOsdkPackage } from "./python.js";
export type { GeneratedPythonOsdkFile, GeneratedPythonOsdkPackage } from "./python.js";
export { generateJavaOsdkPackage } from "./java.js";
export type { GeneratedJavaOsdkFile, GeneratedJavaOsdkPackage } from "./java.js";

export interface GeneratedOsdkFile {
  path: string;
  content: Buffer;
}

export interface GenerateOsdkPackageOptions {
  baseSdkVersion?: string;
  sharedVersion?: string;
}

export interface GeneratedOsdkPackage {
  artifact: Buffer;
  artifactSha256: string;
  fileName: string;
  files: GeneratedOsdkFile[];
  manifestSha256: string;
  packageName: string;
  packageVersion: string;
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalValue(value), null, 2);
}

export function sha256(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

export function osdkManifestSha256(manifest: OsdkResourceManifest): string {
  return sha256(canonicalJson(manifest));
}

export function generateOsdkPackage(
  manifest: OsdkResourceManifest,
  options: GenerateOsdkPackageOptions = {}
): GeneratedOsdkPackage {
  assertManifest(manifest);
  const baseSdkVersion = options.baseSdkVersion ?? "^0.1.0";
  const sharedVersion = options.sharedVersion ?? "^0.1.0";
  const names = resourceNames(manifest);
  const manifestText = `${canonicalJson(manifest)}\n`;
  const files = [
    textFile("package/package.json", `${canonicalJson({
      name: manifest.packageName,
      version: manifest.packageVersion,
      type: "module",
      main: "dist/index.js",
      types: "dist/index.d.ts",
      exports: {
        ".": {
          types: "./dist/index.d.ts",
          default: "./dist/index.js"
        },
        "./manifest": "./manifest.json",
        "./resources": "./docs/resources.json"
      },
      files: ["dist", "src", "docs", "manifest.json", "README.md"],
      dependencies: {
        "@foundry-platform/sdk": baseSdkVersion,
        "@foundry-platform/shared": sharedVersion
      },
      foundry: {
        applicationId: manifest.applicationId,
        generatorVersion: manifest.generatorVersion,
        manifestSha256: osdkManifestSha256(manifest),
        projectId: manifest.projectId,
        resourceManifestVersion: manifest.schemaVersion
      }
    })}\n`),
    textFile("package/manifest.json", manifestText),
    textFile("package/README.md", generatedReadme(manifest)),
    textFile("package/docs/index.md", generatedResourceDocumentation(manifest)),
    textFile("package/docs/resources.json", `${canonicalJson(generatedResourceCatalog(manifest))}\n`),
    textFile("package/dist/index.js", generatedJavaScript(manifest, names)),
    textFile("package/dist/index.d.ts", generatedDeclarations(manifest, names)),
    textFile("package/src/index.ts", generatedTypeScript(manifest, names))
  ].sort((left, right) => left.path.localeCompare(right.path));
  const tar = createTarArchive(files);
  const artifact = deterministicGzip(tar);
  return {
    artifact,
    artifactSha256: sha256(artifact),
    fileName: `${packageFileStem(manifest.packageName)}-${manifest.packageVersion}.tgz`,
    files,
    manifestSha256: osdkManifestSha256(manifest),
    packageName: manifest.packageName,
    packageVersion: manifest.packageVersion
  };
}

type ResourceName = { accessor: string; typeName: string };

interface ResourceNames {
  objectTypes: Map<string, ResourceName>;
  interfaceTypes: Map<string, ResourceName>;
  actionTypes: Map<string, ResourceName>;
  logicFunctions: Map<string, ResourceName>;
  queries: Map<string, ResourceName>;
}

function resourceNames(manifest: OsdkResourceManifest): ResourceNames {
  return {
    objectTypes: uniqueResourceNames(manifest.objectTypes.map((resource) => resource.id), "Object"),
    interfaceTypes: uniqueResourceNames(manifest.interfaceTypes.map((resource) => resource.id), "Interface"),
    actionTypes: uniqueResourceNames(manifest.actionTypes.map((resource) => resource.id), "Action"),
    logicFunctions: uniqueResourceNames(manifest.logicFunctions.map((resource) => resource.id), "Function"),
    queries: queryResourceNames(manifest)
  };
}

function queryResourceNames(manifest: OsdkResourceManifest): Map<string, ResourceName> {
  const output = new Map<string, ResourceName>();
  const accessors = new Set<string>();
  const typeNames = new Set<string>();
  for (const fn of queryFunctions(manifest).sort((left, right) => left.apiName!.localeCompare(right.apiName!))) {
    output.set(fn.id, {
      accessor: uniqueIdentifier(safeCamelIdentifier(fn.apiName!, "query"), accessors, fn.id),
      typeName: uniqueIdentifier(`${safePascalIdentifier(fn.apiName!, "Query")}Query`, typeNames, fn.id)
    });
  }
  return output;
}

function queryFunctions(manifest: OsdkResourceManifest): OsdkResourceManifest["logicFunctions"] {
  return manifest.logicFunctions.filter((fn) =>
    Boolean(fn.apiName)
    && Boolean(fn.publication?.ontologySpaceId)
    && fn.publication?.surfaces.includes("api")
  );
}

function uniqueResourceNames(ids: string[], suffix: string): Map<string, ResourceName> {
  const output = new Map<string, ResourceName>();
  const accessors = new Set<string>();
  const typeNames = new Set<string>();
  for (const id of [...ids].sort()) {
    const baseTypeName = safePascalIdentifier(id, "Resource");
    const typeName = uniqueIdentifier(`${baseTypeName}${suffix}`, typeNames, id);
    const accessor = uniqueIdentifier(safeCamelIdentifier(id, "resource"), accessors, id);
    output.set(id, { accessor, typeName });
  }
  return output;
}

function uniqueIdentifier(base: string, used: Set<string>, seed: string): string {
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  const resolved = `${base}_${sha256(seed).slice(0, 6)}`;
  used.add(resolved);
  return resolved;
}

function generatedJavaScript(manifest: OsdkResourceManifest, names: ResourceNames): string {
  const clientName = `${safePascalIdentifier(manifest.packageName.split("/").at(-1) ?? "Application", "Application")}Client`;
  const objectEntries = manifest.objectTypes.map((objectType) => {
    const name = requireName(names.objectTypes, objectType.id);
    return `${json(name.accessor)}: Object.freeze({\n` +
      `        query: (request = {}) => this.queryObjects({ ...request, objectTypeId: ${json(objectType.id)}, projectId: ${json(manifest.projectId)}, scope: "project" }),\n` +
      `        get: (objectId, request = {}) => this.getObject(${json(objectType.id)}, objectId, { ...request, projectId: ${json(manifest.projectId)}, scope: "project" })\n` +
      "      })";
  });
  const interfaceEntries = manifest.interfaceTypes.map((interfaceType) => {
    const name = requireName(names.interfaceTypes, interfaceType.id);
    return `${json(name.accessor)}: Object.freeze({\n` +
      `        query: async (request = {}) => { const responses = await Promise.all(${JSON.stringify(interfaceType.implementedBy)}.map((objectTypeId) => this.queryObjects({ ...request, objectTypeId, projectId: ${json(manifest.projectId)}, scope: "project" }))); return { ...(responses[0] ?? { ok: true, kind: "object_query", generatedAt: new Date().toISOString() }), objectTypeId: undefined, total: responses.reduce((sum, response) => sum + response.total, 0), records: responses.flatMap((response) => response.records) }; }\n` +
      "      })";
  });
  const actionEntries = manifest.actionTypes.map((action) => {
    const name = requireName(names.actionTypes, action.id);
    return `${json(name.accessor)}: Object.freeze({\n` +
      `        validate: (parameters, request = {}) => this.validateActionType(${json(action.id)}, { ...request, actionTypeId: ${json(action.id)}, parameters }, { projectId: ${json(manifest.projectId)} }),\n` +
      `        propose: (parameters, request = {}) => this.createWriteProposal({ ...request, question: request.question ?? ${json(`Apply ${action.title}`)}, projectId: ${json(manifest.projectId)}, actionTypeId: ${json(action.id)}, parameters })\n` +
      "      })";
  });
  const functionEntries = manifest.logicFunctions.map((fn) => {
    const name = requireName(names.logicFunctions, fn.id);
    return `${json(name.accessor)}: Object.freeze({\n` +
      `        run: (input, request = {}) => this.runLogicFunction({ ...request, functionId: ${json(fn.id)}, input }, { projectId: ${json(manifest.projectId)} })\n` +
      "      })";
  });
  const queryEntries = queryFunctions(manifest).map((fn) => {
    const name = requireName(names.queries, fn.id);
    return `${json(name.accessor)}: Object.freeze({\n` +
      (fn.streaming
        ? `        stream: (parameters, request = {}) => this.executeStreamingOntologyQuery(${json(fn.publication!.ontologySpaceId)}, ${json(fn.apiName!)}, parameters, { ...request, projectId: ${json(manifest.projectId)} })\n`
        : `        execute: (parameters, request = {}) => this.executeOntologyQuery(${json(fn.publication!.ontologySpaceId)}, ${json(fn.apiName!)}, parameters, { ...request, projectId: ${json(manifest.projectId)} })\n`) +
      "      })";
  });
  return `import { PlatformClient } from "@foundry-platform/sdk";\n\n` + operationHelper(false) +
    `export const applicationId = ${json(manifest.applicationId)};\n` +
    `export const projectId = ${json(manifest.projectId)};\n` +
    `export const sdkVersion = ${json(manifest.packageVersion)};\n\n` +
    `export class ${clientName} extends PlatformClient {\n` +
    "  constructor(options) {\n" +
    "    super(options);\n" +
    `    this.operations = ${operationEntries(manifest)};\n` +
    `    this.objects = Object.freeze({${indentedEntries(objectEntries, 6)}\n    });\n` +
    `    this.interfaces = Object.freeze({${indentedEntries(interfaceEntries, 6)}\n    });\n` +
    `    this.actions = Object.freeze({${indentedEntries(actionEntries, 6)}\n    });\n` +
    `    this.functions = Object.freeze({${indentedEntries(functionEntries, 6)}\n    });\n` +
    `    this.queries = Object.freeze({${indentedEntries(queryEntries, 6)}\n    });\n` +
    "  }\n" +
    "}\n";
}

function generatedDeclarations(manifest: OsdkResourceManifest, names: ResourceNames): string {
  const clientName = `${safePascalIdentifier(manifest.packageName.split("/").at(-1) ?? "Application", "Application")}Client`;
  const objectTypes = manifest.objectTypes.map((objectType) => generatedObjectDeclarations(objectType, requireName(names.objectTypes, objectType.id)));
  const interfaceTypes = manifest.interfaceTypes.map((interfaceType) => generatedInterfaceDeclarations(interfaceType, requireName(names.interfaceTypes, interfaceType.id)));
  const actionTypes = manifest.actionTypes.map((action) => generatedActionDeclarations(action, requireName(names.actionTypes, action.id)));
  const functionTypes = manifest.logicFunctions.map((fn) => generatedFunctionDeclarations(fn, requireName(names.logicFunctions, fn.id), names));
  const objectSurface = manifest.objectTypes.map((objectType) => {
    const name = requireName(names.objectTypes, objectType.id);
    return `    readonly ${propertyName(name.accessor)}: {\n` +
      `      query(request?: Omit<PlatformObjectQueryRequest, "objectTypeId" | "projectId" | "scope">): Promise<TypedObjectQueryResponse<${name.typeName}>>;\n` +
      `      get(objectId: string, request?: Pick<PlatformObjectQueryRequest, "resourceId" | "resourceType">): Promise<TypedObjectRecordResponse<${name.typeName}>>;\n` +
      "    };";
  }).join("\n");
  const interfaceSurface = manifest.interfaceTypes.map((interfaceType) => {
    const name = requireName(names.interfaceTypes, interfaceType.id);
    return `    readonly ${propertyName(name.accessor)}: {\n` +
      `      query(request?: Omit<PlatformObjectQueryRequest, "objectTypeId" | "projectId" | "scope">): Promise<TypedObjectQueryResponse<${name.typeName}>>;\n` +
      "    };";
  }).join("\n");
  const actionSurface = manifest.actionTypes.map((action) => {
    const name = requireName(names.actionTypes, action.id);
    return `    readonly ${propertyName(name.accessor)}: {\n` +
      `      validate(parameters: ${name.typeName}Parameters, request?: Omit<ActionTypeValidationRequest, "actionTypeId" | "parameters">): Promise<ActionTypeValidationResponse>;\n` +
      `      propose(parameters: ${name.typeName}Parameters, request?: Omit<WriteProposalRequest, "actionTypeId" | "parameters" | "projectId" | "question"> & { question?: string }): Promise<WriteProposalResponse>;\n` +
      "    };";
  }).join("\n");
  const functionSurface = manifest.logicFunctions.map((fn) => {
    const name = requireName(names.logicFunctions, fn.id);
    return `    readonly ${propertyName(name.accessor)}: {\n` +
      `      run(input: ${name.typeName}Input, request?: Omit<LogicFunctionRunRequest, "functionId" | "input">): Promise<LogicFunctionRunResponse>;\n` +
      "    };";
  }).join("\n");
  const querySurface = queryFunctions(manifest).map((fn) => {
    const functionName = requireName(names.logicFunctions, fn.id);
    const queryName = requireName(names.queries, fn.id);
    return `    readonly ${propertyName(queryName.accessor)}: {\n` +
      (fn.streaming
        ? `      stream(parameters: ${functionName.typeName}Input, request?: { projectId?: string; signal?: AbortSignal }): PlatformOntologyQueryStream<${queryValueType(fn, functionName, names, manifest)}>;\n`
        : `      execute(parameters: ${functionName.typeName}Input, request?: { projectId?: string }): Promise<PlatformOntologyQueryResponse<${queryValueType(fn, functionName, names, manifest)}>>;\n`) +
      "    };";
  }).join("\n");
  return `import { PlatformClient, type PlatformClientOptions, type PlatformOntologyQueryResponse, type PlatformOntologyQueryStream } from "@foundry-platform/sdk";\n` +
    `import type { ToolRunResponse, ToolResultResponse } from "@foundry-platform/shared";\n` +
    `import type { DeveloperApplicationOperationBinding } from "@foundry-platform/shared/developer-applications";\n` +
    `import type { ActionTypeValidationRequest, ActionTypeValidationResponse, WriteProposalRequest, WriteProposalResponse } from "@foundry-platform/shared/actions";\n` +
    `import type { LogicFunctionRunRequest, LogicFunctionRunResponse } from "@foundry-platform/shared/logic";\n` +
    `import type { PlatformObjectQueryRequest, PlatformObjectQueryResponse, PlatformObjectRecord, PlatformObjectRecordResponse } from "@foundry-platform/shared/objects";\n\n` +
    "export type DeepReadonly<T> = T extends object ? { readonly [K in keyof T]: DeepReadonly<T[K]> } : T;\n" +
    "export type BoundOperationBinding = DeepReadonly<DeveloperApplicationOperationBinding>;\n" +
    "export type IsoDateTime = string & { readonly __isoDateTime: unique symbol };\n" +
    "export type FunctionsError<Name extends string, Value = {}> = { readonly name: Name; readonly value: Value };\n" +
    "export type FunctionsResult<Output, Error extends FunctionsError<string, unknown>> =\n" +
    "  | { readonly type: \"ok\"; readonly value: Output }\n" +
    "  | { readonly type: \"err\"; readonly error: Error };\n" +
    "export type ObjectSet<T> = ReadonlyArray<T>;\n" +
    "export type TypedObjectQueryResponse<T> = Omit<PlatformObjectQueryResponse, \"records\"> & { records: T[] };\n" +
    "export type TypedObjectRecordResponse<T> = Omit<PlatformObjectRecordResponse, \"record\"> & { record: T };\n\n" +
    `${objectTypes.join("\n\n")}\n\n${interfaceTypes.join("\n\n")}\n\n${actionTypes.join("\n\n")}\n\n${functionTypes.join("\n\n")}\n\n` +
    `export declare const applicationId: ${json(manifest.applicationId)};\n` +
    `export declare const projectId: ${json(manifest.projectId)};\n` +
    `export declare const sdkVersion: ${json(manifest.packageVersion)};\n\n` +
    `export declare class ${clientName} extends PlatformClient {\n` +
    "  constructor(options: PlatformClientOptions);\n" +
    "  readonly operations: ReadonlyArray<{ readonly binding: BoundOperationBinding; call(input?: Record<string, unknown>): Promise<ToolRunResponse>; readResult(resultId: string): Promise<ToolResultResponse> }>;\n" +
    "  readonly objects: {\n" + `${objectSurface}\n  };\n` +
    "  readonly interfaces: {\n" + `${interfaceSurface}\n  };\n` +
    "  readonly actions: {\n" + `${actionSurface}\n  };\n` +
    "  readonly functions: {\n" + `${functionSurface}\n  };\n` +
    "  readonly queries: {\n" + `${querySurface}\n  };\n` +
    "}\n";
}

function generatedTypeScript(manifest: OsdkResourceManifest, names: ResourceNames): string {
  const typeDeclarations = generatedDeclarations(manifest, names)
    .replace(/^export declare const (?:applicationId|projectId|sdkVersion).*\n/gm, "")
    .replace(/export declare class[\s\S]*$/, "");
  const clientName = `${safePascalIdentifier(manifest.packageName.split("/").at(-1) ?? "Application", "Application")}Client`;
  const objectEntries = manifest.objectTypes.map((objectType) => {
    const name = requireName(names.objectTypes, objectType.id);
    return `${propertyName(name.accessor)}: Object.freeze({\n` +
      `        query: (request: Omit<PlatformObjectQueryRequest, "objectTypeId" | "projectId" | "scope"> = {}) => ` +
      `this.queryObjects({ ...request, objectTypeId: ${json(objectType.id)}, projectId, scope: "project" }).then(` +
      `(response) => response as unknown as TypedObjectQueryResponse<${name.typeName}>),\n` +
      `        get: (objectId: string, request: Pick<PlatformObjectQueryRequest, "resourceId" | "resourceType"> = {}) => ` +
      `this.getObject(${json(objectType.id)}, objectId, { ...request, projectId, scope: "project" }).then(` +
      `(response) => response as unknown as TypedObjectRecordResponse<${name.typeName}>)\n` +
      "      })";
  });
  const interfaceEntries = manifest.interfaceTypes.map((interfaceType) => {
    const name = requireName(names.interfaceTypes, interfaceType.id);
    return `${propertyName(name.accessor)}: Object.freeze({\n` +
      `        query: async (request: Omit<PlatformObjectQueryRequest, "objectTypeId" | "projectId" | "scope"> = {}) => { const responses = await Promise.all(${JSON.stringify(interfaceType.implementedBy)}.map((objectTypeId) => this.queryObjects({ ...request, objectTypeId, projectId, scope: "project" }))); return { ...(responses[0] ?? { ok: true, kind: "object_query", generatedAt: new Date().toISOString() }), objectTypeId: undefined, total: responses.reduce((sum, response) => sum + response.total, 0), records: responses.flatMap((response) => response.records) } as TypedObjectQueryResponse<${name.typeName}>; }\n` +
      "      })";
  });
  const actionEntries = manifest.actionTypes.map((action) => {
    const name = requireName(names.actionTypes, action.id);
    return `${propertyName(name.accessor)}: Object.freeze({\n` +
      `        validate: (parameters: ${name.typeName}Parameters, request: Omit<ActionTypeValidationRequest, "actionTypeId" | "parameters"> = {}) => ` +
      `this.validateActionType(${json(action.id)}, { ...request, actionTypeId: ${json(action.id)}, parameters: { ...parameters } }, { projectId }),\n` +
      `        propose: (parameters: ${name.typeName}Parameters, request: Omit<WriteProposalRequest, "actionTypeId" | "parameters" | "projectId" | "question"> & { question?: string } = {}) => ` +
      `this.createWriteProposal({ ...request, question: request.question ?? ${json(`Apply ${action.title}`)}, projectId, actionTypeId: ${json(action.id)}, parameters: { ...parameters } })\n` +
      "      })";
  });
  const functionEntries = manifest.logicFunctions.map((fn) => {
    const name = requireName(names.logicFunctions, fn.id);
    return `${propertyName(name.accessor)}: Object.freeze({\n` +
      `        run: (input: ${name.typeName}Input, request: Omit<LogicFunctionRunRequest, "functionId" | "input"> = {}) => ` +
      `this.runLogicFunction({ ...request, functionId: ${json(fn.id)}, input: { ...input } }, { projectId })\n` +
      "      })";
  });
  const queryEntries = queryFunctions(manifest).map((fn) => {
    const functionName = requireName(names.logicFunctions, fn.id);
    const queryName = requireName(names.queries, fn.id);
    return `${propertyName(queryName.accessor)}: Object.freeze({\n` +
      (fn.streaming
        ? `        stream: (parameters: ${functionName.typeName}Input, request: { projectId?: string; signal?: AbortSignal } = {}) => ` +
          `this.executeStreamingOntologyQuery<${queryValueType(fn, functionName, names, manifest)}>(${json(fn.publication!.ontologySpaceId)}, ${json(fn.apiName!)}, { ...parameters }, { ...request, projectId: request.projectId ?? projectId })\n`
        : `        execute: (parameters: ${functionName.typeName}Input, request: { projectId?: string } = {}) => ` +
          `this.executeOntologyQuery<${queryValueType(fn, functionName, names, manifest)}>(${json(fn.publication!.ontologySpaceId)}, ${json(fn.apiName!)}, { ...parameters }, { ...request, projectId: request.projectId ?? projectId })\n`) +
      "      })";
  });
  const runtime = `export const applicationId = ${json(manifest.applicationId)};\n` +
    `export const projectId = ${json(manifest.projectId)};\n` +
    `export const sdkVersion = ${json(manifest.packageVersion)};\n\n` +
    `export class ${clientName} extends PlatformClient {\n` +
    `  readonly operations = ${operationEntries(manifest, true)};\n` +
    `  readonly objects = Object.freeze({${indentedEntries(objectEntries, 4)}\n  });\n` +
    `  readonly interfaces = Object.freeze({${indentedEntries(interfaceEntries, 4)}\n  });\n` +
    `  readonly actions = Object.freeze({${indentedEntries(actionEntries, 4)}\n  });\n` +
    `  readonly functions = Object.freeze({${indentedEntries(functionEntries, 4)}\n  });\n` +
    `  readonly queries = Object.freeze({${indentedEntries(queryEntries, 4)}\n  });\n` +
    "}\n";
  return `// Generated from immutable OSDK manifest ${osdkManifestSha256(manifest)}.\n` +
    `${typeDeclarations.trim()}\n\n${operationHelper(true)}${runtime}`;
}

function operationEntries(manifest: OsdkResourceManifest, typed = false): string {
  return `Object.freeze((${JSON.stringify(manifest.selection.operationBindings ?? [])}${typed ? " as DeveloperApplicationOperationBinding[]" : ""}).map((binding${typed ? ": DeveloperApplicationOperationBinding" : ""}) => createBoundOperation(binding, (path${typed ? ": string" : ""}, body${typed ? ": unknown" : ""}) => this.request${typed ? "<ToolRunResponse>" : ""}(path, { method: "POST", body }), (path${typed ? ": string" : ""}) => this.request${typed ? "<ToolResultResponse>" : ""}(path, { method: "GET" }), ${json(manifest.projectId)})))`;
}

function operationHelper(typed: boolean): string {
  return `function createBoundOperation(binding${typed ? ": DeveloperApplicationOperationBinding" : ""}, send${typed ? ": (path: string, body: unknown) => Promise<ToolRunResponse>" : ""}, read${typed ? ": (path: string) => Promise<ToolResultResponse>" : ""}, project${typed ? ": string" : ""})${typed ? ": { readonly binding: BoundOperationBinding; call(input?: Record<string, unknown>): Promise<ToolRunResponse>; readResult(resultId: string): Promise<ToolResultResponse> }" : ""} {
  binding = Object.freeze({ ...binding, operation: Object.freeze({ ...binding.operation, owner: Object.freeze({ ...binding.operation.owner }) }), target: Object.freeze({ ...binding.target }), ...(binding.publication ? { publication: Object.freeze({ ...binding.publication }) } : {}), ...(binding.authoritySnapshot ? {authoritySnapshot: Object.freeze({...binding.authoritySnapshot, values: Object.freeze({...binding.authoritySnapshot.values})}), requestPins: Object.freeze({...binding.requestPins})} : {}) });
  return Object.freeze({ binding, call: (input${typed ? ": Record<string, unknown>" : ""} = {}) => {
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new TypeError("Operation input must be an object");
    const args = { ...input };
    for (const key of ["projectId", "resourceId", "resourceType", "actor", "organizationId", "spaceId", "applicationBinding", "operationBinding"]) if (key in args) throw new Error("Operation scope cannot be overridden");
    if (binding.authoritySnapshot) {
      if (!binding.requestPins) throw new Error("Explicit SDK request pins are required");
      for (const [key, value] of Object.entries(binding.requestPins)) {
        if (key in args && args[key] !== value) throw new Error("Operation request pin does not match its binding");
        args[key] = value;
      }
    } else if (binding.target.kind === "data_connection_source") {
      if ("sourceId" in args && args.sourceId !== binding.target.sourceId) throw new Error("Operation source does not match its binding");
      args.sourceId = binding.target.sourceId;
    }
    if (!binding.authoritySnapshot && binding.publication?.kind === "workshop") {
      for (const key of ["draftId", "version", "payloadSha256"]${typed ? " as const" : ""}) {
        if (key in args && args[key] !== binding.publication[key]) throw new Error("Workshop publication does not match its binding");
        args[key] = binding.publication[key];
      }
    } else if (!binding.authoritySnapshot && binding.publication && binding.publication.kind !== "workshop") {
      for (const key of ["expectedVersion", "expectedApplicationVersion"]) if (key in args && args[key] !== binding.publication.version) throw new Error("Operation publication version does not match its binding");
      if ("expectedArtifactSha256" in args && args.expectedArtifactSha256 !== binding.publication.artifactSha256) throw new Error("Operation publication artifact does not match its binding");
    }
    const query = new URLSearchParams({ projectId: project });
    if (binding.target.kind === "project_resource" || binding.target.kind === "data_connection_source") { query.set("resourceId", binding.target.resourceId); query.set("resourceType", binding.target.resourceType); }
    return send("/api/tools/run?" + query.toString(), { name: binding.operation.apiName, input: args });
  }, readResult: (resultId${typed ? ": string" : ""}) => {
    if (typeof resultId !== "string" || resultId !== resultId.trim() || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,511}$/.test(resultId)) throw new TypeError("Invalid operation result ID");
    const query = new URLSearchParams({ projectId: project });
    if (binding.target.kind === "project_resource" || binding.target.kind === "data_connection_source") { query.set("resourceId", binding.target.resourceId); query.set("resourceType", binding.target.resourceType); }
    return read("/api/tool-results/" + encodeURIComponent(resultId) + "?" + query.toString());
  } });
}\n\n`;
}

function generatedObjectDeclarations(
  objectType: OsdkResourceManifest["objectTypes"][number],
  name: ResourceName
): string {
  const properties = objectType.properties.map((property) =>
    `  ${propertyName(property.id)}${property.required ? "" : "?"}: ${ontologyPropertyType(property)};`
  ).join("\n");
  return `export interface ${name.typeName}Properties {\n${properties}\n}\n` +
    `export type ${name.typeName} = Omit<PlatformObjectRecord, "objectTypeId" | "properties"> & {\n` +
    `  objectTypeId: ${json(objectType.id)};\n` +
    `  properties: ${name.typeName}Properties;\n` +
    "};";
}

function generatedInterfaceDeclarations(
  interfaceType: OsdkResourceManifest["interfaceTypes"][number],
  name: ResourceName
): string {
  const properties = (interfaceType.propertyRequirements ?? []).map((property) =>
    `  ${propertyName(property.apiName ?? property.propertyId)}${property.required ? "" : "?"}: ${ontologyScalarType(property.type)};`
  ).join("\n");
  return `export interface ${name.typeName}Properties {\n${properties}\n}\n` +
    `export type ${name.typeName} = Omit<PlatformObjectRecord, "properties"> & { properties: ${name.typeName}Properties };`;
}

function generatedActionDeclarations(
  action: OsdkResourceManifest["actionTypes"][number],
  name: ResourceName
): string {
  const parameters = action.parameters.map((parameter) =>
    `  ${propertyName(parameter.id)}${parameter.required ? "" : "?"}: ${actionParameterType(parameter)};`
  ).join("\n");
  return `export interface ${name.typeName}Parameters {\n${parameters}\n}`;
}

function generatedFunctionDeclarations(
  fn: OsdkResourceManifest["logicFunctions"][number],
  name: ResourceName,
  names: ResourceNames
): string {
  const inputs = fn.inputs.map((input) =>
    `  ${propertyName(input.id)}${input.required ? "" : "?"}: ${logicParameterType(input, names)};`
  ).join("\n");
  const outputs = fn.outputs.map((output) =>
    `  ${propertyName(output.id)}${output.required ? "" : "?"}: ${logicParameterType(output, names)};`
  ).join("\n");
  return `export interface ${name.typeName}Input {\n${inputs}\n}\n` +
    `export interface ${name.typeName}Output {\n${outputs}\n}`;
}

function queryValueType(
  fn: OsdkResourceManifest["logicFunctions"][number],
  name: ResourceName,
  names: ResourceNames,
  manifest: OsdkResourceManifest
): string {
  const success = fn.outputs.length === 1
    ? logicParameterType(fn.outputs[0]!, names)
    : `${name.typeName}Output`;
  if (!fn.returnsResult) return success;
  const customErrors = (fn.errorTypes ?? []).map((errorType) =>
    `FunctionsError<${json(errorType.name)}, ${renderErrorValueType(errorType.valueType, manifest, names)}>`
  );
  const infrastructureErrors = FUNCTIONS_INFRASTRUCTURE_ERROR_NAMES.map((errorName) =>
    `FunctionsError<${json(errorName)}, {}>`
  );
  return `FunctionsResult<${success}, ${[...customErrors, ...infrastructureErrors].join(" | ")}>`;
}

function renderErrorValueType(
  valueType: string,
  manifest: OsdkResourceManifest,
  names: ResourceNames
): string {
  return (valueType || "unknown").replace(
    /__ontology\("([A-Za-z_$][A-Za-z0-9_$]*)"\)/g,
    (_match, sourceName: string) => {
      const objectType = manifest.objectTypes.find((candidate) => {
        const apiName = candidate.apiName ?? candidate.id;
        return safePascalIdentifier(apiName, "Object") === sourceName
          || safePascalIdentifier(candidate.id, "Object") === sourceName;
      });
      return objectType
        ? requireName(names.objectTypes, objectType.id).typeName
        : "unknown";
    }
  );
}

function ontologyPropertyType(property: OsdkResourceManifest["objectTypes"][number]["properties"][number]): string {
  if (property.enumValues?.length) return property.enumValues.map(json).join(" | ");
  return ontologyScalarType(property.type);
}

function ontologyScalarType(type: string | undefined): string {
  switch (type) {
    case "string": return "string";
    case "number": return "number";
    case "boolean": return "boolean";
    case "datetime": return "IsoDateTime";
    case "vector": return "number[]";
    case "array": return "unknown[]";
    case "object": return "Record<string, unknown>";
    case "enum": return "string";
  }
  return "unknown";
}

function actionParameterType(parameter: OsdkResourceManifest["actionTypes"][number]["parameters"][number]): string {
  if (parameter.enumValues?.length) return parameter.enumValues.map(json).join(" | ");
  switch (parameter.type) {
    case "string": return "string";
    case "number": return "number";
    case "boolean": return "boolean";
    case "object_ref": return "string";
    case "array": return "unknown[]";
    case "file": return "unknown";
    case "enum": return "string";
  }
  return "unknown";
}

function logicParameterType(
  parameter: OsdkResourceManifest["logicFunctions"][number]["inputs"][number],
  names: ResourceNames
): string {
  const objectName = parameter.objectTypeId ? names.objectTypes.get(parameter.objectTypeId)?.typeName : undefined;
  switch (parameter.type) {
    case "string": return "string";
    case "number": return "number";
    case "boolean": return "boolean";
    case "object": return objectName ?? "Record<string, unknown>";
    case "object_set": return `readonly ${(objectName ?? "Record<string, unknown>")}[]`;
    case "action_proposal": return "WriteProposalResponse";
    case "void": return "void";
  }
  return "unknown";
}

function generatedReadme(manifest: OsdkResourceManifest): string {
  const clientName = `${safePascalIdentifier(manifest.packageName.split("/").at(-1) ?? "Application", "Application")}Client`;
  return `# ${manifest.packageName}\n\n` +
    `Generated OSDK for application \`${manifest.applicationId}\` in project \`${manifest.projectId}\`.\n\n` +
    `- SDK version: \`${manifest.packageVersion}\`\n` +
    `- Generator: \`${manifest.generatorVersion}\`\n` +
    `- Ontology registry: \`${manifest.sourceVersions.ontologyRegistryVersion}\`\n` +
    `- Object types: ${manifest.objectTypes.length}\n` +
    `- Interface types: ${manifest.interfaceTypes.length}\n` +
    `- Action types: ${manifest.actionTypes.length}\n` +
    `- Logic functions: ${manifest.logicFunctions.length}\n\n` +
    "```ts\n" +
    `import { ${clientName} } from ${json(manifest.packageName)};\n\n` +
    `const client = new ${clientName}({\n` +
    "  // Keep the independently verified platform session or service-account API key.\n" +
    "  accessToken: process.env.FOUNDRY_PLATFORM_API_KEY,\n" +
    "  applicationToken: process.env.FOUNDRY_APPLICATION_TOKEN\n" +
    "});\n" +
    "```\n\n" +
    "The package exposes only resources listed in `manifest.json`. The application token is an additional server-side restriction and never replaces the caller's platform identity.\n\n" + operationDocumentation(manifest);
}

function generatedResourceCatalog(manifest: OsdkResourceManifest): Record<string, unknown> {
  return {
    schemaVersion: 1,
    applicationId: manifest.applicationId,
    projectId: manifest.projectId,
    packageName: manifest.packageName,
    packageVersion: manifest.packageVersion,
    manifestSha256: osdkManifestSha256(manifest),
    operations: manifest.selection.platformOperations,
    operationBindings: manifest.selection.operationBindings ?? [],
    objectTypes: manifest.objectTypes,
    interfaceTypes: manifest.interfaceTypes,
    links: manifest.links,
    actionTypes: manifest.actionTypes,
    logicFunctions: manifest.logicFunctions
  };
}

function generatedResourceDocumentation(manifest: OsdkResourceManifest): string {
  const section = (title: string, rows: Array<{ id: string; label: string; description?: string }>) =>
    `## ${title}\n\n` + (rows.length
      ? `| Resource | Label | Description |\n| --- | --- | --- |\n${rows.map((row) => `| \`${escapeMarkdown(row.id)}\` | ${escapeMarkdown(row.label)} | ${escapeMarkdown(row.description ?? "")} |`).join("\n")}\n`
      : "No resources selected.\n");
  return `# Governed resource catalog\n\n` +
    `This documentation is generated from immutable manifest \`${osdkManifestSha256(manifest)}\`. Runtime authority remains the intersection of the caller identity, project access, this manifest, and the requested operation.\n\n` +
    `## Platform operations\n\n${manifest.selection.platformOperations.map((operation) => `- \`${operation}\``).join("\n") || "No operations selected."}\n\n` +
    operationDocumentation(manifest) +
    section("Object types", manifest.objectTypes.map((item) => ({ id: item.id, label: documentationText(item.label), description: documentationText(item.description) }))) + "\n" +
    section("Interface types", manifest.interfaceTypes.map((item) => ({ id: item.id, label: documentationText(item.label), description: documentationText(item.description) }))) + "\n" +
    section("Links", manifest.links.map((item) => ({ id: item.id, label: documentationText(item.label), description: documentationText(item.description) }))) + "\n" +
    section("Actions", manifest.actionTypes.map((item) => ({ id: item.id, label: documentationText(item.title), description: documentationText(item.description) }))) + "\n" +
    section("Logic functions", manifest.logicFunctions.map((item) => ({ id: item.id, label: documentationText(item.title), description: documentationText(item.description) }))) + "\n";
}

function operationDocumentation(manifest: OsdkResourceManifest): string {
  return `## Bound business operations\n\nUse \`const operation = client.operations[index]; const receipt = await operation.call(input);\`. Call returns the public ToolRunResponse. When resultRetention is ephemeral, use receipt.result directly; that response has no saved reference or preview. Otherwise, when resultRef is present, readResult(receipt.resultRef.resultId) fetches the full ToolResultResponse using the same fixed project/resource scope and credentials. Each entry preserves its exact binding, including multiple targets of one API. Source IDs are fixed; publication pins, when supplied, must match. Inputs and outputs use public JSON DTOs, without invented schema types. The server performs final authorization using the current caller, manifest, publication and target ACL, including every result read.\n\n\`\`\`json\n${canonicalJson(manifest.selection.operationBindings ?? [])}\n\`\`\`\n\n`;
}

function escapeMarkdown(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/[\r\n]+/g, " ").trim();
}

function documentationText(value: unknown): string {
  if (typeof value === "string") return value;
  if (!value || typeof value !== "object" || Array.isArray(value)) return "";
  const localized = value as Record<string, unknown>;
  for (const key of ["default", "en", "zh", "zh-CN"]) {
    if (typeof localized[key] === "string" && localized[key]) return localized[key];
  }
  return Object.values(localized).find((entry): entry is string => typeof entry === "string" && Boolean(entry)) ?? "";
}

function assertManifest(manifest: OsdkResourceManifest): void {
  if (manifest.schemaVersion !== 1) throw new Error("unsupported OSDK manifest schema version");
  if (!manifest.applicationId || !manifest.projectId) throw new Error("OSDK manifest application and project are required");
  if (!/^@[a-z0-9-]+\/[a-z0-9][a-z0-9._-]*$/.test(manifest.packageName)) {
    throw new Error("invalid generated OSDK package name");
  }
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(manifest.packageVersion)) {
    throw new Error("invalid generated OSDK package version");
  }
  assertUnique(manifest.objectTypes.map((resource) => resource.id), "object type");
  assertUnique(manifest.interfaceTypes.map((resource) => resource.id), "interface type");
  assertUnique(manifest.links.map((resource) => resource.id), "link type");
  assertUnique(manifest.actionTypes.map((resource) => resource.id), "action type");
  assertUnique(manifest.logicFunctions.map((resource) => resource.id), "logic function");
  const queries = queryFunctions(manifest);
  if (queries.some((query) => !/^[a-z][A-Za-z0-9]{0,98}$/.test(query.apiName!))) {
    throw new Error("invalid Ontology query apiName in OSDK manifest");
  }
  assertUnique(queries.map((query) => query.apiName!), "Ontology query apiName");
}

function assertUnique(values: string[], label: string): void {
  if (new Set(values).size !== values.length) throw new Error(`duplicate ${label} in OSDK manifest`);
}

function canonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => [key, canonicalValue(entry)])
  );
}

function textFile(path: string, content: string): GeneratedOsdkFile {
  return { path, content: Buffer.from(content, "utf8") };
}

function createTarArchive(files: GeneratedOsdkFile[]): Buffer {
  const chunks: Buffer[] = [];
  for (const file of files) {
    if (Buffer.byteLength(file.path, "utf8") > 100) throw new Error(`generated OSDK tar path is too long: ${file.path}`);
    const header = Buffer.alloc(512, 0);
    writeTarText(header, 0, 100, file.path);
    writeTarOctal(header, 100, 8, 0o644);
    writeTarOctal(header, 108, 8, 0);
    writeTarOctal(header, 116, 8, 0);
    writeTarOctal(header, 124, 12, file.content.length);
    writeTarOctal(header, 136, 12, 0);
    header.fill(0x20, 148, 156);
    header[156] = "0".charCodeAt(0);
    writeTarText(header, 257, 6, "ustar\0");
    writeTarText(header, 263, 2, "00");
    writeTarText(header, 265, 32, "root");
    writeTarText(header, 297, 32, "root");
    const checksum = header.reduce((total, byte) => total + byte, 0);
    const checksumText = checksum.toString(8).padStart(6, "0");
    header.write(checksumText, 148, 6, "ascii");
    header[154] = 0;
    header[155] = 0x20;
    chunks.push(header, file.content);
    const padding = (512 - (file.content.length % 512)) % 512;
    if (padding) chunks.push(Buffer.alloc(padding, 0));
  }
  chunks.push(Buffer.alloc(1024, 0));
  return Buffer.concat(chunks);
}

function deterministicGzip(content: Buffer): Buffer {
  const compressed = gzipSync(content, { level: 9 });
  compressed.writeUInt32LE(0, 4);
  return compressed;
}

function writeTarText(target: Buffer, offset: number, length: number, value: string): void {
  target.write(value, offset, Math.min(length, Buffer.byteLength(value, "utf8")), "utf8");
}

function writeTarOctal(target: Buffer, offset: number, length: number, value: number): void {
  const text = value.toString(8).padStart(length - 1, "0");
  target.write(text, offset, length - 1, "ascii");
  target[offset + length - 1] = 0;
}

function safePascalIdentifier(value: string, fallback: string): string {
  const words = value.replace(/^@[^/]+\//, "").split(/[^A-Za-z0-9]+/).filter(Boolean);
  const candidate = words.map((word) => `${word[0]?.toUpperCase() ?? ""}${word.slice(1)}`).join("") || fallback;
  return /^[A-Za-z_$]/.test(candidate) ? candidate : `${fallback}${candidate}`;
}

function safeCamelIdentifier(value: string, fallback: string): string {
  const pascal = safePascalIdentifier(value, fallback);
  const candidate = `${pascal[0]?.toLowerCase() ?? ""}${pascal.slice(1)}`;
  return TYPESCRIPT_RESERVED_WORDS.has(candidate) ? `${candidate}Resource` : candidate;
}

const TYPESCRIPT_RESERVED_WORDS = new Set([
  "break", "case", "catch", "class", "const", "continue", "debugger", "default", "delete", "do", "else",
  "export", "extends", "false", "finally", "for", "function", "if", "import", "in", "instanceof", "new",
  "null", "return", "super", "switch", "this", "throw", "true", "try", "typeof", "var", "void", "while", "with"
]);

function propertyName(value: string): string {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(value) && !TYPESCRIPT_RESERVED_WORDS.has(value) ? value : json(value);
}

function json(value: string): string {
  return JSON.stringify(value);
}

function requireName(names: Map<string, ResourceName>, id: string): ResourceName {
  const name = names.get(id);
  if (!name) throw new Error(`missing generated resource name for ${id}`);
  return name;
}

function indentedEntries(entries: string[], spaces: number): string {
  if (!entries.length) return "";
  const indent = " ".repeat(spaces);
  return `\n${indent}${entries.join(`,\n${indent}`)}`;
}

function packageFileStem(packageName: string): string {
  return packageName.replace(/^@/, "").replace("/", "-");
}

export function osdkSourceVersions(
  ontologyRegistryVersion: string,
  actionRegistryVersion: string,
  logicRegistryVersion: string
): OsdkSourceVersions {
  return { ontologyRegistryVersion, actionRegistryVersion, logicRegistryVersion };
}
