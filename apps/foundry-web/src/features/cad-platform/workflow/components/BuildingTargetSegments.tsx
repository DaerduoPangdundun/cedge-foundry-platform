import {useEffect,useRef,useState} from 'react';
import {CadButton} from '../../native/NativeCadControls';
import type {BuildingItem,BuildingPage} from '../domain/buildingQuantities';
import type {CadDrawing} from '../domain/types';
import {collectBuildingTargetReview,type reviewBuildingTargetPages} from '../domain/buildingTargetReview';
import {buildingQuantityCopy,buildingQuantityPresentationCopy} from '../i18n/buildingQuantities';

type Props={drawing:Pick<CadDrawing,'fileId'|'sourceScope'|'sourceResourceId'>;item:BuildingItem;page:BuildingPage;locale:string;busy:boolean};
type ReadPage=(offset:number,snapshot:string|undefined,targetEntityId:string)=>Promise<BuildingPage>;
const titles:Record<string,string>={'zh-CN':'复核此目标分段','zh-HK':'覆核此目標分段','en-US':'Review target segments','de-DE':'Zielsegmente prüfen','fr-FR':'Vérifier les segments de la cible','es-ES':'Revisar segmentos del objetivo'};
const completeCopy:Record<string,{action:string;runs:string;coverage:string;union:string}>={
  'zh-CN':{union:'完整目标覆盖并集',action:'复核完整目标',runs:'全部原生分段已齐全',coverage:'完整覆盖目标原生区间'},
  'zh-HK':{union:'完整目標覆蓋並集',action:'覆核完整目標',runs:'全部原生分段已齊全',coverage:'完整覆蓋目標原生區間'},
  'en-US':{union:'Complete target covered union',action:'Review complete target',runs:'Every native target run is included',coverage:'Full native target interval covered'},
  'de-DE':{union:'Vereinigte Abdeckung des gesamten Ziels',action:'Vollständiges Ziel prüfen',runs:'Alle nativen Zielsegmente enthalten',coverage:'Vollständiges natives Zielintervall abgedeckt'},
  'fr-FR':{union:'Union couverte de la cible complète',action:'Vérifier la cible complète',runs:'Tous les segments natifs de la cible sont inclus',coverage:'Intervalle natif complet de la cible couvert'},
  'es-ES':{union:'Unión cubierta del objetivo completo',action:'Revisar objetivo completo',runs:'Se incluyen todos los segmentos nativos',coverage:'Intervalo nativo completo del objetivo cubierto'},
};
export function BuildingTargetSegmentsReview(props:Props&{readPage:ReadPage}){
  if(props.item.sourceTable!=='spec_segments'||!/^cad-entity:[a-f0-9]{32}$/u.test(props.item.targetEntityId??''))return null;
  return <TargetSegments key={JSON.stringify([props.drawing.sourceScope,props.drawing.sourceResourceId,props.drawing.fileId,props.item.sourceSha256,props.item.targetEntityId,props.item.sourceSnapshotId,props.item.id,props.page.snapshot,props.busy])} {...props}/>;
}
function TargetSegments({drawing,item,locale,busy,readPage}:Props&{readPage:ReadPage}){
  const copy=buildingQuantityCopy(locale),labels=buildingQuantityPresentationCopy(locale);
  const [page,setPage]=useState<BuildingPage|null>(null),[loading,setLoading]=useState(false),[failed,setFailed]=useState(false);
  const [complete,setComplete]=useState<ReturnType<typeof reviewBuildingTargetPages>|null>(null),[progress,setProgress]=useState(0);
  const allCopy=completeCopy[locale]??completeCopy['en-US']!;
  const live=useRef(true),pending=useRef(false);
  useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
  async function read(offset=0,snapshot?:string){
    if(!live.current||busy||pending.current)return;
    pending.current=true;setLoading(true);setFailed(false);setPage(null);setComplete(null);setProgress(0);
    try{
      const result=await readPage(offset,snapshot,item.targetEntityId!);
      if(result.items.some(row=>row.targetEntityId!==item.targetEntityId)||!result.intervalReview
        ||result.intervalReview.targets.some(target=>target.targetEntityId!==item.targetEntityId))throw Error('Target selection changed');
      if(live.current)setPage(result);
    }catch{if(live.current){setPage(null);setFailed(true);}}
    finally{pending.current=false;if(live.current)setLoading(false);}
  }
  async function readComplete(){
    if(!live.current||busy||pending.current)return;
    pending.current=true;setLoading(true);setFailed(false);setPage(null);setComplete(null);setProgress(0);
    try{
      const collected=await collectBuildingTargetReview({source:drawing,sourceSha256:item.sourceSha256,targetEntityId:item.targetEntityId!,
        readPage,assertCurrent:()=>{if(!live.current)throw Error('Target selection changed');},
        onProgress:rows=>{if(live.current)setProgress(rows);}});
      if(live.current){setPage(collected.pages[0]!);setComplete(collected.review);}
    }catch{if(live.current){setPage(null);setComplete(null);setFailed(true);}}
    finally{pending.current=false;if(live.current)setLoading(false);}
  }
  const target=page?.intervalReview?.targets[0];
  return <section data-building-target-segments aria-busy={loading}>
    <CadButton type="button" className="cad-button secondary small" disabled={busy||loading} onClick={()=>void read()}>{titles[locale]??titles['en-US']}</CadButton>
    <CadButton type="button" className="cad-button secondary small" disabled={busy||loading} onClick={()=>void readComplete()}>{allCopy.action}</CadButton>
    {loading?<p role="status">{copy.loading}{progress?` · ${progress}`:''}</p>:null}
    {failed?<p role="alert">{copy.failed}</p>:null}
    {complete?<details open data-building-target-complete><summary>{allCopy.action} · {complete.selectedRows} · {copy.raw}</summary>
      {complete.blockedRows?<p className="cad-quantity-interval-badge is-review">{labels.blockedTargets} · {complete.blockedRows}</p>:null}
      {complete.rawLengths.conflictingSpecificationCoverage!=='0'?<p className="cad-quantity-interval-badge is-review">{labels.specificationConflicts}</p>:null}
      {complete.rawLengths.repeatedSameSpecificationCoverage!=='0'?<p className="cad-quantity-interval-badge is-review">{labels.sameSpecificationRepeats}</p>:null}
      <dl>
      <div><dt>{allCopy.runs}</dt><dd>{complete.targetRunSelectionComplete?labels.yes:labels.no}</dd></div>
      <div><dt>{allCopy.coverage}</dt><dd>{complete.targetIntervalCoverageComplete?labels.yes:labels.no}</dd></div>
      {(Object.keys(complete.rawLengths) as Array<keyof typeof complete.rawLengths>).map(key=><div key={key}><dt>{key==='coveredUnion'?allCopy.union:labels[key]}</dt><dd>{complete.rawLengths[key]}</dd></div>)}
    </dl><small>{copy.boundary}</small></details>:null}
    {page?<>
      <p role="status">{copy.count} · {page.items.length?page.offset+1:0}–{page.offset+page.items.length} / {page.total}</p>
      {target?<dl>
        <div><dt>{labels.targetRunsComplete}</dt><dd>{target.targetRunSelectionComplete?labels.yes:labels.no}</dd></div>
        <div><dt>{labels.targetCoverageComplete}</dt><dd>{target.targetIntervalCoverageComplete?labels.yes:labels.no}</dd></div>
        {(Object.keys(target.rawLengths) as Array<keyof typeof target.rawLengths>).map(key=><div key={key}><dt>{labels[key]}</dt><dd>{target.rawLengths[key]??copy.notSet}</dd></div>)}
      </dl>:<p>{copy.empty}</p>}
      {page.items.map(row=><details key={row.viewKey} data-building-target-segment><summary>{row.label} · {row.nativeInterval?.runIndex??'—'} / {row.nativeInterval?.runCount??'—'}</summary>
        <dl><div><dt>{labels.intervalRange}</dt><dd>{row.nativeInterval?.startStationRaw??copy.notSet} → {row.nativeInterval?.endStationRaw??copy.notSet}</dd></div>
          <div><dt>{labels.nativeDisposition}</dt><dd>{row.nativeInterval?.disposition}</dd></div>
          <div><dt>{copy.source}</dt><dd style={{overflowWrap:'anywhere'}}>{row.sourceRowId}</dd></div></dl>
      </details>)}
      <div className="cad-quantity-pagination">
        <CadButton type="button" className="cad-button secondary small" disabled={busy||loading||page.offset===0} onClick={()=>void read(Math.max(0,page.offset-50),page.snapshot)}>{copy.previous}</CadButton>
        <CadButton type="button" className="cad-button secondary small" disabled={busy||loading||page.next===null} onClick={()=>void read(page.next!,page.snapshot)}>{copy.next}</CadButton>
      </div>
      <small>{labels.intervalBoundary}</small>
    </>:null}
  </section>;
}
