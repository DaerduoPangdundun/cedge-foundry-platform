export type WallOpeningItem = {
  id:number; reference:string; area:string; sourceHandle?:string; method?:'area'|'rectangle'|'source_opening_area';
  widthMm?:string; heightMm?:string; heightEvidence?:string;
};
export type WallOpeningDraft = {mode:''|'none'|'items'; noneReason:string; items:WallOpeningItem[]};
export const emptyWallOpeningDraft:WallOpeningDraft={mode:'',noneReason:'',items:[]};
export const validWallOpeningHandle=/^[A-F0-9]{1,16}$/iu;
const normalizeOpeningHandle=(value?:string)=>value?.trim().toUpperCase().replace(/^0+(?=[0-9A-F])/u,'');
const positiveMm=(value:string)=>/^\d{1,9}(?:\.\d{1,3})?$/u.test(value)&&Number(value)>0;

export function addWallOpeningDraft(draft:WallOpeningDraft,reference='',sourceHandle?:string):WallOpeningDraft{
  if(draft.items.length>=100||sourceHandle&&draft.items.some(item=>normalizeOpeningHandle(item.sourceHandle)===normalizeOpeningHandle(sourceHandle)))return draft;
  return {...draft,mode:'items',items:[...draft.items,{id:(draft.items.at(-1)?.id??0)+1,reference,area:'',sourceHandle}]};
}

export function duplicateWallOpeningField(items:WallOpeningItem[]){
  const references=new Set<string>(),handles=new Set<string>();
  for(const item of items){
    const reference=item.reference.trim().toLowerCase(),handle=normalizeOpeningHandle(item.sourceHandle);
    if(reference&&references.has(reference))return `openings-ref-${item.id}`;
    if(handle&&handles.has(handle))return `openings-handle-${item.id}`;
    if(reference)references.add(reference);
    if(handle)handles.add(handle);
  }
}

function inspectItem(item:WallOpeningItem){
  const {id}=item,reference=item.reference.trim(),rawHandle=item.sourceHandle?.trim(),handle=normalizeOpeningHandle(rawHandle);
  if(!reference)return {field:`openings-ref-${id}`} as const;
  if(rawHandle&&!validWallOpeningHandle.test(rawHandle))return {field:`openings-handle-${id}`} as const;
  const reason=handle?`归属依据经申报，原图图元句柄 ${handle}`:'洞口归属及尺寸由复核人申报';
  const base={id:`opening-${id}`,reference,reason,...(handle?{sourceHandle:handle}:{})};
  if(item.method==='source_opening_area'){
    if(!handle||handle==='0')return {field:`openings-handle-${id}`} as const;
    return {value:{...base,kind:'source_opening_area' as const,sourceHandle:handle}};
  }
  if(item.method==='rectangle'){
    const widthMm=item.widthMm?.trim()??'',heightMm=item.heightMm?.trim()??'',heightEvidence=item.heightEvidence?.trim()??'';
    if(!positiveMm(widthMm))return {field:`openings-width-${id}`} as const;
    if(!positiveMm(heightMm))return {field:`openings-height-${id}`} as const;
    if(!heightEvidence)return {field:`openings-height-evidence-${id}`} as const;
    return {value:{...base,kind:'rectangle' as const,widthMm,heightMm,heightEvidence}};
  }
  const area=item.area.trim().replace(/^\./u,'0.').replace(/\.$/u,'');
  if(!/^\d{1,33}(?:\.\d{1,32})?$/u.test(area)||Number(area)<=0)return {field:`openings-area-${id}`} as const;
  return {value:{...base,unit:'m2',value:area}};
}

export function assessWallOpenings(draft:WallOpeningDraft){
  if(draft.mode==='none'){
    const reason=draft.noneReason.trim();
    return reason?{deductions:{kind:'none' as const,reason}}:{field:'openings-none'};
  }
  if(draft.mode!=='items')return {field:'openings'};
  if(!draft.items.length)return {field:'openings-add'};
  const duplicate=duplicateWallOpeningField(draft.items);
  if(duplicate)return {field:duplicate};
  const items=[];
  for(const item of draft.items){
    const inspected=inspectItem(item);
    if(!inspected.value)return {field:inspected.field};
    items.push(inspected.value);
  }
  return {deductions:{kind:'explicit_opening_areas' as const,items}};
}
