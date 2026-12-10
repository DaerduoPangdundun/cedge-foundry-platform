import {createHash} from "node:crypto";
import type {OntologyObjectTypeDefinition, OntologyRegistryResponse} from "#shared/ontology";
import type {PlatformObjectRecord, PlatformObjectSetAccessRequest} from "#shared/objects";
import type {PlatformObjectService} from "../../core/runtime/platform_runtime_services.js";
import type {PlatformProjectAccessOptions, PlatformProjectService} from "../../platform/projects/platform_project_contract.js";
import {parseOntologyProjectDatasetDataSourceId} from "../registry/platform_ontology_dataset_sources.js";
import {materializeOntologyProjectDatasetObjects} from "../../platform/objects/sources/platform_project_dataset_objects.js";
import {securePlatformObjectRecords} from "../../platform/objects/access/platform_object_security.js";
import {ontologySourceDigest as hash, OntologySourceAuthorityError} from "./ontology_source_errors.js";
import {ontologyNativeObjectSourceProvider, withOntologyNativeObjectSourceLeases} from "./ontology_native_object_source_provider.js";

const fail = (message: string, status = 409): never => {throw new OntologySourceAuthorityError("object_source_unavailable", message, status);};
const sourceKey = (project: string, resource: string) => JSON.stringify([project, resource]);
/** Dataset-owned business projection. Links require their own consumed source closure; time series have no Dataset receipt port yet. */
export function ontologyNativeSourceRecordProjection(record:PlatformObjectRecord):PlatformObjectRecord {
  return structuredClone({objectTypeId:record.objectTypeId,objectId:record.objectId,properties:record.properties,
    ...(record.displayName!==undefined?{displayName:record.displayName}:{}),...(record.spatial?{spatial:record.spatial}:{}),...(record.source?{source:record.source}:{})});
}
export interface OntologyNativeSourceReceipt {
  kind:"ontology-native-dataset-source-v1";organizationId:string;spaceId:string;projectId:string;
  types:Array<{objectTypeId:string;contractSha256:string}>;
  sources:Array<{projectId:string;resourceId:string;resourceType:"dataset";resourceSha256:string;transactionId:string;
    files:Array<{fileId:string;fileName:string;sha256:string;sizeBytes:number}>}>;
  sourceSha256:string;producerViewSha256:string;
}
export async function authorizeOntologyObjectTypeSources(projects: PlatformProjectService, type: OntologyObjectTypeDefinition,
  access: PlatformObjectSetAccessRequest, projectAccess: PlatformProjectAccessOptions, objects?: PlatformObjectService): Promise<string | undefined> {
  const native = ontologyNativeObjectSourceProvider(objects, type);
  if (native) {
    const revision = await native.authorize(type, access);
    if (typeof revision !== "string" || !revision || revision.length > 4096) return fail("Native Object source authority revision is unavailable.", 503);
    return revision;
  }
  if (!type.dataSources.length) return fail("Object type has no supported source authority.", 422);
  if (!projects.getResource) return fail("Object source resource service is unavailable.", 503);
  for (const source of type.dataSources) {
    const binding = parseOntologyProjectDatasetDataSourceId(source);
    if (!binding) return fail("This Object provider requires its own typed source authorization adapter.", 422);
    if (binding.projectId !== access.projectId || access.resourceId && binding.resourceId !== access.resourceId)
      return fail("Object source is outside the authorized data scope.", 403);
    const resource = (await projects.getResource(binding.projectId, binding.resourceId, projectAccess)).resource;
    if (!resource || resource.projectId !== binding.projectId || resource.resourceId !== binding.resourceId || resource.status !== "active")
      return fail("Object source resource is unavailable.", 404);
  }
}

