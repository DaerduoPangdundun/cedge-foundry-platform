import {useCallback,useRef,useState} from 'react';
import type {CadModelComponent} from '../modeling/cadModelingContracts';

export type CadDraftPropertyPreview={source:CadModelComponent;candidate:CadModelComponent;operation?:'wall-offset-copy'|'direction-align'|'measured-length'|'interior-angle'};
/** Preview is transient view state; it never enters parameters, history or exports. */
export function useCadDraftPropertyPreview(context:string,source:CadModelComponent|undefined,enabled:boolean){
 const key=JSON.stringify([context,source,enabled]);
 const live=useRef({key,generation:0});
 if(live.current.key!==key)live.current={key,generation:live.current.generation+1};
 const generation=live.current.generation;
 const snapshot=useRef({source,enabled});snapshot.current={source,enabled};
 const [state,setState]=useState<{generation:number;preview:CadDraftPropertyPreview}|null>(null);
 const publish=useCallback((candidate:CadModelComponent|undefined,operation?:CadDraftPropertyPreview['operation'])=>{
  if(live.current.generation!==generation)return;
  if(!candidate){setState(previous=>previous?.generation===generation&&previous.preview.operation===operation?null:previous);return;}
  const owner=snapshot.current.source;
  if(!snapshot.current.enabled||!owner||candidate.id!==owner.id||candidate.kind!==owner.kind)return;
  setState(previous=>previous?.generation===generation&&previous.preview.operation===operation&&JSON.stringify(previous.preview.candidate)===JSON.stringify(candidate)?previous:{generation,preview:{source:owner,candidate,...(operation?{operation}:{})}});
 },[generation]);
 return {preview:enabled&&state?.generation===generation?state.preview:undefined,publish};
}
