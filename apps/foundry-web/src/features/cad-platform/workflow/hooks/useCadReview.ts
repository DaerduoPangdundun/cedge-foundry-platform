import {useCadNativeSdk} from "../../native/CadNativeProvider";
import { type AnalysisRun } from "../domain/workspace";
import {useEffect,useRef,useState} from 'react';
import { records } from "../domain/value";
import { reviewCandidates } from "../domain/candidates";

import {reviewMeasurementCsv} from '../domain/exports';
import {csvMessages} from '../i18n/formatters';
import {manualReviewStatusCopy} from '../i18n/workbench';
import type { useCadWorkspaceState } from './useCadWorkspaceState';
import type { useCadPricing } from './useCadPricing';

type Input = Pick<ReturnType<typeof useCadWorkspaceState>, "locale" | "workCopy" | "reviewRows" | "run" | "generation" | "setReviewRows" | "reviewEpochs" | "priceRestoreEpoch" | "setPrice" | "setPriceRestoring" | "runSourceSha" | "activeRun" | "setSelectedCandidateId"> & Pick<ReturnType<typeof useCadPricing>, "restorePriceFor">;
export type ManualReviewState={status:'unavailable'|'empty'|'deriving'|'ready'|'failed';taskId:string;inspectionResultId:string;sourceSha256:string;count:number};

export function useCadReview(input: Input) {
  const {deriveCadReviewMeasurements}=useCadNativeSdk();

  const { setReviewRows, reviewEpochs, priceRestoreEpoch, setPrice, setPriceRestoring, runSourceSha, activeRun, setSelectedCandidateId, restorePriceFor } = input;
  const [states,setStates]=useState<Record<string,ManualReviewState>>({}),lifetime=useRef(0);
  const derivedDocuments=useRef(new Map<string,AnalysisRun['reviewDrawing']>());
  const attemptedDocuments=useRef(new Map<string,AnalysisRun['reviewDrawing']>()),latest=useRef({input,states});latest.current={input,states};
  useEffect(()=>()=>{lifetime.current+=1;},[]);
  async function refreshReviewMeasurements(item:AnalysisRun){
    const generation=input.generation.current,mounted=lifetime.current,resultId=item.inspection.resultId,sha=runSourceSha(item);
    const valid=()=>lifetime.current===mounted&&input.generation.current===generation&&activeRun.current?.id===item.id
      &&activeRun.current.inspection.resultId===resultId&&runSourceSha(activeRun.current)===sha&&activeRun.current.reviewDrawing===item.reviewDrawing;
    const state=(status:ManualReviewState['status'],count=0)=>{if(valid())setStates(previous=>({...previous,[item.id]:{status,taskId:item.id,inspectionResultId:resultId,sourceSha256:sha,count}}));};
    if(!valid())return;
    const epoch=(reviewEpochs.current.get(item.id)??0)+1;reviewEpochs.current.set(item.id,epoch);derivedDocuments.current.delete(item.id);attemptedDocuments.current.set(item.id,item.reviewDrawing);
    if(!item.reviewDrawing){setReviewRows(previous=>({...previous,[item.id]:[]}));state('empty');return;}
    if(item.selectedCandidateId?.startsWith("review:")){++priceRestoreEpoch.current;setPrice(null);setPriceRestoring(false);}
    state('deriving');
    try{const rows=records(await deriveCadReviewMeasurements({document:item.reviewDrawing}));for(const row of rows)if(typeof row.sourceFingerprint==="string"){const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(row.sourceFingerprint));row.sourceFingerprint=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,"0")).join("");}
      if(!valid()||reviewEpochs.current.get(item.id)!==epoch)return;const candidates=reviewCandidates(rows,sha);derivedDocuments.current.set(item.id,item.reviewDrawing);setReviewRows(previous=>({...previous,[item.id]:candidates}));state(candidates.length?'ready':'empty',candidates.length);
      const selected=candidates.find(row=>row.id===item.selectedCandidateId);if(selected&&activeRun.current?.id===item.id){setSelectedCandidateId(selected.id);void restorePriceFor(item,selected);}
    }catch{if(valid()&&reviewEpochs.current.get(item.id)===epoch){setReviewRows(previous=>({...previous,[item.id]:[]}));setPrice(null);state('failed');}}
  }
  const selected=input.run,existing=selected?states[selected.id]:undefined,hasMarks=Array.isArray(selected?.reviewDrawing?.current&& (selected.reviewDrawing.current as {marks?:unknown[]}).marks)&&Boolean((selected!.reviewDrawing!.current as {marks:unknown[]}).marks.length);
  const binding:ManualReviewState={status:selected?'empty':'unavailable',taskId:selected?.id??'',inspectionResultId:selected?.inspection.resultId??'',sourceSha256:selected?runSourceSha(selected):'',count:0};
  const matching=!!selected&&existing?.sourceSha256===binding.sourceSha256&&existing.inspectionResultId===binding.inspectionResultId;
  const manualReviewState:ManualReviewState=!selected||!hasMarks?binding:derivedDocuments.current.get(selected.id)===selected.reviewDrawing&&matching?existing
    :{...binding,status:matching&&existing.status==='failed'&&attemptedDocuments.current.get(selected.id)===selected.reviewDrawing?'failed':'deriving'};
  function manualReviewExportSheets():Array<{name:string;csv:string}|{name:string;rows:string[][]}>{
    const live=latest.current,context=live.input,item=context.activeRun.current,document=item?.reviewDrawing;if(!item||!document)return[];
    const current=document.current as {marks?:unknown[]}|undefined;if(!Array.isArray(current?.marks)||!current.marks.length)return[];
    const status=live.states[item.id],rows=context.reviewRows[item.id]??[],sourceSha=context.runSourceSha(item);
    if(!status||!['ready','empty'].includes(status.status)||status.sourceSha256!==sourceSha||status.inspectionResultId!==item.inspection.resultId
      ||derivedDocuments.current.get(item.id)!==document||status.count!==rows.length)throw Error(manualReviewStatusCopy(context.locale).failed);
    const w=context.workCopy,serialized=JSON.stringify(document),parts:string[]=[];
    for(let offset=0;offset<serialized.length;){let end=Math.min(offset+30000,serialized.length);
      if(end<serialized.length&&serialized.charCodeAt(end-1)>=0xd800&&serialized.charCodeAt(end-1)<=0xdbff&&serialized.charCodeAt(end)>=0xdc00&&serialized.charCodeAt(end)<=0xdfff)--end;
      parts.push(serialized.slice(offset,end));offset=end;}
    return[{name:'Review',csv:reviewMeasurementCsv(rows,sourceSha,{basis:w.manualBasis,category:w.category,tags:w.tags,original:w.originalValue,reviewed:w.reviewValue},csvMessages(context.locale))},
      {name:'RawReview',rows:[['source_sha256','task_id','inspection_result_id','derivation_status','manual_marks','part_index','part_count','json_part'],
        ...parts.map((part,index)=>[sourceSha,item.id,item.inspection.resultId,status.status,String(current.marks!.length),String(index+1),String(parts.length),part])]}];
  }
  return { refreshReviewMeasurements,manualReviewState,manualReviewExportSheets };
}
