import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import type {CadJobCheckpoint} from "./cad_job_model.js";
import type {ChatCompletionOptions,ChatCompletionResult,ChatMessage} from "#agent";
import {cadHatchReasonKey,cadHatchReviewCheckByReason as checkByReason} from "#shared/agents";

const TABLE = "quantity_coverage";
const RULE = "cad-source-hatch-boundary-review.v1";
export const CAD_HATCH_SITUATION_MAX_BYTES = 32 * 1024 * 1024;
const hash = (value:string|Uint8Array) => createHash("sha256").update(value).digest("hex");
const invalid = () => Error("Invalid CAD hatch situation evidence");
const isRecord = (value:unknown):value is Record<string,unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

type HatchReason=keyof typeof checkByReason;

function sampledReasons(value:unknown,failureCount:number) {
  const counts=new Map<HatchReason,number>();
  if(typeof value!=="string"||Buffer.byteLength(value)>32*1024)return [];
  let samples:unknown;
  try{samples=JSON.parse(value);}catch{return [];}
  if(!Array.isArray(samples)||samples.length>Math.min(16,failureCount))return [];
  for(const sample of samples){
    if(!isRecord(sample)||typeof sample.reason!=="string")return [];
    const reason=cadHatchReasonKey(sample.reason);
    counts.set(reason,(counts.get(reason)??0)+1);
  }
  return [...counts].sort(([a],[b])=>a.localeCompare(b)).map(([reason,count])=>({reason,count}));
}

/**
 * Prepare an observation from an authorized, completed table snapshot.
 * The caller owns the source lease and delivery fences. This function has no
 * persistence or model access and returns no source handles or coordinates.
 */
export function projectCadHatchSituation(
  job: Pick<CadJobCheckpoint,"organizationId"|"spaceId"|"projectId"|"resourceId"|"source"|"action"|"table"|"status"|"phase"|"result">,
  bytes: Uint8Array,
) {
  if (job.action !== "table_snapshot" || job.table !== TABLE || job.status !== "completed" ||
      job.phase !== "terminal" || job.result?.mediaType !== "application/json" ||
      bytes.byteLength > CAD_HATCH_SITUATION_MAX_BYTES || bytes.byteLength !== job.result.sizeBytes || hash(bytes) !== job.result.sha256 ||
      job.source.organizationId !== job.organizationId || job.source.spaceId !== job.spaceId ||
      job.source.projectId !== job.projectId || job.source.resourceId !== job.resourceId) throw invalid();

  const snapshot:unknown = JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
  if (!isRecord(snapshot) || snapshot.kind !== "cad_job_evidence" || snapshot.table !== TABLE ||
      !isDeepStrictEqual(snapshot.source, job.source) || snapshot.complete !== true ||
      snapshot.candidateOnly !== true || snapshot.quantityEligible !== false ||
      typeof snapshot.snapshotId !== "string" || !snapshot.snapshotId || snapshot.snapshotId.length > 512 ||
      !Array.isArray(snapshot.records) || snapshot.records.length !== 1) throw invalid();

  const row:unknown = snapshot.records[0];
  const drawingId = `cad-drawing:${job.source.sourceSha256.slice(0,32)}`;
  if (!isRecord(row) || row.drawingId !== drawingId || row.drawingSourceSha256 !== job.source.sourceSha256 ||
      row.sourceHatchFailureDiagnosticsScope !== "all_decoded_source_hatches" ||
      typeof row.sourceHatchFailureCount !== "string" ||
      !/^(0|[1-9][0-9]{0,14})$/u.test(row.sourceHatchFailureCount)) throw invalid();
  const failureCount = Number(row.sourceHatchFailureCount);

  const caseKey = hash(JSON.stringify([RULE,job.organizationId,job.spaceId,job.projectId,job.resourceId,job.source.fileId]));
  const evidenceDigest = hash(JSON.stringify([caseKey,job.source.sourceSha256,job.source.catalogSha256,
    job.source.unitPolicySha256,job.source.engine.provider,job.source.engine.revision,snapshot.snapshotId,failureCount]));
  return {
    kind: "cad-hatch-situation-observation.v1" as const,
    caseKey,
    evidenceDigest,
    table: TABLE,
    sourceSha256: job.source.sourceSha256,
    snapshotId: snapshot.snapshotId,
    status: failureCount ? "review_required" as const : "no_boundary_failures_observed" as const,
    failureCount,
    sampledReasons: sampledReasons(row.sourceHatchFailureSamplesJson,failureCount),
    quantityEligible: false as const,
  };
}

