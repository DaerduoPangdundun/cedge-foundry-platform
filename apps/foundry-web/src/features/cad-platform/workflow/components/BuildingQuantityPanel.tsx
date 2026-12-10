import {CadButton,CadInput,CadSelect} from "../../native/NativeCadControls";
import {useCadNativeSdk} from "../../native/CadNativeProvider";
import {createPortal} from 'react-dom';
import {BuildingAreaAssemblyInfo} from './BuildingQuantityDetail';
import {useEffect,useMemo,useRef,useState} from 'react';

import {manualReviewStatusCopy} from '../i18n/workbench';
import {buildingDisplayDecimal,buildingDisplayMeasurement,buildingQuantityPage,buildingQuantityRequest,buildingSpecificationGroups,buildingSourceAuthoredName,type BuildingItem,type BuildingPage,type BuildingSource} from '../domain/buildingQuantities';
import {buildingSiteBoundaryCopy,buildingSiteBoundaryLabel,buildingQuantityCopy,buildingQuantityPresentationCopy,buildingGeometryReviewCopy,buildingFrameScopeCopy,buildingQuantityExportCopy,buildingWallCandidateCopy,buildingWallCoverageCompactCopy,buildingSourceInstanceCopy,buildingQuantityPageCountCopy,buildingQuantityToolsCopy,buildingOpeningCandidateCopy,buildingSourceUnitCopy,buildingSourceSpecificationCopy,buildingSpecificationKindLabel} from '../i18n/buildingQuantities';
import {buildingQuantityWorkbook,collectBuildingQuantityWorkbook,BuildingExportError,readBuildingWallCoverage,unknownBuildingWallCoverage,buildingWallCoverageRows,type BuildingWallCoverage} from '../domain/exports';
import {record,unwrapToolResponse} from '../domain/value';
import type {CadDrawing} from '../domain/types';
export type BuildingManualReviewSheet={name:string;csv:string}|{name:string;rows:string[][]};
export type BuildingQuantitySelection={item:BuildingItem;page:BuildingPage;sourceContext:string;sourceSha256:string};

