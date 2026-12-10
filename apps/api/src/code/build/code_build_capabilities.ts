import {createHash} from "node:crypto";
import type {CodeBuildArtifact,CodeBuildExecutionResponse} from "#shared/code";
import {FoundryCodeError} from "../core/foundry_code_model.js";

/** A pure invocation has neither declared import authority nor implicit runtime brokers. */
export function assertPureCodeBuildArtifact(artifact: CodeBuildArtifact, entrypoint?: string): void {
  const containsValues = (item: unknown): boolean => Array.isArray(item) ? item.length > 0 : item && typeof item === "object" ? Object.values(item).some(containsValues) : false;
  if (entrypoint && !artifact.entrypoints.includes(entrypoint) || artifact.stagedWrites?.length || artifact.functions?.some(fn => fn.kind === "ontology_edit")
    || (artifact.npmDependencies?.packageCount ?? 0) > 0 || [artifact.resourceImports, artifact.ontologyImports, artifact.queryImports, artifact.sourceImports].some(containsValues)) {
    throw new FoundryCodeError("Pure artifact execution cannot use external imports, dependency authority or write capabilities.", 403);
  }
}

export interface NativePureCodeExecutionProof {kind:"code-native-pure-v1";buildId:string;artifactSha256:string;entrypoint:string;functionName?:string;outputSha256:string;status:"succeeded"|"failed";completedAt:string}
const pureExecutions=new WeakMap<CodeBuildExecutionResponse,Readonly<NativePureCodeExecutionProof>>();
const outputHash=(output:unknown)=>createHash("sha256").update(JSON.stringify({output})).digest("hex");
/** Internal native runtime handoff. A serialized response or a caller's JSON cannot mint this capability. */
export function markNativePureCodeExecution(response:CodeBuildExecutionResponse):void {
  if(response.stagedEdits?.length||response.binaryUploads?.length)throw new FoundryCodeError("Pure native execution returned write capabilities",403);
  pureExecutions.set(response,Object.freeze({kind:"code-native-pure-v1",buildId:response.buildId,artifactSha256:response.artifactSha256,entrypoint:response.entrypoint,
    ...(response.functionName?{functionName:response.functionName}:{}),outputSha256:outputHash(response.output),status:response.status,completedAt:response.completedAt}));
}
export function readNativePureCodeExecution(response:CodeBuildExecutionResponse):Readonly<NativePureCodeExecutionProof>|undefined {
  const proof=pureExecutions.get(response);
  return proof&&proof.buildId===response.buildId&&proof.artifactSha256===response.artifactSha256&&proof.entrypoint===response.entrypoint&&proof.functionName===response.functionName
    &&proof.outputSha256===outputHash(response.output)&&proof.status===response.status&&proof.completedAt===response.completedAt&&!response.stagedEdits?.length&&!response.binaryUploads?.length?proof:undefined;
}
