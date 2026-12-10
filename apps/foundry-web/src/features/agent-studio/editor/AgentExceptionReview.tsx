import {Button,Callout,FormGroup,Tag,TextArea} from "@blueprintjs/core";
import {useEffect,useState} from "react";
import type {PlatformAgentJobRecord} from "#shared/agents";
import {apiGet,apiPost} from "../../../shared/api";
import {useI18n} from "../../../i18n/context";

type Review={revision:number;status:"claimed"|"resolved";ownerUserId:string;note:string;reviewedBy:string;reviewedAt:string;sourceUpdatedAt:string};
export function AgentExceptionReview({job}:{job:PlatformAgentJobRecord}) {
  const {t,dateTime}=useI18n();
  const [review,setReview]=useState<Review|null>(null),[note,setNote]=useState(""),[error,setError]=useState("");
  const [busy,setBusy]=useState(true),[revision,setRevision]=useState(0);
  const scope=new URLSearchParams({projectId:job.projectId??"",resourceId:job.resourceId??"",resourceType:"runtime-agent"});
  const path=`/api/agents/${encodeURIComponent(job.agentId)}/jobs/${encodeURIComponent(job.jobId)}/attention-review?${scope}`;
  useEffect(()=>{const controller=new AbortController();setBusy(true);setError("");
    void apiGet<{review:Review|null}>(path,{signal:controller.signal}).then(result=>{if(!controller.signal.aborted)setReview(result.review);})
      .catch(error=>{if(!controller.signal.aborted)setError(String(error));}).finally(()=>{if(!controller.signal.aborted)setBusy(false);});
    return()=>controller.abort();
  },[path,revision]);
  async function update(status:Review["status"]) {
    if(busy||!note.trim())return;
    setBusy(true);setError("");
    try {const result=await apiPost<{review:Review}>(path,{status,note:note.trim(),expectedRevision:review?.revision??0,expectedJobUpdatedAt:job.updatedAt});
      setReview(result.review);setNote("");
    }catch(error){setError(String(error));}finally{setBusy(false);}
  }
  return <section aria-busy={busy}>
    <p>{t("agentReview.description")}</p>
    {error?<Callout intent="danger">{error}</Callout>:null}
    {review?<Callout intent={review.status==="resolved"?"success":"primary"}>
      <Tag minimal>{t(`agentReview.${review.status}`)}</Tag><p>{t("agentReview.owner")}: {review.ownerUserId}</p>
      <p>{review.note}</p><p>{review.reviewedBy} · {dateTime(review.reviewedAt)}</p>
    </Callout>:null}
    <FormGroup label={t("agentReview.note")}><TextArea fill disabled={busy} maxLength={4000} value={note} onChange={event=>setNote(event.currentTarget.value)}/></FormGroup>
    <Button disabled={busy||!note.trim()} onClick={()=>void update("claimed")}>{t("agentReview.claim")}</Button>{" "}
    <Button disabled={busy||!note.trim()||!review||review.status==="resolved"} onClick={()=>void update("resolved")}>{t("agentReview.resolve")}</Button>{" "}
    <Button minimal disabled={busy} icon="refresh" onClick={()=>setRevision(v=>v+1)}/>
  </section>;
}
