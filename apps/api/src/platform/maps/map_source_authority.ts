import {isPlatformObjectFilterExpression} from "#shared/objects";
import type {PlatformAuthService} from "../identity/platform_auth.js";
import type {PlatformObjectService,PlatformOntologyService} from "../../core/runtime/platform_runtime_services.js";
import type {PlatformProjectService,PlatformProjectResourceRecord} from "../projects/platform_project_contract.js";
import type {MapReadScope} from "./map_read_contract.js";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import {readPlatformModelAccessContext,copyPlatformModelAccessContext} from "../model-resources/platform_model_access_context.js";
import {intersectPlatformPrincipal} from "../identity/access/platform_principal_authority.js";
import {resolvePlatformOperationProjectAuthority} from "../operations/platform_operation_project_authority.js";
import {resolveOntologyReadMetadata,requireOntologyType,ontologyPublicType} from "../../ontology/sources/ontology_read_metadata.js";
import {parseOntologyProjectDatasetDataSourceId} from "../../ontology/registry/platform_ontology_dataset_sources.js";
import {resolveProjectFileSnapshot} from "../projects/files/platform_file_snapshot.js";
import {mapDenied,mapDigest,mapLayerPlan,overlay,MAP_RESOURCE_TYPES,type MapLayerPlan} from "./map_definition.js";
export interface MapServiceDependencies {projects():PlatformProjectService|undefined;objects():PlatformObjectService|undefined;ontology():PlatformOntologyService|undefined;auth():PlatformAuthService|undefined}
export async function refreshMapScope(deps:MapServiceDependencies,scope:MapReadScope,requireResource=true){
 scope.signal?.throwIfAborted();const ceiling=scope.objectAccess,consumer=readPlatformModelAccessContext(ceiling);
 if(!consumer||consumer.actorId!==scope.actor||consumer.organizationId!==scope.organizationId||consumer.spaceId!==scope.spaceId||ceiling.projectId!==scope.projectId||ceiling.principal?.id!==scope.actor
  ||requireResource&&(ceiling.resourceId!==scope.resourceId||ceiling.resourceType!==scope.resourceType))return mapDenied("Map reads require their original verified project credential.");
 const fresh=await consumer.resolvePrincipal(scope.actor,{organizationId:scope.organizationId,spaceId:scope.spaceId});if(!fresh||fresh.id!==scope.actor)return mapDenied();
 const access={...ceiling,principal:intersectPlatformPrincipal(fresh,ceiling.principal)};copyPlatformModelAccessContext(ceiling,access);
 const authority=await resolvePlatformOperationProjectAuthority(deps,{actor:scope.actor,organizationId:scope.organizationId,spaceId:scope.spaceId,access,signal:scope.signal},
  {requireResource,requireActiveResource:true,...(requireResource?{resourceTypes:MAP_RESOURCE_TYPES}:{})});
 copyPlatformModelAccessContext(access,authority.access);
 const dataAccess:PlatformObjectSetAccessRequest={...authority.access,resourceId:undefined,resourceType:undefined,mode:"read",scope:"project"};copyPlatformModelAccessContext(authority.access,dataAccess);
 const {source:_source,...visibility}=authority.principal;
 return {authority,access:authority.access,dataAccess,authoritySha256:mapDigest(authority.principal),visibilitySha256:mapDigest(visibility)};
}
export async function mapSourceAuthority(deps:MapServiceDependencies,scope:MapReadScope){
 const current=await refreshMapScope(deps,scope),projects=deps.projects(),objects=deps.objects(),ontology=deps.ontology();
 if(!projects?.getResource||!objects||!ontology)return mapDenied("Native Map source services are unavailable.",503);
 const resource=structuredClone(current.authority.resource!);const plans=mapLayerPlan(resource),resources:PlatformProjectResourceRecord[]=[resource];
 for(let i=0;i<plans.length;i++)if(plans[i].overlayResourceId&&!plans[i].unsupported){
  const reference=plans[i],other=structuredClone((await projects.getResource(scope.projectId,reference.overlayResourceId!,current.authority.projectAccess)).resource);
  if(other.projectId!==scope.projectId||other.resourceType!=="runtime-map-layer"||other.status!=="active")return mapDenied("Map references an unavailable native overlay.");
  const resolved=overlay(other);plans[i]={...resolved,id:reference.id,overlayResourceId:reference.overlayResourceId};resources.push(other);
 }
 if(resources.reduce((total,item)=>total+Buffer.byteLength(JSON.stringify(item.metadata??{})),0)>8*1024*1024)return mapDenied("Map dependency definitions exceed their 8 MiB total budget.",413);
 const metadata=structuredClone(await resolveOntologyReadMetadata(objects,ontology,current.dataAccess,{projects,projectAccess:current.authority.projectAccess,objectTypeIds:[...new Set(plans.filter(plan=>!plan.unsupported&&plan.objectTypeId).map(plan=>plan.objectTypeId!))],includeLinks:false}));
 const sources:ResolvedMapLayer[]=[],checks:Array<()=>Promise<void>>=[],physicalProofs=new Map<string,string>();let fileProofCount=0;
 for(const plan of plans){
  if(plan.unsupported){sources.push({plan,available:false,reason:plan.unsupported});continue;}
  const type=metadata.types.get(plan.objectTypeId!);if(!type){sources.push({plan,available:false,reason:"source_unavailable"});continue;}
  const physical:string[]=[];
  if(type.dataSources.length>100)return mapDenied("Map source count exceeds its supported budget.",413);
  for(const id of type.dataSources){const cached=physicalProofs.get(id);if(cached){physical.push(cached);continue;}
   if(physicalProofs.size>=100)return mapDenied("Map exceeds its 100 physical source proof budget.",413);const binding=parseOntologyProjectDatasetDataSourceId(id);
   if(!binding||binding.projectId!==scope.projectId)return mapDenied("Map provider requires its own typed source owner.",422);
   const snapshot=await resolveProjectFileSnapshot(projects,binding.projectId,binding.resourceId,current.authority.projectAccess,{},async resource=>{
    if(!["upload-files","dataset"].includes(resource.resourceType))return mapDenied("Map Dataset content requires its typed owner.",422);
   });fileProofCount+=snapshot.catalog.length;if(fileProofCount>5000)return mapDenied("Map source manifests exceed their 5,000-file total proof budget.",413);
   physicalProofs.set(id,snapshot.catalogSha256);physical.push(snapshot.catalogSha256);
   checks.push(async()=>{const fresh=await refreshMapScope(deps,scope);const after=await resolveProjectFileSnapshot(projects,binding.projectId,binding.resourceId,fresh.authority.projectAccess,{},async resource=>{
    if(!["upload-files","dataset"].includes(resource.resourceType))return mapDenied("Map Dataset owner changed.",422);
   });if(after.catalogSha256!==snapshot.catalogSha256)return mapDenied("Map physical source changed during authority resolution.",409);});
  }
  const fields=new Set(ontologyPublicType(type,current.dataAccess).properties.map(property=>property.propertyId));
  const points=(type.spatial?.pointBindings??[]).filter(binding=>fields.has(binding.longitudePropertyId)&&fields.has(binding.latitudePropertyId)
   &&(!plan.longitudePropertyId||binding.longitudePropertyId===plan.longitudePropertyId&&binding.latitudePropertyId===plan.latitudePropertyId));
  const shapes=(type.spatial?.shapeBindings??[]).filter(binding=>fields.has(binding.propertyId));
  validateMapSourceFilter(plan.filterExpression,fields);
  // Provider bindings are derived from actual published Ontology, never from client coordinates or a configuration label.
  let membership:MapSavedMembership|undefined;
  if(plan.savedObjectSetId){
   if(!objects.getSavedObjectSet||!objects.queryBySavedObjectSetMembership)return mapDenied("Native saved membership reads are unavailable.",503);
   const saved=await objects.getSavedObjectSet(plan.savedObjectSetId,current.dataAccess),set=saved?.objectSet?structuredClone(saved.objectSet):undefined;
   if(!saved||!set||saved.access?.ok===false||set.projectId!==scope.projectId||(set.objectTypeId??set.query.objectTypeId)!==type.id)return mapDenied("Map saved ObjectSet is unavailable.");
   const boundResources=new Set(type.dataSources.map(id=>parseOntologyProjectDatasetDataSourceId(id)?.resourceId));
   if(set.query.scope==="all"||set.query.projectId&&set.query.projectId!==scope.projectId||set.query.resourceId&&!boundResources.has(set.query.resourceId)
    ||set.resourceId&&!boundResources.has(set.resourceId))return mapDenied("Map saved membership exceeds its exact project source binding.",403);
   if(set.query.query?.trim())return mapDenied("Map SQL membership requires its typed native query owner.",422);
   if(Object.keys(set.query.filters??{}).some(id=>!fields.has(id)))return mapDenied("Map membership filter references a hidden native property.",403);
   if(set.query.filterExpression!==undefined&&!isPlatformObjectFilterExpression(set.query.filterExpression))return mapDenied("Map saved source contains an invalid filter contract.",422);
   validateMapSourceFilter(set.query.filterExpression,fields);
   const ids:string[]=[];let cursor:string|undefined;const cursors=new Set<string>();
   for(let page=0;page<101;page++){
    const result=await objects.queryBySavedObjectSetMembership({membership:{kind:"scope",scope:{sourceObjectSetId:set.objectSetId,sourceObjectTypeId:type.id,traversal:[]}},targetIdentity:{kind:"object_id"},
     query:{objectTypeId:type.id,projectId:scope.projectId,scope:"project",limit:100,...(cursor?{cursor}:{})}},current.dataAccess,{maximumResponseRecords:100});
    if(result.items.some(item=>item.objectTypeId!==type.id))return mapDenied("Map membership changed its Object type.",409);
    ids.push(...result.items.map(item=>item.objectId));if(ids.length>10000)return mapDenied("Map saved membership exceeds its exact 10,000-object proof budget.",413);
    if(!result.page.nextCursor){cursor=undefined;break;}if(cursors.has(result.page.nextCursor))return mapDenied("Map membership cursor did not advance.",409);cursor=result.page.nextCursor;cursors.add(cursor);
   }
   if(cursor||new Set(ids).size!==ids.length)return mapDenied("Map membership is incomplete or ambiguous.",409);
   const stamp=(value:typeof set)=>mapDigest({query:value.query,lineageVersion:value.lineageVersion,updatedAt:value.updatedAt,membershipVersion:value.membershipVersion,objectIds:value.objectIds});
   checks.push(async()=>{const fresh=await refreshMapScope(deps,scope),after=await objects.getSavedObjectSet!(set.objectSetId,fresh.dataAccess);
    if(!after||after.access?.ok===false||stamp(after.objectSet)!==stamp(set))return mapDenied("Map saved membership changed while its source proof was built.",409);});
   membership={objectSetId:set.objectSetId,membershipVersion:set.membershipVersion,objectIds:ids.slice().sort(),revision:mapDigest({id:set.objectSetId,query:set.query,lineageVersion:set.lineageVersion,updatedAt:set.updatedAt,
     owner:set.owner,securityPolicyId:set.securityPolicyId,sourceObjectSetId:set.sourceObjectSetId,visibleObjectIds:ids.sort()}),total:ids.length};
  }
  sources.push({plan,type,points,shapes,membership,available:true,revision:mapDigest({type:{...type,security:type.security?{...type.security,evaluatedAt:undefined}:undefined},physical:physical.sort(),membership:membership?.revision})});
 }
 const mapSha256=mapDigest(resources.map(item=>({resourceId:item.resourceId,resourceType:item.resourceType,status:item.status,updatedAt:item.updatedAt,metadata:item.metadata}))),
  sourceSha256=mapDigest({mapSha256,visibility:current.visibilitySha256,layers:sources.map(item=>({id:item.plan.id,available:item.available,revision:item.revision,reason:item.reason}))});
 const final=await refreshMapScope(deps,scope);
 if(final.authoritySha256!==current.authoritySha256||mapDigest(final.authority.project)!==mapDigest(current.authority.project))return mapDenied("Map authority changed during source resolution.",409);
 for(const check of checks)await check();
 const delivered=await refreshMapScope(deps,scope);
 if(delivered.authoritySha256!==current.authoritySha256||mapDigest(delivered.authority.project)!==mapDigest(current.authority.project))return mapDenied("Map original credential changed before source proof delivery.",409);
 const deliverySha256=mapDigest({authority:current.authoritySha256,project:mapDigest(current.authority.project),mapSha256,sourceSha256,membership:sources.map(item=>item.membership?.membershipVersion)});
 return {current,resource,resources,sources,metadata,mapSha256,sourceSha256,deliverySha256,objects,projects};
}
export interface MapSavedMembership{objectSetId:string;membershipVersion:string;revision:string;total:number;/** Private current native membership; not a public selection hint. */objectIds:readonly string[]}
export interface ResolvedMapLayer{plan:MapLayerPlan;available:boolean;reason?:string;revision?:string;type?:ReturnType<typeof requireOntologyType>;
 points?:NonNullable<NonNullable<ReturnType<typeof requireOntologyType>["spatial"]>["pointBindings"]>;shapes?:NonNullable<NonNullable<ReturnType<typeof requireOntologyType>["spatial"]>["shapeBindings"]>;membership?:MapSavedMembership}

function validateMapSourceFilter(filter:import("#shared/objects").PlatformObjectFilterExpression|undefined,fields:Set<string>):void{
 if(!filter)return;
 if(filter.kind==="group"){for(const clause of filter.clauses)validateMapSourceFilter(clause,fields);return;}
 if(filter.kind==="not"){validateMapSourceFilter(filter.clause,fields);return;}
 if(["link","linked_property","linked_object"].includes(filter.kind))return mapDenied("Map linked-source filters require their typed relationship source owner.",422);
 const row=filter as unknown as Record<string,unknown>;
 for(const key of ["propertyId","longitudePropertyId","latitudePropertyId","latitudeTimeSeriesPropertyId","longitudeTimeSeriesPropertyId"])
  if(typeof row[key]==="string"&&!fields.has(row[key] as string))return mapDenied("Map source filter requires a property that is not currently visible.",403);
}
