import "../../../styles/vendor/blueprint-deferred-forms.scss";
import {Button,FormGroup,HTMLSelect,InputGroup} from '@blueprintjs/core';

import {addWallOpeningDraft,duplicateWallOpeningField,validWallOpeningHandle,type WallOpeningDraft,type WallOpeningItem} from './cadWallOpeningDraft';

export function CadWallOpeningDeductions({id,draft,disabled,onChange,onLocate}:{
  id:string; draft:WallOpeningDraft; disabled:boolean; onChange:(draft:WallOpeningDraft)=>void; onLocate?:(handle:string)=>void;
}){
  function updateItem(itemId:number,patch:Partial<WallOpeningItem>){
    onChange({...draft,items:draft.items.map(item=>item.id===itemId?{...item,...patch}:item)});
  }
  return <>
    <FormGroup label="单面洞口扣减" labelFor={id}>
      <HTMLSelect id={id} disabled={disabled} value={draft.mode}
        options={[{value:'',label:'请选择扣减方式'},{value:'none',label:'确认无扣减'},{value:'items',label:'逐项填写洞口'}]}
        onChange={event=>onChange({...draft,mode:event.currentTarget.value as WallOpeningDraft['mode']})}/>
    </FormGroup>
    {draft.mode==='none'?<FormGroup label="无扣减依据" labelFor={`${id}-none`}>
      <InputGroup id={`${id}-none`} value={draft.noneReason} maxLength={2000} disabled={disabled}
        onChange={event=>onChange({...draft,noneReason:event.currentTarget.value})}/>
    </FormGroup>:null}
    {draft.mode==='items'?<>
      <p>只填写已确认归属这面墙的洞口。每项使用不同的原图句柄、门窗编号或详图位置。</p>
      {duplicateWallOpeningField(draft.items)?<p role="alert">洞口来源依据有重复，请核对后再计算。</p>:null}
      {draft.items.map((item,index)=><div key={item.id} role="group" aria-label={`洞口 ${index+1}`}>
        <FormGroup label={`洞口 ${index+1} 的来源依据`} labelFor={`${id}-ref-${item.id}`}>
          <InputGroup id={`${id}-ref-${item.id}`} value={item.reference} maxLength={2000} disabled={disabled}
            onChange={event=>updateItem(item.id,{reference:event.currentTarget.value})}/>
        </FormGroup>
        <FormGroup label="扣减依据" labelFor={`${id}-method-${item.id}`}>
          <HTMLSelect id={`${id}-method-${item.id}`} disabled={disabled} value={item.method??'area'}
            options={[{value:'area',label:'填入已复核面积'},{value:'rectangle',label:'按矩形洞口宽 × 高'},
              {value:'source_opening_area',label:'按原图句柄读取洞口面积'}]}
            onChange={event=>updateItem(item.id,{method:event.currentTarget.value as WallOpeningItem['method']})}/>
        </FormGroup>
        {item.method==='rectangle'?<>
          <FormGroup label="洞口宽（mm）" labelFor={`${id}-width-${item.id}`}>
            <InputGroup id={`${id}-width-${item.id}`} value={item.widthMm??''} inputMode="decimal" maxLength={13} disabled={disabled}
              onChange={event=>updateItem(item.id,{widthMm:event.currentTarget.value})}/>
          </FormGroup>
          <FormGroup label="洞口高（mm）" labelFor={`${id}-height-${item.id}`}>
            <InputGroup id={`${id}-height-${item.id}`} value={item.heightMm??''} inputMode="decimal" maxLength={13} disabled={disabled}
              onChange={event=>updateItem(item.id,{heightMm:event.currentTarget.value})}/>
          </FormGroup>
          <FormGroup label="洞口高度依据" labelFor={`${id}-height-evidence-${item.id}`}>
            <InputGroup id={`${id}-height-evidence-${item.id}`} value={item.heightEvidence??''} maxLength={2000} disabled={disabled}
              onChange={event=>updateItem(item.id,{heightEvidence:event.currentTarget.value})}/>
          </FormGroup>
        </>:item.method==='source_opening_area'?null:(
        <FormGroup label={`洞口 ${index+1} 的扣减面积（m²）`} labelFor={`${id}-area-${item.id}`}>
          <InputGroup id={`${id}-area-${item.id}`} value={item.area} inputMode="decimal" maxLength={66} disabled={disabled}
            onChange={event=>updateItem(item.id,{area:event.currentTarget.value})}/>
        </FormGroup>
        )}
        <FormGroup label={`洞口 ${index+1} 的原图图元句柄${item.method==='source_opening_area'?'（必填）':'（可选）'}`} labelFor={`${id}-handle-${item.id}`}
          helperText={item.sourceHandle?.trim()&&!validWallOpeningHandle.test(item.sourceHandle.trim())?'填写 1–16 位十六进制图元句柄。':undefined}>
          <InputGroup id={`${id}-handle-${item.id}`} value={item.sourceHandle??''} maxLength={16} disabled={disabled}
            required={item.method==='source_opening_area'}
            onChange={event=>updateItem(item.id,{sourceHandle:event.currentTarget.value})}
            rightElement={onLocate?<Button small minimal icon="locate" text="定位" aria-label={`定位洞口 ${index+1}`}
              disabled={disabled||!validWallOpeningHandle.test(item.sourceHandle?.trim()??'')}
              onClick={()=>onLocate(item.sourceHandle!.trim().toUpperCase())}/>:undefined}/>
        </FormGroup>
        <Button small minimal disabled={disabled} text={`移除洞口 ${index+1}`}
          onClick={()=>onChange({...draft,items:draft.items.filter(entry=>entry.id!==item.id)})}/>
      </div>)}
      <Button id={`${id}-add`} small disabled={disabled||draft.items.length>=100} text="添加洞口" onClick={()=>onChange(addWallOpeningDraft(draft))}/>
    </>:null}
  </>;
}
