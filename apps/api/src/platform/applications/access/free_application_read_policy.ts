import {z} from "zod";
import type {PlatformFreeApplicationBridgePolicy,PlatformFreeApplicationReadSelection,PlatformFreeApplicationReadBinding} from "#shared/applications";
import {HttpRouteError} from "../../../http/route_helpers.js";
import {requestStrictObject} from "../../../http/request_schema.js";
import {canonicalApplicationJson} from "../runtime/free_application_json.js";

const id=z.string().min(1).max(256).refine(value=>value===value.trim()&&!/[\u0000-\u001f\u007f]/u.test(value));
const sha=z.string().regex(/^[a-f0-9]{64}$/u);
const selectionShape={
  kind:z.literal("sql_read"),alias:z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/u),
  operation:requestStrictObject({operationId:id,apiName:z.enum(["platform.sql.table.inspect.v1","platform.sql.table.preview.v1","platform.sql.query.v1"]),version:id,
    owner:requestStrictObject({kind:z.literal("platform"),id,version:id}),contractDigest:sha}),
  target:requestStrictObject({kind:z.literal("project_resource"),resourceId:id,resourceType:z.literal("dataset")}),
  tableId:id.optional(),rowLimit:z.number().int().min(1).max(1000).optional(),timeoutMs:z.number().int().min(100).max(30000).optional()
};
function actionFields(value:PlatformFreeApplicationReadSelection,ctx:z.RefinementCtx){
  const query=value.operation.apiName==="platform.sql.query.v1",preview=value.operation.apiName==="platform.sql.table.preview.v1";
  if(query&&value.tableId!==undefined||!query&&value.tableId===undefined)ctx.addIssue({code:"custom",path:["tableId"],message:query?"query has no tableId input":"a native tableId is required"});
  if(!query&&value.timeoutMs!==undefined)ctx.addIssue({code:"custom",path:["timeoutMs"],message:"only query supports timeoutMs"});
  if(!query&&!preview&&value.rowLimit!==undefined||preview&&value.rowLimit!==undefined&&value.rowLimit>25)ctx.addIssue({code:"custom",path:["rowLimit"],message:"the row ceiling must match this native read action"});
}
export const freeApplicationReadSelectionSchema=requestStrictObject(selectionShape).superRefine(actionFields);
const primitive=z.union([z.string().max(2048),z.number(),z.boolean(),z.null()]);
const pins=z.record(z.string().min(1).max(128),primitive).refine(value=>Object.keys(value).length<=64&&!Object.keys(value).some(key=>["__proto__","prototype","constructor"].includes(key)));
const bindingSchema=requestStrictObject({...selectionShape,authoritySnapshot:requestStrictObject({provider:id,revision:sha,values:pins}),requestPins:pins,bindingSha256:sha,seal:sha}).superRefine(actionFields);

/** Syntax and namespace checks only. A binding still requires its owner's current HMAC/source authorization. */
export function readFreeApplicationReadSelections(bridge:Pick<PlatformFreeApplicationBridgePolicy,"readOperations"|"nativeOperations"|"nativeOperationBindings">):PlatformFreeApplicationReadSelection[]{
  if(bridge.readOperations===undefined)return [];
  const parsed=z.array(freeApplicationReadSelectionSchema).max(16).safeParse(bridge.readOperations);
  if(!parsed.success)throw new HttpRouteError("application read selections are invalid",422);
  const reserved=new Set<string>();
  for(const entries of [bridge.nativeOperations,bridge.nativeOperationBindings]){
    if(entries!==undefined&&(!Array.isArray(entries)||entries.length>16))throw new HttpRouteError("application alias namespace is invalid",422);
    for(const entry of entries??[]){if(!entry||typeof entry.alias!=="string")throw new HttpRouteError("application alias namespace is invalid",422);reserved.add(entry.alias);}
  }
  for(const entry of parsed.data){if(reserved.has(entry.alias))throw new HttpRouteError("application aliases must be unique across native and read operations",422);reserved.add(entry.alias);}
  return parsed.data;
}

export function readFreeApplicationReadPolicy(bridge:PlatformFreeApplicationBridgePolicy):{readOperations?:PlatformFreeApplicationReadSelection[];readOperationBindings?:PlatformFreeApplicationReadBinding[]}{
  const selections=readFreeApplicationReadSelections(bridge);
  if(bridge.readOperationBindings===undefined)return bridge.readOperations===undefined?{}:{readOperations:selections};
  const parsed=z.array(bindingSchema).max(16).safeParse(bridge.readOperationBindings);
  if(!parsed.success||bridge.readOperations===undefined||parsed.data.length!==selections.length)throw new HttpRouteError("application read publication bindings are invalid",422);
  const aliases=new Set<string>();
  for(const binding of parsed.data){
    const {authoritySnapshot,requestPins,bindingSha256,seal,...selection}=binding;
    const requested=selections.find(item=>item.alias===binding.alias);
    if(aliases.has(binding.alias)||!requested||canonicalApplicationJson(requested)!==canonicalApplicationJson(selection))throw new HttpRouteError("application read publication does not match its selections",422);
    aliases.add(binding.alias);
  }
  return {readOperations:selections,readOperationBindings:parsed.data};
}
