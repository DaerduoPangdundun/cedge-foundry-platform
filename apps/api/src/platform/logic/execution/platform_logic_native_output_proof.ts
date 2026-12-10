import type {LogicFunctionDefinition,LogicFunctionRunRecord,LogicFunctionRunRequest} from "#shared/logic";
import type {NativePureCodeExecutionProof} from "../../../code/build/code_build_capabilities.js";
import {platformOperationAuthorityDigest as hash} from "../../operations/platform_operation_project_authority.js";
import type {OntologyNativeSourceReceipt} from "../../../ontology/sources/ontology_object_source_authority.js";
export interface LogicNativeOutputAuthority {kind:"logic-native-pure-v1"|"logic-native-graph-v1";runId:string;actor:string;organizationId:string;spaceId:string;projectId:string;resourceId:string;
  functionId:string;functionVersion:string;definitionSha256:string;inputsSha256:string;outputsSha256:string;execution?:NativePureCodeExecutionProof;sourceReceipt?:Readonly<OntologyNativeSourceReceipt>}
export interface InternalLogicFunctionRunRecord extends LogicFunctionRunRecord {nativeOutputAuthority?:LogicNativeOutputAuthority|import("../access/platform_logic_native_pure_authority.js").NativeLogicClosedOutputProof}
export function publicNativeLogicRun(run:LogicFunctionRunRecord):LogicFunctionRunRecord {
  const {nativeOutputAuthority:_private,...visible}=run as InternalLogicFunctionRunRecord;
  return visible;
}
export function withLogicNativeGraphOutput(run:LogicFunctionRunRecord,request:LogicFunctionRunRequest,definition:LogicFunctionDefinition,sourceReceipt?:Readonly<OntologyNativeSourceReceipt>):InternalLogicFunctionRunRecord {
  if(!request.organizationId||!request.spaceId||!run.actor||!definition.projectBinding?.projectId||!definition.projectBinding.resourceId) return run;
  return {...run,nativeOutputAuthority:{kind:"logic-native-graph-v1",runId:run.runId,actor:run.actor,organizationId:request.organizationId,spaceId:request.spaceId,
    projectId:definition.projectBinding.projectId,resourceId:definition.projectBinding.resourceId,functionId:definition.id,functionVersion:definition.version,definitionSha256:hash(definition),inputsSha256:hash(run.input),outputsSha256:hash(run.outputs),...(sourceReceipt?{sourceReceipt:structuredClone(sourceReceipt)}:{})}};
}
export function withLogicNativePureOutput(run:LogicFunctionRunRecord,request:LogicFunctionRunRequest,definition:LogicFunctionDefinition,execution:Readonly<NativePureCodeExecutionProof>):InternalLogicFunctionRunRecord {
  if(!request.organizationId||!request.spaceId||!run.actor||!definition.projectBinding?.projectId||!definition.projectBinding.resourceId)throw new Error("Pure Function native identity is incomplete");
  return {...run,nativeOutputAuthority:{kind:"logic-native-pure-v1",runId:run.runId,actor:run.actor,organizationId:request.organizationId,spaceId:request.spaceId,
    projectId:definition.projectBinding.projectId,resourceId:definition.projectBinding.resourceId,functionId:definition.id,functionVersion:definition.version,definitionSha256:hash(definition),inputsSha256:hash(run.input),outputsSha256:hash(run.outputs),execution:{...execution}}};
}
export function logicNativePureOutputMatches(run:LogicFunctionRunRecord,definition:LogicFunctionDefinition,scope:{actor:string;organizationId:string;spaceId:string;projectId:string;resourceId:string}) {
  const proof=(run as InternalLogicFunctionRunRecord).nativeOutputAuthority,artifact=definition.source?.artifact;
  const identity=Boolean(proof&&proof.runId===run.runId&&proof.actor===scope.actor&&proof.organizationId===scope.organizationId&&proof.spaceId===scope.spaceId
    &&proof.projectId===scope.projectId&&proof.resourceId===scope.resourceId&&proof.functionId===definition.id&&proof.functionVersion===definition.version&&proof.definitionSha256===hash(definition)
    &&proof.inputsSha256===hash(run.input)&&proof.outputsSha256===hash(run.outputs));
  if(!identity||!proof)return false;
  if(!artifact)return proof.kind==="logic-native-graph-v1"&&!proof.execution;
  return proof.kind==="logic-native-pure-v1"&&proof.execution?.kind==="code-native-pure-v1"&&proof.execution.status==="succeeded"
    &&proof.execution.buildId===artifact.buildId&&proof.execution.artifactSha256===artifact.artifactSha256&&proof.execution.entrypoint===artifact.entrypoint&&proof.execution.functionName===artifact.functionName;
}
