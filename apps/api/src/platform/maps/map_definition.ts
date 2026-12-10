import {createHash} from "node:crypto";
import {isPlatformObjectFilterExpression,type PlatformObjectFilterExpression} from "#shared/objects";
import type {PlatformProjectResourceRecord} from "../projects/platform_project_contract.js";
export const MAP_RESOURCE_TYPES=["runtime-map","runtime-map-layer","runtime-map-template"] as const;
export const mapDigest=(value:unknown):string=>{
 const canonical=(item:unknown):unknown=>Array.isArray(item)?item.map(canonical):item&&typeof item==="object"?Object.fromEntries(Object.entries(item).filter(([,value])=>value!==undefined).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([key,value])=>[key,canonical(value)])):item;
 return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
};
export class MapReadError extends Error {readonly publicMessage:string;constructor(readonly code:string,message:string,readonly status=403){super(message);this.publicMessage=message;}}
export function mapDenied(message="Map or its current source authority is unavailable.",status=403):never{throw new MapReadError("map_source_unavailable",message,status);}
export const mapRecord=(value:unknown):Record<string,unknown>|undefined=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:undefined;
export function mapId(value:unknown):string {if(typeof value!=="string"||!value.trim()||value.length>512||/[\u0000-\u001f\u007f]/u.test(value))return mapDenied("Invalid native Map identifier.",422);return value;}
export interface MapLayerPlan {id:string;name:string;kind:string;objectTypeId?:string;savedObjectSetId?:string;geometryBindingId?:string;longitudePropertyId?:string;latitudePropertyId?:string;filterExpression?:PlatformObjectFilterExpression;includedObjectIds?:string[];excludedObjectIds?:string[];overlayResourceId?:string;unsupported?:string}
export function mapLayerPlan(resource:PlatformProjectResourceRecord):MapLayerPlan[] {
 if(Buffer.byteLength(JSON.stringify(resource.metadata??{}))>2*1024*1024)return mapDenied("Map definition exceeds its 2 MiB parsing budget.",413);
 if(resource.resourceType==="runtime-map-layer")return [overlay(resource)];
 const metadata=resource.metadata??{},template=mapRecord(metadata.mapTemplate),state=mapRecord(resource.resourceType==="runtime-map-template"?template?.mapState:metadata.mapState);
 if(!state||![1,2,3].includes(Number(state.schemaVersion))||!Array.isArray(state.layers)||state.layers.length>100)return mapDenied("This Map needs a supported persisted native definition.",422);
 const layers:MapLayerPlan[]=state.layers.map((value):MapLayerPlan=>{const row=mapRecord(value);if(!row)return mapDenied("Invalid persisted Map layer.",422);
  const ids=(value:unknown)=>{if(value===undefined)return undefined;if(!Array.isArray(value)||value.length>10000)return mapDenied("Map identity selection exceeds its budget.",413);return [...new Set(value.map(mapId))];};
  return {id:mapId(row.id),name:typeof row.name==="string"?row.name.slice(0,512):"",kind:"object",objectTypeId:mapId(row.objectTypeId),
   ...(row.includedObjectIds!==undefined?{includedObjectIds:ids(row.includedObjectIds)}:{}),...(row.excludedObjectIds!==undefined?{excludedObjectIds:ids(row.excludedObjectIds)}:{})};});
 if(resource.resourceType==="runtime-map-template"){
  if(template?.schemaVersion!==1||!Array.isArray(template.layers)||!Array.isArray(template.parameters)||!Array.isArray(template.searchArounds))return mapDenied("Map template needs its native instantiation contract.",422);
  for(const plan of layers){const configuration=template.layers.map(mapRecord).find(row=>row?.layerId===plan.id);
   if(!configuration||configuration.objectTypeId!==plan.objectTypeId||configuration.mode!=="constant"||template.parameters.length||template.searchArounds.length)
    plan.unsupported="requires_template_instantiation_owner";
  }
 }
 if(state.overlays!==undefined){if(!Array.isArray(state.overlays)||state.overlays.length>100)return mapDenied("Map overlay budget exceeded.",413);
  for(const value of state.overlays){const row=mapRecord(value);if(!row||row.projectId!==resource.projectId)return mapDenied("Map overlays must belong to the current project.",403);
   const id=mapId(row.resourceId);layers.push({id:`overlay:${id}`,name:"",kind:"overlay",overlayResourceId:id});}}
 if(resource.resourceType==="runtime-map-template"&&template&&(Array.isArray(template.parameters)&&template.parameters.length||Array.isArray(template.searchArounds)&&template.searchArounds.length))
  for(const plan of layers)plan.unsupported="requires_template_instantiation_owner";
 if(new Set(layers.map(layer=>layer.id)).size!==layers.length)return mapDenied("Map layer identities are ambiguous.",409);
 return layers;
}
export function overlay(resource:PlatformProjectResourceRecord):MapLayerPlan {
 if(Buffer.byteLength(JSON.stringify(resource.metadata??{}))>2*1024*1024)return mapDenied("Map Layer definition exceeds its 2 MiB parsing budget.",413);
 const layer=mapRecord(resource.metadata?.mapLayer),source=mapRecord(layer?.source);
 if(layer?.schemaVersion!==1||!source)return mapDenied("Map Layer has no supported native definition.",422);
 if(typeof source.type!=="string"||!["geojson","vector","raster","object","object-properties","saved-object-set","project-file","mapbox"].includes(source.type))return mapDenied("Map Layer source kind is not a recognized native contract.",422);
 const base={id:resource.resourceId,name:resource.name,kind:source.type};
 if(["object","object-properties","saved-object-set"].includes(String(source.type))){
  if(source.filterExpression!==undefined&&!isPlatformObjectFilterExpression(source.filterExpression))return mapDenied("Map Layer has an invalid fixed source filter.",422);
  return {...base,objectTypeId:mapId(source.objectTypeId),...(source.type==="object-properties"?{longitudePropertyId:mapId(source.longitudePropertyId),latitudePropertyId:mapId(source.latitudePropertyId)}:{}),...(source.type==="saved-object-set"?{savedObjectSetId:mapId(source.objectSetId)}:{}),
   ...(typeof source.geometryBindingId==="string"?{geometryBindingId:mapId(source.geometryBindingId)}:{}),...(source.filterExpression?{filterExpression:source.filterExpression as PlatformObjectFilterExpression}:{})};
 }
 return {...base,unsupported:"requires_typed_source_owner"};
}
