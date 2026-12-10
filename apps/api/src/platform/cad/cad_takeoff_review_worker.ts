import {bindPlatformModelAccessContext,readPlatformModelAccessContext} from "../model-resources/platform_model_access_context.js";
import {resolveCadJobAuthority,type CadJobAuthorityOptions} from "./cad_job_authority.js";
import {cadJobSummary,type CadJobCheckpoint} from "./cad_job_model.js";
import type {CadJobStore,CadJobView} from "./cad_job_store.js";
import {CadError,cadDenied} from "./cad_source.js";
import {CAD_TAKEOFF_REVIEW_POLL_MS,type CadTakeoffReviewDecision,type CadTakeoffReviewPort} from "./cad_takeoff_review_state.js";

type Options=CadJobAuthorityOptions&{takeoffReview?:CadTakeoffReviewPort;now():string};
const later=(at:string,ms:number)=>new Date(Date.parse(at)+ms).toISOString();

/** A short durable poll. The Agent scheduler owns all provider work and model budgets. */
export async function reconcileCadTakeoffReview(store:CadJobStore,options:Options,candidate:CadJobView){
  const review=candidate.job.takeoffReview,now=options.now();
  if(candidate.job.status!=="reviewing"||!review||review.nextCheckAt>now)return null;
  const save=async(job:CadJobCheckpoint,revision:number)=>{
    try{return await store.save(job,revision);}
    catch(error){if(error instanceof CadError&&error.code==="cad_job_changed")return null;throw error;}
  };
  const claimed=await save({...candidate.job,updatedAt:now,takeoffReview:{...review,nextCheckAt:later(now,30_000)}},candidate.revision);
  if(!claimed)return null;
  const {job}=claimed,port=options.takeoffReview,signal=AbortSignal.timeout(20_000);
  let result=await (async():Promise<CadTakeoffReviewDecision|"refused">=>{
    try{
      const {context}=await resolveCadJobAuthority(options,job,signal,true);
      if(!port||now>=review.deadline)return {state:"unavailable"};
      const modelAccess=readPlatformModelAccessContext(context.access);
      if(!modelAccess)return cadDenied("Original takeoff review credential is unavailable.");
      const objectAccess=bindPlatformModelAccessContext({...context.access},modelAccess,async()=>{
        const current=await options.credentialAuthority.resolve(job.admission,job.binding);
        return {reference:job.admission.credential,principal:current.principal,expiresAt:new Date(job.admission.expiresAt).toISOString()};
      });
      const decision=await port.advance(job,review,{principal:modelAccess.principal,modelPrincipal:modelAccess.principal,modelAccess,objectAccess});
      return decision;
    }catch(error){
      const status=(error as {status?:number})?.status??0;
      // If the source is no longer available, a stale staged report cannot be published.
      try{await resolveCadJobAuthority(options,job,AbortSignal.timeout(10_000),true);}
      catch{return now>=review.deadline||[400,401,403,404,409,410].includes(status)?"refused":{state:"pending"};}
      return {state:now>=review.deadline||[400,401,403,404,410,422].includes(status)?"unavailable":"pending"};
    }
  })();
  const timestamp=options.now();
  const next={...review,nextCheckAt:later(timestamp,CAD_TAKEOFF_REVIEW_POLL_MS),
    ...(result!=="refused"&&result.monitorId?{monitorId:result.monitorId}:{}),
    ...(result!=="refused"&&result.goalId?{goalId:result.goalId}:{})};
  if(result==="refused"||result.state!=="pending"){
    // Close this one-shot monitor before committing the terminal job. A crash after
    // stopping the monitor recovers the same completed Goal and workbook receipt.
    if(next.monitorId&&port)try{await port.stop(job,next);}catch{
      if(now<review.deadline&&result!=="refused")result={state:"pending"};
    }
    if(result!=="refused"&&result.state!=="pending")try{
      await resolveCadJobAuthority(options,job,AbortSignal.timeout(10_000),true);
    }catch{result="refused";}
  }
  const {takeoffDelivery,quantityLedgerInventory,...body}=job;
  const base={...body,updatedAt:timestamp,takeoffReview:next};
  const saved=await save(result==="refused"?{...base,status:"failed",phase:"terminal",finishedAt:timestamp,failure:{code:"cad_takeoff_source_changed"}}
    :result.state==="pending"?{...job,...base}
    :{...base,status:"completed",phase:"terminal",finishedAt:timestamp,quantityLedgerInventory,
      takeoffDelivery:{...takeoffDelivery!,summary:{...takeoffDelivery!.summary,situationReview:result.state}}},claimed.revision);
  // The exact CAD source gate also stops a canceled/revoked job from admitting new model work.
  if(!saved&&next.monitorId&&port){
    const current=await store.get(job,job.jobId);
    if(current?.job.status!=="reviewing")await port.stop(job,next).catch(()=>undefined);
  }
  return saved&&cadJobSummary(saved.job,saved.revision);
}
