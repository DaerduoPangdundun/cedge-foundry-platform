import {useState} from 'react';
import {Button,Checkbox,HTMLSelect,InputGroup} from '@blueprintjs/core';
import "../../../styles/vendor/blueprint-deferred-forms.scss";
import type {CadSubtractiveCut} from './cadModelingContracts';

function matching(a:CadSubtractiveCut,b:CadSubtractiveCut){
  return a.depth===b.depth && (a.kind==='bore'&&b.kind==='bore'?a.axis===b.axis&&a.diameter===b.diameter:
    a.kind==='slot'&&b.kind==='slot'&&a.length===b.length&&a.width===b.width);
}
export function CadCutArray({cuts,zh,disabled,onChange}:{cuts:CadSubtractiveCut[];zh:boolean;disabled:boolean;onChange:(v:CadSubtractiveCut[])=>void}){
  const [selected,setSeed]=useState(0),[axis,setAxis]=useState(0),[count,setCount]=useState('3'),[step,setStep]=useState('20');
  const [mode,setMode]=useState('new'),[center,setCenter]=useState(false);
  const seed=Math.min(selected,cuts.length-1),origin=cuts[seed];if(!origin)return null;
  const members=mode==='new'?[origin]:cuts.filter(c=>matching(c,origin)&&c.origin.every((v,i)=>i===axis||Math.abs(v-origin.origin[i]!)<1e-9)).sort((a,b)=>a.origin[axis]!-b.origin[axis]!);
  const n=Number(count),delta=Number(step)/1000;
  const valid=Number.isInteger(n)&&n>=1&&n+cuts.length-members.length<=16&&Number.isFinite(delta)&&delta!==0;
  function apply(){
    if(!valid)return;
    const first=members[0]!.origin[axis]!,last=members[members.length-1]!.origin[axis]!;
    const offset=center?(first+last)/2-delta*(n-1)/2:first;
    const instances=Array.from({length:n},(_,i)=>{const p:[number,number,number]=[...origin.origin];p[axis]=offset+i*delta;return {...origin,origin:p};});
    const at=cuts.findIndex(c=>members.includes(c));
    onChange(cuts.flatMap(c=>c===cuts[at]?instances:members.includes(c)?[]:[c]));setSeed(at);
  }
  return <details><summary>{zh?'孔槽线性阵列':'Linear cut array'}</summary>
    <label>{zh?'源特征':'Source cut'} <HTMLSelect disabled={disabled} value={seed} onChange={e=>setSeed(Number(e.target.value))} options={cuts.map((c,i)=>({value:i,label:(c.kind==='bore'?(zh?'孔':'Bore'):(zh?'槽':'Slot'))+' '+(i+1)}))}/></label>
    <HTMLSelect disabled={disabled} aria-label="Array mode" value={mode} onChange={e=>setMode(e.target.value)} options={[{value:'new',label:zh?'从源特征创建':'Create from source'},{value:'row',label:zh?'编辑同规格共线组':'Edit matching collinear cuts'}]}/>
    <HTMLSelect disabled={disabled} aria-label="Array axis" value={axis} onChange={e=>setAxis(Number(e.target.value))} options={['X','Y','Z'].map((label,value)=>({value,label}))}/>
    <label>{zh?'数量':'Count'}<InputGroup aria-label="Array count" disabled={disabled} type="number" value={count} onChange={e=>setCount(e.target.value)}/></label>
    <label>{zh?'间距':'Pitch'} (mm)<InputGroup aria-label="Array pitch (mm)" disabled={disabled} type="number" value={step} onChange={e=>setStep(e.target.value)}/></label>
    <Checkbox disabled={disabled} checked={center} onChange={e=>setCenter(e.currentTarget.checked)} label={zh?'固定阵列中心':'Keep array centre'}/>
    <Button small disabled={disabled||!valid} onClick={apply} text={(zh?'应用阵列':'Apply array')+' ('+members.length+' → '+count+')'}/>
  </details>;
}