type Observation=ReturnType<typeof projectCadHatchSituation>;
type Completion=(messages:ChatMessage[],options:ChatCompletionOptions)=>Promise<ChatCompletionResult>;

export function cadHatchReviewChecks(observation:Observation) {
  const checks=observation.sampledReasons.map(({reason,count})=>({check:checkByReason[reason],sampledCount:count}));
  if(observation.failureCount>0&&!checks.length)checks.push({check:checkByReason.other,sampledCount:0});
  return checks;
}

/** An explicit advisory experiment using an already authorized, current CAD situation. */
export async function reviewCadHatchSituationExperiment(expectedEvidenceDigest:string,options:{
  readCurrent():Promise<Observation|undefined>;complete:Completion;signal?:AbortSignal;
}) {
  const read=async()=>{
    options.signal?.throwIfAborted();
    const current=await options.readCurrent();
    options.signal?.throwIfAborted();
    if(current?.evidenceDigest!==expectedEvidenceDigest)throw Error("CAD review evidence is unavailable or changed");
    return current;
  };
  const observation=structuredClone(await read());
  const reasons=observation.sampledReasons;
  const sampledFailures=reasons.reduce((total,item)=>total+item.count,0);
  const checks=cadHatchReviewChecks(observation).map(item=>item.check);
  const payload={failureCount:observation.failureCount,sampledFailures,reasons,checks};
  const evidence={sourceSha256:observation.sourceSha256,snapshotId:observation.snapshotId,
    evidenceDigest:expectedEvidenceDigest,quantityEligible:false as const,requiresHumanReview:observation.failureCount>0};
  if(checks.length<2)return {...evidence,status:"rule_only" as const,checks};

  // The provider receives counts and closed diagnostic codes. Its only output is an order for the existing checks.
  const messages:ChatMessage[]=[{role:"system",content:"Prioritize the listed manual CAD diagnostic checks. Use only the supplied parser evidence. The samples may omit failures. Return a JSON object with a checks array containing each allowed check exactly once, in your suggested order. Do not infer geometry or quantities."},
    {role:"user",content:JSON.stringify(payload)}];
  const timeout=AbortSignal.timeout(15_000);
  const signal=options.signal?AbortSignal.any([options.signal,timeout]):timeout;
  let reply:ChatCompletionResult|undefined;
  try{
    reply=await options.complete(messages,{signal,maxOutputTokens:200,toolChoice:"none",
      responseFormat:{type:"json_schema",json_schema:{name:"cad_hatch_review",strict:true,schema:{type:"object",additionalProperties:false,
        required:["checks"],properties:{checks:{type:"array",items:{type:"string",enum:checks}}}}}}});
    signal.throwIfAborted();
  }catch{reply=undefined;}
  if(!isDeepStrictEqual(await read(),observation))throw Error("CAD review evidence changed during model review");
  if(!reply)return {...evidence,status:"model_unavailable" as const,checks};
  try{
    if(reply.toolCalls.length||Buffer.byteLength(reply.content)>1024)throw Error("Invalid review response");
    const response=JSON.parse(reply.content);
    if(!isRecord(response)||Object.keys(response).length!==1||!Array.isArray(response.checks)||response.checks.length!==checks.length||
        new Set(response.checks).size!==checks.length||response.checks.some((value:unknown)=>!checks.some(check=>check===value)))
      throw Error("Invalid review response");
    return {...evidence,status:"model_ranked" as const,checks:response.checks as typeof checks};
  }catch{return {...evidence,status:"invalid_model_response" as const,checks};}
}
