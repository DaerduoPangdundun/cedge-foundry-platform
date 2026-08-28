import { createHash } from "node:crypto";
import type {
  CodeBuildOntologyImports,
  CodeBuildQueryImports,
  CodeBuildResourceImports,
  CodeDiagnostic
} from "#shared/code";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type { CodeBuildBundleFile } from "../build/code_build_artifact.js";

const JAVASCRIPT_IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

export interface CodeBuildOntologyImportResult {
  imports?: CodeBuildOntologyImports;
  files: CodeBuildBundleFile[];
  diagnostics: CodeDiagnostic[];
}

export function resolveCodeBuildOntologyImports(
  repoId: string,
  branch: string,
  resources: CodeBuildResourceImports | undefined,
  ontology: OntologyRegistryResponse | undefined,
  queryImports?: CodeBuildQueryImports
): CodeBuildOntologyImportResult {
  const repositoryImports = ontology?.ontologyCodeRepositories
    ?.filter((repository) =>
      repository.repositoryId === repoId
      && (!repository.branch || repository.branch === branch)
    )
    .flatMap((repository) => repository.ontologyImports ? [repository.ontologyImports] : []) ?? [];
  const requestedObjectRids = new Set(resources?.objectTypes.map((item) => item.rid) ?? []);
  const requestedLinkRids = new Set(resources?.linkTypes.map((item) => item.rid) ?? []);
  const requestedObjectIds = new Set(repositoryImports.flatMap((item) => item.objectTypeIds));
  const requestedLinkIds = new Set(repositoryImports.flatMap((item) => item.linkTypeIds));
  const requestedInterfaceIds = new Set(repositoryImports.flatMap((item) => item.interfaceIds));
  const requested = requestedObjectRids.size
    + requestedLinkRids.size
    + requestedObjectIds.size
    + requestedLinkIds.size
    + requestedInterfaceIds.size;
  const requestedQueries = queryImports?.queries.length ?? 0;
  if (!requested && !requestedQueries) return { files: [], diagnostics: [] };
  if (!requested && requestedQueries) {
    const imports: CodeBuildOntologyImports = {
      formatVersion: 1,
      objectTypes: [],
      linkTypes: [],
      interfaces: []
    };
    return generatedFiles(imports, queryImports, false);
  }
  if (!ontology) {
    return {
      files: [],
      diagnostics: [error("Ontology imports cannot be resolved without the tenant-scoped Ontology registry.")]
    };
  }

  const diagnostics: CodeDiagnostic[] = [];
  const requestedInterfaceRids = new Set(
    (ontology.interfaces ?? [])
      .filter((item) => requestedObjectRids.has(item.rid ?? ""))
      .map((item) => item.rid!)
  );
  const requestedConcreteObjectRids = new Set(
    [...requestedObjectRids].filter((rid) => !requestedInterfaceRids.has(rid))
  );
  const objectTypes = ontology.objectTypes
    .filter((item) => requestedConcreteObjectRids.has(item.rid ?? "") || requestedObjectIds.has(item.id))
    .map((item) => {
      const apiName = requiredApiName(item.apiName, "object type", item.id, diagnostics);
      const rid = requiredRid(item.rid, "object type", item.id, diagnostics);
      return apiName && rid ? {
        kind: "objectType" as const,
        id: item.id,
        rid,
        apiName,
        primaryKey: item.primaryKey,
        properties: item.properties.map((property) => ({
          id: property.id,
          apiName: property.apiName || property.id,
          type: property.type
        })),
        interfaceIds: [...(item.interfaces ?? [])].sort()
      } : undefined;
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item));
  const linkTypes = ontology.links
    .filter((item) => requestedLinkRids.has(item.rid ?? "") || requestedLinkIds.has(item.id))
    .map((item) => {
      const apiName = requiredApiName(
        item.fromSide?.apiName || item.toSide?.apiName,
        "link type",
        item.id,
        diagnostics
      );
      const rid = requiredRid(item.rid, "link type", item.id, diagnostics);
      return apiName && rid ? {
        kind: "linkType" as const,
        id: item.id,
        rid,
        apiName,
        fromObjectTypeId: item.from,
        toObjectTypeId: item.to,
        cardinality: item.cardinality
      } : undefined;
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item));
  const interfaces = (ontology.interfaces ?? [])
    .filter((item) =>
      requestedInterfaceIds.has(item.id)
      || requestedInterfaceRids.has(item.rid ?? "")
    )
    .map((item) => {
      const apiName = requiredApiName(item.apiName, "interface", item.id, diagnostics);
      const rid = requiredRid(item.rid, "interface", item.id, diagnostics);
      return apiName && rid ? {
        kind: "interface" as const,
        id: item.id,
        rid,
        apiName,
        propertyIds: [...item.propertyIds].sort(),
        implementedBy: [...item.implementedBy].sort()
      } : undefined;
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item));

  missingRequests(
    "object or interface type",
    requestedObjectRids,
    [...objectTypes.map((item) => item.rid), ...interfaces.map((item) => item.rid)],
    diagnostics
  );
  missingRequests("object type", requestedObjectIds, objectTypes.map((item) => item.id), diagnostics);
  missingRequests("link type", requestedLinkRids, linkTypes.map((item) => item.rid), diagnostics);
  missingRequests("link type", requestedLinkIds, linkTypes.map((item) => item.id), diagnostics);
  missingRequests("interface", requestedInterfaceIds, interfaces.map((item) => item.id), diagnostics);
  if (diagnostics.some((item) => item.severity === "error")) return { files: [], diagnostics };

  const imports: CodeBuildOntologyImports = {
    formatVersion: 1,
    objectTypes: objectTypes.sort(byApiName),
    linkTypes: linkTypes.sort(byApiName),
    interfaces: interfaces.sort(byApiName)
  };
  const generated = generatedFiles(imports, queryImports, true);
  return { ...generated, diagnostics: [...diagnostics, ...generated.diagnostics] };
}

