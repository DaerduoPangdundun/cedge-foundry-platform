import {HiddenFilePicker} from "../../components/HiddenFilePicker";
import {Button,Callout,HTMLSelect} from '@blueprintjs/core';
import {useEffect,useMemo,useRef,useState} from 'react';
import {CAD_IMPORTED_STEP_MAX_BYTES} from '#shared/cad-model-preview';
import {sha256CadArtifact} from '../../shared/cad-preview/cadArtifactDigest';
import {CadStepAssemblyView,isLocalCadStepHost,requestLocalCadStep,stepDisplayReview,type StepPart} from '../cad-platform/workspace/cadProjectTools';
import type {Design} from './circuit';
import {phaseNames,studyParts,studyTotals,type Comparison} from './roundStudy';

const annotations:never[]=[];
export function RoundStudyPanel({design,index,zh}:{design:Design;index:number;zh:boolean}){
 const t=(a:string,b:string)=>zh?a:b;
 const s=design.study!,branches=design.branches;
 const [mode,show]=useState<Comparison>('after'),[single,isolate]=useState(false);
 const [context,setContext]=useState<StepPart[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const picker=useRef<HTMLInputElement>(null),request=useRef<AbortController|null>(null);
 useEffect(()=>()=>request.current?.abort(),[]);
 const totals=studyTotals(s,branches),row=s.instances[index],phase=branches[index].phase;
 const template=s.templates[phaseNames.indexOf(phase)];
 const central=mode==='interface'&&row.dx!==0;
 const parts=useMemo(()=>{
   const visible=studyParts(s,branches,mode,single&&!central?index:undefined);
   return single||mode==='interface'?visible:[...context,...visible];
 },[s,branches,mode,single,index,context,central]);
 async function open(file:File){
   const ctrl=new AbortController();request.current=ctrl;setBusy(true);setError('');
   try{
     if(!isLocalCadStepHost())throw Error(t('叠加整柜需要本地 Foundry CAD。','Full assembly requires local Foundry CAD.'));
     if(file.size>CAD_IMPORTED_STEP_MAX_BYTES)throw Error('STEP > 100 MiB');
     const digest=await sha256CadArtifact(new Uint8Array(await file.arrayBuffer()));
     if(digest!==s.stepSha256)throw Error(t('请选择此方案对应的修复版 STEP，文件指纹不匹配。','Choose the matching repaired STEP. File digest differs.'));
     const res=await requestLocalCadStep(file,{signal:ctrl.signal});
     if(!res.ok)throw Error(t('本地 STEP 载入失败。','Local STEP loading failed.'));
     const data=await res.json();
     if(data.displayOnly!==true||data.stepSha256!==digest||data.geometry?.solidCount!==s.solids||
        data.invalidBodies?.length!==0||data.missingFaces!==0)throw Error(t('原装配校验未通过。','Assembly validation failed.'));
     const source=stepDisplayReview(data,true).parts;
     const ids=new Set(s.instances.map(r=>'body-'+r.body));
     const others=source.filter(p=>!ids.has(p.name));
     if(source.length-others.length!==ids.size)throw Error(t('母线编号未匹配。','Busbar IDs differ.'));
     if(ctrl.signal.aborted)return;
     setContext(others.map(p=>({...p,opacity:.10,color:[.43,.52,.59],colorRanges:undefined})));
     isolate(false);show('after');
   }catch(e){if(!ctrl.signal.aborted)setError(e instanceof Error?e.message:String(e));}
   finally{if(!ctrl.signal.aborted)setBusy(false);}
 }
 return <>
   <div className="ed-view-tools">
     <HTMLSelect aria-label={t('实体对比','Compare solids')} value={mode} onChange={e=>show(e.target.value as Comparison)}
       options={[{value:'after',label:t('试排实体','Routed')},{value:'before',label:t('原图实体','Original')},
         {value:'overlay',label:t('原图与试排叠加','Overlay')},{value:'interface',label:t('端部交叠','Terminal overlaps')}]}/>
     <Button small active={single} disabled={central} text={single?t('全部母线','All bars'):t('单看所选母线','Isolate selected')} onClick={()=>isolate(!single)}/>
     <HiddenFilePicker inputRef={picker} accept=".step,.stp" disabled={busy} onFile={open} />
     <Button small loading={busy} text={context.length?t('隐藏整柜','Hide enclosure'):t('叠加修复版整柜','Load repaired enclosure')}
       onClick={()=>context.length?setContext([]):picker.current?.click()}/>
   </div>
   {error&&<Callout intent="danger">{error}</Callout>}
   {mode==='interface'&&<Callout intent="warning">{t('仅显示中柜上隔离端，红色为三处待复核交叠。','Red shows three unresolved overlaps on the central disconnector only.')}</Callout>}
   <div className="ed-model"><CadStepAssemblyView parts={parts} annotations={annotations} meshUnits="m"/></div>
   <div className="ed-readout">
     <span>{t('可变中段合计','Variable spans')} <b>{totals.before.toFixed(1)} → {totals.after.toFixed(1)} mm</b></span>
     <span>{t('缩短','Reduction')} <b>{totals.delta.toFixed(1)} mm</b> ({(totals.delta/totals.before*100).toFixed(1)}%)</span>
     <span>{t('异相最小净距','Min. phase gap')} <b>{s.minPhaseMm.toFixed(2)} mm</b></span>
     <span>{t('中段至器件','Span to components')} <b>{totals.gap.toFixed(2)} mm</b></span>
     <details>
       <summary>{phase} · #{row.body} · Ø{s.diameterMm} mm · R{template.bendMm} mm · 2 × {template.angleDeg.toFixed(2)}°</summary>
       <div>{t('中段','Span')} {template.originalMm.toFixed(2)} → {template.trialMm.toFixed(2)} mm · {t('最近器件','Nearest')} #{row.nearestBody} ({row.gapMm.toFixed(2)} mm)</div>
       <small title={s.stepSha256}>{t('对应修复版 STEP','Repaired STEP')} · SHA-256 {s.stepSha256.slice(0,16)}… · {s.solids} {t('个实体','solids')}</small>
     </details>
   </div>
 </>;
}
