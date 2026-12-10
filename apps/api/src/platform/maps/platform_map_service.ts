import {geometryBinding,layerFilter} from "./map_layer_selection.js";
import {createMapTileService} from "./map_tile_service.js";
import type {PlatformMapService,MapReadRequest,MapReadScope,MapReadResponse} from "./map_read_contract.js";
import type {PlatformObjectQueryResponse} from "#shared/objects";
import {spatialGeometry} from "#shared/spatial";
import {ontologyPublicRecord,ontologyPublicType} from "../../ontology/sources/ontology_read_metadata.js";
import {withOntologyObjectSourceAuthority} from "../../ontology/sources/ontology_object_source_authority.js";
import {mapDenied,mapDigest,mapRecord,MAP_RESOURCE_TYPES} from "./map_definition.js";
import {mapSourceAuthority,refreshMapScope,type MapServiceDependencies,type ResolvedMapLayer} from "./map_source_authority.js";
export type {MapServiceDependencies} from "./map_source_authority.js";
export function createPlatformMapService(deps:MapServiceDependencies):PlatformMapService {
 return {...createMapTileService(deps),async read(request,scope){
  if(request.action==="catalog")return readCatalog(deps,request,scope);
  const source=await mapSourceAuthority(deps,scope);checkPins(request,source);
  let value:Record<string,unknown>;
  if(request.action==="inspect")value={resourceId:source.resource.resourceId,resourceType:source.resource.resourceType,name:source.resource.name,
   currentSnapshotOnly:true,publishedHistoryAvailable:false,layers:source.sources.map(publicLayer),capabilities:{features:source.sources.some(layer=>layer.available&&[...(layer.points??[]),...(layer.shapes??[])].some(binding=>binding.spatialReference?.srid===4326)),spatialAggregation:source.sources.some(layer=>layer.available&&[...(layer.points??[]),...(layer.shapes??[])].some(binding=>binding.searchable===true&&binding.spatialReference?.srid===4326)),tiles:"requires_existing_native_snapshot",functionExecution:false}};
  else if(request.action==="layers")value={layers:source.sources.map(publicLayer)};
  else {
   const layer=source.sources.find(layer=>layer.plan.id===request.layerId);
   if(!layer?.available||!layer.type)return mapDenied("The exact Map layer source is unavailable.",404);
   const geometry=geometryBinding(layer,request.geometryBindingId),filter=layerFilter(layer,geometry,request.bounds);
   const access=source.current.dataAccess,nativeScope={projectId:scope.projectId,scope:"project" as const};
   const execute=async():Promise<Record<string,unknown>>=>{
    const fresh=await refreshMapScope(deps,scope);if(fresh.authoritySha256!==source.current.authoritySha256)return mapDenied("Map credential permissions changed before dispatch.",409);
    if(request.action==="aggregate"){
     if(!request.bounds)return mapDenied("Spatial aggregation requires an explicit WGS84 bounding box.",400);
     const metric=request.metric,fields=new Set(ontologyPublicType(layer.type!,fresh.dataAccess).properties.map(property=>property.propertyId));
     if(!metric||!["count","sum","average","median","min","max","cardinality"].includes(metric.operation)||metric.operation!=="count"&&(!metric.propertyId||!fields.has(metric.propertyId)))return mapDenied("Map metric must select an authorized native Object property.",400);
     const aggregation={...nativeScope,objectTypeId:layer.type!.id,metric,filterExpression:filter,limit:100};
     const result=layer.membership?await (source.objects.aggregateBySavedObjectSetMembership??(()=>mapDenied("Native saved membership aggregation is unavailable.",503)))({
      membership:{kind:"scope",scope:{sourceObjectSetId:layer.membership.objectSetId,sourceObjectTypeId:layer.type!.id,traversal:[]}},targetIdentity:{kind:"object_id"},aggregation},fresh.dataAccess)
      :await (source.objects.aggregate??(()=>mapDenied("Native spatial aggregation is unavailable.",503)))(aggregation,fresh.dataAccess);
     if(result.objectTypeId!==layer.type!.id||mapDigest(result.metric)!==mapDigest(metric))return mapDenied("Map aggregation returned another execution selection.",502);
     return {layerId:layer.plan.id,geometryBindingId:geometry.bindingId,bounds:request.bounds,metric:result.metric,totalObjects:result.totalObjects,value:result.value,buckets:result.buckets};
    }
    const limit=request.limit??100;if(!Number.isSafeInteger(limit)||limit<1||limit>200)return mapDenied("Map features require a window of 1–200 records.",400);
    const query={...nativeScope,objectTypeId:layer.type!.id,filterExpression:filter,limit,...(request.cursor?{cursor:request.cursor}:{})};
    const result:PlatformObjectQueryResponse=layer.membership?await (source.objects.queryBySavedObjectSetMembership??(()=>mapDenied("Native membership feature query is unavailable.",503)))({
     membership:{kind:"scope",scope:{sourceObjectSetId:layer.membership.objectSetId,sourceObjectTypeId:layer.type!.id,traversal:[]}},targetIdentity:{kind:"object_id"},query},fresh.dataAccess,{maximumResponseRecords:200})
     :await source.objects.query(query,fresh.dataAccess,{maximumResponseRecords:200});
    if(result.items.length>limit||result.items.some(record=>record.objectTypeId!==layer.type!.id))return mapDenied("Map feature results exceeded their exact native layer.",502);
    const records=result.items.map(ontologyPublicRecord),features=records.flatMap(record=>{
     const shape="propertyId" in geometry?spatialGeometry(record.properties[geometry.propertyId]):point(record.properties[geometry.longitudePropertyId],record.properties[geometry.latitudePropertyId]);
     return shape?[{type:"Feature",id:record.objectId,geometry:shape,properties:record.properties}]:[];
    });
    return {layerId:layer.plan.id,geometryBindingId:geometry.bindingId,objectTypeId:layer.type!.id,data:{type:"FeatureCollection",features},
     selection:{limit,returnedRecords:records.length,returnedFeatures:features.length,missingGeometry:records.length-features.length,total:result.total,
      totalMode:result.totalMode??"exact",truncated:Boolean(result.page.nextCursor)||result.total>records.length,nextCursor:result.page.nextCursor??null}};
   };
   value=await withOntologyObjectSourceAuthority({objects:source.objects,projects:source.projects},{registry:source.metadata.registry,types:[layer.type],access,projectAccess:source.current.authority.projectAccess},execute);
  }
  const final=await mapSourceAuthority(deps,scope);
  if(final.deliverySha256!==source.deliverySha256)return mapDenied("Map sources, membership or original permissions changed during the read.",409);
  if(Buffer.byteLength(JSON.stringify(value))>2*1024*1024)return mapDenied("Map response exceeds its 2 MiB business evidence budget.",413);
  return {kind:"map_read",action:request.action,mapSha256:source.mapSha256,sourceSha256:source.sourceSha256,value};
 }};
}
function checkPins(request:MapReadRequest,source:{mapSha256:string;sourceSha256:string}){
 if(request.expectedMapSha256&&request.expectedMapSha256!==source.mapSha256||request.expectedSourceSha256&&request.expectedSourceSha256!==source.sourceSha256)return mapDenied("Map snapshot or source grant changed; select the current definition.",409);
}
export function publicLayer(layer:ResolvedMapLayer){
 return {layerId:layer.plan.id,name:layer.plan.name,sourceKind:layer.plan.kind,available:layer.available,
  ...(!layer.available?{reason:layer.reason}:{objectTypeId:layer.plan.objectTypeId,geometryBindings:[...(layer.points??[]),...(layer.shapes??[])].map(binding=>({bindingId:binding.bindingId,kind:"propertyId" in binding?"shape":"point",spatialReference:binding.spatialReference??null,searchable:binding.searchable===true})),
   ...(layer.membership?{savedObjectSetId:layer.membership.objectSetId,visibleMembership:layer.membership.total}:{}),sourceRevision:layer.revision})};
}
function point(longitude:unknown,latitude:unknown){
 if((typeof longitude!=="number"&&typeof longitude!=="string")||(typeof latitude!=="number"&&typeof latitude!=="string")||typeof longitude==="string"&&!longitude.trim()||typeof latitude==="string"&&!latitude.trim())return null;
 const x=Number(longitude),y=Number(latitude);return Number.isFinite(x)&&Number.isFinite(y)&&x>=-180&&x<=180&&y>=-90&&y<=90?{type:"Point" as const,coordinates:[x,y]}:null;
}
async function readCatalog(deps:MapServiceDependencies,request:Extract<MapReadRequest,{action:"catalog"}>,scope:MapReadScope):Promise<MapReadResponse>{
 const current=await refreshMapScope(deps,scope,false),projects=deps.projects();if(!projects)return mapDenied("Native Map project service is unavailable.",503);
 const limit=request.limit??100;if(!Number.isSafeInteger(limit)||limit<1||limit>100)return mapDenied("Map catalogue is limited to 100 entries.",400);
 const items=[];let cursor:string|undefined;const seen=new Set<string>();
 for(let page=0;page<100;page++){
  const result=await projects.listResources(scope.projectId,{...current.authority.projectAccess,limit:100,...(cursor?{cursor}:{})});
  items.push(...result.items.filter(item=>MAP_RESOURCE_TYPES.includes(item.resourceType as typeof MAP_RESOURCE_TYPES[number])&&item.status==="active").map(item=>({resourceId:item.resourceId,resourceType:item.resourceType,name:item.name,updatedAt:item.updatedAt})));
  if(items.length>1000)return mapDenied("Map catalogue exceeds its bounded snapshot budget.",413);
  if(!result.page.nextCursor){cursor=undefined;break;}if(seen.has(result.page.nextCursor))return mapDenied("Map catalogue pagination did not advance.",409);cursor=result.page.nextCursor;seen.add(cursor);
 }
 if(cursor)return mapDenied("Map catalogue exceeds its bounded resource scan.",413);
 if(new Set(items.map(item=>item.resourceId)).size!==items.length)return mapDenied("Map catalogue contains ambiguous duplicate resources.",409);
 const final=await refreshMapScope(deps,scope,false);if(final.authoritySha256!==current.authoritySha256||mapDigest(final.authority.project)!==mapDigest(current.authority.project))return mapDenied("Map credential or project policy changed during catalogue read.",409);
 for(const item of items){if(!projects.getResource)return mapDenied("Map resource verification is unavailable.",503);const after=(await projects.getResource(scope.projectId,item.resourceId,final.authority.projectAccess)).resource;
  if(after.projectId!==scope.projectId||after.resourceId!==item.resourceId||after.resourceType!==item.resourceType||after.name!==item.name||after.status!=="active"||after.updatedAt!==item.updatedAt)return mapDenied("Map catalogue changed during delivery.",409);
 }
 const mapSha256=mapDigest(items.sort((a,b)=>a.resourceId.localeCompare(b.resourceId))),sourceSha256=mapDigest({catalog:mapSha256,visibility:current.visibilitySha256});checkPins(request,{mapSha256,sourceSha256});
 return {kind:"map_read",action:request.action,mapSha256,sourceSha256,value:{resources:items.slice(0,limit),total:items.length,truncated:items.length>limit}};
}