export function generatedOntologyApi(
  imports: CodeBuildOntologyImports,
  queryImports?: CodeBuildQueryImports
): string {
  const bindings = [...imports.objectTypes, ...imports.linkTypes, ...imports.interfaces];
  return [
    '"use strict";',
    `const metadata = ${JSON.stringify(imports)};`,
    `const queryMetadata = ${JSON.stringify(queryImports?.queries ?? [])};`,
    "const edits = [];",
    "const exportsByApiName = Object.create(null);",
    "for (const item of [...metadata.objectTypes, ...metadata.linkTypes, ...metadata.interfaces]) {",
    "  exportsByApiName[item.apiName] = Object.freeze({ ...item, $apiName: item.apiName });",
    "}",
    "const append = edit => { const value = { id: 'edit-' + (edits.length + 1), ...edit }; edits.push(value); return value; };",
    "const reference = (value, fallback) => {",
    "  if (!value || typeof value !== 'object') throw new Error('Ontology object reference is required');",
    "  const objectTypeId = value.$objectType || value.objectTypeId || fallback;",
    "  const objectId = value.$primaryKey ?? value.objectId ?? value.id;",
    "  if (typeof objectTypeId !== 'string' || !objectTypeId || objectId === undefined || objectId === null) throw new Error('Ontology object primary key is required');",
    "  return { objectTypeId, objectId: String(objectId) };",
    "};",
    "const upsertProperty = (ref, name, value) => {",
    "  let edit = edits.find(item => item.kind === 'update_object' && item.objectTypeId === ref.objectTypeId && item.objectId === ref.objectId);",
    "  if (!edit) edit = append({ kind: 'update_object', ...ref, properties: {} });",
    "  edit.properties[name] = value;",
    "};",
    "const editable = (ref, createEdit, initial = {}) => new Proxy({ ...initial, $objectType: ref.objectTypeId, $primaryKey: ref.objectId }, {",
    "  get(target, name) {",
    "    if (name === 'typeId') return ref.objectTypeId;",
    "    if (name === 'primaryKey') return initial.$primaryKey ?? initial.objectId ?? initial.id ?? ref.objectId;",
    "    if (name === 'delete') return () => {",
    "      const created = edits.indexOf(createEdit);",
    "      if (created >= 0) edits.splice(created, 1);",
    "      else {",
    "        for (let index = edits.length - 1; index >= 0; index -= 1) if (edits[index].objectTypeId === ref.objectTypeId && edits[index].objectId === ref.objectId) edits.splice(index, 1);",
    "        append({ kind: 'delete_object', ...ref });",
    "      }",
    "    };",
    "    if (typeof name !== 'string' || name in target) return target[name];",
    "    const link = metadata.linkTypes.find(item => item.apiName === name && (item.fromObjectTypeId === ref.objectTypeId || item.toObjectTypeId === ref.objectTypeId));",
    "    if (!link) return undefined;",
    "    const add = other => append({ kind: 'create_link', linkTypeId: link.id, source: ref, target: reference(other, link.toObjectTypeId) });",
    "    const direction = link.fromObjectTypeId === ref.objectTypeId ? 'outgoing' : 'incoming';",
    "    const load = async () => {",
    "      if (typeof globalThis.__foundryObjectTraverse !== 'function') throw new Error('Governed Object link traversal broker is unavailable.');",
    "      const result = await globalThis.__foundryObjectTraverse(ref.objectTypeId, ref.objectId, link.id, direction, 100);",
    "      return (result.records || []).map(wrapInput);",
    "    };",
    "    return Object.freeze({",
    "      $linkTypeId: link.id,",
    "      $source: ref,",
    "      add,",
    "      async getAsync() { return (await load())[0]; },",
    "      async allAsync() { return load(); },",
    "      set(other) { for (let index = edits.length - 1; index >= 0; index -= 1) if (edits[index].kind === 'create_link' && edits[index].linkTypeId === link.id && edits[index].source.objectId === ref.objectId) edits.splice(index, 1); add(other); },",
    "      remove(other) { append({ kind: 'delete_link', linkTypeId: link.id, source: ref, target: reference(other, link.toObjectTypeId) }); },",
    "      clear() { for (let index = edits.length - 1; index >= 0; index -= 1) if (edits[index].kind === 'create_link' && edits[index].linkTypeId === link.id && edits[index].source.objectId === ref.objectId) edits.splice(index, 1); }",
    "    });",
    "  },",
    "  set(target, name, value) {",
    "    if (typeof name !== 'string' || name.startsWith('$')) { target[name] = value; return true; }",
    "    target[name] = value;",
    "    if (createEdit) createEdit.properties[name] = value; else upsertProperty(ref, name, value);",
    "    return true;",
    "  }",
    "});",
    "const objectTypeByAccessor = Object.create(null);",
    "for (const item of metadata.objectTypes) {",
    "  const lower = item.apiName.slice(0, 1).toLowerCase() + item.apiName.slice(1);",
    "  objectTypeByAccessor[lower] = item;",
    "  objectTypeByAccessor[lower + 's'] = item;",
    "  if (lower.endsWith('s') && lower.length > 1) objectTypeByAccessor[lower.slice(0, -1)] = item;",
    "}",
    "const objectTypeById = new Map(metadata.objectTypes.map(item => [item.id, item]));",
    "const aggregationProperties = type => new Proxy(Object.create(null), { get(_target, name) {",
    "  const property = type.properties.find(item => item.apiName === name);",
    "  if (!property) throw new Error('Ontology property is not imported into this repository.');",
    "  const values = selection => ({ kind: 'values', propertyId: property.id, selection });",
    "  const temporal = unit => ({ kind: 'temporal', propertyId: property.id, valueType: property.type === 'date' ? 'date' : 'timestamp', unit });",
    "  return Object.freeze({",
    "    $propertyId: property.id,",
    "    topValues: () => values('top'),",
    "    exactValues: () => values('exact'),",
    "    byMonth: () => temporal('month'),",
    "    byMonths: () => temporal('month')",
    "  });",
    "} });",
    "const aggregationResult = (result, segmented) => ({ buckets: (result.buckets || []).map(bucket => ({",
    "  key: bucket.key,",
    "  value: segmented ? (bucket.segments || []).map(segment => ({ key: segment.key, value: segment.metricValue })) : bucket.metricValue",
    "})) });",
    "const aggregationBuilder = (type, groupBy) => {",
    "  let segmentBy;",
    "  const properties = aggregationProperties(type);",
    "  const builder = {",
    "    segmentBy(selector) { segmentBy = selector(properties); return builder; },",
    "    async sum(selector) {",
    "      if (typeof globalThis.__foundryObjectAggregate !== 'function') throw new Error('Governed Object aggregation broker is unavailable.');",
    "      const property = selector(properties);",
    "      if (!property || typeof property.$propertyId !== 'string') throw new Error('Object aggregation metric property is invalid.');",
    "      const result = await globalThis.__foundryObjectAggregate(type.id, {",
    "        groupBy,",
    "        ...(segmentBy ? { segmentBy } : {}),",
    "        metric: { operation: 'sum', propertyId: property.$propertyId },",
    "        limit: 1000",
    "      });",
    "      return aggregationResult(result, Boolean(segmentBy));",
    "    }",
    "  };",
    "  return Object.freeze(builder);",
    "};",
    "const testExpression = (key, fallback) => Object.freeze({",
    "  $testKey: key,",
    "  evaluate: async () => {",
    "    const values = globalThis.__foundryTestObjectSetResults;",
    "    if (!(values instanceof Map) || !values.has(key)) return fallback();",
    "    const value = values.get(key);",
    "    return Array.isArray(value) ? [...value] : value;",
    "  },",
    "  then(resolve, reject) { return this.evaluate().then(resolve, reject); }",
    "});",
    "const testObjectSet = (type, seed, operations = []) => {",
    "  const base = type.apiName + ':' + JSON.stringify((seed || []).map(value => reference(value, type.id)));",
    "  const key = operation => base + ':' + [...operations, operation].join('|');",
    "  const current = () => Array.isArray(seed) ? [...seed] : [];",
    "  const live = async limit => {",
    "    if (Array.isArray(seed)) return current().slice(0, limit);",
    "    if (operations.length) throw new Error('Live Object queries with local predicate functions are unsupported; pass a governed ObjectSet input or use a structured query.');",
    "    if (typeof globalThis.__foundryObjectQuery !== 'function') throw new Error('Governed Object query broker is unavailable.');",
    "    const result = await globalThis.__foundryObjectQuery(type.id, { limit: Math.min(Math.max(1, limit), 100) });",
    "    return (result.items || result.records || []).map(wrapInput);",
    "  };",
    "  const objectSet = {",
    "    $testKey: key('set'),",
    "    filter(predicate) { return testObjectSet(type, seed, [...operations, 'filter:' + String(predicate)]); },",
    "    orderBy(selector, direction = 'asc') { return testObjectSet(type, seed, [...operations, 'orderBy:' + String(selector) + ':' + direction]); },",
    "    takeAsync(limit) { return testExpression(key('take:' + limit), () => live(limit)); },",
    "    all() { return testExpression(key('all'), () => live(100)); },",
    "    allAsync() { return objectSet.all().evaluate(); },",
    "    count() { return testExpression(key('count'), () => current().length); },",
    "    sum(selector) { return testExpression(key('sum:' + String(selector)), () => current().reduce((total, value) => total + Number(selector(value) || 0), 0)); },",
    "    groupBy: selector => aggregationBuilder(type, selector(aggregationProperties(type)))",
    "  };",
    "  return Object.freeze(objectSet);",
    "};",
    "const search = () => new Proxy(Object.create(null), { get(_target, name) {",
    "  const type = objectTypeByAccessor[name];",
    "  if (!type) throw new Error('Object type is not imported into this repository.');",
    "  return seed => testObjectSet(type, seed);",
    "} });",
    "const Objects = Object.freeze({",
    "  create: () => new Proxy(Object.create(null), { get(_target, name) {",
    "    const type = objectTypeByAccessor[name];",
    "    if (!type) throw new Error('Object type is not imported into this repository.');",
    "    return primaryKey => { const ref = { objectTypeId: type.id, objectId: String(primaryKey) }; const edit = append({ kind: 'create_object', ...ref, properties: {} }); return editable(ref, edit); };",
    "  } }),",
    "  search",
    "});",
    "const Queries = Object.freeze(Object.fromEntries(queryMetadata.map(query => [",
    "  query.apiName,",
    "  input => {",
    "    if (typeof globalThis.__foundryQueryCall !== 'function') throw new Error('Governed query broker is unavailable.');",
    "    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Query input must be an object.');",
    "    return globalThis.__foundryQueryCall(query.rid, query.version, input);",
    "  }",
    "])));",
    "const wrapInput = value => {",
    "  if (Array.isArray(value)) return value.map(wrapInput);",
    "  if (!value || typeof value !== 'object') return value;",
    "  if ((value.$objectType || value.objectTypeId) && (value.$primaryKey !== undefined || value.objectId !== undefined || value.id !== undefined)) {",
    "    const ref = reference(value);",
    "    const type = objectTypeById.get(ref.objectTypeId);",
    "    const properties = value.properties && typeof value.properties === 'object' ? value.properties : {};",
    "    const projected = type ? Object.fromEntries(type.properties.filter(property => Object.prototype.hasOwnProperty.call(properties, property.id)).map(property => [property.apiName, properties[property.id]])) : {};",
    "    return editable(ref, undefined, { ...value, ...projected });",
    "  }",
    "  return Object.fromEntries(Object.entries(value).map(([key, nested]) => [key, wrapInput(nested)]));",
    "};",
    `for (const name of ${JSON.stringify(bindings.map((item) => item.apiName))}) {`,
    "  Object.defineProperty(exports, name, { enumerable: true, value: exportsByApiName[name] });",
    "}",
    "Object.defineProperty(exports, 'Objects', { enumerable: true, value: Objects });",
    "Object.defineProperty(exports, 'Queries', { enumerable: true, value: Queries });",
    "Object.defineProperty(exports, \"$ontologyImports\", { enumerable: true, value: Object.freeze(metadata) });",
    "Object.defineProperty(exports, '$getEdits', { value: () => edits.map(edit => structuredClone(edit)) });",
    "Object.defineProperty(exports, '$wrapInput', { value: wrapInput });",
    ""
  ].join("\n");
}