/** A bounded current-source lease around native reads. Uses the platform's existing Dataset materializer and policies. */
export async function withOntologyObjectSourceAuthority<T>(services: {objects: PlatformObjectService; projects: PlatformProjectService},
  input: {registry: OntologyRegistryResponse; types: readonly OntologyObjectTypeDefinition[]; access: PlatformObjectSetAccessRequest; projectAccess: PlatformProjectAccessOptions; captureReceipt?:boolean; onNativeRevision?(revision:string):void},
  read: (receipt?:Readonly<OntologyNativeSourceReceipt>,objects?:PlatformObjectService) => Promise<T>): Promise<T> {
  const {projects, objects} = services, {access, projectAccess} = input;
  const types = [...input.types], allowed = new Set<string>();
  const nativeTypes = types.filter(type => ontologyNativeObjectSourceProvider(objects, type));
  if (nativeTypes.length) {
    // Retained Dataset receipts have their own closed source contract. A native
    // provider lease must never masquerade as that receipt in App consumers.
    if (input.captureReceipt) return fail("Retained Object sources require a native provider-specific receipt contract.", 422);
    const datasetTypes = types.filter(type => !nativeTypes.includes(type));
    return withOntologyNativeObjectSourceLeases(objects, {registry: input.registry, types: nativeTypes, access,
      onRevision: input.onNativeRevision}, () => datasetTypes.length
        ? withOntologyObjectSourceAuthority(services, {...input, types: datasetTypes}, read)
        : read());
  }
  if(input.captureReceipt&&(!access.organizationId||!access.spaceId||!access.projectId||types.some(type=>type.security?.sourceEvidence)))
    return fail("Retained Object sources require a verified native Dataset receipt owner.",422);
  for (const type of types) {
    await authorizeOntologyObjectTypeSources(projects, type, access, projectAccess);
    for (const source of type.dataSources) {const binding = parseOntologyProjectDatasetDataSourceId(source)!; allowed.add(sourceKey(binding.projectId, binding.resourceId));}
  }
  const registry = {...input.registry, objectTypes: types, links: input.captureReceipt?[]:input.registry.links.filter(link => types.some(type => type.id === link.from) && types.some(type => type.id === link.to))};
  // Join-table sources are part of the relationship's provenance, not an extra caller grant.
  for (const link of registry.links) if (link.datasetJoin) {
    const binding = parseOntologyProjectDatasetDataSourceId(link.datasetJoin.dataSourceId);
    if (!binding || binding.projectId !== access.projectId) return fail("Relationship join source authority is unavailable.", 403);
    if (access.resourceId && binding.resourceId !== access.resourceId) return fail("Relationship join exceeds the selected data resource.", 403);
    allowed.add(sourceKey(binding.projectId, binding.resourceId));
  }
  if (allowed.size > 100) return fail("Object source proof exceeds its bounded resource budget.", 413);
  const checks = new Map<string, () => Promise<void>>(), manifests = new Map<string, {sha256: string; sizeBytes: number}>();
  const leaseSeals=new Map<string,string>();
  const pin=(key:string,value:string)=>{const prior=leaseSeals.get(key);if(prior!==undefined&&prior!==value)return fail("Object source changed between native lease reads.",409);leaseSeals.set(key,value);};
  const receiptSources=new Map<string,OntologyNativeSourceReceipt["sources"][number]>();
  const failures: unknown[] = []; let bytesRead = 0;
  const protect = async <V>(read: () => Promise<V>) => {try {return await read();} catch (error) {failures.push(error); throw error;}};
  const scoped = (project: string, resource: string) => {if (!allowed.has(sourceKey(project, resource))) fail("Object materialization requested an unbound source.", 403);};
  const readGeneratedEdges = projects.readGeneratedJoinEdgeSnapshot?.bind(projects);
  const leased: PlatformProjectService = {...projects,
    ...(readGeneratedEdges ? {
      readGeneratedJoinEdgeSnapshot: (project: string, resource: string, maximumRows: number) => protect(async () => {
        scoped(project, resource);
        const snapshot = await readGeneratedEdges(project, resource, maximumRows, projectAccess);
        const revision = hash(snapshot.head);
        checks.set(`generated-join:${sourceKey(project, resource)}`, async () => {
          const latest = await readGeneratedEdges(project, resource, maximumRows, projectAccess);
          if (hash(latest.head) !== revision) fail("Generated Join Table changed during the Object source read.");
        });
        return snapshot;
      })
    } : {}),
    getResource: async (project, resource) => protect(async () => {
      scoped(project, resource); if (!projects.getResource) return fail("Object source resource lookup is unavailable.", 503);
      const response = await projects.getResource(project, resource, projectAccess);
      if (!response.resource || response.resource.status !== "active") return fail("Object source is no longer active.", 404);
      const seal = hash(response.resource), key = `resource:${sourceKey(project, resource)}`;
      if(input.captureReceipt)pin(key,seal);
      if(input.captureReceipt){if(response.resource.resourceType!=="dataset")return fail("Retained Object source is not a native Dataset.",422);
        receiptSources.set(sourceKey(project,resource),{projectId:project,resourceId:resource,resourceType:"dataset",resourceSha256:seal,transactionId:"",files:[]});}
      checks.set(key, async () => {if (hash((await projects.getResource!(project, resource, projectAccess)).resource) !== seal) fail("Object source changed during the read.");});
      return response;
    }),
    listResourceFiles: async (project, resource, options = {}) => protect(async () => {
      scoped(project, resource);
      const query = {...options, ...projectAccess}, response = await projects.listResourceFiles(project, resource, query);
      const seal = (page: typeof response) => hash({items: page.items, nextCursor: page.page.nextCursor, head: page.kernel?.activeView?.transactionId});
      const before = seal(response), key = `manifest:${sourceKey(project, resource)}:${options.limit}:${options.cursor ?? ""}`;
      if(input.captureReceipt)pin(key,before);
      if(input.captureReceipt){const receipt=receiptSources.get(sourceKey(project,resource)),transaction=response.kernel?.activeView?.transactionId;
        if(!receipt||!transaction||receipt.transactionId&&receipt.transactionId!==transaction)return fail("Retained Object source requires one confirmed Dataset transaction.",409);
        receipt.transactionId=transaction;for(const file of response.items)receipt.files.push({fileId:file.fileId,fileName:file.fileName,sha256:file.sha256,sizeBytes:file.sizeBytes});}
      for (const file of response.items) {
        if (file.projectId !== project || file.resourceId !== resource) return fail("Object source manifest scope changed.", 403);
        manifests.set(JSON.stringify([project, resource, file.fileId]), {sha256: file.sha256, sizeBytes: file.sizeBytes});
      }
      if (manifests.size > 1000) return fail("Object source proof exceeds its bounded file budget.", 413);
      checks.set(key, async () => {if (seal(await projects.listResourceFiles(project, resource, query)) !== before) fail("Object source manifest changed during the read.");});
      return response;
    }),
    readResourceFile: async (project, resource, fileId) => protect(async () => {
      scoped(project, resource); const manifest = manifests.get(JSON.stringify([project, resource, fileId]));
      if (!manifest || manifest.sizeBytes > 32 * 1024 * 1024) return fail("Object source file is outside its sealed manifest or byte budget.", 413);
      const result = await projects.readResourceFile(project, resource, fileId, projectAccess);
      bytesRead += result.content.byteLength;
      if (bytesRead > 64 * 1024 * 1024 || result.file.projectId !== project || result.file.resourceId !== resource || result.file.fileId !== fileId
        || result.file.sha256 !== manifest.sha256 || result.content.byteLength !== manifest.sizeBytes
        || createHash("sha256").update(result.content).digest("hex") !== manifest.sha256) return fail("Object source bytes do not match their current manifest.");
      return result;
    })};
  const materialized = await materializeOntologyProjectDatasetObjects(registry, leased, access);
  if (failures.length) throw failures[0];
  const ordinary = types.filter(type => !type.security?.sourceEvidence), ordinaryIds = new Set(ordinary.map(type => type.id));
  const expected = securePlatformObjectRecords(materialized.filter(record => ordinaryIds.has(record.objectTypeId)), registry, access);
  const visibleLinks = new Set(registry.links.map(link => link.id));
  const signature = (record: PlatformObjectRecord) => input.captureReceipt?hash(ontologyNativeSourceRecordProjection(record)):hash({objectTypeId: record.objectTypeId, objectId: record.objectId, properties: record.properties,
    links: Object.fromEntries(Object.entries(record.links ?? {}).filter(([id]) => visibleLinks.has(id)))});
  const expectedById = new Map(expected.map(record => [JSON.stringify([record.objectTypeId, record.objectId]), signature(record)]));
  if (expectedById.size !== expected.length) return fail("Object source contains ambiguous duplicate identities.");
  const verifyIndex=async()=>{for (const type of ordinary) {
    let cursor: string | undefined; const seen = new Set<string>(); let count = 0;
    for (let page = 0; page < 100; page++) {
      const native = await objects.query({objectTypeId: type.id, projectId: access.projectId, resourceId: access.resourceId, resourceType: access.resourceType,
        scope: "project", limit: 1000, ...(cursor ? {cursor} : {})}, access, {maximumResponseRecords: 1000});
      for (const record of native.items) {
        if(input.captureReceipt&&record.timeSeries!==undefined)return fail("Native time-series output requires its own source receipt owner.",422);
        const key = JSON.stringify([record.objectTypeId, record.objectId]);
        if (record.objectTypeId !== type.id || seen.has(key) || expectedById.get(key) !== signature(record))
          return fail("Object Index differs from the current authorized source; refresh the index.", 503);
        seen.add(key); count++;
      }
      cursor = native.page.nextCursor ?? undefined;
      if (!cursor) break;
      if (page === 99) return fail("Object source verification exceeds its native page budget.", 413);
    }
    if (count !== expected.filter(record => record.objectTypeId === type.id).length) return fail("Object Index omits current authorized source records; refresh the index.", 503);
  }};
  await verifyIndex();
  let receipt:Readonly<OntologyNativeSourceReceipt>|undefined;
  if(input.captureReceipt){const identity={types:types.map(type=>({objectTypeId:type.id,contractSha256:hash(type)})).sort((a,b)=>a.objectTypeId.localeCompare(b.objectTypeId)),
    sources:[...receiptSources.values()].map(source=>({...source,files:source.files.sort((a,b)=>a.fileId.localeCompare(b.fileId))})).sort((a,b)=>sourceKey(a.projectId,a.resourceId).localeCompare(sourceKey(b.projectId,b.resourceId)))};
    if(identity.sources.length!==allowed.size||identity.sources.some(source=>!source.transactionId))return fail("Retained Object source receipt is incomplete.",409);
    receipt=Object.freeze({kind:"ontology-native-dataset-source-v1",organizationId:access.organizationId!,spaceId:access.spaceId!,projectId:access.projectId!,...identity,
      sourceSha256:hash(identity),producerViewSha256:hash([...expectedById.entries()].sort(([a],[b])=>a.localeCompare(b)))});}
  const projectRecord=(record:PlatformObjectRecord)=>{
    if(record.timeSeries!==undefined||expectedById.get(JSON.stringify([record.objectTypeId,record.objectId]))!==signature(record))
      return fail("Object read differs from its sealed native Dataset projection.",409);
    return ontologyNativeSourceRecordProjection(record);
  };
  const projected:PlatformObjectService=input.captureReceipt?{...objects,
    query:async(...args)=>{const result=await objects.query(...args);return {...result,items:result.items.map(projectRecord)};},
    get:async(...args)=>{const result=await objects.get(...args);return result?projectRecord(result):null;}}:objects;
  const result = await read(receipt,projected);
  if(input.captureReceipt)await verifyIndex();
  for (const check of checks.values()) await check();
  return result;
}

/** Strict server-owned source lease. Ordinary metadata/legacy reads keep their original contract. */
export function withOntologyNativeSourceReceipt<T>(services:Parameters<typeof withOntologyObjectSourceAuthority>[0],
  input:Omit<Parameters<typeof withOntologyObjectSourceAuthority>[1],"captureReceipt">,
  task:(receipt:Readonly<OntologyNativeSourceReceipt>,objects:PlatformObjectService)=>Promise<T>):Promise<T> {
  return withOntologyObjectSourceAuthority(services,{...input,captureReceipt:true},(receipt,objects)=>{
    if(!receipt||!objects)return fail("Native Object source receipt is unavailable.",503);return task(receipt,objects);
  });
}
