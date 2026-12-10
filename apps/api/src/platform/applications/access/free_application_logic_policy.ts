import {z} from "zod";
import type {PlatformFreeApplicationBridgePolicy,PlatformFreeApplicationLogicSelection} from "#shared/applications";
import {HttpRouteError} from "../../../http/route_helpers.js";
import {requestStrictObject} from "../../../http/request_schema.js";
import {isNativeLogicPurePlan} from "../../logic/access/platform_logic_native_pure_authority.js";

const id=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,239}$/u),sha=z.string().regex(/^[a-f0-9]{64}$/u);
export const freeApplicationLogicSelectionSchema=requestStrictObject({key:id,functionId:id,resourceId:id,version:z.string().min(1).max(120)});
export const freeApplicationLogicBindingSchema=freeApplicationLogicSelectionSchema.extend({resourceType:z.enum(["runtime-logic","code-repository"]),definitionSha256:sha,operation:requestStrictObject({operationId:id,apiName:z.enum(["platform.logic.function.application.compute.v1","platform.logic.function.application.compute.v2"]),version:id,owner:requestStrictObject({kind:z.literal("platform"),id,version:id}),contractDigest:sha}),nativePlan:z.custom<import("../../logic/access/platform_logic_native_pure_authority.js").NativeLogicPurePlan>(isNativeLogicPurePlan).optional(),bindingSha256:sha,seal:sha}).superRefine((value,context)=>{if((value.operation.apiName.endsWith(".v2"))!==Boolean(value.nativePlan))context.addIssue({code:"custom",message:"Native Function plan must match its operation version"});});
export function freeApplicationLogicSelections(bridge:Pick<PlatformFreeApplicationBridgePolicy,"resourceIds"|"publicConfiguration">):PlatformFreeApplicationLogicSelection[]{
 const input=bridge.publicConfiguration?.readonlyFunctions;if(input===undefined)return[];
 const result=z.array(freeApplicationLogicSelectionSchema).max(8).safeParse(input);
 if(!result.success||new Set(result.data.map(item=>item.key)).size!==result.data.length||result.data.some(item=>!bridge.resourceIds.includes(item.resourceId)))throw new HttpRouteError("Application calculation selections are invalid",422);
 return result.data;
}
export function readFreeApplicationLogicPolicy(bridge:PlatformFreeApplicationBridgePolicy){
 if(bridge.logicOperationBindings===undefined)return{};
 const selections=freeApplicationLogicSelections(bridge);
 const parsed=z.array(freeApplicationLogicBindingSchema).max(8).safeParse(bridge.logicOperationBindings);
 if(!parsed.success||parsed.data.length!==selections.length||parsed.data.some(binding=>!selections.some(item=>item.key===binding.key&&item.functionId===binding.functionId&&item.resourceId===binding.resourceId&&item.version===binding.version)))throw new HttpRouteError("Application calculation publication bindings are invalid",422);
 return{logicOperationBindings:parsed.data};
}