export function generatedOntologyApiDeclaration(
  imports: CodeBuildOntologyImports,
  queryImports?: CodeBuildQueryImports
): string {
  const symbols = [...imports.objectTypes, ...imports.linkTypes, ...imports.interfaces]
    .map((item) => `export declare const ${item.apiName}: Readonly<{ $apiName: ${JSON.stringify(item.apiName)} }>;`);
  const queries = (queryImports?.queries ?? []).map((query) => {
    const input = query.inputs.length
      ? `{ ${query.inputs.map((parameter) =>
          `${safeProperty(parameter.id)}${parameter.required ? "" : "?"}: ${typescriptType(parameter.type, parameter.elementType)}`
        ).join("; ")} }`
      : "Record<string, never>";
    const value = query.outputs.length === 1
      ? typescriptType(query.outputs[0]!.type, query.outputs[0]!.elementType)
      : `{ ${query.outputs.map((parameter) =>
          `${safeProperty(parameter.id)}: ${typescriptType(parameter.type, parameter.elementType)}`
        ).join("; ")} }`;
    const output = query.returnsResult
      ? `{ type: "ok"; value: ${value} } | { type: "err"; error: { name: string; value?: unknown } }`
      : value;
    return `  readonly ${safeProperty(query.apiName)}: (input: ${input}) => Promise<${output}>;`;
  });
  return [
    ...symbols,
    "export declare const Objects: unknown;",
    "export declare const Queries: {",
    ...queries,
    "};",
    ""
  ].join("\n");
}

