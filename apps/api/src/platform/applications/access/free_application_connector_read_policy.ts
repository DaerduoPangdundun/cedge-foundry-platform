import {z} from "zod";
import type {PlatformFreeApplicationBridgePolicy,PlatformFreeApplicationConnectorReadSelection,PlatformFreeApplicationConnectorReadBinding} from "#shared/applications";
import {HttpRouteError} from "../../../http/route_helpers.js";
import {requestStrictObject} from "../../../http/request_schema.js";
import {canonicalApplicationJson} from "../runtime/free_application_json.js";

const clean=(max:number)=>z.string().min(1).max(max).refine(value=>value===value.trim()&&!/[\u0000-\u001f\u007f]/u.test(value));
const id=clean(200),identity=clean(256),sha=z.string().regex(/^[a-f0-9]{64}$/u);
const selectionShape={
 kind:z.literal("connector_read"),alias:z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,63}$/u),
 operation:requestStrictObject({operationId:identity,apiName:z.enum(["platform.data-connection.source.object.schema.v1","platform.data-connection.source.object.preview.v1"]),version:identity,contractDigest:sha,owner:requestStrictObject({kind:z.literal("platform"),id:z.literal("data-connection"),version:identity})}),
 target:requestStrictObject({kind:z.literal("data_connection_source"),resourceId:id,resourceType:z.literal("data-connection-source"),sourceId:id}),
 objectRef:clean(1024),rowLimit:z.number().int().min(1).max(25).optional()
};
function actionFields(selection:PlatformFreeApplicationConnectorReadSelection,context:z.RefinementCtx){
 if(selection.operation.apiName!=="platform.data-connection.source.object.preview.v1"&&selection.rowLimit!==undefined)context.addIssue({code:"custom",path:["rowLimit"],message:"only an object preview has a row ceiling"});
}
export const freeApplicationConnectorReadSelectionSchema=requestStrictObject(selectionShape).superRefine(actionFields);
const primitive=z.union([z.string().max(4096),z.number(),z.boolean(),z.null()]);
const pins=z.record(z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,127}$/u),primitive).refine(value=>Object.keys(value).length<=64&&!Object.keys(value).some(key=>["__proto__","prototype","constructor"].includes(key)));
const bindingSchema=requestStrictObject({...selectionShape,authoritySnapshot:requestStrictObject({provider:id,revision:sha,values:pins}),requestPins:pins,bindingSha256:sha,seal:sha}).superRefine(actionFields);

/** Syntax is not authorization: the native owner still verifies the actual
 * publication HMAC, original installation epoch, current source and credential. */
export function readFreeApplicationConnectorReadPolicy(bridge:PlatformFreeApplicationBridgePolicy):{
 connectorReadOperations?:PlatformFreeApplicationConnectorReadSelection[];
 connectorReadOperationBindings?:PlatformFreeApplicationConnectorReadBinding[];
}{
 const input=bridge.connectorReadOperations;
 if(input===undefined&&bridge.connectorReadOperationBindings===undefined)return {};
 const selections=z.array(freeApplicationConnectorReadSelectionSchema).max(16).safeParse(input);
 if(!selections.success)throw new HttpRouteError("application connector read selections are invalid",422);
 const aliases=new Set<string>();
 for(const entries of [bridge.nativeOperations,bridge.nativeOperationBindings,bridge.readOperations,bridge.readOperationBindings]){
  if(entries!==undefined&&(!Array.isArray(entries)||entries.length>16))throw new HttpRouteError("application alias namespace is invalid",422);
  for(const entry of entries??[]){if(!entry||typeof entry.alias!=="string")throw new HttpRouteError("application alias namespace is invalid",422);aliases.add(entry.alias);}
 }
 for(const entry of selections.data){if(aliases.has(entry.alias))throw new HttpRouteError("application aliases must be unique across native, SQL and connector operations",422);aliases.add(entry.alias);}
 if(bridge.connectorReadOperationBindings===undefined)return {connectorReadOperations:selections.data};
 const bindings=z.array(bindingSchema).max(16).safeParse(bridge.connectorReadOperationBindings);
 if(!bindings.success||bindings.data.length!==selections.data.length)throw new HttpRouteError("application connector publication bindings are invalid",422);
 const boundAliases=new Set<string>();
 for(const binding of bindings.data){
  const {authoritySnapshot,requestPins,bindingSha256,seal,...selected}=binding;
  const requested=selections.data.find(entry=>entry.alias===binding.alias);
  if(boundAliases.has(binding.alias)||!requested||canonicalApplicationJson(requested)!==canonicalApplicationJson(selected))throw new HttpRouteError("application connector publication does not match its selections",422);
  boundAliases.add(binding.alias);
 }
 return {connectorReadOperations:selections.data,connectorReadOperationBindings:bindings.data};
}
