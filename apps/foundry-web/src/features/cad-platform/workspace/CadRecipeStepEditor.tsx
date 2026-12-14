import {HiddenFilePicker} from "../../../components/HiddenFilePicker";
import type {CadProjectDrawing} from '../modeling/cadModelingContracts';
import {readCadMcpProjectFile} from '../native/cadMcpFileDownload';
import {isLocalCadStepHost,requestLocalCadStep} from '../services/cadLocalStep';
import {CAD_IMPORTED_STEP_MAX_BYTES} from '#shared/cad-model-preview';
import {Button,Dialog,DialogBody,DialogFooter,HTMLSelect,InputGroup} from '@blueprintjs/core';
import {useEffect,useMemo,useRef,useState} from 'react';

import {CadStepAssemblyView,type StepPart} from './CadStepAssemblyView';

import {CadDrawingTextDialog} from '../drawing/CadDrawingTextDialog';
import {apiFetch} from '../../../shared/api';
type PhaseText=Record<string,{text:string;height:number}>;
type DiagnosticPart=StepPart&{invalidFaces?:[number,number,number][];maxVertexToleranceMm?:number};
type Review={displayOnly?:boolean;repair?:{candidates:number;digest:string};missingFaces?:number;invalidBodies?:string[];phaseText?:PhaseText|null;parts:DiagnosticPart[];model:string;fields:Record<string,number>;solids:number;axes?:number[];views:Record<string,number[][][]>;step?:string;parametersAvailable?:boolean;meshUnits?:'m'};
const titles:Record<string,string>={phasePitch:'相邻孔距',boreDiameter:'有效孔径',bodyWidth:'壳体宽度',bodyHeight:'壳体高度',bodyDepth:'壳体厚度',slotPitch:'安装槽中心距',insertPitch:'嵌件孔距',boreHeight:'孔轴高度'};
type NativePart=StepPart['mesh']&Pick<DiagnosticPart,'invalidFaces'|'maxVertexToleranceMm'>&{id:string;surfaceColor?:StepPart['color'];colorRanges?:StepPart['colorRanges'];referenceSurface?:boolean};
type NativeDisplay={displayOnly:true;stepSha256:string;geometry:{solidCount:number};invalidBodies:string[];missingFaces:number;repairCandidates?:number;parts:NativePart[]};
export function stepDisplayReview(data:NativeDisplay,local=false):Review{
  const candidates=data.repairCandidates??0;
  return {model:'STEP',displayOnly:true,parametersAvailable:false,fields:{},views:{},meshUnits:'m',
    repair:local&&Number.isSafeInteger(candidates)&&candidates>0&&/^[0-9a-f]{64}$/.test(data.stepSha256)
      ?{candidates,digest:data.stepSha256}:undefined,
    solids:data.geometry.solidCount,invalidBodies:data.invalidBodies,missingFaces:data.missingFaces,
    parts:data.parts.map(({id,surfaceColor,colorRanges,referenceSurface,vertices,triangles,invalidFaces,maxVertexToleranceMm})=>({
      name:id,invalidFaces,maxVertexToleranceMm,color:surfaceColor??[.62,.71,.81],colorRanges,referenceSurface,opacity:1,mesh:{id,vertices,triangles},edges3d:[],markings:[]
    }))};
}
export function isolateDiagnosticPart(part:DiagnosticPart,faceId?:number):DiagnosticPart{
  const ranges=part.invalidFaces;
  if(!ranges?.length)return part;
  const face=ranges.find(([ordinal])=>ordinal===faceId);
  if(!face)return {...part,colorRanges:ranges.map(([,start,end])=>[start,end,1,.12,.04])};
  const [,start,end]=face;
  const vertices:StepPart['mesh']['vertices']=[];
  const triangles:StepPart['mesh']['triangles']=[];
  for(const [a,b,c] of part.mesh.triangles.slice(start,end)){
    const i=vertices.length;
    vertices.push(part.mesh.vertices[a]!,part.mesh.vertices[b]!,part.mesh.vertices[c]!);
    triangles.push([i,i+1,i+2]);
  }
  return {...part,color:[1,.24,.08],colorRanges:undefined,referenceSurface:true,mesh:{id:part.name,vertices,triangles}};
}
const palette:StepPart['color'][]=[[.38,.65,.84],[.86,.57,.35],[.39,.72,.64],[.76,.63,.84],[.81,.76,.48],[.57,.65,.71],[.82,.46,.49]];
function saveStep(blob:Blob,name:string){
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');
  a.href=url;a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export function CadRecipeStepEditor({zh,projectId,selectedFile}:{zh:boolean;projectId?:string;selectedFile?:CadProjectDrawing}){
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [review,setReview]=useState<Review>(),[draft,setDraft]=useState<Record<string,string>>({});
  const [view,setView]=useState('3d'),[download,setDownload]=useState(false);
  const [byPart,setByPart]=useState(false);
  const [isolated,setIsolated]=useState('');
  const colored=useMemo(()=>byPart?review?.parts.map((part,i)=>({...part,color:palette[i%palette.length]!,colorRanges:undefined})):review?.parts,[review,byPart]);
  const [faceId,setFaceId]=useState<number>();
  const selected=isolated?colored?.find(part=>part.name===isolated):undefined;
  const parts=useMemo(()=>selected?[isolateDiagnosticPart(selected,faceId)]:colored,[colored,selected,faceId]);
  function focusPart(id:string){setIsolated(id);setFaceId(undefined);}
  const [editing,setEditing]=useState<string>();
  const file=useRef<Blob|null>(null),picker=useRef<HTMLInputElement>(null);
  const [repairSaved,setRepairSaved]=useState(false);
  useEffect(()=>()=>{file.current=null;},[]);
  async function repairCopy(){
    const original=file.current;
    if(busy||!original||!review?.displayOnly||!review.repair)return;
    setBusy(true);setError('');setRepairSaved(false);
    try{
      const res=await requestLocalCadStep(original,{headers:{'X-Cedge-Repair-SHA256':review.repair.digest}});
      if(res.status===409)throw Error(zh?'文件已变化，请重新打开原图。':'The file changed. Reopen the original.');
      if(res.status===429)throw Error(zh?'本地 STEP 内核繁忙，请稍后重试。':'The local STEP engine is busy. Try again shortly.');
      if(!res.ok||res.headers.get('content-type')?.split(';')[0]!=='application/step')
        throw Error(zh?'未能生成通过几何校验的副本。原图保持不变。':'Could not produce a validated copy. The original is unchanged.');
      const copy=await res.blob();
      if(!copy.size||copy.size>CAD_IMPORTED_STEP_MAX_BYTES)
        throw Error(zh?'修复副本大小异常，已取消下载。':'Invalid repaired file size. Download cancelled.');
      // A project change can unmount this editor while the native worker is running.
      if(file.current!==original)return;
      saveStep(copy,review.model+'-repaired.step');
      setRepairSaved(true);
    }catch(e){if(file.current===original)setError(e instanceof Error?e.message:String(e));}
    finally{if(file.current===original)setBusy(false);}
  }
  async function load(input:Blob,changes:Record<string,number>,labels?:PhaseText){
    setBusy(true);setError('');
    try{
      if(input.size>CAD_IMPORTED_STEP_MAX_BYTES)throw Error(zh?'STEP 文件超过 100 MiB':'STEP exceeds 100 MiB');
      const config=isLocalCadStepHost()?await requestLocalCadStep().catch(()=>undefined):undefined;
      const local=config?.headers.get('content-type')?.includes('application/json')&&(await config.json()).available===true;
      if(!local&&(Object.keys(changes).length||labels))throw Error(zh?'本地 STEP 工程库暂不可用':'The local STEP engineering library is unavailable');
      const res=local?await requestLocalCadStep(input,{headers:{'X-Cedge-Dimensions':JSON.stringify(changes),...(labels?{'X-Cedge-Phase-Text':encodeURIComponent(JSON.stringify(labels))}:{})}})
        :await apiFetch('/api/cad/modeling/step-preview?'+new URLSearchParams({projectId:projectId??''}),{method:'POST',headers:{'Content-Type':'application/step'},body:input});
      if(!res.headers.get('content-type')?.includes('application/json'))throw Error(zh?'当前服务未配置本地参数化 STEP 内核':'Local STEP engine is not configured');
      const payload=await res.json();if(!res.ok)throw Error(payload.message??payload.error??'STEP import failed');
      const data:Review=payload.displayOnly===true?stepDisplayReview(payload,local):payload;
      if(data.parametersAvailable===false&&input instanceof File)data.model=input.name.replace(/\.st(?:e)?p$/iu,"");
      const rebuilt=typeof data.step==='string';file.current=rebuilt?new Blob([Uint8Array.from(atob(data.step!),c=>c.charCodeAt(0))],{type:'application/step'}):input;
      delete data.step;setDownload(rebuilt);setReview(data);setDraft(Object.fromEntries(Object.entries(data.fields).map(([k,v])=>[k,String(v)])));
    }catch(e){setError(String(e));}finally{setBusy(false);}
  }
  async function openSource(source:File|CadProjectDrawing){
    setView('3d');focusPart('');setByPart(false);setReview(undefined);file.current=null;setDownload(false);setRepairSaved(false);
    if(source instanceof File)return load(source,{});
    if(!projectId)return;
    setBusy(true);setError('');
    try{
      if((source.sizeBytes??0)>CAD_IMPORTED_STEP_MAX_BYTES)throw Error(zh?'STEP 文件超过 100 MiB':'STEP exceeds 100 MiB');
      const bytes=await readCadMcpProjectFile(projectId,source);
      await load(new File([bytes],source.name,{type:'application/step'}),{});
    }catch(e){setError(String(e));}finally{setBusy(false);}
  }
  const lines=review?.views[view]??[];const pts=lines.flat();let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  for(const [x,y] of pts){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,-y);bottom=Math.max(bottom,-y);}
  const changes=Object.fromEntries(Object.entries(draft).filter(([k,v])=>Number(v)!==review?.fields[k]).map(([k,v])=>[k,Number(v)]));
  const dirty=Object.keys(changes).length>0;
  const readOnly=review?.parametersAvailable===false;
  const labels=review?.phaseText??Object.fromEntries(Array.from('ABC',text=>[text,{text,height:12}]));
  const annotations=useMemo(()=>review?.phaseText?Array.from('ABC',(key,i)=>({...review.phaseText![key]!,x:review.axes![i]!,y:review.fields.boreHeight!-58,z:review.fields.bodyDepth!})):[],[review]);
  function save(){if(file.current&&review)saveStep(file.current,review.model+'-edited.step');}
  return <><Button small minimal icon="cube" onClick={()=>setOpen(true)} text={zh?'打开 STEP':'Open STEP'}/>
    <Dialog isOpen={open} onClose={()=>{if(!busy)setOpen(false);}} title={zh?'打开 STEP':'Open STEP'} style={{width:1120,maxWidth:'95vw'}}>
    <DialogBody style={review?.displayOnly?{maxHeight:'calc(100dvh - 104px)'}:undefined}><Button disabled={busy} text={zh?'打开 STEP':'Open STEP'} onClick={()=>picker.current?.click()}/>
    {projectId&&selectedFile&&/\.(step|stp)$/iu.test(selectedFile.name)&&<Button disabled={busy}
      text={(zh?'打开项目文件 ':'Open project file ')+selectedFile.name} onClick={()=>void openSource(selectedFile)}/>}
    <HiddenFilePicker inputRef={picker} label="AP242" accept=".step,.stp" disabled={busy} onFile={openSource} />
    {error&&<p role="alert">{error}</p>}{busy&&<p role="status">{review?.repair
      ?(zh?'正在修复并回读副本，执行常规实体校验…':'Repairing the copy and running standard solid checks…')
      :(zh?'正在回读实体…':'Reading solids…')}</p>}
    {review&&<><p>{review.model} · {review.solids} {review.displayOnly?(zh?'个实体实例（只读预览）':'solid instances (read-only preview)'):(zh?'个有效实体':'valid solids')} {review.axes&&(' · X = '+review.axes.join(', ')+' mm')}</p>
    {review.displayOnly&&<Button small active={byPart} onClick={()=>setByPart(!byPart)}
      text={byPart?(zh?'恢复原色':'Restore source colors'):(zh?'按零件着色（仅显示）':'Color by part (display only)')}/>}
    {readOnly&&review.parts.length>1&&<HTMLSelect aria-label={zh?'单独查看零件':'Isolate part'} value={isolated}
      onChange={event=>focusPart(event.currentTarget.value)}
      options={[{value:'',label:zh?'完整装配':'Full assembly'},...review.parts.map(part=>({value:part.name,label:part.name}))]}/>}
    {review.displayOnly&&!!(review.invalidBodies?.length||review.missingFaces)&&<p role="alert">
      {zh?'几何校验未通过的实体':'Invalid bodies'} ({review.invalidBodies?.length}) {review.invalidBodies?.slice(0,12).map(id=>
        <Button key={id} small active={isolated===id} onClick={()=>focusPart(isolated===id?'':id)}
          text={(isolated===id?(zh?'恢复装配 ':'Show assembly '):(zh?'定位 ':'Isolate '))+id}/>)}
      {' · '}{zh?'未显示的面':'Unmeshed faces'} {review.missingFaces}
    </p>}
    {review.displayOnly&&review.repair&&<p>
      <Button small icon="download" disabled={busy} onClick={()=>void repairCopy()}
        text={zh?'修复并下载 STEP 副本':'Repair and download STEP copy'}/>{' '}
      {repairSaved?<span role="status">{zh?'副本已通过常规实体校验。当前仍显示原图，请打开下载的副本复核。'
        :'The copy passed standard solid checks. This preview still shows the original. Open the downloaded copy to review it.'}</span>
        :zh?`有 ${review.repair.candidates} 处可尝试修复。仅下载通过常规实体校验的副本，原图保持不变。`
        :`${review.repair.candidates} repair candidate(s). Only a copy that passes standard solid checks will download. The original stays unchanged.`}
      {' '}{zh?'副本仅供看图，工程使用前需另行校验。':'The copy is for viewing only. Engineering use requires separate checks.'}
    </p>}
    {selected?.maxVertexToleranceMm!==undefined&&<div>
      {zh?'最大顶点容差':'Max vertex tolerance'} {selected.maxVertexToleranceMm.toFixed(4)} mm
      {!!selected.invalidFaces?.length&&<HTMLSelect aria-label={zh?'异常面':'Invalid faces'} value={String(faceId??'')}
        onChange={e=>setFaceId(Number(e.currentTarget.value)||undefined)}
        options={[{value:'',label:zh?'零件内标红':'Highlight on part'},...selected.invalidFaces.map(([id])=>({value:String(id),label:(zh?'单独查看面 ':'Isolate face ')+id}))]}/>}
    </div>}
    {readOnly&&<p role="status">{zh?'普通 STEP · 可查看几何与材质。编辑驱动尺寸需要 Cedge 工程库参数。':'Standard STEP · Geometry and materials are available. Editing dimensions requires Cedge engineering library parameters.'}</p>}
    <HTMLSelect value={view} onChange={e=>setView(e.target.value)} options={[{value:'3d',label:zh?'三维材质':'3D materials'},{value:'face',label:zh?'主视':'Front'},{value:'side',label:zh?'侧视':'Side'},{value:'mounting',label:zh?'安装端视':'Mounting'}].filter(option=>option.value==='3d'||option.value in review.views)}/>
    {view==='3d'&&<CadStepAssemblyView parts={parts!} annotations={annotations} meshUnits={review.meshUnits}/>}
    {pts.length>0&&<svg aria-label="STEP projection" width="100%" height="205" viewBox={[left-5,top-5,right-left+10,bottom-top+10].join(' ')}>{lines.map((l,i)=><polyline key={i} points={l.map(([x,y])=>x+','+(-y)).join(' ')} fill="none" stroke="currentColor" strokeWidth=".32"/>)}{view==='face'&&annotations.map((a,i)=><text key={i} x={a.x} y={-a.y} textAnchor="middle" dominantBaseline="central" fontSize={a.height}>{a.text}</text>)}</svg>}
    {review.axes&&<div>{Array.from('ABC',key=><Button key={key} small icon="edit" disabled={busy} text={(zh?'文字 ':'Text ')+key} onClick={()=>setEditing(key)}/>)}</div>}
    {editing&&<CadDrawingTextDialog initialText={labels[editing]!.text} height={labels[editing]!.height/1000} unit="mm" locale={zh?'zh':'en'} onClose={()=>setEditing(undefined)} onApply={(text,h)=>{
      if(!file.current||text.length>80||/[\r\n]/.test(text)||h>.1)return false;
      void load(file.current,changes,{...labels,[editing]:{text,height:h*1000}});setEditing(undefined);return true;
    }}/>}
    {!readOnly&&<details><summary>{zh?'编辑尺寸':'Edit dimensions'}</summary><div style={{display:'grid',gridTemplateColumns:'repeat(3, 1fr)',gap:8}}>{Object.keys(review.fields).map(k=><label key={k}>{zh?(titles[k]??k):k} (mm)<InputGroup aria-label={k} disabled={busy} type="number" value={draft[k]} onChange={e=>setDraft({...draft,[k]:e.target.value})}/></label>)}</div></details>}</>}</DialogBody>
    {!readOnly&&<DialogFooter actions={<><Button disabled={!review||busy||!dirty||Object.values(changes).some(v=>!Number.isFinite(v)||v<=0)} text={zh?'重建实体':'Rebuild solids'} onClick={()=>file.current&&void load(file.current,changes)}/><Button disabled={!download||busy||dirty} text={zh?'另存 STEP':'Save STEP'} onClick={save}/></>}/>}</Dialog></>;
}