function generatedFiles(
  imports: CodeBuildOntologyImports,
  queryImports: CodeBuildQueryImports | undefined,
  exposeImports: boolean
): CodeBuildOntologyImportResult {
  const content = generatedOntologyApi(imports, queryImports);
  const declaration = generatedOntologyApiDeclaration(imports, queryImports);
  return {
    ...(exposeImports ? { imports } : {}),
    diagnostics: [],
    files: [
      {
        path: "node_modules/@foundry/ontology-api/index.js",
        language: "javascript",
        content,
        sourceSha256: createHash("sha256").update(content).digest("hex")
      },
      {
        path: "node_modules/@foundry/ontology-api/index.d.ts",
        language: "typescript",
        content: declaration,
        sourceSha256: createHash("sha256").update(declaration).digest("hex")
      }
    ]
  };
}

function safeProperty(value: string): string {
  return JAVASCRIPT_IDENTIFIER.test(value) ? value : JSON.stringify(value);
}

function typescriptType(type: string, elementType?: string): string {
  if (["number", "double", "float", "integer", "long", "short"].includes(type)) return "number";
  if (type === "boolean") return "boolean";
  if (["string", "date", "timestamp"].includes(type)) return "string";
  if (["array", "list", "set"].includes(type)) return `Array<${typescriptType(elementType ?? "object")}>`;
  if (type === "void") return "void";
  return "unknown";
}

