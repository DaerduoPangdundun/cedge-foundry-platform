import {cadWallSourceSegments as wallSourceSegments,cadOverlappingWallSegments,cadWallOverlapKey,cadWallCandidateOverlapReview,
  cadWallCandidateConflictRanges,cadWallCandidateMatchesFocus,type CadWallCandidateFocus,type CadWallSourceSegment} from '../native/cadWallCandidateOverlap';
import {CadPipelineQuantities} from './CadPipelineQuantities';
import {CadAreaQuantities} from './CadAreaQuantities';
import {cadDraftClosedPlanLayers,cadDraftOpeningProjectionLayers,cadDraftWallFootprintLayer} from '../drafting/cadDraftDxf';
import {useAuthOperationLifetime,type AuthOperationLease} from '../../../shared/authOperationLifetime';
import {createCadSourceUnitClient,type SourceUnitInspection} from '../native/cadMcpSourceUnits';
import {CadCompleteQuantityExportControl} from './CadCompleteQuantityExportControl';
import {CadHvacDuctReview} from './CadHvacDuctReview';
import {CadWallSnapshotControl} from './CadWallSnapshotControl';
import {cadDeclaredWallReviewMessages} from './cadDeclaredWallReviewMessages';
import {CadWallOpeningDeductions} from './CadWallOpeningDeductions';
import {addWallOpeningDraft} from './cadWallOpeningDraft';
import {CadWallOpeningCandidates} from './CadWallOpeningCandidates';
import {assessWallReview,emptyWallReviewDraft,exportWallReviewDraft,type WallReviewDraft} from './cadWallReviewDraft';
import {cadQuantityFailureText} from './cadQuantityFailureText';
import {cadQuantityNumberDisplay,cadQuantityNumericField} from './cadQuantityNumberDisplay';
import type {CadEvidenceProgress} from '../native/cadMcpQuantityEvidence';
import {CAD_DRAWING_UNIT_SYMBOLS} from '#shared/projects';
import {cadHatchReasonKey,cadHatchReviewCheckByReason,isCadWallOpeningSpanProjection,type AgentCadReviewCheck,type CadWallOpeningSpanProjection} from '#shared/agents';
import "../../../styles/vendor/blueprint-deferred-forms.scss";
import './CadSourceQuantitiesDialog.css';
import {Button,Callout,Card,DialogBody,DialogFooter,FormGroup,HTMLSelect,HTMLTable,InputGroup,Overlay2,Spinner,Tag,TextArea} from '@blueprintjs/core';
import {useCallback,useEffect,useLayoutEffect,useId,useMemo,useRef,useState} from 'react';
import {createCadQuantityReader,readCadQuantityPins,cadQuantityTables,cadQuantityKinds,cadSourceHandleFilter,cadSourceLineCanDeclare,cadQuantityHasRootInsert,cadSelectedQuantityTotals,cadPlacedPolylineAreaTotal,cadWallOpeningLayout,type CadQuantityPage,type CadQuantityTable,type CadQuantityScope,type CadQuantitySourceMetadata} from '../native/cadMcpQuantities';
import type {CadProjectDrawing} from '../modeling/cadModelingContracts';
import {cadProjectDrawingIdentity} from '../modeling/cadProjectDrawingIdentity';
import type {CadSourceFocusFeedback,CadSourceFocusStatus} from './CadProjectDrawingPreview';
import {cadSourceFocusHandle,cadSourceFocusLabel,cadSourceFocusMaxHandles,type CadLocateSourceEntity} from './cadSourceFocus';
import {downloadCadFile} from '../modeling/cadModelDownload';

const reviewFocusLabels:Record<CadSourceFocusStatus,string>={
  loading:'正在定位原图',
  found:'原图已高亮',
  partial:'已高亮部分图元',
  unavailable:'当前视图未找到图元',
  'preview-failed':'原图预览未能打开',
};
const openingSourceLabels:Readonly<Record<string,string>>={
  matched_candidate:'已匹配同布局原图洞口候选',
  not_in_layout_candidates:'同布局洞口候选未找到此句柄',
  ambiguous_candidate:'原图句柄匹配多条候选',
  incomplete_lookup:'洞口候选查询不完整'
};
const openingProjectionLabels:Record<CadWallOpeningSpanProjection['position'],string>={
  within_span:'投影在重叠段内',at_end:'投影在重叠段端部',beyond_end:'投影在重叠段外',
};
const formatOpeningDistance=({raw,meters}:{raw:number;meters?:number})=>meters===undefined
  ?`${cadQuantityNumberDisplay('sourceValue',String(raw))} 图纸单位`
  :`${cadQuantityNumberDisplay('normalizedValue',String(meters))} m`;
const hatchReviewChecks:Record<AgentCadReviewCheck,string>={
  inspect_open_boundary:'核对相邻边的端点，找出未接合的位置。',
  inspect_boundary_intersections:'核对边界是否交叉、重叠或相切，确认外环和孔洞的关系。',
  inspect_degenerate_paths:'核对零长度边、重复顶点和无法还原的边段。',
  inspect_complex_boundary:'核对复杂环路和孔洞，确认原图外环及每个扣除范围。',
  inspect_boundary_geometry:'核对边界的线段、圆弧和环路几何。',
  inspect_source_diagnostics:'核对原图对象和下方解析记录，确认可用边界。',
};
function hatchFailureSummary(row:Record<string,string>){
  const reason=cadHatchReasonKey(row.failureCode??row.failureReason??'');
  const paths=/^crossing_or_touching_paths:(\d{1,10}):(\d{1,10})$/u.exec(row.failureReason??'');
  if(reason==='crossing_or_touching_paths'&&paths)
    return `边界交叉或接触 · 原图路径索引 ${paths[1]}、${paths[2]}`;
  return hatchReviewChecks[cadHatchReviewCheckByReason[reason]];
}
type QuantitySourceInspection={kind:'area'|'pipeline';handle:string;target?:'text'}
  |{kind:'hatch';handle?:string;row:Record<string,string>};

const titles:Record<CadQuantityTable,string>={quantity_primitives:'几何量测',takeoff_summary:'分组量测',quantity_coverage:'解析覆盖情况',building_quantity_objects:'墙候选与条件计算',source_hatch_failures:'填充失败明细',dimension_audit:'尺寸标注偏差'};
const columns:Record<CadQuantityTable,string[]>={quantity_primitives:['handle','entityType','layer','containerType','containerName','quantityKind','normalizedValue','normalizedUnit','sourceValue','sourceUnitCode','quantityScope'],takeoff_summary:['entityType','layer','metricKind','itemCount','normalizedValue','normalizedUnit','quantityScope'],quantity_coverage:['quantityExpansionComplete','quantityExpansionStatus','quantityIncompleteReasonsJson','placedEntityCount','expandedQuantityPrimitiveCount','scope'],building_quantity_objects:['label','sourceLayer','classificationStatus','rawMeasurementJson','calculationStatus','unresolvedReason'],source_hatch_failures:['sourceOrdinal','handle','containerType','containerName','layer','failureCode','failureReason'],dimension_audit:['handle','layer','containerName','annotationText','annotatedValue','measuredValue','differenceRaw','deviationPct','severity']};
const dimensionAuditLabels:Record<string,string>={annotationText:'标注文字',annotatedValue:'标注值',measuredValue:'原生测量值',differenceRaw:'差值',deviationPct:'偏差（%）',severity:'严重程度'};
const labels:Record<string,string>={entityType:'图元类型',layer:'图层',sourceLayer:'图层',quantityKind:'量测类型',metricKind:'量测类型',normalizedValue:'换算数值',normalizedUnit:'换算单位',sourceValue:'原图数值',sourceUnitCode:'原图坐标单位',quantityScope:'量测范围',itemCount:'图元数量',label:'候选名称',classificationStatus:'识别状态',rawMeasurementJson:'原图量测依据',calculationStatus:'计算状态',unresolvedReason:'待补条件',drawingId:'图纸',quantityExpansionComplete:'展开完成',quantityExpansionStatus:'展开状态',quantityExpansionReason:'覆盖限制',quantityExpansionEmittedEntityCount:'已展开图元'};
Object.assign(labels,{containerType:'\u6765\u6e90\u5bb9\u5668\u7c7b\u578b',containerName:'\u6765\u6e90\u5bb9\u5668\u540d\u79f0',handle:"句柄",quantityIncompleteReasonsJson:'覆盖限制',placedEntityCount:'已放置图元',expandedQuantityPrimitiveCount:'展开量测图元',scope:'范围'});
const declaredSourceUnitCode=/^(?:[1-9]|1\d|2[0-4])$/u;
function sourceUnitText(value:string|undefined){
  if(value==='0'||value===undefined||value==='')return '未声明';
  const code=declaredSourceUnitCode.test(value)?Number(value):null;
  return code===null?`未知单位（${value}）`:CAD_DRAWING_UNIT_SYMBOLS[code];
}
function sourceQuantityUnitText(code:string|undefined,kind:string|undefined){
  if(kind==='count')return '个';
  if(kind!=='area')return sourceUnitText(code);
  if(code==='0'||code===undefined||code==='')return '图纸单位²（未声明）';
  return declaredSourceUnitCode.test(code)?`${sourceUnitText(code)}²`:sourceUnitText(code);
}
function wallMeasurement(value:string|undefined){
  try {
    const row=JSON.parse(value??'');
    return row&&typeof row==='object'&&!Array.isArray(row)?row:undefined;
  } catch { return undefined; }
}
function measurementText(row:ReturnType<typeof wallMeasurement>){
  if(!row)return '请查看完整来源依据';
  const length=typeof row.lengthM==='string'?cadQuantityNumberDisplay('normalizedValue',row.lengthM):undefined;
  const spacing=typeof row.spacingM==='string'?cadQuantityNumberDisplay('normalizedValue',row.spacingM):undefined;
  return [length?`线段重叠长度 ${length} m`:'长度待确认',spacing?`平行线间距 ${spacing} m`:null].filter(Boolean).join(' · ');
}

