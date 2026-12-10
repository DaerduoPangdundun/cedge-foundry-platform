import type {PlatformOperationIdentity} from "../../platform_operations.js";

/** Author selection, retaining the existing foreground calculation API. */
export interface PlatformFreeApplicationLogicSelection {key:string;functionId:string;resourceId:string;version:string}
/** Minted only after the server resolves an immutable Function and App build. */
export interface PlatformFreeApplicationLogicBinding extends PlatformFreeApplicationLogicSelection {
 resourceType:"runtime-logic"|"code-repository";
 definitionSha256:string;
 operation:Omit<PlatformOperationIdentity,"generation">;
 bindingSha256:string;
 seal:string;
 /** Closed immutable dependency pins, minted in a new v2 App publication.
  * These are not a credential or a caller-supplied execution capability. */
 nativePlan?:PlatformFreeApplicationLogicNativePlan;
}
export interface PlatformFreeApplicationLogicNativePlan {
 kind:"logic-native-plan-v2";rootFunctionId:string;rootVersion:string;
 nodes:Array<{functionId:string;version:string;definitionSha256:string;projectId:string;resourceId:string;resourceType:string;executionScope:"user_scoped"|"project_scoped"}>;
 edges:Array<{parentFunctionId:string;parentVersion:string;blockId:string;childFunctionId:string;childVersion:string}>;
}
