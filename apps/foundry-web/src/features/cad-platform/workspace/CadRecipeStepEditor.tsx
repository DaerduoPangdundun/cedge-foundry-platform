import {Button,Dialog,DialogBody,DialogFooter,HTMLSelect,InputGroup} from '@blueprintjs/core';
import {useMemo,useRef,useState} from 'react';

import {CadStepAssemblyView,type StepPart} from './CadStepAssemblyView';

import {CadDrawingTextDialog} from '../drawing/CadDrawingTextDialog';
import {apiFetch} from '../../../shared/api';
type PhaseText=Record<string,{text:string;height:number}>;
type Review={phaseText?:PhaseText|null;parts:StepPart[];model:string;fields:Record<string,number>;solids:number;axes?:number[];views:Record<string,number[][][]>;step?:string;parametersAvailable?:boolean;meshUnits?:'m'};
const titles:Record<string,string>={phasePitch:'相邻孔距',boreDiameter:'有效孔径',bodyWidth:'壳体宽度',bodyHeight:'壳体高度',bodyDepth:'壳体厚度',slotPitch:'安装槽中心距',insertPitch:'嵌件孔距',boreHeight:'孔轴高度'};
export function CadRecipeStepEditor({zh,projectId}:{zh:boolean;projectId?:string}){
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [review,setReview]=useState<Review>(),[draft,setDraft]=useState<Record<string,string>>({});
  const [view,setView]=useState('3d'),[download,setDownload]=useState(false);
  const [editing,setEditing]=useState<string>();
  const file=useRef<Blob|null>(null),picker=useRef<HTMLInputElement>(null);
  async function load(input:Blob,changes:Record<string,number>,labels?:PhaseText){
    setBusy(true);setError('');
    try{
      const loopback=['localhost','127.0.0.1','[::1]'].includes(location.hostname);
      const config=loopback?await fetch('/api/local-cad-step').catch(()=>undefined):undefined;
      const local=config?.headers.get('content-type')?.includes('application/json')&&(await config.json()).available===true;
      if(!local&&(Object.keys(changes).length||labels))throw Error(zh?'本地 STEP 工程库暂不可用':'The local STEP engineering library is unavailable');
      const res=local?await fetch('/api/local-cad-step',{method:'POST',headers:{'Content-Type':'application/step','X-Cedge-Dimensions':JSON.stringify(changes),...(labels?{'X-Cedge-Phase-Text':encodeURIComponent(JSON.stringify(labels))}:{})},body:input})
        :await apiFetch('/api/cad/modeling/step-preview?'+new URLSearchParams({projectId:projectId??''}),{method:'POST',headers:{'Content-Type':'application/step'},body:input});
      if(!res.headers.get('content-type')?.includes('application/json'))throw Error(zh?'当前服务未配置本地参数化 STEP 内核':'Local STEP engine is not configured');
      const data=await res.json();if(!res.ok)throw Error(data.message??data.error??'STEP import failed');
      if(data.parametersAvailable===false&&input instanceof File)data.model=input.name.replace(/\.st(?:e)?p$/iu,"");
      const rebuilt=typeof data.step==='string';file.current=rebuilt?new Blob([Uint8Array.from(atob(data.step),c=>c.charCodeAt(0))],{type:'application/step'}):input;
      delete data.step;setDownload(rebuilt);setReview(data);setDraft(Object.fromEntries(Object.entries(data.fields).map(([k,v])=>[k,String(v)])));
    }catch(e){setError(String(e));}finally{setBusy(false);}
  }
  const lines=review?.views[view]??[];const pts=lines.flat();let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  for(const [x,y] of pts){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,-y);bottom=Math.max(bottom,-y);}
  const changes=Object.fromEntries(Object.entries(draft).filter(([k,v])=>Number(v)!==review?.fields[k]).map(([k,v])=>[k,Number(v)]));
  const dirty=Object.keys(changes).length>0;
  const readOnly=review?.parametersAvailable===false;
  const labels=review?.phaseText??Object.fromEntries(Array.from('ABC',text=>[text,{text,height:12}]));
  const annotations=useMemo(()=>review?.phaseText?Array.from('ABC',(key,i)=>({...review.phaseText![key]!,x:review.axes![i]!,y:review.fields.boreHeight!-58,z:review.fields.bodyDepth!})):[],[review]);
  function save(){if(!file.current||!review)return;const url=URL.createObjectURL(file.current);const a=document.createElement('a');a.href=url;a.download=review.model+'-edited.step';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  return <><Button small minimal icon="cube" onClick={()=>setOpen(true)} text={zh?'参数化 STEP':'Parametric STEP'}/>
    <Dialog isOpen={open} onClose={()=>{if(!busy)setOpen(false);}} title={zh?'参数化 STEP':'Parametric STEP'} style={{width:1120,maxWidth:'95vw'}}>
    <DialogBody><Button disabled={busy} text={zh?'打开 STEP':'Open STEP'} onClick={()=>picker.current?.click()}/>
    <input hidden ref={picker} aria-label="AP242" type="file" accept=".step,.stp" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f){setView('3d');void load(f,{});}}}/>
    {error&&<p role="alert">{error}</p>}{busy&&<p role="status">{zh?'正在回读实体…':'Reading solids…'}</p>}
    {review&&<><p>{review.model} · {review.solids} {zh?'个有效实体':'valid solids'} {review.axes&&(' · X = '+review.axes.join(', ')+' mm')}</p>
    {readOnly&&<p role="status">{zh?'普通 STEP · 可查看几何与材质。编辑驱动尺寸需要 Cedge 工程库参数。':'Standard STEP · Geometry and materials are available. Editing dimensions requires Cedge engineering library parameters.'}</p>}
    <HTMLSelect value={view} onChange={e=>setView(e.target.value)} options={[{value:'3d',label:zh?'三维材质':'3D materials'},{value:'face',label:zh?'主视':'Front'},{value:'side',label:zh?'侧视':'Side'},{value:'mounting',label:zh?'安装端视':'Mounting'}].filter(option=>option.value==='3d'||option.value in review.views)}/>
    {view==='3d'&&<CadStepAssemblyView parts={review.parts} annotations={annotations} meshUnits={review.meshUnits}/>}
    {pts.length>0&&<svg aria-label="STEP projection" width="100%" height="205" viewBox={[left-5,top-5,right-left+10,bottom-top+10].join(' ')}>{lines.map((l,i)=><polyline key={i} points={l.map(([x,y])=>x+','+(-y)).join(' ')} fill="none" stroke="currentColor" strokeWidth=".32"/>)}{view==='face'&&annotations.map((a,i)=><text key={i} x={a.x} y={-a.y} textAnchor="middle" dominantBaseline="central" fontSize={a.height}>{a.text}</text>)}</svg>}
    {review.axes&&<div>{Array.from('ABC',key=><Button key={key} small icon="edit" disabled={busy} text={(zh?'文字 ':'Text ')+key} onClick={()=>setEditing(key)}/>)}</div>}
    {editing&&<CadDrawingTextDialog initialText={labels[editing]!.text} height={labels[editing]!.height/1000} unit="mm" locale={zh?'zh':'en'} onClose={()=>setEditing(undefined)} onApply={(text,h)=>{
      if(!file.current||text.length>80||/[\r\n]/.test(text)||h>.1)return false;
      void load(file.current,changes,{...labels,[editing]:{text,height:h*1000}});setEditing(undefined);return true;
    }}/>}
    {!readOnly&&<details><summary>{zh?'编辑尺寸':'Edit dimensions'}</summary><div style={{display:'grid',gridTemplateColumns:'repeat(3, 1fr)',gap:8}}>{Object.keys(review.fields).map(k=><label key={k}>{zh?(titles[k]??k):k} (mm)<InputGroup aria-label={k} disabled={busy} type="number" value={draft[k]} onChange={e=>setDraft({...draft,[k]:e.target.value})}/></label>)}</div></details>}</>}</DialogBody>
    {!readOnly&&<DialogFooter actions={<><Button disabled={!review||busy||!dirty||Object.values(changes).some(v=>!Number.isFinite(v)||v<=0)} text={zh?'重建实体':'Rebuild solids'} onClick={()=>file.current&&void load(file.current,changes)}/><Button disabled={!download||busy||dirty} text={zh?'另存 STEP':'Save STEP'} onClick={save}/></>}/>}</Dialog></>;
}