function requiredApiName(
  value: string | undefined,
  kind: string,
  id: string,
  diagnostics: CodeDiagnostic[]
): string | undefined {
  if (!value || !JAVASCRIPT_IDENTIFIER.test(value)) {
    diagnostics.push(error(`Imported ${kind} ${id} must have a valid API name before code bindings can be generated.`));
    return undefined;
  }
  return value;
}

function requiredRid(
  value: string | undefined,
  kind: string,
  id: string,
  diagnostics: CodeDiagnostic[]
): string | undefined {
  if (!value) {
    diagnostics.push(error(`Imported ${kind} ${id} must have a RID before code bindings can be generated.`));
    return undefined;
  }
  return value;
}

function missingRequests(
  kind: string,
  requested: Set<string>,
  resolved: string[],
  diagnostics: CodeDiagnostic[]
): void {
  const found = new Set(resolved);
  for (const identity of requested) {
    if (!found.has(identity)) diagnostics.push(error(`Imported ${kind} ${identity} was not found in the tenant-scoped Ontology registry.`));
  }
}

function byApiName<T extends { apiName: string }>(left: T, right: T): number {
  return left.apiName.localeCompare(right.apiName);
}

function error(message: string): CodeDiagnostic {
  return { severity: "error", path: "resources.json", message };
}