function QuantityEvidenceDetails({label,value}:{label:string;value:unknown}){
  const [open,setOpen]=useState(false);
  const serialized=useMemo(()=>open?JSON.stringify(value,null,2):undefined,[open,value]);
  return <details onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>{label}</summary>
    {open?<pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{serialized}</pre>:null}
  </details>;
}
const displayedValues:Record<string,Record<string,string>>={
  containerType:{layout:'布局',block:'块定义'},
  entityType:{LINE:'直线',INSERT:'块实例',LWPOLYLINE:'多段线',POLYLINE:'多段线',CIRCLE:'圆',ARC:'圆弧',HATCH:'填充'},
  quantityKind:{length:'长度',area:'面积',count:'数量'},
  quantityScope:{placed_entity:'已放置图元',inserted_block_definition_geometry:'块实例展开',nested_insert_instance:'嵌套块实例',nested_insert_definition_rollup:'嵌套块汇总'},
  normalizedUnit:{count:'个',m2:'m²',m3:'m³'},
  quantityExpansionComplete:{true:'是',false:'否'},
  quantityExpansionStatus:{complete:'完整',partial:'部分'},
  scope:{placed_entities_and_recursively_nested_insert_definition_geometry:'已放置图元及递归块实例几何'}
};
function displayedValue(field:string,value:string|undefined){return value===undefined?'':(displayedValues[field]?.[value]??cadQuantityNumberDisplay(field,value));}
function wallCoverageLimitMessages(page:CadQuantityPage|undefined){
  if(page?.table!=='quantity_coverage')return [];
  try{
    const wall=page.coverage.wallCandidateCoverage as Record<string,unknown>|undefined;
    if(!wall||wall.sourceSha256!==page.source.sourceSha256)return [];
    const limits=wall.limits as Record<string,number>|undefined;
    const limit=(name:string)=>{const count=limits?.[name];return count&&Number.isSafeInteger(count)&&count>0?`（${count}）`:'';};
    return [
      wall.segmentLimitReached===true?`已达到参与配对的线段上限${limit('segments')}`:null,
      wall.pairBudgetExhausted===true?`已用尽线段配对检查次数${limit('pairs')}`:null,
      wall.rowLimitReached===true?`已达到墙体候选返回上限${limit('rows')}`:null,
    ].filter((message):message is string=>message!==null);
  }catch{return [];}
}
function isPartialCoverage(row:Record<string,string>){
  return row.quantityExpansionComplete==='false'||row.quantityExpansionStatus==='partial';
}
function hasCoverageReason(row:Record<string,string>,reason:string){
  const raw=row.quantityIncompleteReasonsJson??'';if(raw.length>4096)return false;
  try{const reasons:unknown=JSON.parse(raw);return Array.isArray(reasons)&&reasons.includes(reason);}catch{return false;}
}
export type CadSourceUnitPolicyChange={phase:'invalidated'|'confirmed';projectId:string;file:CadProjectDrawing;signal:AbortSignal};
const planAreaLayers=[
  {layer:cadDraftWallFootprintLayer,button:'读取墙体占地面积',total:'墙体占地逐段合计',
    note:'每条记录对应一段墙的平面占地。逐条相加会计入转角重叠。'},
  {layer:cadDraftOpeningProjectionLayers.door,button:'读取门洞投影面积',total:'门洞投影面积合计',
    note:'门洞按平面投影逐个相加，墙体毛占地仍按完整墙段计算。'},
  {layer:cadDraftOpeningProjectionLayers.window,button:'读取窗洞投影面积',total:'窗洞投影面积合计',
    note:'窗洞按平面投影逐个相加。同一位置的多层窗洞可能重复计入。'},
  {layer:cadDraftClosedPlanLayers.slab,button:'读取楼板轮廓面积',total:'楼板轮廓面积合计',
    note:'按每块楼板的平面轮廓逐项相加，重叠区域会重复计入。'},
  {layer:cadDraftClosedPlanLayers.profile_extrusion,button:'读取闭合轮廓面积',total:'闭合轮廓面积合计',
    note:'包括由墙中心线生成的楼板。合计为各闭合轮廓的几何面积之和。'},
];
function planAreaLayer(scope:CadQuantityScope){
  if(scope.quantityKind==='area')return planAreaLayers.find(item=>item.layer===scope.layer);
}
function isWholePlanAreaScope(scope:CadQuantityScope){
  return !scope.handle&&!scope.rootInsertHandle&&!scope.layoutName&&!scope.entityType&&Boolean(planAreaLayer(scope));
}
export function CadSourceQuantitiesDialog({projectId,file,isOpen,onClose,onUnitPolicyChange,initialHandle,initialTable,initialUnitsOpen,initialWallFocus,onLocateEntity,rootInsertHandle,sourceFocusFeedback,inline=false}:{projectId:string;file?:CadProjectDrawing;isOpen:boolean;onClose:()=>void;onUnitPolicyChange?:(change:CadSourceUnitPolicyChange)=>void;initialHandle?:string;initialTable?:'source_hatch_failures'|'building_quantity_objects';initialUnitsOpen?:true;initialWallFocus?:CadWallCandidateFocus;rootInsertHandle?:string;onLocateEntity?:CadLocateSourceEntity;sourceFocusFeedback?:CadSourceFocusFeedback;inline?:boolean}){
  const fieldId=useId();
  const lifetime=useAuthOperationLifetime(),authLease=lifetime?.capture(),authSignal=authLease?.isCurrent()?authLease.signal:undefined;
  const authAvailable=Boolean(authLease?.isCurrent());
  const unitPolicyObserver=useRef(onUnitPolicyChange);
  const resultElement=useRef<HTMLElement>(null);
  const unitDetails=useRef<HTMLDetailsElement|null>(null);
  const attachUnitDetails=useCallback((element:HTMLDetailsElement|null)=>{
    unitDetails.current=element;
    if(element&&isOpen&&initialUnitsOpen)element.open=true;
  },[isOpen,initialUnitsOpen]);
  const refreshWallsAfterUnitChange=useRef<string>();
  const [exportVerified,setExportVerified]=useState(false);
  const [handle,setHandle]=useState(initialHandle??''),[exportProgress,setExportProgress]=useState<CadEvidenceProgress>();
  const sourceKey=JSON.stringify([projectId,file?.resourceId,file?.fileId,file?.sha256]);
  const latestScope=useRef({sourceKey,isOpen:false});
  useLayoutEffect(()=>{
    unitPolicyObserver.current=onUnitPolicyChange;
    latestScope.current={sourceKey,isOpen};
    return()=>{latestScope.current={sourceKey,isOpen:false};unitPolicyObserver.current=undefined;};
  },[sourceKey,isOpen,onUnitPolicyChange]);
  const [table,setTable]=useState<CadQuantityTable>(initialTable??'quantity_primitives'),[loadedPage,setPage]=useState<CadQuantityPage>();
  const [wallFocus,setWallFocus]=useState(initialWallFocus);
  const [partialCoverageSource,setPartialCoverageSource]=useState<string>();
  const [totalPages,setTotalPages]=useState<CadQuantityPage[]>([]);
  const page=loadedPage&&file&&loadedPage.source.projectId===projectId&&loadedPage.source.resourceId===file.resourceId&&loadedPage.source.fileId===file.fileId&&loadedPage.source.sourceSha256===file.sha256?loadedPage:undefined;
  const focusedWalls=table==='building_quantity_objects'?wallFocus:undefined;
  const displayedRows=useMemo(()=>page&&(focusedWalls&&file?page.records.filter(row=>cadWallCandidateMatchesFocus(row,file.sha256,focusedWalls)):page.records),[page,focusedWalls,file]);
  const [layer,setLayer]=useState(''),[layoutName,setLayoutName]=useState(''),[pageScope,setPageScope]=useState<CadQuantityScope>({});
  const [quantityKind,setQuantityKind]=useState<CadQuantityScope['quantityKind']>();
  const [ellipseOnly,setEllipseOnly]=useState(false);
  const [metadataState,setMetadata]=useState<{sourceKey:string;value:CadQuantitySourceMetadata}>(),[metadataError,setMetadataError]=useState('');
  const metadata=metadataState?.sourceKey===sourceKey?metadataState.value:undefined;
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[selected,setSelected]=useState<Record<string,string>>();
  const [result,setResult]=useState<Record<string,unknown>>();
  const [reviewDraft,setReviewDraft]=useState(emptyWallReviewDraft);
  const {rule,height,heightEvidence,thickness,reason,grossLength,wallFace,openings:openingDraft}=reviewDraft;
  const wallAssessment=assessWallReview(reviewDraft,page?.table);
  const {pending:pendingWallEvidence,deductions,faceReference,declarations}=wallAssessment;
  const valid=Boolean(declarations);
  function editWallDraft(patch:Partial<WallReviewDraft>){
    setReviewDraft(draft=>({...draft,...patch}));
    setResult(undefined);
  }
  function resetWallDraft(){setReviewDraft(draft=>({...emptyWallReviewDraft,rule:draft.rule}));}
  const [reviewSourceHandle,setReviewSourceHandle]=useState<string>();
  const reportedFocus=sourceFocusFeedback?.focus;
  const reviewFocusStatus=file&&reportedFocus?.fileKey===cadProjectDrawingIdentity(file)&&reportedFocus.sourceSha256===file.sha256&&
    cadSourceFocusLabel(reportedFocus.handle,reportedFocus.contextHandles)===reviewSourceHandle
    ?sourceFocusFeedback?.status:undefined;
  const reviewFocusText=reviewFocusStatus?reviewFocusLabels[reviewFocusStatus]:'原图定位请求';
  const [wallReviewOpen,setWallReviewOpen]=useState(false);
  const [wallReviewCollapsed,setWallReviewCollapsed]=useState(false);
  const [sourceInspection,setSourceInspection]=useState<QuantitySourceInspection>();
  const sourceDialogContainer=useRef<HTMLDivElement>(null);
  const sourceDialogTitle=useRef<HTMLHeadingElement>(null);
  const showWallReview=isOpen&&wallReviewOpen&&!!selected;
  const wallReviewDock=useRef<HTMLElement>(null);
  function editReviewField(field:string){
    const dock=wallReviewDock.current;
    const input=dock?.ownerDocument.getElementById(`${fieldId}-${field}`);
    if(input&&dock?.contains(input))input.focus();
  }
  const [unitInspection,setUnitInspection]=useState<SourceUnitInspection>(),[unitChoice,setUnitChoice]=useState(''),[unitReason,setUnitReason]=useState(''),[unitNotice,setUnitNotice]=useState('');
  const [unitPhase,setUnitPhase]=useState<'restoring'|'idle'|'checking'|'confirming'|'unknown'|'recovering'|'confirmed'>('restoring'),[unitRevision,setUnitRevision]=useState(0);
  const unitSession=useRef<{sourceKey:string;lease:AuthOperationLease;client:ReturnType<typeof createCadSourceUnitClient>;abort?:AbortController}>();
  const unitScopeReady=Boolean(unitSession.current?.sourceKey===sourceKey&&unitSession.current.lease.isCurrent()&&unitSession.current.lease.signal===authSignal);
  const unitBlocked=!authAvailable||!unitScopeReady||['restoring','confirming','unknown','recovering'].includes(unitPhase),unitBusy=['restoring','checking','confirming','recovering'].includes(unitPhase);
  const rawExportPins=(()=>{if(metadata?.pins)return metadata.pins;if(!page||!file||page.source.fileName!==file.name||page.source.resourceType!=='upload-files')return;try{return readCadQuantityPins(page.source);}catch{return;}})();
  useEffect(()=>{if(result)resultElement.current?.scrollIntoView?.({block:'nearest'});},[result]);
  const current=useRef<{sourceKey:string;reader:ReturnType<typeof createCadQuantityReader>;abort?:AbortController}>();
  const exportFlight=useRef<{context:NonNullable<typeof current.current>;abort:AbortController}>();
  const rawExportLifetime=useRef(new AbortController());
  function discardQuantities(){
    setPartialCoverageSource(undefined);
    rawExportLifetime.current.abort();
    const unit=unitSession.current;if(file&&unit?.lease.isCurrent()&&latestScope.current.isOpen&&unit.sourceKey===latestScope.current.sourceKey)unitPolicyObserver.current?.({phase:'invalidated',projectId,file:{...file},signal:unit.lease.signal});
    const context=current.current;current.current=undefined;context?.abort?.abort();void context?.reader.dispose();exportFlight.current?.abort.abort();exportFlight.current=undefined;
    setPage(undefined);setSelected(undefined);setResult(undefined);setMetadata(undefined);setExportVerified(false);setExportProgress(undefined);setError('');setBusy(true);
  }
  useLayoutEffect(()=>{
    setUnitInspection(undefined);setUnitChoice('');setUnitReason('');setUnitNotice('');setUnitPhase('restoring');
    const lease=lifetime?.capture();
    if(!isOpen||!file||!lease?.isCurrent()){setUnitPhase('idle');return;}
    const abort=new AbortController(),context={sourceKey,lease,client:createCadSourceUnitClient(projectId,file,discardQuantities),abort:abort as AbortController|undefined};unitSession.current=context;
    const invalidate=()=>{if(unitSession.current!==context)return;unitSession.current=undefined;context.abort?.abort();void context.client.dispose();discardQuantities();setUnitInspection(undefined);setUnitChoice('');setUnitReason('');setUnitNotice('');setUnitPhase('idle');setUnitRevision(value=>value+1);};
    lease.signal.addEventListener('abort',invalidate,{once:true});
    void context.client.restore(AbortSignal.any([abort.signal,lease.signal])).then(pending=>{if(unitSession.current===context&&context.lease.isCurrent()&&latestScope.current.sourceKey===context.sourceKey&&!abort.signal.aborted){setUnitPhase(pending?'unknown':'idle');if(pending)setUnitNotice('发现尚未确认提交结果的单位请求。请查询原请求状态，勿重复提交。');}},()=>{if(unitSession.current===context&&context.lease.isCurrent()&&latestScope.current.sourceKey===context.sourceKey&&!abort.signal.aborted){setUnitPhase('idle');setUnitNotice('单位恢复记录暂未就绪，请核对登录会话与浏览器存储后再检查。');}});
    return()=>{lease.signal.removeEventListener('abort',invalidate);context.abort?.abort();void context.client.dispose();if(unitSession.current===context)unitSession.current=undefined;};
  },[projectId,file?.resourceId,file?.fileId,file?.sha256,lifetime,authSignal,isOpen]);
  useLayoutEffect(()=>{if(!isOpen){const context=unitSession.current;context?.abort?.abort();rawExportLifetime.current.abort();setUnitPhase(context?.client.pending()?'unknown':'idle');}},[isOpen]);
  async function inspectUnits(){
    const context=unitSession.current;if(!context||context.sourceKey!==sourceKey||!context.lease.isCurrent()||!latestScope.current.isOpen||unitBusy||unitBlocked)return;
    const abort=new AbortController();context.abort?.abort();context.abort=abort;setUnitPhase('checking');setUnitNotice('');setUnitInspection(undefined);setUnitChoice('');setUnitReason('');
    try{const value=await context.client.inspect(AbortSignal.any([abort.signal,context.lease.signal]));if(unitSession.current===context&&context.lease.isCurrent()&&latestScope.current.sourceKey===context.sourceKey&&!abort.signal.aborted){setUnitInspection(value);setUnitPhase('idle');}}
    catch(failure){if(unitSession.current===context&&context.lease.isCurrent()&&latestScope.current.sourceKey===context.sourceKey){const unresolved=Boolean(context.client.pending());setUnitPhase(unresolved?'unknown':'idle');setUnitNotice(unresolved?'发现尚未确认提交结果的单位请求。请查询原请求状态，勿重复提交。':failure instanceof Error&&failure.message.includes('does not support')?'当前连接暂不支持图纸单位确认。':'单位检查未完成，请核对文件权限和解析服务后重试。');}}
  }
  async function confirmUnits(recover=false){
    const context=unitSession.current;if(!context||context.sourceKey!==sourceKey||!context.lease.isCurrent()||!latestScope.current.isOpen||unitBusy||!recover&&!unitInspection)return;
    const abort=new AbortController();context.abort?.abort();context.abort=abort;discardQuantities();setUnitPhase(recover?'recovering':'confirming');setUnitNotice('');
    try{const receipt=recover?await context.client.recover(AbortSignal.any([abort.signal,context.lease.signal])):await context.client.confirm(unitInspection!,Number(unitChoice),unitReason,AbortSignal.any([abort.signal,context.lease.signal]));
      if(unitSession.current!==context||!context.lease.isCurrent()||latestScope.current.sourceKey!==context.sourceKey||!latestScope.current.isOpen||abort.signal.aborted)return;
      if(file)unitPolicyObserver.current?.({phase:'confirmed',projectId,file:{...file},signal:context.lease.signal});
      const state=receipt.current as {policyMatches:boolean};
      if(state.policyMatches&&table==='building_quantity_objects')refreshWallsAfterUnitChange.current=context.sourceKey;
      setUnitNotice(state.policyMatches&&table==='building_quantity_objects'?'单位已确认，已发起墙体候选重新读取。':state.policyMatches?'单位已确认，请重新读取量测并选择对象计算。':'本次确认已完成，但当前单位策略已有变化，请重新检查并读取。');setUnitPhase('confirmed');setUnitInspection(undefined);setUnitChoice('');setUnitReason('');setUnitRevision(value=>value+1);
    }catch(failure){if(unitSession.current===context&&context.lease.isCurrent()&&latestScope.current.sourceKey===context.sourceKey){const unresolved=Boolean(context.client.pending()),storageFailure=failure instanceof Error&&/recovery storage/i.test(failure.message);setUnitPhase(unresolved?'unknown':'idle');setUnitNotice(unresolved?'本次确认的提交结果尚未确认。请查询原请求状态，勿重复提交。':storageFailure?'浏览器无法保存本次恢复记录，单位确认尚未提交。请恢复浏览器存储后再试。':'单位确认未完成，请重新检查图纸单位和权限。');if(!unresolved)setBusy(false);}}
  }
  useLayoutEffect(()=>{
    rawExportLifetime.current.abort();
    const rawScope=new AbortController();rawExportLifetime.current=rawScope;
    setReviewSourceHandle(undefined);setWallReviewOpen(false);setWallReviewCollapsed(false);setSourceInspection(undefined);setWallFocus(initialWallFocus);
    setExportVerified(false);setHandle(initialHandle??'');setLayer('');setLayoutName('');setQuantityKind(undefined);setEllipseOnly(false);setPageScope({});setMetadata(undefined);setMetadataError('');setExportProgress(undefined);setPage(undefined);setPartialCoverageSource(undefined);setResult(undefined);setSelected(undefined);setError('');resetWallDraft();setBusy(unitBlocked);
    if(!isOpen||!file||unitBlocked)return;
    const context={sourceKey,reader:createCadQuantityReader(projectId,file),abort:undefined as AbortController|undefined};current.current=context;
    const metadataAbort=new AbortController();
    void context.reader.metadata(metadataAbort.signal).then(value=>{if(current.current===context&&latestScope.current.sourceKey===context.sourceKey&&latestScope.current.isOpen&&!metadataAbort.signal.aborted)setMetadata({sourceKey,value});},failure=>{if(current.current===context&&latestScope.current.sourceKey===context.sourceKey&&latestScope.current.isOpen&&!metadataAbort.signal.aborted)setMetadataError(cadQuantityFailureText(failure));});
    const initialFilter=cadSourceHandleFilter(initialHandle??'',true);
    const refreshWalls=refreshWallsAfterUnitChange.current===sourceKey;
    refreshWallsAfterUnitChange.current=undefined;
    if(refreshWalls){
      setTable('building_quantity_objects');
      void readPage('building_quantity_objects',{},0,undefined,initialWallFocus);
    }else if(initialTable){
      setTable(initialTable);
      void readPage(initialTable,{},0,undefined,initialWallFocus);
    }else if(initialFilter){
      setTable('quantity_primitives');
      void readPage('quantity_primitives',{handle:initialFilter,...(rootInsertHandle?{rootInsertHandle}:{})});
    }
    return()=>{rawScope.abort();metadataAbort.abort();context.abort?.abort();if(exportFlight.current?.context===context)exportFlight.current=undefined;void context.reader.dispose();if(current.current===context)current.current=undefined;};
  },[isOpen,projectId,file?.resourceId,file?.fileId,file?.sha256,unitRevision,unitBlocked,authSignal,initialHandle,initialTable,initialWallFocus,rootInsertHandle]);
  function load(offset=0,snapshotId?:string,searchForward=true){
    if(!handleValid)return;
    const scope:CadQuantityScope={
      ...((table==='quantity_primitives'||table==='source_hatch_failures'||table==='dimension_audit')&&handleFilter?{handle:handleFilter}:{}),
      ...(table==='quantity_primitives'&&rootInsertHandle?{rootInsertHandle}:{}),
      ...((table==='quantity_primitives'||table==='building_quantity_objects')&&layer?{layer}:{}),
      ...(table==='quantity_primitives'&&layoutName?{layoutName}:{}),
      ...(table==='quantity_primitives'&&quantityKind?{quantityKind}:{}),
      ...(table==='quantity_primitives'&&ellipseOnly?{entityType:'ELLIPSE'}:{}),
    };
    return readPage(table,scope,offset,snapshotId,searchForward?wallFocus:undefined);
  }
  async function readPage(queryTable:CadQuantityTable,scope:CadQuantityScope,offset=0,snapshotId?:string,focus?:CadWallCandidateFocus){
    const context=current.current;if(!context||context.sourceKey!==sourceKey)return;
    context.abort?.abort();const abort=new AbortController();context.abort=abort;setBusy(true);setError('');setExportVerified(false);setSelected(undefined);setResult(undefined);
    if(!snapshotId)setTotalPages([]);
    try{
      const filter=Object.keys(scope).length?scope:undefined;
      const readSourcePage=(start:number,expectedSnapshot?:string)=>{
        const cached=wallFocus&&queryTable==='building_quantity_objects'&&expectedSnapshot
          ?totalPages.find(page=>page.table===queryTable&&page.page.snapshotId===expectedSnapshot&&page.page.offset===start):undefined;
        return cached?context.reader.revisitWallPage(cached,scope,abort.signal)
          :context.reader.read(queryTable,start,expectedSnapshot,abort.signal,filter);
      };
      let next=await readSourcePage(offset,snapshotId);
      const readPages=[next];
      if(focus&&file&&queryTable==='building_quantity_objects'){
        // Keep each original page intact for calculation and evidence verification.
        while(readPages.length<8&&next.page.nextOffset!==null&&!next.records.some(row=>cadWallCandidateMatchesFocus(row,file.sha256,focus))){
          abort.signal.throwIfAborted();
          next=await readSourcePage(next.page.nextOffset,next.page.snapshotId);
          readPages.push(next);
        }
      }
      if(current.current===context&&latestScope.current.sourceKey===context.sourceKey&&latestScope.current.isOpen&&!abort.signal.aborted){
        setPage(next);setPageScope(scope);
        if(next.table==='building_quantity_objects'||next.table==='source_hatch_failures'||next.table==='dimension_audit'||queryTable==='quantity_primitives'&&(isWholePlanAreaScope(scope)||Array.isArray(scope.handle)&&next.page.totalRows<=scope.handle.length*cadQuantityKinds.length)){
          setTotalPages(previous=>{
            if(!snapshotId)return readPages;
            if(next.page.snapshotId!==snapshotId||previous[0]?.page.snapshotId!==snapshotId)return [];
            const combined=[...previous];
            for(const read of readPages){
              const index=combined.findIndex(item=>item.page.offset===read.page.offset);
              if(index>=0)combined[index]=read;
              else if(combined.at(-1)?.page.nextOffset===read.page.offset)combined.push(read);
              else return [];
            }
            return combined;
          });
        }
        if(next.table==='quantity_coverage'){
          if(next.records.some(isPartialCoverage))setPartialCoverageSource(context.sourceKey);
          else if(next.coverage.complete===true&&next.records.length)setPartialCoverageSource(undefined);
        }
      }
    }
    catch(failure){if(current.current===context&&latestScope.current.sourceKey===context.sourceKey&&latestScope.current.isOpen&&!abort.signal.aborted){setPage(undefined);setTotalPages([]);setError(cadQuantityFailureText(failure));}}
    finally{if(current.current===context&&latestScope.current.sourceKey===context.sourceKey&&latestScope.current.isOpen&&!abort.signal.aborted)setBusy(false);}
  }
  async function calculate(){
    const context=current.current;if(!context||context.sourceKey!==sourceKey||!page||!selected||!declarations)return;
    context.abort?.abort();const abort=new AbortController();context.abort=abort;setBusy(true);setError('');setResult(undefined);
    try{const next=await context.reader[page.table==='quantity_primitives'?'calculateSourceLine':'calculate'](page,selected,declarations,rule,abort.signal);if(current.current===context&&latestScope.current.sourceKey===context.sourceKey&&latestScope.current.isOpen&&!abort.signal.aborted)setResult(next);}
    catch(failure){if(current.current===context&&latestScope.current.sourceKey===context.sourceKey&&latestScope.current.isOpen&&!abort.signal.aborted)setError(cadQuantityFailureText(failure));}
    finally{if(current.current===context&&latestScope.current.sourceKey===context.sourceKey&&latestScope.current.isOpen&&!abort.signal.aborted)setBusy(false);}
  }
  function cancelExport(){const flight=exportFlight.current;if(!flight)return;flight.abort.abort();exportFlight.current=undefined;if(current.current===flight.context){if(flight.context.abort===flight.abort)flight.context.abort=undefined;setBusy(false);setExportProgress(undefined);}}
  function closeDialog(){unitSession.current?.abort?.abort();rawExportLifetime.current.abort();cancelExport();current.current?.abort?.abort();setBusy(false);setExportProgress(undefined);onClose();}
  function clearScopeResults(){setExportVerified(false);cancelExport();current.current?.abort?.abort();setPage(undefined);setTotalPages([]);setPageScope({});setSelected(undefined);setResult(undefined);setError('');setBusy(false);}
  function changeHandle(value:string){clearScopeResults();setHandle(value.trim().toUpperCase());}
  function changeScope(field:'layer'|'layoutName',value:string){clearScopeResults();if(field==='layer')setLayer(value);else setLayoutName(value);}
  function readPlanArea(layer:string){
    if(rootInsertHandle||busy||unitBlocked||!metadata?.layers.includes(layer))return;
    clearScopeResults();setHandle('');setLayoutName('');setEllipseOnly(false);
    setTable('quantity_primitives');setLayer(layer);setQuantityKind('area');
    void readPage('quantity_primitives',{layer,quantityKind:'area'});
  }
  function changeTable(value:CadQuantityTable){clearScopeResults();setHandle('');setLayer('');setLayoutName('');setQuantityKind(undefined);setEllipseOnly(false);setTable(value);}
  function openWallReview(row:Record<string,string>){
    setWallReviewOpen(true);setWallReviewCollapsed(false);
    if(selected===row)return;
    setSelected(row);setResult(undefined);setReviewSourceHandle(undefined);
    resetWallDraft();
  }
  function openAndReadTable(value:CadQuantityTable){
    if(busy||unitBlocked)return;
    changeTable(value);void readPage(value,{});
  }
  async function exportEvidence(){
    const context=current.current;if(!context||context.sourceKey!==sourceKey||!page||!file||busy||exportFlight.current)return;
    const selectedIndex=selected?page.records.indexOf(selected):-1;
    const wallReviewDraft=selectedIndex>=0?exportWallReviewDraft(reviewDraft,page,selectedIndex,wallAssessment,
      result?(calculation?.candidateQuantity!=null?'candidate_calculated':'requires_review'):undefined):undefined;
    const abort=new AbortController(),flight={context,abort};context.abort?.abort();context.abort=abort;exportFlight.current=flight;setBusy(true);setError('');setExportVerified(false);setExportProgress({completed:0,total:page.records.length,bytes:0});
    try{const prepared=await context.reader.hydrateExport(page,abort.signal,progress=>{if(current.current===context&&latestScope.current.sourceKey===context.sourceKey&&latestScope.current.isOpen&&!abort.signal.aborted)setExportProgress(progress);});
      if(current.current!==context||latestScope.current.sourceKey!==context.sourceKey||!latestScope.current.isOpen||abort.signal.aborted||exportFlight.current!==flight)return;
      let wallCandidateReview;
      if(prepared.page.table==='building_quantity_objects'){
        const readPages=totalPages.includes(page)?totalPages:[page];
        const reviewedPages:CadQuantityPage[]=[];
        for(const readPage of readPages){
          const verified=readPage===page?prepared:await context.reader.hydrateExport(readPage,abort.signal);
          if(current.current!==context||latestScope.current.sourceKey!==context.sourceKey||!latestScope.current.isOpen||abort.signal.aborted||exportFlight.current!==flight)return;
          reviewedPages.push(verified.page);
        }
        wallCandidateReview={
          scope:'read_pages',pages:reviewedPages,
          sourceSha256:file.sha256,querySnapshotId:page.page.snapshotId,
          queriedRowCount:page.page.totalRows,
          reviewedRowCount:reviewedPages.reduce((sum,item)=>sum+item.records.length,0),
          physicalWallInventoryComplete:false,
          ...cadWallCandidateOverlapReview(reviewedPages.flatMap(item=>item.records)),
        };
      }
      if (prepared.page.table==='source_hatch_failures') {
        downloadCadFile(`${file.name}.hatch-failures.${prepared.page.page.offset}.json`,JSON.stringify({
          schema:'cad-source-hatch-failure-export.v1',page:prepared.page,evidenceDelivery:prepared.evidenceDelivery,
          quantityEligible:false,professionalQuantityApproved:false,
        },null,2),'application/json');
      } else if (prepared.page.table==='dimension_audit') {
        downloadCadFile(`${file.name}.dimension-audit.${prepared.page.page.offset}.json`,JSON.stringify({
          schema:'cad-dimension-audit-export.v1',page:prepared.page,evidenceDelivery:prepared.evidenceDelivery,quantityEligible:false,
        },null,2),'application/json');
      } else {
        downloadCadFile(`${file.name}.quantities.json`,JSON.stringify({projectId,file,scope:pageScope,page:prepared.page,result:result??null,evidenceDelivery:prepared.evidenceDelivery,
          ...(wallReviewDraft?{wallReviewDraft}:{}),
          ...(wallCandidateReview?{wallCandidateReview}:{})},null,2),'application/json');
        setExportVerified(prepared.evidenceDelivery.complete===true&&prepared.page.records.length>0);
      }
    }catch(failure){if(current.current===context&&latestScope.current.sourceKey===context.sourceKey&&latestScope.current.isOpen&&!abort.signal.aborted)setError(cadQuantityFailureText(failure));}
    finally{if(exportFlight.current===flight){exportFlight.current=undefined;if(current.current===context&&latestScope.current.sourceKey===context.sourceKey&&latestScope.current.isOpen){setBusy(false);setExportProgress(undefined);}}}
  }
  const handleFilter=cadSourceHandleFilter(handle,table==='quantity_primitives');
  const handleValid=handleFilter!==null&&(!rootInsertHandle||table!=='quantity_primitives'||typeof handleFilter==='string');
  const deferredEvidence=page?.table==='quantity_primitives'&&page.records.some(row=>typeof row.evidenceJson!=='string');
  const totalPageIndex=page?totalPages.indexOf(page):-1;
  const previousQuantityPage=totalPageIndex>0?totalPages[totalPageIndex-1]:undefined;
  const totalStart=page?.table==='quantity_primitives'&&totalPageIndex>=0&&partialCoverageSource!==sourceKey?totalPages[0]:undefined;
  const selectionTotals=totalStart?cadSelectedQuantityTotals(totalStart,pageScope,totalPages.slice(1)):[];
  const planArea=page?.table==='quantity_primitives'?planAreaLayer(pageScope):undefined;
  const planAreaTotal=totalStart&&planArea&&isWholePlanAreaScope(pageScope)
    ?cadPlacedPolylineAreaTotal(totalStart,planArea.layer,totalPages.slice(1)):undefined;
  const visibleFields=page?.fields.filter(field=>columns[table].includes(field.name))??[];
  const wallReviewPages=page?.table==='building_quantity_objects'&&totalPageIndex>=0?totalPages:undefined;
  const standaloneWallPage=page?.table==='building_quantity_objects'&&totalPageIndex<0?page:undefined;
  const {overlappingWallSegments,wallSegmentCounts,wallMeasurements,wallConflictSummary}=useMemo(()=>{
    const pages=wallReviewPages??(standaloneWallPage?[standaloneWallPage]:[]);
    const rows=pages.flatMap(item=>item.records);
    const wallSegmentCounts=new Map<string,number>();
    const wallMeasurements=new Map(rows.map(row=>{
      const segments=wallSourceSegments(row);
      for(const {key} of segments)wallSegmentCounts.set(key,(wallSegmentCounts.get(key)??0)+1);
      const measurement=wallMeasurement(row.rawMeasurementJson);
      const review=measurement?.wallReview;
      return [row,{segments,text:measurementText(measurement),scope:review?.sourceScope,
        handles:[review?.primaryHandle,review?.secondaryHandle].filter((handle):handle is string=>typeof handle==='string'&&cadSourceFocusHandle.test(handle))}];
    }));
    const overlappingWallSegments=cadOverlappingWallSegments(rows);
    let reviewed=0, overlapping=0, reusedOnly=0;
    for(const row of rows){
      if(row.sourceTable!=='walls')continue;
      reviewed++;
      const segments=wallMeasurements.get(row)?.segments??[];
      if(segments.some(({key})=>overlappingWallSegments.has(cadWallOverlapKey(row,key))))overlapping++;
      else if(segments.some(({key})=>(wallSegmentCounts.get(key)??0)>1))reusedOnly++;
    }
    return {overlappingWallSegments,wallSegmentCounts,wallMeasurements,wallConflictSummary:{reviewed,overlapping,reusedOnly}};
  },[standaloneWallPage,wallReviewPages]);
  const openingLayout=selected&&page?cadWallOpeningLayout(page.table,selected):undefined;
  function locateReviewEvidence(handle:string,contextHandles:readonly string[]=[]){
    if(!file||!onLocateEntity||busy||unitBlocked||!cadSourceFocusHandle.test(handle))return;
    setReviewSourceHandle(cadSourceFocusLabel(handle,contextHandles));
    if(contextHandles.length)onLocateEntity(file,handle,undefined,true,contextHandles);
    else onLocateEntity(file,handle,undefined,true);
  }
  function locateOpeningEvidence(handle:string){
    const wallHandles=selected&&openingLayout?.toLowerCase()==='model'
      ?page?.table==='quantity_primitives'?[selected.handle]:wallMeasurements.get(selected)?.handles??[]
      :[];
    const context=[...new Set(wallHandles.filter(value=>cadSourceFocusHandle.test(value)).map(value=>value.toUpperCase()))]
      .filter(value=>value!==handle.toUpperCase());
    locateReviewEvidence(handle,context);
  }
  function locateWallConflict(row:Record<string,string>,segment:CadWallSourceSegment){
    if(!file||!onLocateEntity||busy||unitBlocked||!segment.points||!cadSourceFocusHandle.test(segment.handle))return;
    const competitors:CadWallSourceSegment[]=[];
    for(const [other,evidence] of wallMeasurements){
      if(other.objectId!==row.objectId)competitors.push(...evidence.segments);
    }
    const ranges=cadWallCandidateConflictRanges(segment,competitors);
    if(!ranges.length)return;
    setReviewSourceHandle(cadSourceFocusLabel(segment.handle));
    onLocateEntity(file,segment.handle,undefined,true,undefined,segment.points,ranges);
  }
  function inspectSource(kind:'area'|'pipeline',handle:string,target?:'text',contextHandles:readonly string[]=[]){
    if(!file||!onLocateEntity||unitBlocked||!/^[A-F0-9]{1,16}$/iu.test(handle))return;
    setSourceInspection({kind,handle:handle.toUpperCase(),target});
    if(contextHandles.length)onLocateEntity(file,handle,undefined,true,contextHandles);
    else onLocateEntity(file,handle,undefined,true);
  }
  function inspectHatchFailure(row:Record<string,string>){
    if(!file||unitBlocked||busy||page?.table!=='source_hatch_failures'||!page.records.includes(row))return;
    const originalHandle=row.handle??'';
    const handle=onLocateEntity&&row.containerType==='layout'&&row.containerName?.toLowerCase()==='model'&&/^[A-F0-9]{1,16}$/iu.test(originalHandle)
      ?originalHandle.toUpperCase():undefined;
    setSourceInspection({kind:'hatch',handle,row});
    if(handle)onLocateEntity?.(file,handle,undefined,true);
  }
  function wallMeasurementCell(row:Record<string,string>,showLocate=false){
    const review=wallMeasurements.get(row);
    const segments=review?.segments??[];
    const scope=review?.scope;
    const canLocate=showLocate&&file&&onLocateEntity&&scope?.containerType==='layout'&&
      typeof scope.containerName==='string'&&scope.containerName.toLowerCase()==='model';
    const [first,second]=segments;
    const sameSource=first&&second&&first.handle.toUpperCase()===second.handle.toUpperCase();
    const canLocatePair=canLocate&&first&&second&&!sameSource&&
      [first.handle,second.handle].every(handle=>/^[A-F0-9]{1,16}$/iu.test(handle));
    return <><span title={row.rawMeasurementJson}>{review?.text??'请查看完整来源依据'}</span>
    {sameSource?<div><Tag minimal intent="warning">同一图元的两条边</Tag>{showLocate?<p>请结合原图确认这两条边是否属于实体墙。柜体和其他轮廓也可能包含平行边。</p>:null}</div>:null}
    {segments.length?<ul style={{margin:'4px 0',paddingInlineStart:18}}>
      {segments.map(segment=>{const {key,handle,index,points}=segment,overlapping=overlappingWallSegments.has(cadWallOverlapKey(row,key));return <li key={key}>{handle} · 线段索引 {index}{overlapping?'（已读候选在此重叠）':(wallSegmentCounts.get(key)??0)>1?'（已读候选共用）':''}
        {canLocate&&!sameSource&&/^[A-F0-9]{1,16}$/iu.test(handle)?<Button small minimal icon="locate" text="定位来源图元"
          aria-label={`在原图定位 ${handle}`} disabled={busy||unitBlocked}
          onClick={()=>locateReviewEvidence(handle)}/>:null}
        {canLocate&&overlapping&&points&&cadSourceFocusHandle.test(handle)?<Button small minimal icon="locate" text="定位重叠区间" disabled={busy||unitBlocked}
          onClick={()=>locateWallConflict(row,segment)}/>:null}
      </li>;})}
    </ul>:null}
    {canLocate&&sameSource&&cadSourceFocusHandle.test(first.handle)?<Button small icon="locate" text="定位共同来源图元"
      onClick={()=>locateReviewEvidence(first.handle)} disabled={busy||unitBlocked}/>:null}
    {canLocatePair?<Button small icon="locate" text="同时定位两条墙线" disabled={busy||unitBlocked}
      onClick={()=>locateReviewEvidence(first.handle,[second.handle])}/>:null}</>;
  }
  async function locateRootInsert(row:Record<string,string>,memberHandle?:string){
    const context=current.current;
    if(!context||!page||!file||!onLocateEntity||busy)return;
    context.abort?.abort();
    const abort=new AbortController();context.abort=abort;setBusy(true);setError('');
    const currentRequest=()=>current.current===context&&latestScope.current.sourceKey===context.sourceKey&&latestScope.current.isOpen&&!abort.signal.aborted;
    try{
      const handle=await context.reader.resolveRootInsertHandle(page,row,abort.signal);
      if(currentRequest()){closeDialog();if(memberHandle)onLocateEntity(file,handle,memberHandle);else onLocateEntity(file,handle);}
    }catch(failure){if(currentRequest())setError(cadQuantityFailureText(failure));}
    finally{if(currentRequest())setBusy(false);}
  }
  function sourceHandleCell(row:Record<string,string>,keepReview=false){
    const handle=row.handle??'';
    if(onLocateEntity&&file&&cadQuantityHasRootInsert(row)){
      const memberHandle=row.quantityScope==='inserted_block_definition_geometry'&&/^[A-F0-9]{1,16}$/u.test(handle)?handle:undefined;
      return <><span>{handle}</span><Button small minimal icon="locate" text={memberHandle?"定位块内图元":"定位外层块"} disabled={busy}
        title={memberHandle?"如有多个同句柄放置位置，将定位外层块":undefined}
        onClick={()=>void locateRootInsert(row,memberHandle)}/></>;
    }
    if(!onLocateEntity||!file||row.quantityScope!=='placed_entity'||row.containerType!=='layout'||
      row.containerName?.toLowerCase()!=='model'||row.sourceInstanceEntityId!==''||!(/^[A-F0-9]{1,16}$/u.test(handle)))return handle;
    return <Button small minimal icon="locate" text={handle} aria-label={`在原图定位 ${handle}`} disabled={busy}
      onClick={()=>{
        if(keepReview){locateReviewEvidence(handle);return;}
        closeDialog();onLocateEntity(file,handle);
      }}/>;
  }
  const hatchDiagnostics=table==='source_hatch_failures';
  const modelHatchHandles=page?.table==='source_hatch_failures'
    ? [...new Set(page.records.filter(row=>row.containerType==='layout'&&row.containerName?.toLowerCase()==='model'
      &&cadSourceFocusHandle.test(row.handle??'')).map(row=>row.handle!.toUpperCase()))] : [];
  const [hatchBatchHandle,...hatchBatchContext]=modelHatchHandles.slice(0,cadSourceFocusMaxHandles);
  const hatchBatchActive=hatchBatchHandle!==undefined&&reviewSourceHandle===cadSourceFocusLabel(hatchBatchHandle,hatchBatchContext);
  const dimensionAudit=table==='dimension_audit';
  const sourceDiagnostics=hatchDiagnostics||dimensionAudit;
  const wallReview=page?.table==='building_quantity_objects'?page.coverage.wallReview:undefined;
  const wallsNeedUnits=wallReview!==null&&typeof wallReview==='object'&&'unitSource' in wallReview&&wallReview.unitSource==='unknown'
    &&'scaleToMeters' in wallReview&&wallReview.scaleToMeters===null;
  const calculation=result?.calculation&&typeof result.calculation==='object'?result.calculation as Record<string,unknown>:undefined;
  const substitution=result?.substitution&&typeof result.substitution==='object'?result.substitution as Record<string,unknown>:undefined;
  const openingAreas=new Map<string,string>();
  const openingSourceEvidence=new Map<string,{label:string;modelHandle?:string;hingeDistance?:string;projection?:CadWallOpeningSpanProjection}>();
  if(Array.isArray(substitution?.openingItems)){
    for(const item of substitution.openingItems){
      if(item&&typeof item.id==='string'){
        if(typeof item.areaM2==='string')openingAreas.set(item.id,item.areaM2);
        if(item.sourceHandleStatus==='source_insert_area_candidate'||item.sourceHandleStatus==='source_insert_area_unavailable'){
          const matched=item.sourceHandleStatus==='source_insert_area_candidate';
          openingSourceEvidence.set(item.id,{label:matched?'原图洞口面积已核对':'原图洞口面积待核',
            modelHandle:matched&&typeof item.sourceHandle==='string'&&cadSourceFocusHandle.test(item.sourceHandle)?item.sourceHandle:undefined});
          continue;
        }
        const evidence=item.sourceCandidateEvidence;
        const status=evidence?.status;
        if(typeof status==='string'&&Object.hasOwn(openingSourceLabels,status)){
          const modelHandle=status==='matched_candidate'&&evidence.layout?.toLowerCase()==='model'&&
            typeof item.sourceHandle==='string'&&cadSourceFocusHandle.test(item.sourceHandle)?item.sourceHandle:undefined;
          const distance=evidence.hingeToWallSpan;
          const hingeDistance=distance?formatOpeningDistance(distance):undefined;
          const projection=isCadWallOpeningSpanProjection(evidence.projection)?evidence.projection:undefined;
          openingSourceEvidence.set(item.id,{label:openingSourceLabels[status]!,modelHandle,hingeDistance,projection});
        }
      }
    }
  }
  const reviewMessages=cadDeclaredWallReviewMessages(result);
  const incompleteCoverage=table==='quantity_coverage'?page?.records.filter(isPartialCoverage)??[]:[];
  const wallCoverageLimits=wallCoverageLimitMessages(page);
  const incompleteHatch=incompleteCoverage.some(row=>hasCoverageReason(row,'incomplete_hatch_boundary'));
  const incompleteEllipse=incompleteCoverage.some(row=>hasCoverageReason(row,'ellipse_parameter_span_exceeds_turn'));
  const inspectionStatus=file&&reportedFocus?.fileKey===cadProjectDrawingIdentity(file)&&reportedFocus.sourceSha256===file.sha256&&
    reportedFocus.handle.toUpperCase()===sourceInspection?.handle ?sourceFocusFeedback?.status:undefined;
  const listTitle=sourceInspection?.kind==='area'?(sourceInspection.target==='text'?'面积候选原图文字复核':'闭合面积原图复核'):sourceInspection?.kind==='pipeline'?(sourceInspection.target==='text'?'管线规格原图标注复核':'管线原图复核')
    :sourceInspection?.kind==='hatch'?'填充边界异常复核':inline?'量测与算量':'二维源文件量测与算量';
  const quantityPanel = <div className="bp6-dialog cad-source-quantities-dialog" role={inline?'region':'dialog'} aria-modal={inline?undefined:!sourceInspection}
          onKeyDown={inline?event=>event.stopPropagation():undefined}
          aria-labelledby={`${fieldId}-source-quantity-title`}>
          <header className="bp6-dialog-header">
            <h2 ref={sourceDialogTitle} className="bp6-heading" tabIndex={-1} id={`${fieldId}-source-quantity-title`}>{listTitle}</h2>
            <Button small minimal icon="cross" className="bp6-dialog-close-button" aria-label="关闭量测与算量" onClick={closeDialog}/>
          </header>
          <DialogBody className="cad-source-quantities-body">
    {sourceInspection?.handle?<p className="cad-wall-review-focus" role="status">
      {reviewFocusLabels[inspectionStatus??'loading']} · {sourceInspection.handle}
    </p>:null}
    {sourceInspection?.kind==='hatch'?<section aria-label="填充异常依据">
      <Callout intent="warning" title="核对原图边界">
        {hatchReviewChecks[cadHatchReviewCheckByReason[cadHatchReasonKey(sourceInspection.row.failureCode??sourceInspection.row.failureReason??'')]]}
      </Callout>
      <dl>
        <dt>原图句柄</dt><dd>{sourceInspection.row.handle||'未提供'}</dd>
        <dt>来源位置</dt><dd>{[sourceInspection.row.containerName,sourceInspection.row.layer].filter(Boolean).join(' · ')||'未提供'}</dd>
        <dt>解析记录</dt><dd>{sourceInspection.row.failureReason||'未提供'}</dd>
      </dl>
      {!sourceInspection.handle?<p>此记录需要结合所在布局或块定义复核。</p>:null}
    </section>:null}
    <div hidden={!!sourceInspection}>
    {file?<><p>{file.name}</p><details><summary>来源核验</summary><code style={{overflowWrap:'anywhere'}}>SHA-256 {file.sha256}</code></details></>:null}
    {file&&/\.(dwg|dxf)$/i.test(file.name)?<details ref={attachUnitDetails} aria-label="图纸单位确认"><summary>核对图纸单位</summary>
      <p>保留原文件坐标与单位声明。确认只针对当前来源文件；更改后须重新读取量测和计算。</p>
      {unitPhase==='restoring'?<p role="status" aria-label="单位恢复检查">正在核对未完成的单位确认记录…</p>:null}
      <Button text="检查原图单位" disabled={!authAvailable||unitBusy||unitBlocked} loading={unitPhase==='checking'} onClick={()=>void inspectUnits()}/>
      {unitInspection?<><p>原图单位：{sourceUnitText(unitInspection.native.nativeInsUnits)}；{unitInspection.currentOverride?`本图项目声明：${sourceUnitText(String(unitInspection.currentOverride.unitsCode))}`:'尚无本图专属单位声明'}。</p>
        {unitInspection.native.unitConflictDetected==='true'?<Callout intent="warning">原图单位存在冲突，需先复核来源声明；本入口不会解除该冲突。</Callout>:null}
        {!unitInspection.canConfirm?<p>当前来源或权限不支持在此确认单位。</p>:null}
        <FormGroup label="明确选择原图坐标单位" labelFor={`${fieldId}-source-unit`}><HTMLSelect id={`${fieldId}-source-unit`} value={unitChoice} disabled={unitBusy||unitBlocked||!unitInspection.canConfirm} onChange={event=>setUnitChoice(event.currentTarget.value)}><option value="">请选择，不自动推定</option>{CAD_DRAWING_UNIT_SYMBOLS.slice(1).map((label,index)=><option key={index+1} value={index+1}>{label}</option>)}</HTMLSelect></FormGroup>
        <FormGroup label="单位确认依据" labelFor={`${fieldId}-source-unit-reason`}><TextArea id={`${fieldId}-source-unit-reason`} value={unitReason} maxLength={2000} rows={2} fill disabled={unitBusy||unitBlocked||!unitInspection.canConfirm} onChange={event=>setUnitReason(event.currentTarget.value)}/></FormGroup>
        <Button text="确认本图单位并重新读取" disabled={unitBusy||unitBlocked||!unitInspection.canConfirm||!unitInspection.unknownSource||unitInspection.native.unitConflictDetected!=='false'||!unitChoice||!unitReason.trim()} loading={unitPhase==='confirming'} onClick={()=>void confirmUnits()}/>
      </>:null}
      {unitPhase==='unknown'?<Button text="查询本次确认状态" onClick={()=>void confirmUnits(true)}/>:null}
      {unitNotice?<Callout role="status" intent={unitPhase==='unknown'?'warning':'none'}>{unitNotice}</Callout>:null}
    </details>:null}
    <Callout>几何量测按原图单位和解析覆盖情况读取。墙计算须填写采用依据、墙高和扣减；结果为待复核候选量。</Callout>
    </div>
    {!sourceInspection&&inline&&file&&isOpen&&!unitBlocked&&authSignal&&onLocateEntity&&/\.(dwg|dxf)$/iu.test(file.name)?
      <CadHvacDuctReview key={JSON.stringify(['hvac',sourceKey,unitRevision])} projectId={projectId} file={file} pins={rawExportPins}
        signal={authSignal} scopeSignal={rawExportLifetime.current.signal}
        onLocate={(primary,context)=>onLocateEntity(file,primary,undefined,true,context)}/>:null}
    <div hidden={!!sourceInspection&&sourceInspection.kind!=='pipeline'}>
      {file&&isOpen&&!unitBlocked&&authSignal&&!authSignal.aborted?<CadPipelineQuantities key={JSON.stringify(['pipeline',sourceKey,unitRevision])} projectId={projectId} file={file} signal={authSignal} directory={metadata}
        onLocate={onLocateEntity?handle=>inspectSource('pipeline',handle):undefined} onLocateText={onLocateEntity?handle=>inspectSource('pipeline',handle,'text'):undefined}/>:null}
    </div>
    <div hidden={!!sourceInspection&&sourceInspection.kind!=='area'}>
      {file&&isOpen&&!unitBlocked&&authSignal&&!authSignal.aborted?<CadAreaQuantities key={JSON.stringify(['areas',sourceKey,unitRevision])} projectId={projectId} file={file} signal={authSignal}
        onLocate={onLocateEntity?handle=>inspectSource('area',handle):undefined} onLocateText={onLocateEntity?handle=>inspectSource('area',handle,'text'):undefined}
        onLocateFrame={onLocateEntity?([handle,...edges])=>{if(handle)inspectSource('area',handle,undefined,edges);}:undefined}
        onLocateBoundary={onLocateEntity?(boundary,scope)=>onLocateEntity(file,'',undefined,true,undefined,undefined,undefined,boundary,scope):undefined}/>:null}
    </div>
    <div hidden={!!sourceInspection}>
    <div className="cad-source-quantities-toolbar"><HTMLSelect aria-label="量测内容" value={table} options={cadQuantityTables.map(value=>({value,label:titles[value]}))} onChange={event=>changeTable(event.currentTarget.value as CadQuantityTable)}/>
      <Button text="读取 MCP 量测" onClick={()=>void load()} disabled={!file||busy||unitBlocked||!handleValid||Boolean(layer&&(!metadata||!metadata.layers.includes(layer))||layoutName&&(!metadata||!metadata.layouts.includes(layoutName)))} loading={busy}/>{busy?<Spinner size={18}/>:null}</div>
    {table==='quantity_primitives'?<div role="group" aria-label="量测范围" style={{display:'flex',gap:12,flexWrap:'wrap'}}>
      {!rootInsertHandle?planAreaLayers.filter(item=>metadata?.layers.includes(item.layer)).map(item=>
        <Button key={item.layer} small icon="area-of-interest" text={item.button} disabled={busy||unitBlocked}
          onClick={()=>readPlanArea(item.layer)}/>):null}
      <FormGroup label="数量类型"><HTMLSelect aria-label="数量类型" value={quantityKind??''} onChange={event=>{clearScopeResults();setQuantityKind(cadQuantityKinds.find(kind=>kind===event.currentTarget.value));}} options={[{value:'',label:'全部类型'},...cadQuantityKinds.map(value=>({value,label:displayedValues.quantityKind?.[value]??value}))]}/></FormGroup>
      <FormGroup label="原图图层"><HTMLSelect aria-label="原图图层" value={layer} disabled={!metadata} onChange={event=>changeScope('layer',event.currentTarget.value)}><option value="">全部图层</option>{metadata?.layers.map(name=><option key={name} value={name}>{name}</option>)}</HTMLSelect></FormGroup>
      <FormGroup label="原图布局"><HTMLSelect aria-label="原图布局" value={layoutName} disabled={!metadata} onChange={event=>changeScope('layoutName',event.currentTarget.value)}><option value="">不限来源容器</option>{metadata?.layouts.map(name=><option key={name} value={name}>{name}</option>)}</HTMLSelect></FormGroup>
      {!metadata?<p role="status">{metadataError?'图层与布局目录未就绪，仍可按句柄或不限定范围读取。':'正在读取同源图层与布局目录，仍可按句柄读取。'}</p>:null}
      <p>图块按其实际放置布局筛选，不以块名称判断布局。范围内记录不代表全图完整工程量。</p>
    </div>:table==='building_quantity_objects'?<FormGroup label="墙体主边图层" helperText="筛选主边所在的原图图层，配对的另一条边可以来自其他图层。">
      <HTMLSelect aria-label="墙体主边图层" value={layer} disabled={!metadata} onChange={event=>changeScope('layer',event.currentTarget.value)}>
        <option value="">全部图层</option>{metadata?.layers.map(name=><option key={name} value={name}>{name}</option>)}
      </HTMLSelect>
    </FormGroup>:!sourceDiagnostics?<p role="status">{table==='quantity_coverage'?'全源解析覆盖：不应用图层、布局或句柄筛选。':'当前表不支持图层与布局范围筛选，读取该表的全部来源。'}</p>:null}
    {table==='quantity_primitives'||sourceDiagnostics?<FormGroup label="原图句柄" helperText={handleValid?(sourceDiagnostics?'留空读取全部；也可输入一个十六进制句柄。':'留空读取全部，或输入最多 20 个句柄，用逗号分隔。'):'每个句柄须为 1 至 16 位十六进制字符，并符合当前表的数量限制。'} intent={handleValid?'none':'warning'}><InputGroup aria-label="原图句柄" placeholder="例如 8BF8D" value={handle} onChange={event=>changeHandle(event.currentTarget.value)}/></FormGroup>:null}
    {deferredEvidence&&!exportVerified?<p role="status">当前页量测已读取；详细几何依据将在导出时完整读取与校验。</p>:null}
    {exportVerified?<p role="status">{"\u672c\u9875\u5b8c\u6574\u4f9d\u636e\u5df2\u6821\u9a8c"}</p>:null}
    {exportProgress?<div role="status" aria-label="完整依据读取进度">正在读取完整依据：{exportProgress.completed} / {exportProgress.total} · {Math.ceil(exportProgress.bytes/1024)} KiB <Button small text="取消读取依据" onClick={cancelExport}/></div>:null}
    {error?<Callout intent="danger" role="alert">{error}<p>检查文件权限、解析服务、单位与来源是否改变，再重新读取。</p></Callout>:null}
    {hatchDiagnostics?<Callout className="cad-hatch-review-intro" intent="warning" title="填充边界待复核">
      <p>失败对象不计入面积。请结合源对象序号、图层和所在布局或块定义核对。</p>
      <Button small minimal icon="arrow-left" text="返回解析覆盖情况" disabled={busy||unitBlocked} onClick={()=>openAndReadTable('quantity_coverage')}/>
    </Callout>:null}
    {dimensionAudit?<Callout>比较原图标注数字与原生测量值。块内尺寸按块定义的坐标比较，复核时需结合插入比例。</Callout>:null}
    {table==='quantity_primitives'&&ellipseOnly?<p role="status">仅显示椭圆量测。异常记录的原始参数可在导出的依据中查看。 <Button small text="清除椭圆筛选" onClick={()=>{clearScopeResults();setEllipseOnly(false);}}/></p>:null}
    {table==='quantity_primitives'&&rootInsertHandle?<p role="status">
      外层块 {rootInsertHandle} 内的同句柄量测，可包含多个嵌套放置或阵列单元。
    </p>:null}
    {planArea?<p>{planArea.note}</p>:null}
    {planArea&&planAreaTotal!==undefined?<Callout title={planArea.total} aria-label={planArea.total}>
      {displayedValue('normalizedValue',String(planAreaTotal))} {displayedValue('normalizedUnit','m2')}
    </Callout>:null}
    {selectionTotals.length>0?<Callout aria-label="所选图元量测合计" title="所选图元量测合计">
      <p>{selectionTotals.map(({kind,unit,total})=>`${displayedValue('quantityKind',kind)} ${displayedValue('normalizedValue',String(total))} ${displayedValue('normalizedUnit',unit)}`).join(' · ')}</p>
      <p>按所选图元逐条相加，重叠部分可能重复计入。</p>
    </Callout>:null}
    {page?<><p>{page.records.length?`当前页 ${page.page.offset+1}–${page.page.offset+page.records.length} / ${page.page.totalRows} 条`:dimensionAudit?'当前筛选未返回尺寸偏差记录':hatchDiagnostics?'当前页没有填充失败记录':'当前页没有量测记录'}；{sourceDiagnostics?(page.page.nextOffset===null?'已到末页':'还有后续记录'):page.coverage.complete===true?'本次查询已返回全部记录':'仍有后续记录或覆盖限制'}。</p>
      {focusedWalls?<div className="cad-source-quantities-toolbar">
        <span role="status">原图 {focusedWalls.handles.join(' / ')} · 本页匹配 {displayedRows?.length??0} 条候选{!displayedRows?.length&&page.page.nextOffset!==null?'，可继续查找':''}。</span>
        <Button small minimal text="显示本页全部候选" disabled={busy} onClick={()=>setWallFocus(undefined)}/>
      </div>:null}
      {wallCoverageLimits.length?<Callout intent="warning" title="墙体候选覆盖受限">
        <ul>{wallCoverageLimits.map(message=><li key={message}>{message}</li>)}</ul>
        <p>翻完候选页面后，仍可能有未返回的墙线配对。</p>
      </Callout>:null}
      {incompleteCoverage.length?<Callout intent="warning" title="全图量测存在缺项" role="status" aria-label="量测覆盖提示">
        {incompleteHatch?<p>检测到填充边界不完整，部分面积无法计算。请检查填充边界并确认单位后重新读取。</p>:null}
        {incompleteEllipse?<p>原图包含参数跨度超过一周的椭圆，相关长度需复核，未按整椭圆计算面积。</p>:null}
        {!incompleteHatch&&!incompleteEllipse?<p>原图解析或量测覆盖不完整，请查看覆盖限制并复核缺项。</p>:null}
        <p>当前记录不能作为全图完整工程量。已读取的量测和原始覆盖依据仍可导出。</p>
        {incompleteHatch?<Button small text="查看填充失败明细" disabled={busy||unitBlocked} onClick={()=>openAndReadTable('source_hatch_failures')}/>:null}
        {incompleteEllipse?<Button small text="查看椭圆量测" disabled={busy||unitBlocked} onClick={()=>{changeTable('quantity_primitives');setEllipseOnly(true);void readPage('quantity_primitives',{entityType:'ELLIPSE'});}}/>:null}
      </Callout>:null}
      {hatchDiagnostics&&onLocateEntity&&hatchBatchHandle&&hatchBatchContext.length>0?<div className="cad-source-quantities-toolbar">
        <Button small outlined icon="locate" disabled={busy||unitBlocked}
          text={modelHatchHandles.length>cadSourceFocusMaxHandles?`定位本页前 ${cadSourceFocusMaxHandles} 个模型空间异常`:`定位本页 ${modelHatchHandles.length} 个模型空间异常`}
          onClick={()=>locateReviewEvidence(hatchBatchHandle,hatchBatchContext)}/>
        {hatchBatchActive?<span role="status">{reviewFocusStatus?reviewFocusLabels[reviewFocusStatus]:reviewFocusLabels.loading}</span>:null}
      </div>:null}
      {hatchDiagnostics ? (page.records.length>0&&<ul className="cad-hatch-review-list" aria-label="填充失败记录">
        {page.records.map((row,index)=><li key={`${page.page.offset}:${index}`}>
          <Card compact className="cad-hatch-review-card">
            <div className="cad-hatch-review-card-heading">
              <strong>{row.containerName||'原图填充'}</strong>
              {row.containerType&&<Tag minimal>{displayedValue('containerType',row.containerType)}</Tag>}
            </div>
            <dl>
              <div><dt>源对象序号</dt><dd>{row.sourceOrdinal||'未提供'}</dd></div>
              <div><dt>原图句柄</dt><dd><code>{row.handle||'未提供'}</code></dd></div>
              {row.layer&&<div><dt>图层</dt><dd>{row.layer}</dd></div>}
            </dl>
            {(row.failureReason||row.failureCode)&&<p title={row.failureReason||row.failureCode}>{hatchFailureSummary(row)}</p>}
            <Button small outlined icon="locate" text="复核边界" aria-label={`复核填充 ${row.handle||row.sourceOrdinal}`} disabled={busy||unitBlocked} onClick={()=>inspectHatchFailure(row)}/>
          </Card>
        </li>)}
      </ul>) : <div style={{overflow:'auto',maxHeight:'38vh'}}><HTMLTable bordered striped compact><thead><tr>{table==='building_quantity_objects'||table==='quantity_primitives'?<th>选择</th>:null}{visibleFields.map(field=><th key={field.name}>{(dimensionAudit?dimensionAuditLabels[field.name]:undefined)??labels[field.name]??field.name}</th>)}</tr></thead><tbody>
        {(displayedRows??[]).map((row,index)=><tr key={`${page.page.offset}:${index}`}>{table==='building_quantity_objects'||table==='quantity_primitives'?<td><Button small text={selected===row?'已选择':table==='quantity_primitives'?'声明为墙计算':'条件计算'} disabled={busy||(table==='quantity_primitives'?!cadSourceLineCanDeclare(row):row.sourceTable!=='walls')} onClick={()=>openWallReview(row)}/></td>:null}
          {visibleFields.map(field=><td key={field.name} title={row[field.name]} className={cadQuantityNumericField(field.name)?'cad-source-quantity-value':undefined} style={{minWidth:field.name==='layer'||field.name==='containerName'?140:cadQuantityNumericField(field.name)?100:64,maxWidth:400,overflowWrap:'anywhere'}}>{table==='quantity_primitives'&&field.name==='handle'?sourceHandleCell(row):field.name==='rawMeasurementJson'?wallMeasurementCell(row):field.name==='sourceUnitCode'?sourceQuantityUnitText(row[field.name],row.quantityKind):displayedValue(field.name,row[field.name])}</td>)}</tr>)}
      </tbody></HTMLTable></div>}
      {page.table==='building_quantity_objects'&&page.records.length>0?<Callout intent="warning">
        <p>墙体候选来自原图线段配对，请逐条核对，避免直接加总。未读页面及不同线段间的重叠仍需核对。</p>
        {wallConflictSummary.reviewed>0?<p aria-label="已读墙线候选复核统计">
          已读 {wallConflictSummary.reviewed} 组，{wallConflictSummary.overlapping} 组共用线段且区间重叠，{wallConflictSummary.reusedOnly} 组共用线段、暂未确认区间重叠。
        </p>:null}
        <Button small text="查看墙体覆盖限制" disabled={busy||unitBlocked} onClick={()=>{changeTable('quantity_coverage');void readPage('quantity_coverage',{});}}/>
      </Callout>:null}
      {!page.records.length&&wallsNeedUnits?<Callout intent="warning">
        <p>原图坐标单位未确认，无法按墙线间距生成墙候选。</p>
        <Button small text="前往核对图纸单位" onClick={()=>{const details=unitDetails.current;if(details){details.open=true;details.scrollIntoView?.({block:'nearest'});}}}/>
      </Callout>:null}
      {!page.records.length&&!sourceDiagnostics&&!wallsNeedUnits?<p>当前选择范围内没有此类量测记录。请检查筛选与解析覆盖情况；没有记录不代表工程量为零。</p>:null}
      {previousQuantityPage?<Button small text="上一页" disabled={busy}
        onClick={()=>void load(previousQuantityPage.page.offset,page.page.snapshotId,false)}/>:null}
      <Button small text={focusedWalls?'查找后续匹配':'下一页'} disabled={busy||page.page.nextOffset===null} onClick={()=>void load(page.page.nextOffset!,page.page.snapshotId)}/>
      <QuantityEvidenceDetails label="查看完整来源与覆盖依据" value={page}/>
    </>:null}
    {isOpen&&file&&!unitBlocked&&table==='building_quantity_objects'&&rawExportPins?
      <CadWallSnapshotControl projectId={projectId} file={file} pins={rawExportPins} scopeSignal={rawExportLifetime.current.signal}/>:null}
    {isOpen&&file&&!unitBlocked?<CadCompleteQuantityExportControl projectId={projectId} file={file} pins={rawExportPins} scopeSignal={rawExportLifetime.current.signal} coveragePartial={partialCoverageSource===sourceKey}/>:null}
    </div>
  </DialogBody>
  <DialogFooter actions={sourceInspection?
    <Button text="返回量测列表" onClick={()=>{setSourceInspection(undefined);sourceDialogTitle.current?.focus();}}/>:
    <><Button text={dimensionAudit?'导出当前页尺寸偏差':hatchDiagnostics?'导出当前页失败明细':'导出本次量测与依据'} disabled={!page||busy||unitBlocked} onClick={()=>void exportEvidence()}/><Button text="关闭" onClick={closeDialog}/></>}/>
        </div>;
  return <>
    {inline ? isOpen&&!showWallReview&&quantityPanel :
      <Overlay2 isOpen={isOpen&&!showWallReview} onClose={closeDialog} childRef={sourceDialogContainer}
        className={sourceInspection?'cad-source-inspection-overlay':'bp6-overlay-scroll-container'} hasBackdrop={!sourceInspection}
        enforceFocus={!sourceInspection} autoFocus={!sourceInspection} canOutsideClickClose={!sourceInspection}>
        <div ref={sourceDialogContainer} className="bp6-dialog-container">{quantityPanel}</div>
      </Overlay2>}
    {showWallReview&&<aside ref={wallReviewDock} className="cad-wall-review-dock" data-collapsed={wallReviewCollapsed}
      aria-label="引擎结果复核" onKeyDown={event=>event.stopPropagation()}>
      <header className="cad-wall-review-dock-header">
        <div><strong>引擎结果复核</strong><span title={file?.name}>{file?.name}</span></div>
        <div className="cad-wall-review-dock-controls">
          <Button small minimal icon={wallReviewCollapsed?'chevron-up':'chevron-down'}
            aria-label={wallReviewCollapsed?'展开墙体复核':'收起墙体复核'}
            title={wallReviewCollapsed?'展开墙体复核':'收起墙体复核'}
            aria-controls={`${fieldId}-review-content ${fieldId}-review-actions`}
            aria-expanded={!wallReviewCollapsed} onClick={()=>setWallReviewCollapsed(collapsed=>!collapsed)}/>
          <Button small minimal icon="cross" aria-label="关闭墙体复核" onClick={closeDialog}/>
        </div>
      </header>
      <div id={`${fieldId}-review-content`} className="cad-wall-review-dock-body" hidden={wallReviewCollapsed}>
        {error&&<Callout intent="danger">{error}</Callout>}
        {reviewSourceHandle&&<p className="cad-wall-review-focus" role="status">{reviewFocusText} · {reviewSourceHandle}</p>}
    {selected?<section aria-label="墙条件计算">
      {pendingWallEvidence.length>0&&<Callout intent="warning" title={rule==='wall.volume'?'墙体积待确认':'墙面净面积待确认'}>
        <div className="cad-wall-review-edit-links">
          {pendingWallEvidence.map(({label,field})=><Button key={field} small minimal icon="edit" text={label}
            disabled={busy||unitBlocked} onClick={()=>editReviewField(field)}/>)}
        </div>
      </Callout>}
      {selected.sourceTable==='walls'?<Callout title="所选墙线候选">
        {wallMeasurementCell(selected,true)}
        <p>请确认墙体身份、墙高依据和归属该墙的洞口。已读候选共用线段时，需核对重复计量。</p>
      </Callout>:<Callout intent="warning"><p>原图量测线段 {sourceHandleCell(selected,true)}
        {selected.normalizedUnit==='m'&&selected.normalizedValue?<span title={selected.normalizedValue}> · {cadQuantityNumberDisplay('normalizedValue',selected.normalizedValue)} m</span>:null}
      </p>选中直线用于追溯墙面来源。采用长度以下方填写的依据为准。请确认其平面、墙体用途、尺寸来源和洞口扣减；交接重叠、重复计量及专业工程量规则仍待复核。</Callout>}
      <FormGroup label="计算规则" labelFor={`${fieldId}-rule`}><HTMLSelect id={`${fieldId}-rule`} value={rule} options={[{value:'wall.net_face_area',label:'单面净面积（m²）'},{value:'wall.volume',label:'体积（m³）'}]} disabled={busy} onChange={event=>editWallDraft({rule:event.currentTarget.value as typeof rule})}/></FormGroup>
      {rule==='wall.net_face_area'&&<>
        <div className="cad-wall-review-face-fields">
          <FormGroup label="计量面标识（可选）" labelFor={`${fieldId}-wall-face`}>
            <InputGroup id={`${fieldId}-wall-face`} value={wallFace} maxLength={160} placeholder="例如：走廊侧"
              disabled={busy} onChange={event=>editWallDraft({wallFace:event.currentTarget.value})}/>
          </FormGroup>
          <FormGroup label="含洞口的墙面总长（m，可选）" labelFor={`${fieldId}-gross-length`}>
            <InputGroup id={`${fieldId}-gross-length`} value={grossLength} inputMode="decimal" disabled={busy}
              onChange={event=>editWallDraft({grossLength:event.currentTarget.value})}/>
          </FormGroup>
        </div>
        <p className="cad-wall-review-focus">墙线在洞口处断开时，填写这一面的端到端总长。留空时采用原图线长或重叠长度。</p>
      </>}
      <FormGroup label={rule==='wall.net_face_area'&&grossLength.trim()?'墙面两端及总长依据':page?.table==='quantity_primitives'?'采用该直线作为墙量测基线的理由及尺寸来源':'采用该重叠线段作为墙量测长度的理由及尺寸来源'} labelFor={`${fieldId}-reason`}><TextArea id={`${fieldId}-reason`} fill rows={2} value={reason} maxLength={2000} disabled={busy} onChange={event=>editWallDraft({reason:event.currentTarget.value})}/></FormGroup>
      <FormGroup label="墙高（m）" labelFor={`${fieldId}-height`}><InputGroup id={`${fieldId}-height`} value={height} inputMode="decimal" disabled={busy} onChange={event=>editWallDraft({height:event.currentTarget.value})}/></FormGroup>
      <FormGroup label="墙高依据" labelFor={`${fieldId}-height-evidence`}>
        <InputGroup id={`${fieldId}-height-evidence`} value={heightEvidence} maxLength={2000} disabled={busy}
          placeholder="填写剖面或标注编号、图纸位置，或现场量测记录"
          onChange={event=>editWallDraft({heightEvidence:event.currentTarget.value})}/>
      </FormGroup>
      {rule==='wall.volume'?<FormGroup label="墙厚（m）" labelFor={`${fieldId}-thickness`}><InputGroup id={`${fieldId}-thickness`} value={thickness} inputMode="decimal" disabled={busy} onChange={event=>editWallDraft({thickness:event.currentTarget.value})}/></FormGroup>:null}
      {page&&openingLayout&&authSignal?<CadWallOpeningCandidates key={`${page.page.snapshotId}:${page.records.indexOf(selected)}`} layout={openingLayout}
        disabled={busy||unitBlocked} assignedHandles={new Set(openingDraft.items.flatMap(item=>item.sourceHandle?[item.sourceHandle.trim().toUpperCase()]:[]))}
        read={(offset,snapshot,signal)=>{
          const context=current.current;
          if(!context||context.sourceKey!==sourceKey)throw Error('The selected source changed');
          return context.reader.readOpeningCandidates(page,selected,openingLayout,offset,snapshot,AbortSignal.any([signal,authSignal]));
        }}
        authorize={signal=>{
          const context=current.current;
          if(!context||context.sourceKey!==sourceKey)throw Error('The selected source changed');
          return context.reader.authorizeWallOpeningReview(page,selected,openingLayout,AbortSignal.any([signal,authSignal]));
        }}
        onLocate={openingLayout.toLowerCase()==='model'&&file&&onLocateEntity?locateOpeningEvidence:undefined}
        onAssign={({handle,reference})=>editWallDraft({openings:addWallOpeningDraft(openingDraft,reference,handle)})}/>:null}
      <CadWallOpeningDeductions id={`${fieldId}-openings`} draft={openingDraft} disabled={busy||unitBlocked} onLocate={file&&onLocateEntity&&(!openingLayout||openingLayout.toLowerCase()==='model')?locateOpeningEvidence:undefined}
        onChange={next=>editWallDraft({openings:next})}/>
    </section>:null}
    {result?<section ref={resultElement} aria-label="算量结果"><h3>候选量计算结果</h3><Callout intent={calculation?.candidateQuantity!=null?'success':'warning'}>
      <strong title={calculation?.candidateQuantity!=null?String(calculation.candidateQuantity):undefined}>
        {calculation?.candidateQuantity!=null?`${cadQuantityNumberDisplay('normalizedValue',String(calculation.candidateQuantity))} ${displayedValue('normalizedUnit',String(calculation.unit??''))}`:'条件不足，尚未形成候选量'}
      </strong>
      <p>{String(calculation?.formula??'')}</p>
      {calculation?.candidateQuantity!=null&&substitution?<dl>
        {([['lengthM','采用长度','m'],['riseM','申报墙高','m'],['grossAreaM2','单面毛面积','m²'],
          ['deductionAreaM2','洞口扣减合计','m²'],['netAreaM2','单面净面积','m²']] as const).map(([key,label,unit])=>{
          const value=substitution[key];
          return typeof value==='string'?<div key={key}><dt>{label}</dt>
            <dd title={value}>{cadQuantityNumberDisplay('normalizedValue',value)} {unit}</dd></div>:null;
        })}
      </dl>:null}
      <p>需复核原图单位、墙体身份及扣减范围。</p>
      <dl aria-label="墙体复核依据">
        {faceReference?<><dt>计量面 <Button small minimal icon="edit" aria-label="编辑计量面" onClick={()=>editReviewField('wall-face')}/></dt><dd>{faceReference}</dd></>:null}
        <dt>墙体归属与采用长度 <Button small minimal icon="edit" aria-label="编辑长度依据" onClick={()=>editReviewField('reason')}/></dt><dd>{reason.trim()}</dd>
        <dt>墙高依据 <Button small minimal icon="edit" aria-label="编辑墙高" onClick={()=>editReviewField('height')}/></dt><dd>{heightEvidence.trim()}</dd>
        <dt>洞口扣减明细</dt>
        <dd>{deductions?.kind==='none'?deductions.reason:deductions?.kind==='explicit_opening_areas'?
          <ul>{deductions.items.map((item,index)=>{
            const area=openingAreas.get(item.id)??('kind' in item?undefined:item.value);
            const displayArea=cadQuantityNumberDisplay('normalizedValue',area);
            const evidence=openingSourceEvidence.get(item.id);
            const sourceHandle=evidence?.modelHandle;
            return <li key={item.id}>{item.reference} · {'kind' in item&&item.kind==='source_opening_area'?
              area!==undefined?<span title={area}>{displayArea} m²</span>:<span>待核对原图面积</span>:'kind' in item?
              <><span title={`${item.widthMm} mm × ${item.heightMm} mm`}>
                {cadQuantityNumberDisplay('sourceValue',item.widthMm)} mm × {cadQuantityNumberDisplay('sourceValue',item.heightMm)} mm
              </span>{area!==undefined?<> = <span title={area}>{displayArea} m²</span></>:null}（高度依据：{item.heightEvidence}）</>:
              <span title={area}>{displayArea} m²</span>}
              {item.sourceHandle&&!item.reference?.toUpperCase().endsWith(` · ${item.sourceHandle}`)?<span> · 申报句柄 <code>{item.sourceHandle}</code></span>:null}
              {evidence?<Tag minimal>{evidence.label}</Tag>:null}
              {evidence?.hingeDistance?<span> · 铰点距墙线重叠段 {evidence.hingeDistance}</span>:null}
              {evidence?.projection?<div>
                <Tag minimal intent={evidence.projection.position==='beyond_end'?'warning':'none'}>{openingProjectionLabels[evidence.projection.position]}</Tag>
                {' '}垂直偏距 {formatOpeningDistance(evidence.projection.offset)}
                {evidence.projection.position==='beyond_end'?` · 沿墙线超出 ${formatOpeningDistance(evidence.projection.beyondEnd)}`:null}
              </div>:null}
              {file&&onLocateEntity&&sourceHandle&&sourceHandle===item.sourceHandle?
                <Button small minimal icon="locate" text="定位原图洞口" aria-label={`定位原图洞口 ${sourceHandle}`}
                  disabled={busy||unitBlocked} onClick={()=>locateOpeningEvidence(sourceHandle)}/>:null}
              <Button small minimal icon="edit" aria-label={`编辑洞口 ${index+1}`}
                onClick={()=>editReviewField(`openings-method-${openingDraft.items[index]?.id}`)}/>
            </li>;
          })}</ul>:null}</dd>
      </dl>
      {reviewMessages.length?<ul aria-label="待补充或复核条件">{reviewMessages.map(message=><li key={message}>{message}</li>)}</ul>:null}
    </Callout><QuantityEvidenceDetails label="查看公式、代入值与完整结果依据" value={result}/></section>:null}
      </div>
      <footer id={`${fieldId}-review-actions`} className="cad-wall-review-dock-footer" hidden={wallReviewCollapsed}>
        {exportProgress?<div className="cad-wall-review-export-status" role="status">
          正在校验原图依据：{exportProgress.completed} / {exportProgress.total}
          <Button small minimal text="取消读取依据" onClick={cancelExport}/>
        </div>:exportVerified?<div className="cad-wall-review-export-status" role="status">本页完整依据已校验</div>:null}
        <Button small text="返回量测列表" disabled={busy} onClick={()=>setWallReviewOpen(false)}/>
        <Button small text="导出依据" disabled={!page||busy||unitBlocked} onClick={()=>void exportEvidence()}/>
      <Button intent="primary" text="通过 MCP 计算候选量" disabled={busy||unitBlocked||!valid} onClick={()=>void calculate()}/>
      </footer>
    </aside>}
  </>;
}