export function BuildingQuantityPanel({drawing,sha,locale,busy,onLocate,onOpenUnits,toolsTarget,onSelection,selectionReset=0,manualReviewExportSheets,toolsInInspector=false,onToolsClose,initialSource='spec_segments',onSourceChange}:{initialSource?:BuildingSource;onSourceChange?:(source:BuildingSource)=>void;toolsInInspector?:boolean;onToolsClose?:()=>void;manualReviewExportSheets?:()=>BuildingManualReviewSheet[];onSelection?:(value:BuildingQuantitySelection|null)=>void;selectionReset?:number;toolsTarget?:HTMLElement|null;drawing:CadDrawing;sha:string;locale:string;busy:boolean;onLocate:(handle:string,preserveCamera?:boolean)=>void;onOpenUnits?:()=>Promise<void>}){
  const {downloadTable,runTool}=useCadNativeSdk();

  const g=buildingGeometryReviewCopy(locale),c=buildingQuantityCopy(locale),p=buildingQuantityPresentationCopy(locale),w=buildingWallCandidateCopy(locale),i=buildingSourceInstanceCopy(locale),o=buildingOpeningCandidateCopy(locale),[source,setSource]=useState<BuildingSource>(initialSource);
  const f=buildingFrameScopeCopy(locale),sourceContext=JSON.stringify([drawing.sourceScope,drawing.sourceResourceId,drawing.fileId,sha]);
  const [frameChoice,setFrameChoice]=useState<{context:string;id:string}|null>(null),[frameCatalog,setFrameCatalog]=useState<{context:string;items:BuildingItem[];phase:'loading'|'ready'|'failed'}|null>(null);
  const supportsFrames=source==='spec_segments'||source==='spaces',frameId=supportsFrames&&frameChoice?.context===sourceContext?frameChoice.id:'';
  const frames=frameCatalog?.context===sourceContext?frameCatalog:null;
  const context=JSON.stringify([sourceContext,source,frameId]),currentContext=useRef(context);currentContext.current=context;
  const [loaded,setLoaded]=useState<{context:string;page:BuildingPage;metadata:Record<string,unknown>}|null>(null),page=loaded?.context===context?loaded.page:null;
  const [loading,setLoading]=useState(false),[error,setError]=useState(false),[selected,setSelected]=useState(''),[expanded,setExpanded]=useState<Set<string>>(new Set());
  const [wallCoverage,setWallCoverage]=useState<{context:string;value:BuildingWallCoverage}|null>(null);
  const [keepView,setKeepView]=useState(false),[openingUnits,setOpeningUnits]=useState(false),[unitsError,setUnitsError]=useState(false);
  const x=buildingQuantityExportCopy(locale),[exporting,setExporting]=useState(false),[exportError,setExportError]=useState(''),[exportProgress,setExportProgress]=useState(0),exportEpoch=useRef(0);
  const epoch=useRef(0),live=useRef(true),itemNodes=useRef(new Map<string,HTMLButtonElement>()),focusAfterSelect=useRef(false);
  const frameEpoch=useRef(0),currentSource=useRef(sourceContext);currentSource.current=sourceContext;
  const groups=useMemo(()=>buildingSpecificationGroups(page?.items??[],locale),[page,locale]),ordered=useMemo(()=>groups.flatMap(group=>group.items),[groups]),selectedIndex=ordered.findIndex(item=>item.viewKey===selected);
  const count=buildingQuantityPageCountCopy(locale),knownTotal=page&&Number.isSafeInteger(page.total)&&page.total>=page.offset+page.items.length?page.total:null;
  const a=buildingSourceSpecificationCopy(locale),countLabel=source==='annotation_specs'?a.facts:source==='openings'?o.records:source==='inserts'?i.records:source==='spec_segments'?(page?.intervalReview?p.returnedRecords:p.annotations):source==='rules'?p.ruleRecords:p.records;
  const specificationGroupLabel=(group:ReturnType<typeof buildingSpecificationGroups>[number])=>{if(group.kind!=='source_specification')return groupLabel(group.label);const rawKind=group.items[0]?.specification?.kind??'';return buildingSpecificationKindLabel(rawKind,locale)+(rawKind&&group.label.startsWith(rawKind)?group.label.slice(rawKind.length):'');};
  const instanceName=(item:BuildingItem)=>item.sourceInstanceReview?.nameStatus==='source_named'?String(item.sourceInstanceReview.sourceName):item.sourceInstanceReview?.nameStatus==='anonymous_unresolved'?i.anonymous:i.unnamed;
  const groupLabel=(label:string)=>label||(source==='openings'?o.title:source==='inserts'?i.unnamed:source==='walls'?w.source:source==='spec_networks'?g.networks:source==='spaces'?c.areas:source==='quantity_primitives'?c.geometry:source==='rules'?c.rules:p.other);
  const openingTitle=(item:BuildingItem)=>{const original=record(item.openingReview?.originalNativeRow),named=Boolean(original.tag||original.blockName);return[item.label,...(named?[item.handles[0]??c.noHandle]:[]),String(item.scope.containerName??'')].filter(Boolean).join(' · ');};
  const itemTitle=(item:BuildingItem,index:number)=>item.rule?item.label:source==='annotation_specs'?`${item.label} · ${item.handles[0]??c.noHandle}`:source==='openings'?openingTitle(item):source==='inserts'?`${instanceName(item)} · ${item.handles[0]??c.noHandle} · ${String(item.scope.containerName??'')}`:source==='walls'?`${w.pair} ${page!.offset+index+1} · ${item.layer??''} · ${String(item.scope.containerName??'')}`:`${source==='spaces'?(buildingSiteBoundaryLabel(buildingSiteBoundaryCopy(locale),record(item.areaReview?.siteBoundaryReview).role)??p.region):source==='spec_networks'?g.networks:source==='quantity_primitives'?p.path:p.segment} ${page!.offset+index+1}`;
  function selectItem(index:number,collapse=false,focus=false,preserveCamera=keepView){
    if(currentContext.current!==context||loading||busy)return;const item=ordered[index];if(!item)return;
    if(collapse&&selected===item.viewKey){setSelected('');return;}
    const group=groups.find(group=>group.items.some(row=>row.viewKey===item.viewKey));if(group)setExpanded(previous=>new Set(previous).add(group.id));
    focusAfterSelect.current=focus;setSelected(item.viewKey);if(item.handles[0]&&!item.sourceSpecificationReview)onLocate(item.handles[0],preserveCamera);
  }
  const selectionReceiver=useRef(onSelection);selectionReceiver.current=onSelection;
  useEffect(()=>{setSelected('');},[selectionReset]);
  useEffect(()=>{const item=page&&!loading&&!error?ordered.find(row=>row.viewKey===selected):undefined;selectionReceiver.current?.(item&&page?{item,page,sourceContext,sourceSha256:sha}:null);},[context,page,selected,loading,error]);
  useEffect(()=>()=>{selectionReceiver.current?.(null);},[]);
  useEffect(()=>{live.current=true;return()=>{live.current=false;++epoch.current;++frameEpoch.current;++exportEpoch.current;};},[]);
  useEffect(()=>{const element=itemNodes.current.get(selected);element?.scrollIntoView?.({block:'nearest'});if(focusAfterSelect.current&&element){element.focus({preventScroll:true});focusAfterSelect.current=false;}},[selected,expanded]);
  async function read(kind:BuildingSource,offset=0,snapshot?:string){
    const ticket=++epoch.current,owner=context;setLoading(true);setError(false);setLoaded(null);setWallCoverage(null);setSelected('');setExpanded(new Set());
    try{const result=await runTool('agent.cad',buildingQuantityRequest(drawing,sha,kind,offset,snapshot,frameId||undefined)),next=buildingQuantityPage(result,sha,kind,offset,snapshot,drawing);
      if(frameId&&next.items.some(item=>item.scopeReview?.fullGeometryEstablished!==true||item.scopeReview.recognizedFrameProjectionComplete!==true||!Array.isArray(item.scopeReview.frameIds)||!item.scopeReview.frameIds.includes(frameId)))throw Error('Native frame selection changed');
      const raw=unwrapToolResponse(result).result,metadata={projectionVersion:raw.projectionVersion,ruleVersion:raw.ruleVersion,ruleCatalogSha256:raw.ruleCatalogSha256,coverage:raw.coverage};
      if(live.current&&epoch.current===ticket&&currentContext.current===owner)setLoaded({context:owner,page:next,metadata});
      if(kind==='walls'&&live.current&&epoch.current===ticket&&currentContext.current===owner){
        let value=unknownBuildingWallCoverage(sha);
        try{value=readBuildingWallCoverage(await runTool('agent.cad',{operation:'query_evidence',sourceScope:'project_file',fileId:drawing.fileId,expectedSourceSha256:sha,table:'quantity_coverage',previewFirst:false,limit:1,offset:0}),drawing,sha);}catch{/* Keep the candidate rows; unknown coverage must remain visible. */}
        if(live.current&&epoch.current===ticket&&currentContext.current===owner)setWallCoverage({context:owner,value});
      }
    }catch{if(live.current&&epoch.current===ticket&&currentContext.current===owner){setError(true);setLoaded(null);}}
    finally{if(live.current&&epoch.current===ticket&&currentContext.current===owner)setLoading(false);}
  }
  useEffect(()=>{setLoaded(null);setUnitsError(false);setExportError('');setExporting(false);setExportProgress(0);++exportEpoch.current;void read(source);},[context]);
  function appendManualReview<T extends {fileName:string;exportProfile?:'cad_building_full';sheets:Array<{name:string;rows:Array<Array<string|number|null>>}>}>(workbook:T,captured:string,readManual:()=>string){
    if(readManual()!==captured)throw new BuildingExportError('changed');
    const manual=JSON.parse(captured) as BuildingManualReviewSheet[];
    const review=manual.map(sheet=>'rows' in sheet?{name:sheet.name+' (whole document)',rows:[['export_scope','whole_review_document'],['source_selection','independent_of_current_source_page_frame'],['included_in_source_totals','false'],...sheet.rows]}:{...sheet,name:sheet.name+' (whole document)'});
    const sheets=[...workbook.sheets,...review];
    if(sheets.length>(workbook.exportProfile==='cad_building_full'?32:8)||new Set(sheets.map(sheet=>sheet.name.toLowerCase())).size!==sheets.length)throw new BuildingExportError('capacity');
    return {...workbook,sheets};
  }
  async function exportPage(){
    if(source==='rules'||!page||!loaded||loading||busy||exporting||currentContext.current!==context)return;
    const ticket=++exportEpoch.current,owner=context;setExporting(true);setExportError('');setExportProgress(0);
    let manualFailed=false;const readManual=()=>{try{return JSON.stringify(manualReviewExportSheets?.()??[]);}catch(error){manualFailed=true;throw error;}};
    try{const manual=readManual(),workbook=buildingQuantityWorkbook({page,kind:source,drawing,selectedFrameId:frameId,metadata:loaded.metadata,labels:x,wallCoverage:wallCoverage?.context===context?wallCoverage.value:undefined});
      if(!live.current||currentContext.current!==owner||exportEpoch.current!==ticket)return;
      await downloadTable(appendManualReview(workbook,manual,readManual));
    }catch{if(live.current&&currentContext.current===owner&&exportEpoch.current===ticket)setExportError(manualFailed?manualReviewStatusCopy(locale).failed:x.failed);}
    finally{if(live.current&&currentContext.current===owner&&exportEpoch.current===ticket)setExporting(false);}
  }
  async function exportAll(evidenceScope:'category'|'whole_source'='whole_source'){
    if(source==='rules'||!page||!loaded||loading||busy||exporting||currentContext.current!==context)return;
    const ticket=++exportEpoch.current,owner=context;setExporting(true);setExportError('');setExportProgress(0);
    let manualFailed=false;const readManual=()=>{try{return JSON.stringify(manualReviewExportSheets?.()??[]);}catch(error){manualFailed=true;throw error;}};
    const assertCurrent=()=>{if(!live.current||currentContext.current!==owner||exportEpoch.current!==ticket)throw new BuildingExportError('changed');};
    try{const manual=readManual(),workbook=await collectBuildingQuantityWorkbook({kind:source,drawing,sourceSha256:sha,selectedFrameId:frameId,evidenceScope,labels:x,run:input=>runTool('agent.cad',input),assertCurrent,onProgress:pages=>{assertCurrent();setExportProgress(pages);}});assertCurrent();await downloadTable(appendManualReview(workbook,manual,readManual));}
    catch(error){if(live.current&&currentContext.current===owner&&exportEpoch.current===ticket)setExportError(manualFailed?manualReviewStatusCopy(locale).failed:error instanceof BuildingExportError&&error.reason==='capacity'&&evidenceScope==='whole_source'&&['inserts','spaces','annotation_specs'].includes(source)?x.wholeSourceCapacity:x.fullErrors[error instanceof BuildingExportError?error.reason:'changed']);}
    finally{if(live.current&&currentContext.current===owner&&exportEpoch.current===ticket)setExporting(false);}
  }
  async function readFrames(){
    const ticket=++frameEpoch.current,owner=sourceContext;setFrameCatalog({context:owner,items:[],phase:'loading'});
    try{const items:BuildingItem[]=[];let offset=0,snapshot:string|undefined;
      for(let round=0;;++round){if(round>=20)throw Error('Native frame catalog exceeds bounded selection');
        const response=await runTool('agent.cad',buildingQuantityRequest(drawing,sha,'source_frames',offset,snapshot)),next=buildingQuantityPage(response,sha,'source_frames',offset,snapshot,drawing);
        items.push(...next.items);if(new Set(items.map(item=>item.id)).size!==items.length)throw Error('Duplicate native source frame occurrence');
        if(!live.current||frameEpoch.current!==ticket||currentSource.current!==owner)return;
        if(next.next===null)break;offset=next.next;snapshot=next.snapshot;
      }
      if(live.current&&frameEpoch.current===ticket&&currentSource.current===owner)setFrameCatalog({context:owner,items,phase:'ready'});
    }catch{if(live.current&&frameEpoch.current===ticket&&currentSource.current===owner)setFrameCatalog({context:owner,items:[],phase:'failed'});}
  }
  useEffect(()=>{void readFrames();},[sourceContext]);
  async function openUnits(){if(!onOpenUnits)return;setOpeningUnits(true);setUnitsError(false);try{await onOpenUnits();}catch{if(live.current)setUnitsError(true);}finally{if(live.current)setOpeningUnits(false);}}
  function toggleGroup(id:string){setExpanded(previous=>{const next=new Set(previous);if(next.has(id))next.delete(id);else next.add(id);return next;});if(groups.find(group=>group.id===id)?.items.some(item=>item.viewKey===selected))setSelected('');}
  const unit=(value:string)=>value==='m2'?'m²':value==='m3'?'m³':value;
  const currentWallCoverage=wallCoverage?.context===context?wallCoverage.value:unknownBuildingWallCoverage(sha);
  const compactCoverage=buildingWallCoverageCompactCopy(locale),wallLimits=currentWallCoverage.coverage;
  const shortReasons=!wallLimits?[currentWallCoverage.reason==='not_projected'?compactCoverage.notProjected:compactCoverage.unavailable]:[
    wallLimits.segmentLimitReached?compactCoverage.segment:'',wallLimits.pairBudgetExhausted?compactCoverage.pair:'',wallLimits.rowLimitReached?compactCoverage.row:'',!wallLimits.unitsEstablished?compactCoverage.units:''].filter(Boolean);
  const toolCopy=buildingQuantityToolsCopy(locale),usablePage=Boolean(page&&!loading&&!error);
  const toolContent=<details className="cad-quantity-tools" data-building-tools open={toolsInInspector||undefined} onKeyDown={event=>{if(event.key==='Escape'){event.stopPropagation();if(toolsInInspector)onToolsClose?.();else{event.currentTarget.open=false;event.currentTarget.querySelector('summary')?.focus();}}}}><summary>{toolCopy.tools}</summary><div className="cad-quantity-tools-popup" data-building-tools-content>
    {usablePage?<>
      {source!=='rules'?<details data-building-export-menu><summary className="cad-button secondary small" aria-disabled={loading||busy||exporting||!page} onClick={event=>{if(loading||busy||exporting||!page)event.preventDefault();}}>{exporting?(exportProgress?`${x.progress} ${exportProgress}`:x.working):x.menuAction}</summary><div style={{display:'flex',flexDirection:'column',alignItems:'stretch',gap:4,paddingTop:4}}>
        <CadButton type="button" className="cad-button secondary small" data-building-export disabled={loading||busy||exporting||!page?.items.length} onClick={()=>void exportPage()}>{x.action}</CadButton>
        {['inserts','spaces','annotation_specs'].includes(source)?<CadButton type="button" className="cad-button secondary small" data-building-export-category disabled={loading||busy||exporting||!page} onClick={()=>void exportAll('category')}>{x.categoryAction}</CadButton>:null}
        <CadButton type="button" className="cad-button secondary small" data-building-export-all disabled={loading||busy||exporting||!page} onClick={()=>void exportAll()}>{x.wholeSourceAction}</CadButton>
      </div></details>:null}
      {exportError?<p className="cad-error" role="alert">{exportError}</p>:null}
      {supportsFrames&&frames?.phase==='ready'&&frames.items.length?<label className="cad-quantity-frame-filter">{f.frames}
        <CadSelect aria-label={f.frames} data-building-frame-filter value={frameId} disabled={loading||busy||exporting||frames?.phase!=='ready'} onChange={event=>setFrameChoice({context:sourceContext,id:event.target.value})}>
          <option value="">{f.all}</option>{frames?.items.filter(item=>item.frameReview?.status==='supported').map((item,index)=><option key={item.id} value={item.id}>{f.frame} {index+1} · {String(item.frameReview!.layoutName)}{item.handles[0]?` · ${item.handles[0]}`:''}</option>)}
        </CadSelect>
        {frameId?<small>{f.boundary}</small>:null}
      </label>:null}
</>:null}
      {page?.sourceUnitReview&&(source==='annotation_specs'||page.sourceUnitReview.scaleToMeters!==null)?<p data-building-source-unit-basis>{source==='annotation_specs'?a.unitIndependent:page.sourceUnitReview.unitSource==='insunits'&&page.sourceUnitReview.nativeInsUnits==='1'?buildingSourceUnitCopy(locale).inches:buildingSourceUnitCopy(locale).unverified}</p>:null}
      {page?.items.some(item=>item.unitUnknown)?<div className="cad-quantity-unit" role="status"><p>{source==='inserts'?i.unitNote:p.unitShort}</p>{onOpenUnits?<CadButton type="button" className="cad-button secondary small" disabled={busy||loading||openingUnits||exporting} onClick={()=>void openUnits()}>{p.unitAction}</CadButton>:null}</div>:onOpenUnits?<div className="cad-quantity-unit-action"><CadButton type="button" className="cad-link" disabled={busy||loading||openingUnits||exporting} onClick={()=>void openUnits()}>{p.unitSettings}</CadButton></div>:null}
      {unitsError?<p className="cad-error" role="alert">{p.unitFailed}</p>:null}
      <details className="cad-quantity-explanation"><summary>{p.explanation}</summary><p>{source==='annotation_specs'?a.boundary:source==='openings'?o.boundary:source==='inserts'?i.boundary:c.boundary}</p><p>{source==='annotation_specs'?a.noQuantity:source==='openings'?o.partial:source==='inserts'?i.partial:p.countBoundary}</p>{source==='walls'?<>
        <p>{p.countShort}</p><p data-building-wall-boundary>{w.boundary}</p>
        <dl>{buildingWallCoverageRows(currentWallCoverage,x.wallCoverage).map(([label,value])=><div key={String(label)}><dt>{label}</dt><dd>{value??x.wallCoverage.unknown}</dd></div>)}</dl>
      </>:null}</details>

    {usablePage?<>
      {source==='walls'&&page?<section className="cad-quantity-unit" style={{gap:2,padding:'6px 8px',lineHeight:'16px'}} role="status" aria-live="polite" data-building-wall-coverage={currentWallCoverage.status}>
        <strong>{compactCoverage[currentWallCoverage.status]}</strong>
        <span>{wallLimits?.returnedRowCount??page.total} / {wallLimits?.limits.rows??'?'} {compactCoverage.candidates}</span>
        {shortReasons.length?<small>{shortReasons.join(' · ')}</small>:null}
      </section>:null}
      {page?<div className="cad-actions" role="toolbar" aria-label={c.navigate}>
        <CadButton type="button" className="cad-button secondary small" disabled={loading||busy||selectedIndex<=0} onClick={()=>selectItem(selectedIndex-1)}>{c.previousItem}</CadButton>
        <span aria-live="polite">{selectedIndex<0?'—':selectedIndex+1} / {ordered.length} {p.thisPage}</span>
        <CadButton type="button" className="cad-button secondary small" disabled={loading||busy||!ordered.length||selectedIndex>=ordered.length-1} onClick={()=>selectItem(selectedIndex+1)}>{c.nextItem}</CadButton>
      </div>:null}
      <label className="cad-check"><CadInput type="checkbox" checked={keepView} onChange={event=>setKeepView(event.target.checked)}/>{c.keepView}</label><small>{c.keyboardHint}</small>
</>:null}
  </div></details>;
  return <>
    <div className="cad-sidebar-heading cad-quantity-heading"><h2>{c.title}</h2>{page?<div className="cad-quantity-counts" data-building-counts>{knownTotal!==null?<span data-building-total={knownTotal} title={`${count.total}: ${knownTotal} ${countLabel}`}>{count.total}: {knownTotal} {countLabel}</span>:null}<span data-building-page-count={page.items.length} title={`${count.page}: ${page.items.length} ${countLabel}`}>{count.page}: {page.items.length}</span></div>:null}</div>
    <div className="cad-quantity-controls" data-building-left-controls>
      <CadSelect aria-label={c.title} value={source} disabled={loading||busy||exporting} onChange={event=>{const next=event.target.value as BuildingSource;setSource(next);onSourceChange?.(next);}}>
        <option value="spec_segments">{c.paths}</option><option value="annotation_specs">{a.title}</option><option value="spec_networks">{g.networks}</option><option value="spaces">{c.areas}</option><option value="walls">{w.source}</option><option value="inserts">{i.title}</option><option value="openings">{o.title}</option><option value="quantity_primitives">{c.geometry}</option><option value="rules">{c.rules}</option>
      </CadSelect>
      {page?<p className="cad-quantity-page-summary" data-building-page-summary>{source==='spec_segments'?p.pageGroups:p.pageRecords} {groups.length} {p.groupsUnit} · {page.items.length?page.offset+1:0}–{page.offset+page.items.length} / {page.total} {countLabel}{page.intervalReview?<small className="cad-quantity-interval-page" title={p.intervalBoundary}>{p.intervalCurrentPage}</small>:null}</p>:null}
    </div>
    {toolsTarget?createPortal(toolContent,toolsTarget):null}
    {loading?<p className="cad-help" role="status">{c.loading}</p>:null}
    {error?<div className="cad-error" role="alert"><p>{c.failed}</p><CadButton type="button" className="cad-button secondary small" data-building-source-retry disabled={busy||loading} onClick={()=>void read(source)}>{toolCopy.retry}</CadButton></div>:null}
    <div className="cad-candidate-list cad-quantity-list" tabIndex={0} aria-label={c.navigate} onKeyDown={event=>{
      const target=event.target as HTMLElement;
      if(loading||busy||!ordered.length||event.altKey||event.ctrlKey||event.metaKey||target.closest('input,select,textarea,.cad-quantity-detail'))return;
      if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){
        event.preventDefault();event.stopPropagation();selectItem(event.key==='Home'?0:event.key==='End'?ordered.length-1:event.key==='ArrowDown'?Math.min(ordered.length-1,selectedIndex+1):Math.max(0,selectedIndex-1),false,true);
      }else if(event.key==='Enter'&&!target.closest('[data-building-group-toggle]')){
        event.preventDefault();event.stopPropagation();selectItem(Math.max(0,selectedIndex),false,true,false);
      }else if(event.key==='Escape'){event.preventDefault();event.stopPropagation();setSelected('');}
    }}>
      {groups.map(group=>{const native=group.items.flatMap(item=>item.intervalReview?[item.intervalReview]:[]),counts=[{label:p.sourceDuplicates,count:native.filter(row=>row.duplicateSourceRow).length,review:false},{label:p.sameSpecificationRepeats,count:native.filter(row=>row.repeatedSameSpecification).length,review:true},{label:p.specificationConflicts,count:native.filter(row=>row.conflictingSpecifications).length,review:true},{label:p.nativeDecimalDifferences,count:native.filter(row=>row.nativeDecimalDifference).length,review:false},{label:p.blockedTargets,count:native.filter(row=>row.status==='blocked_target').length,review:true}];return <section className="cad-quantity-group" key={group.id}>
        <CadButton type="button" className="cad-quantity-group-toggle" data-building-group-toggle={group.id} aria-expanded={expanded.has(group.id)} disabled={loading||busy} onClick={()=>toggleGroup(group.id)}>
          <span aria-hidden="true">{expanded.has(group.id)?'▾':'▸'}</span><strong>{specificationGroupLabel(group)}</strong>{source==='inserts'&&buildingSourceAuthoredName(group.items[0]!)&&group.items.every(item=>buildingSourceAuthoredName(item)===buildingSourceAuthoredName(group.items[0]!))?<span data-building-authored-group style={{gridColumn:2,overflowWrap:'anywhere',fontSize:12}}>{i.authoredName}: {buildingSourceAuthoredName(group.items[0]!)}</span>:null}<small>{count.page}: {group.items.length} {countLabel}{source!=='inserts'&&group.reviewCount?` · ${group.reviewCount} ${p.reviewItems}`:''}</small>
          {counts.some(value=>value.count>0)?<span className="cad-quantity-interval-counts">{counts.filter(value=>value.count>0).map(value=><span className={'cad-quantity-interval-badge '+(value.review?'is-review':'is-neutral')} key={value.label}>{value.label} {value.count}</span>)}</span>:null}
        </CadButton>
        {expanded.has(group.id)?<div className="cad-quantity-group-items">{group.items.map(item=>{const index=ordered.indexOf(item),active=selected===item.viewKey,review=item.intervalReview,first=item.calculations.find(calc=>calc.candidateQuantity!==null),requiresIntervalReview=review&&(review.duplicateSourceRow||review.repeatedSameSpecification||review.conflictingSpecifications||review.status==='blocked_target');return <article key={item.viewKey} className={'cad-quantity-item '+(active?'selected':'')}>
          <CadButton type="button" className="cad-quantity-select" data-building-record={item.id} data-building-view-key={item.viewKey} ref={element=>{if(element)itemNodes.current.set(item.viewKey,element);else itemNodes.current.delete(item.viewKey);}} aria-pressed={active} disabled={loading||busy} onClick={()=>selectItem(index,true)}>
            <strong>{itemTitle(item,index)}</strong>{item.layer?<span>{p.layer} · {item.layer}</span>:null}
            {source==='spaces'&&item.label?<span className="cad-quantity-nearby">{p.nearbyText} · {item.label}</span>:null}
            {source==='inserts'?<span data-building-insert-count>{i.referenceCount}: {String(item.raw.sourceReferenceCount)} · {i.arrayCount}: {String(item.raw.declaredArrayCount??c.notSet)}</span>:null}
             {source==='inserts'&&item.referencedDefinition?<span data-building-definition-reference>{i.referenceRelation}: {item.referencedDefinition.parent.blockName} → {item.referencedDefinition.member.blockName}</span>:null}
            {source==='openings'?<span data-building-opening-values>{o.candidateCount}: {String(item.raw.sourceCandidateCount)} · {o.members}: {item.handles.length}{item.raw.widthNormalizedM===null&&item.raw.heightNormalizedM===null?` · ${o.sizeUnknown}`:''}</span>:null}
            {source==='annotation_specs'?<span data-building-specification-status>{a.association} · {item.sourceSpecificationReview?.unitEvidence.parsedUnit?`${a.parsedUnit}: ${item.sourceSpecificationReview.unitEvidence.parsedUnit}`:c.notSet}</span>:null}
            {source==='walls'?<span data-building-wall-values title={`${w.length}: ${item.raw.lengthM??item.calculations[0]?.candidateQuantity??c.notSet} m · ${w.spacing}: ${item.raw.spacingM??c.notSet} m`}>{w.length}: {item.calculations[0]?.candidateQuantity?buildingDisplayMeasurement(item.calculations[0].candidateQuantity):c.notSet} {item.calculations[0]?.candidateQuantity?'m':''} · {w.spacing}: {typeof item.raw.spacingM==='string'?buildingDisplayMeasurement(item.raw.spacingM)+' m':c.notSet}</span>:null}
            {review&&review.status!=='selection_only'?<span data-building-interval-status={review.status} className={'cad-quantity-interval-badge '+(review.status==='native_decimal_difference'?'is-neutral':'is-review')}>{p.intervalStatuses[review.status]}</span>:null}
            {review?.duplicateSourceRow?<span className="cad-quantity-interval-badge is-neutral">{p.sourceDuplicates}</span>:null}
            {first&&!requiresIntervalReview?<span>{buildingDisplayDecimal(first.candidateQuantity!)} {unit(first.unit)}</span>:item.status==='needs_review'&&!review?<span>{c.review}</span>:null}
          </CadButton>
        </article>;})}</div>:null}
      </section>;})}
      {page&&!page.items.length?<><p className="cad-help">{toolCopy.empty}</p>{source==='spaces'?<BuildingAreaAssemblyInfo review={page.areaAssemblyReview} locale={locale}/>:null}</>:null}
    </div>
    {page?<div className="cad-quantity-pagination"><CadButton type="button" className="cad-button secondary small" disabled={loading||busy||exporting||page.offset===0} onClick={()=>void read(source,Math.max(0,page.offset-50),page.snapshot)}>{c.previous}</CadButton><CadButton type="button" className="cad-button secondary small" disabled={loading||busy||exporting||page.next===null} onClick={()=>void read(source,page.next!,page.snapshot)}>{c.next}</CadButton></div>:null}
  </>;
}
