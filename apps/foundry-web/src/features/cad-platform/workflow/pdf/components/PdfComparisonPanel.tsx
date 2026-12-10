import {CadButton,CadInput,CadSelect,CadTextArea} from "../../../native/NativeCadControls";
import {useCadNativeSdk} from "../../../native/CadNativeProvider";
import {useEffect,useRef,useState,useId,type KeyboardEvent} from 'react';
import {flushSync} from 'react-dom';
import {previewId} from '../../domain/workspace';
import {PdfComparisonTextMatches} from './PdfComparisonTextMatches';

import {record,records} from '../../domain/value';
import {COMPARE_TOOL,compareFrame,compareResponse,readVisualCompareIndex,sealedSha,readVisualCompare,visualCompareRequest,pdfWorkspaceComparisonMatches,sameValue,nextPdfComparisonFocusRevision,pdfComparisonDisplaySources,
 type PdfCompareFile,type PdfCompareSide,type PdfCompareResult,type PdfWorkspaceComparisonPrimary,type PdfWorkspaceComparisonPreview,type PdfWorkspaceComparisonDisplay} from '../domain/pdfComparison';
import {makePdfComparisonReceipt,PDF_COMPARISON_HISTORY_LIMIT,PdfComparisonHistoryError,readSavedPdfComparison,resolvePdfComparisonSources,savedPdfComparisonSides,type PdfComparisonReceipt} from '../domain/pdfComparisonHistory';
import {usePdfComparisonHistory} from '../hooks/usePdfComparisonHistory';
import {assessPdfSheetPairing,pdfSheetPairingConflict,pdfSheetPairingNote,pdfSheetPairingReviewReady,readPdfSheetEvidence} from '../domain/pdfSheetClues';
import {pdfPointAlignmentNote,readSavedPdfPointAlignment,type PdfPointAlignmentProof} from '../domain/pdfPointAlignment';
import {emptyPdfOperatorSheetDrafts,inspectPdfOperatorPairingReview,pdfOperatorSheetReviewNote,readSavedPdfOperatorSheetReview,PdfOperatorSheetReviewError,type PdfOperatorSheetDraft} from '../domain/pdfOperatorSheetReview';
import {readPdfPageCoverage,pdfHybridComparisonAreas,pdfHybridAnalyzeRequest,pdfHybridStoredExpectation,readStoredPdfHybridRegionEvidence,pdfHybridSdkCapacityFailure,PdfHybridCapacityError,type PdfHybridStoredExpectation,type PdfHybridRegionEvidence} from '../domain/pdfHybridRegions';
import {PdfHybridRegionReview} from './PdfHybridRegionReview';
import {PdfNativeComparison} from './PdfNativeComparison';
import {PdfComparisonCoverage} from './PdfComparisonCoverage';
import {makePdfComparisonRange,pdfComparisonRangeReady,pdfComparisonRangeBounds,readSavedPdfComparisonRange,PdfComparisonRangeError,type PdfComparisonRange as ComparisonRange} from '../domain/pdfComparisonRange';
import {pdfNativeIndexCatalogRequest,readPdfNativeIndexCatalog,readPdfNativeIndexReuseCapability,type PdfNativeOrigin} from '../domain/pdfIndex';

const designerComparisonLabels:Record<string,{title:string;regions:string;settings:string;fit:string;jump:string;legend:string;save:string;saved:string;primary:string;secondary:string;overlay:string;difference:string;previous:string;next:string;opacity:string;recompare:string;start:string}>={
 'en-US':{title:'Drawing comparison',regions:'areas to review',settings:'Settings',fit:'Show full drawing',jump:'Jump to an area',legend:'Red: removed · Green: added',save:'Save result',saved:'Saved',primary:'Original',secondary:'Revised',overlay:'Overlay',difference:'Changes',previous:'Previous',next:'Next',opacity:'Overlay opacity',recompare:'Compare again',start:'Compare drawings'},
 'zh-CN':{title:'图纸对比',regions:'处图面差异',settings:'对比设置',fit:'查看整图',jump:'跳转到差异',legend:'红色：原图减少 · 绿色：新版增加',save:'保存结果',saved:'已保存',primary:'原图',secondary:'新版',overlay:'叠图',difference:'差异',previous:'上一处',next:'下一处',opacity:'叠图透明度',recompare:'重新对比',start:'开始对比'},
 'zh-HK':{title:'圖紙比較',regions:'處圖面差異',settings:'比較設定',fit:'查看整張圖',jump:'跳至差異',legend:'紅色：原圖減少 · 綠色：新版增加',save:'儲存結果',saved:'已儲存',primary:'原圖',secondary:'新版',overlay:'疊圖',difference:'差異',previous:'上一處',next:'下一處',opacity:'疊圖透明度',recompare:'重新比較',start:'開始比較'},
 'de-DE':{title:'Zeichnungsvergleich',regions:'Bereiche zur Prüfung',settings:'Einstellungen',fit:'Ganze Zeichnung',jump:'Bereich auswählen',legend:'Rot: entfernt · Grün: hinzugefügt',save:'Ergebnis speichern',saved:'Gespeichert',primary:'Original',secondary:'Überarbeitet',overlay:'Überlagerung',difference:'Änderungen',previous:'Zurück',next:'Weiter',opacity:'Deckkraft',recompare:'Erneut vergleichen',start:'Vergleichen'},
 'fr-FR':{title:'Comparer les plans',regions:'zones à examiner',settings:'Réglages',fit:'Voir le plan entier',jump:'Choisir une zone',legend:'Rouge : retiré · Vert : ajouté',save:'Enregistrer',saved:'Enregistré',primary:'Original',secondary:'Révisé',overlay:'Superposition',difference:'Différences',previous:'Précédente',next:'Suivante',opacity:'Opacité',recompare:'Comparer à nouveau',start:'Comparer'},
 'es-ES':{title:'Comparar planos',regions:'zonas por revisar',settings:'Ajustes',fit:'Ver plano completo',jump:'Elegir una zona',legend:'Rojo: eliminado · Verde: añadido',save:'Guardar resultado',saved:'Guardado',primary:'Original',secondary:'Revisado',overlay:'Superponer',difference:'Cambios',previous:'Anterior',next:'Siguiente',opacity:'Opacidad',recompare:'Comparar de nuevo',start:'Comparar'}
};
export function pdfComparisonTitle(locale:string){return (designerComparisonLabels[locale]??designerComparisonLabels["en-US"]).title;}
type PdfComparisonViewRect={x:number;y:number;width:number;height:number};
type PdfComparisonDisplayMode='primary'|'secondary'|'overlay'|'difference';
type PdfVisualIndexHint={resultId:string;sha256:string;source:{resourceId:string;fileId:string;sourceSha256:string;pageNumber:number}};
const comparisonReviewLabels={
 'en-US':{current:'Current comparison',opened:'Currently open',page:'Whole-page comparison',local:'Local comparison extent',unknown:'Comparison extent unavailable',overview:'Return to comparison extent',regions:"Difference regions",keyboard:"Use arrow keys to move through regions, or Home and End to reach the first and last. Tab leaves this list.",clarity:"The current canvas automatically updates detail as you zoom and pan. Comparison statistics stay unchanged. Scanned originals remain limited by their source resolution."},
 'zh-CN':{current:'当前对比',opened:'当前已打开',page:'整页比较范围',local:'局部比较范围',unknown:'比较范围未提供',overview:'返回比较范围',regions:"差异区域列表",keyboard:"使用方向键切换区域，Home 和 End 跳到首尾；Tab 离开列表。",clarity:"缩放或拖动画布时自动更新清晰度，无需重新计算对比。比较统计保持不变；扫描原图的细节受原件分辨率限制。"},
 'zh-HK':{current:'目前對比',opened:'目前已開啟',page:'整頁比較範圍',local:'局部比較範圍',unknown:'未提供比較範圍',overview:'返回比較範圍',regions:"差異區域清單",keyboard:"使用方向鍵切換區域，Home 及 End 跳至首尾；Tab 離開清單。",clarity:"縮放或拖動畫布時自動更新清晰度，毋須重新計算對比。比較統計維持不變；掃描原圖的細節受原件解像度限制。"},
 'de-DE':{current:'Aktueller Vergleich',opened:'Derzeit geöffnet',page:'Ganzseitiger Vergleich',local:'Lokaler Vergleichsbereich',unknown:'Vergleichsbereich nicht verfügbar',overview:'Zum Vergleichsbereich zurückkehren',regions:"Unterschiedsbereiche",keyboard:"Mit den Pfeiltasten zwischen Bereichen wechseln, mit Pos1 und Ende zum ersten bzw. letzten Bereich. Tab verlässt die Liste.",clarity:"Die Zeichenfläche aktualisiert Details beim Zoomen und Verschieben automatisch. Die Vergleichsstatistik bleibt unverändert. Scans sind durch die Auflösung der Vorlage begrenzt."},
 'fr-FR':{current:'Comparaison actuelle',opened:'Actuellement ouverte',page:'Comparaison de la page entière',local:'Zone de comparaison locale',unknown:'Zone de comparaison indisponible',overview:'Revenir à la zone comparée',regions:"Zones de différence",keyboard:"Utilisez les flèches pour parcourir les zones, Début et Fin pour atteindre la première et la dernière. Tab quitte la liste.",clarity:"Le canevas actualise les détails pendant le zoom et le déplacement. Les statistiques restent inchangées. La précision des scans dépend de la résolution d’origine."},
 'es-ES':{current:'Comparación actual',opened:'Abierta actualmente',page:'Comparación de la página completa',local:'Zona de comparación local',unknown:'Zona de comparación no disponible',overview:'Volver a la zona comparada',regions:"Zonas de diferencia",keyboard:"Use las flechas para recorrer las zonas, e Inicio y Fin para ir a la primera y la última. Tab sale de la lista.",clarity:"El lienzo actualiza los detalles al ampliar y desplazar. Las estadísticas no cambian. Los documentos escaneados están limitados por la resolución del original."},
} as const;
// Each native session owns its comparison lease even when its inspector closes.
type ComparisonFlight={owner:object|null;listeners:Set<(busy:boolean)=>void>};
const comparisonFlights=new WeakMap<object,ComparisonFlight>();
function sessionComparisonFlight(sdk:object){let flight=comparisonFlights.get(sdk);if(!flight){flight={owner:null,listeners:new Set()};comparisonFlights.set(sdk,flight);}return flight;}
// Display-only pixels on the already verified result grid; never a new comparison ROI.
export function pdfComparisonRegionView(result:Pick<PdfCompareResult,'width'|'height'|'bounds'>,bounds?:readonly number[]){
 const width=Number.isFinite(result.width)&&result.width>0?result.width:1,height=Number.isFinite(result.height)&&result.height>0?result.height:1;
 const overview:PdfComparisonViewRect={x:0,y:0,width,height},empty={overview,region:null,detail:null};
 const ordered=(value:readonly number[])=>value.length===4&&value.every(Number.isFinite)&&value[2]>value[0]&&value[3]>value[1];
 if(!bounds||!ordered(bounds)||!ordered(result.bounds))return empty;
 const [left,bottom,right,top]=result.bounds,spanX=right-left,spanY=top-bottom;
 if(!Number.isFinite(spanX)||!Number.isFinite(spanY))return empty;
 const l=Math.max(left,bounds[0]),b=Math.max(bottom,bounds[1]),r=Math.min(right,bounds[2]),t=Math.min(top,bounds[3]);
 if(r<=l||t<=b)return empty;
 const x=(l-left)/spanX*width,y=(top-t)/spanY*height,w=(r-l)/spanX*width,h=(t-b)/spanY*height;
 if(![x,y,w,h].every(Number.isFinite)||w<=0||h<=0)return empty;
 const region:PdfComparisonViewRect={x,y,width:w,height:h},padX=Math.max(12,w*.15),padY=Math.max(12,h*.15);
 const x0=Math.max(0,x-padX),y0=Math.max(0,y-padY),x1=Math.min(width,x+w+padX),y1=Math.min(height,y+h+padY);
 return {overview,region,detail:{x:x0,y:y0,width:x1-x0,height:y1-y0}};
}
export function PdfComparisonPanel({onTaskChange,launchPreset,files,locale,primary,onPreview,workspaceBusy=false,previewState,viewport,onClose,preferredIndexRefs=[],displayOwner:offeredDisplayOwner,onDisplay}:{onTaskChange?:(status:import("../domain/pdfComparisonHistory").ComparisonTask["status"],receipt?:PdfComparisonReceipt,launch?:import("../domain/pdfComparison").PdfComparisonLaunch)=>Promise<void>;launchPreset?:import("../domain/pdfComparison").PdfComparisonLaunch|null;files:PdfCompareFile[];locale:string;primary:PdfWorkspaceComparisonPrimary|null;onPreview:(value:PdfWorkspaceComparisonPreview|null)=>void;workspaceBusy?:boolean;previewState?:string;viewport?:()=>{x:number;y:number;width:number;height:number}|null;onClose:()=>void;preferredIndexRefs?:readonly(PdfVisualIndexHint|null|undefined)[];displayOwner?:object;onDisplay?:(owner:object,value:PdfWorkspaceComparisonDisplay|null)=>void}){
  const sdk=useCadNativeSdk();
  const {runTool,openApplicationResult,getContext,readBinary,listDrawingDocumentIndices}=sdk;
  const comparisonFlight=sessionComparisonFlight(sdk);
  function notifyComparisonFlight(){for(const notify of comparisonFlight.listeners)notify(comparisonFlight.owner!==null);}

 const zh=locale.startsWith('zh'),t=(cn:string,en:string)=>zh?cn:en,reviewLabels=comparisonReviewLabels[locale as keyof typeof comparisonReviewLabels]??comparisonReviewLabels['en-US'];
 const designer=designerComparisonLabels[locale]??designerComparisonLabels["en-US"];
 const [settingsOpen,setSettingsOpen]=useState(false);
 const available=files.filter(file=>/\.pdf$/iu.test(file.name));
 const [ids,setIds]=useState(['','']),[numbers,setNumbers]=useState(['1','1']);
 const [sides,setSides]=useState<PdfCompareSide[]>([]),[matrix,setMatrix]=useState(['1','0','0','1','0','0']);
 const [pairChecked,setPairChecked]=useState(false),[alignmentChecked,setAlignmentChecked]=useState(false),[tolerance,setTolerance]=useState('16');
 const [fixedDensity,setFixedDensity]=useState('');
 const [comparisonRange,setComparisonRange]=useState<ComparisonRange|null>(null),[rangePending,setRangePending]=useState(false);
 const rangeReady=!rangePending&&pdfComparisonRangeReady(comparisonRange,sides);
 const requestedDensity=fixedDensity.trim()===''?undefined:Number(fixedDensity),densityReady=requestedDensity===undefined||Number.isFinite(requestedDensity)&&requestedDensity>=2**-149&&requestedDensity<=4;
 const [busy,setBusy]=useState(comparisonFlight.owner!==null),[status,setStatus]=useState(''),[error,setError]=useState(''),[result,setResult]=useState<PdfCompareResult|null>(null);
 const [selected,setSelected]=useState(''),[focusRevision,setFocusRevision]=useState(0),[opacity,setOpacity]=useState('80'),[hybrid,setHybrid]=useState<Array<PdfHybridRegionEvidence|null>>([]);
 const [hybridExpectations,setHybridExpectations]=useState<Array<PdfHybridStoredExpectation|null>>([]),[hybridFocusVersion,setHybridFocusVersion]=useState(0),[regionFocusBusy,setRegionFocusBusy]=useState(false),[hybridError,setHybridError]=useState('');
 const uiBusy=busy||workspaceBusy;
 const displayBusy=workspaceBusy||busy&&!regionFocusBusy;
 const [originalSide,setOriginalSide]=useState<number|null>(null),[rangeDraft,setRangeDraft]=useState(['','','','']);
 const [textFocusActive,setTextFocusActive]=useState(false),[textFocusVersion,setTextFocusVersion]=useState(0),[textReviewOpen,setTextReviewOpen]=useState(false),[textSides,setTextSides]=useState<PdfCompareSide[]>([]),[textLoading,setTextLoading]=useState(false),[textError,setTextError]=useState('');
 const [canvasFocus,setCanvasFocus]=useState<{side:0|1;state:'opening'|'ready'}|null>(null);
 const [nativeFocusVersion,setNativeFocusVersion]=useState(0);
 const textEpoch=useRef(0),textOpen=useRef(false);
 const [displayMode,setDisplayMode]=useState<PdfComparisonDisplayMode>('difference'),[localView,setLocalView]=useState(false);
 const showDifference=displayMode==='difference';
 const [pairingExplanation,setPairingExplanation]=useState('');
 const [operatorDrafts,setOperatorDrafts]=useState<PdfOperatorSheetDraft[]>([]);
 const [alignmentProof,setAlignmentProof]=useState<PdfPointAlignmentProof|null>(null),[pointDraftPending,setPointDraftPending]=useState(false);
 const pairing=assessPdfSheetPairing(sides.map(side=>side.sheetEvidence)),operatorReview=inspectPdfOperatorPairingReview(sides,operatorDrafts,pairing,pairingExplanation);
 const pairingReady=pdfSheetPairingReviewReady(pairing,pairingExplanation)&&operatorReview.ready;
 const history=usePdfComparisonHistory(),[receiptName,setReceiptName]=useState(''),[historyQuery,setHistoryQuery]=useState('');
 const mounted=useRef(true),epoch=useRef(0),urls=useRef(new Set<string>()),locked=useRef(false);
 const regionUrls=useRef(new Map<string,string>()),regionList=useRef<HTMLDivElement>(null),regionHelpId=useId();
 const currentFiles=useRef(files);currentFiles.current=files;
 const livePrimary=useRef(primary),publish=useRef(onPreview),operationSource=useRef(primary?.sourceKey??''),flightOwner=useRef<object|null>(null);
 const indexCache=useRef(new Map<string,{resultId:string;sha256:string}>()),preferredRefs=useRef(preferredIndexRefs);preferredRefs.current=preferredIndexRefs;
 livePrimary.current=primary;publish.current=onPreview;
 const fallbackDisplayOwner=useRef<object>({}),displayOwner=offeredDisplayOwner??fallbackDisplayOwner.current,liveDisplayOwner=useRef(displayOwner),displaySink=useRef(onDisplay);liveDisplayOwner.current=displayOwner;displaySink.current=onDisplay;
 const sourceBinding=primary?.sourceKey??'',previousSource=useRef(sourceBinding);
 function matchesPrimary(side:PdfCompareSide){const current=livePrimary.current,values=(frame:PdfCompareSide['frame'])=>[frame.coordinateSystem,frame.pageNumber,frame.width,frame.height,frame.rotation,frame.cropBox,frame.pageFingerprint];return !!current&&side.file.fileId===current.file.fileId&&side.file.resourceId===current.file.resourceId&&side.file.sha256===current.file.sha256&&side.number===current.number&&(side.frame.rotation!==current.frame.rotation||sameValue(values(side.frame),values(current.frame)));}
 function retain(url:string){urls.current.add(url);return url;}
 function release(values:string[]){for(const url of values){if(!url)continue;URL.revokeObjectURL(url);urls.current.delete(url);}}
 function clearRegionPreviews(){release([...regionUrls.current.values()]);regionUrls.current.clear();}
 function clearResult(){textEpoch.current++;setTextSides([]);setTextError('');setTextLoading(false);setTextFocusActive(false);setCanvasFocus(null);setTextFocusVersion(value=>value+1);setHybridFocusVersion(value=>value+1);setNativeFocusVersion(value=>value+1);setHybrid([]);setHybridExpectations([]);setHybridError('');publish.current(null);displaySink.current?.(liveDisplayOwner.current,null);setOriginalSide(null);setResult(old=>{if(old)release(old.urls);return null;});setSelected('');setFocusRevision(0);setLocalView(false);setDisplayMode('difference');}
 function invalidateSources(){epoch.current++;indexCache.current.clear();clearResult();setComparisonRange(null);setRangePending(false);release(sides.map(s=>s.url));setSides([]);setHybrid([]);setOperatorDrafts([]);clearRegionPreviews();setPairChecked(false);setAlignmentChecked(false);setAlignmentProof(null);setPointDraftPending(false);setMatrix(['1','0','0','1','0','0']);setPairingExplanation('');setError('');setStatus('');}
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;epoch.current++;publish.current(null);displaySink.current?.(liveDisplayOwner.current,null);for(const url of urls.current)URL.revokeObjectURL(url);urls.current.clear();regionUrls.current.clear();};},[]);
 useEffect(()=>{const notify=(value:boolean)=>setBusy(value);comparisonFlight.listeners.add(notify);return()=>{comparisonFlight.listeners.delete(notify);};},[]);
 useEffect(()=>{if(previousSource.current===sourceBinding)return;previousSource.current=sourceBinding;invalidateSources();setIds([primary?.file.fileId??'','']);setNumbers([String(primary?.number??1),'1']);},[sourceBinding]);
 useEffect(()=>{if(primary&&ids[0]===''){setIds([primary.file.fileId,'']);setNumbers([String(primary.number),'1']);}},[sourceBinding]);
 useEffect(()=>{
  if(!primary||sourceBinding!==operationSource.current||textFocusActive){publish.current(null);return;}
  const comparisonSources=result?pdfComparisonDisplaySources(sides):undefined;
  if(originalSide!==null&&sides[originalSide]&&matchesPrimary(sides[0])){const side=sides[originalSide];publish.current({runId:primary.runId,sourceKey:sourceBinding,kind:'original',...(comparisonSources?{comparisonSources}:{}),page:{resultId:side.resultId,sha256:side.sha256}});return;}
  if(!result||!matchesPrimary(sides[0])){publish.current(null);return;}
  publish.current({runId:primary.runId,sourceKey:sourceBinding,kind:'comparison',...(comparisonSources?{comparisonSources}:{}),visualComparison:{resultId:result.resultId,sha256:result.sha256,mode:displayMode,opacity:Number(opacity)/100,focusRevision,...(selected?{focusRegionId:selected}:{})}});
 },[result,originalSide,sides,displayMode,opacity,selected,focusRevision,sourceBinding,textFocusActive]);
 useEffect(()=>{const comparisonSources=result?pdfComparisonDisplaySources(sides):undefined;displaySink.current?.(displayOwner,primary&&sourceBinding===operationSource.current&&result&&comparisonSources&&matchesPrimary(sides[0])?{runId:primary.runId,sourceKey:sourceBinding,comparisonSources}:null);},[result,sides,sourceBinding,displayOwner]);
 const presetKey=launchPreset?JSON.stringify(launchPreset):'',presetReady=!!launchPreset&&!!primary&&primary.file.fileId===launchPreset.primary.fileId&&primary.file.resourceId===launchPreset.primary.resourceId&&primary.file.sha256===launchPreset.primary.sha256&&primary.number===launchPreset.primary.pageNumber;
 const seededPreset=useRef(''),loadedPreset=useRef('');
 useEffect(()=>{if(!presetReady||!launchPreset||seededPreset.current===presetKey)return;seededPreset.current=presetKey;setIds([launchPreset.primary.fileId,launchPreset.secondary.fileId]);setNumbers([String(launchPreset.primary.pageNumber),String(launchPreset.secondary.pageNumber)]);},[presetKey,sourceBinding]);
 useEffect(()=>{if(!presetReady||!launchPreset||loadedPreset.current===presetKey||workspaceBusy||busy||comparisonFlight.owner!==null||ids[1]!==launchPreset.secondary.fileId||numbers[1]!==String(launchPreset.secondary.pageNumber))return;const revision=files.find(file=>file.fileId===launchPreset.secondary.fileId&&file.resourceId===launchPreset.secondary.resourceId&&file.sha256===launchPreset.secondary.sha256);if(!revision)return;loadedPreset.current=presetKey;if(launchPreset.savedResult)void reopen(launchPreset.savedResult);else void preview();},[presetKey,sourceBinding,workspaceBusy,busy,ids[1],numbers[1]]);
 const sourceKey=files.map(f=>`${f.resourceId}:${f.fileId}:${f.sha256}`).sort().join('|'),priorKey=useRef(sourceKey);
 useEffect(()=>{if(priorKey.current!==sourceKey){priorKey.current=sourceKey;invalidateSources();}},[sourceKey]);
 function start(){if(workspaceBusy||comparisonFlight.owner!==null||locked.current||!livePrimary.current)return null;locked.current=true;const owner={};flightOwner.current=owner;comparisonFlight.owner=owner;notifyComparisonFlight();operationSource.current=livePrimary.current.sourceKey;setError('');return ++epoch.current;}
 function valid(ticket:number){return mounted.current&&ticket===epoch.current&&operationSource.current===livePrimary.current?.sourceKey;}
 function finish(){locked.current=false;if(comparisonFlight.owner===flightOwner.current){comparisonFlight.owner=null;flightOwner.current=null;notifyComparisonFlight();}if(mounted.current)setBusy(false);}
 function message(cause:unknown){
  if(cause instanceof PdfComparisonRangeError)return t('比较范围与当前来源页不一致，请重新选择并应用有效范围。','The comparison range differs from the current source pages. Select and apply a valid range.');
  if(cause instanceof PdfOperatorSheetReviewError)return cause.reason==='budget'?t('人工复核文字超出封存长度，请缩短选填标题、修订文字或说明后重试。','The manual record exceeds its sealed note budget. Shorten optional titles, revision text or explanation and retry.')
   :cause.reason==='explanation'?t('图号或楼层存在差异，请先填写至少 10 字的复核说明。','Drawing identity or floor differs. Enter at least 10 characters explaining the review.')
   :t('人工复核记录与当前原图不一致，请重新读取并复核标题栏。','The manual record differs from the current originals. Read and review both title blocks again.');
  if(cause instanceof PdfComparisonHistoryError)return cause.reason==='sources_changed'?t('原图已变化或不在当前文件列表中，请刷新工作台并重新选择两版图纸。','An original changed or is no longer listed. Refresh the workspace and select both drawings again.')
   :cause.reason==='full'?t('已保存对比已达 24 项上限，已有记录未改变。','The 24 saved-comparison limit has been reached. Existing records are unchanged.')
   :cause.reason==='conflict'?t('其他窗口仍在保存，请刷新已保存对比后重试。','Another window is still saving. Refresh saved comparisons and retry.')
   :t('已保存对比格式或结果引用无效，原有记录未被覆盖。','Saved comparison data or references are invalid. Existing records were preserved.');
  return cause instanceof Error?cause.message:String(cause);
 }
 async function loadPages(chosen:PdfCompareFile[],pages:number[],ticket:number){
  const loaded:PdfCompareSide[]=[];
  try{
   for(let i=0;i<2;i++){
    const file=chosen[i],number=pages[i];
    if(!file||!Number.isSafeInteger(number)||number<1||number>500)throw new Error(t('请选择 PDF 和有效页码。','Choose both PDFs and valid page numbers.'));
    const base={fileId:file.fileId,expectedSourceSha256:file.sha256};
    const inspected=compareResponse(await runTool(COMPARE_TOOL,{...base,operation:'inspect',pageStart:number,pageLimit:1}),'inspect',file);
    if(!valid(ticket))throw new Error('Selection changed.');const pageCount=Number(record(inspected.result.document).pageCount);
    if(!Number.isSafeInteger(pageCount)||number>pageCount)throw new Error(t('页码超出当前 PDF。','Page is outside the current PDF.'));
    const response=compareResponse(await runTool(COMPARE_TOOL,{...base,operation:'page',pageNumber:number,rotation:0}),'page',file);
    if(!valid(ticket))throw new Error('Selection changed.');const frame=compareFrame(record(response.result.page).coordinateFrame),artifact=records(response.result.artifacts)[0];
    if(frame.pageNumber!==number||artifact?.kind!=='drawing_document_page')throw new Error('Page identity changed.');
    const sheetEvidence=readPdfSheetEvidence(response.result.page,frame),pageCoverage=readPdfPageCoverage(response.result.page,frame);
    const url='';loaded.push({file,number,pageCount,frame,resultId:response.resultId,sha256:response.sha256,artifact,url,sheetEvidence,pageCoverage});
   }
   if(!valid(ticket))throw new Error('Selection changed.');return loaded;
  }catch(cause){release(loaded.map(s=>s.url));throw cause;}
 }
 async function preview(){
  const ticket=start();if(ticket===null)return;clearResult();setComparisonRange(null);setRangePending(false);setStatus(t('正在加载两版原图…','Loading original pages…'));
  try{
   const current=livePrimary.current;if(!current)throw new Error('The current workspace page changed.');
   const chosen=[current.file,currentFiles.current.find(file=>file.fileId===ids[1])];if(!chosen[1])throw new Error(t('请选择修订版 PDF。','Choose a revised PDF.'));
   const loaded=await loadPages(chosen as PdfCompareFile[],[current.number,Number(numbers[1])],ticket);
   if(!matchesPrimary(loaded[0]))throw new Error('The original page differs from the active workspace.');
   if(!valid(ticket)){release(loaded.map(s=>s.url));return;}
   release(sides.map(s=>s.url));setSides(loaded);setOriginalSide(0);setComparisonRange(makePdfComparisonRange(loaded));setPairChecked(false);setAlignmentChecked(false);setAlignmentProof(null);setPointDraftPending(false);setMatrix(['1','0','0','1','0',String(loaded[0].frame.height-loaded[1].frame.height)]);setPairingExplanation('');setHybrid([]);setOperatorDrafts([]);clearRegionPreviews();setStatus(t('请先核对图号、楼层和图纸内容，再确认对齐方式。','Check sheet identity, floor and content, then confirm alignment.'));
  }catch(cause){if(valid(ticket))setError(message(cause));}finally{finish();}
 }
 async function resultView(checked:ReturnType<typeof readVisualCompare>,ticket:number):Promise<PdfCompareResult>{
  if(!valid(ticket))throw new Error('Selection changed.');
  const c=record(checked.response.result.comparison);
  return {resultId:checked.response.resultId,sha256:checked.response.sha256,result:checked.response.result,comparison:c,urls:[],regions:checked.regions,width:Number(c.pixelWidth),height:Number(c.pixelHeight),bounds:checked.bounds};
 }
 function visualSideKey(side:PdfCompareSide){return JSON.stringify([side.file.resourceId,side.file.fileId,side.file.sha256,side.number,side.frame.coordinateSystem,side.frame.pageNumber,side.frame.width,side.frame.height,side.frame.rotation,side.frame.cropBox,side.frame.pageFingerprint]);}
 async function ensureIndexes(ticket:number){
  const selectedSides=structuredClone(sides),prepared:PdfCompareSide[]=[],authority=readPdfNativeIndexReuseCapability(await getContext());
  if(!valid(ticket))throw new Error('Selection changed.');
  if(!authority)throw new Error(t('当前应用尚不能核验已有图纸资料；没有重新解析图纸。','This application cannot verify existing drawing indexes. Drawings were not reread.'));
  for(const [i,side]of selectedSides.entries()){
   const label=i===0?'A':'B',key=visualSideKey(side),origin:PdfNativeOrigin={resultId:side.resultId,sha256:side.sha256,fileId:side.file.fileId,resourceId:side.file.resourceId,source:{sourceSha256:side.file.sha256,coordinateFrame:side.frame as PdfNativeOrigin['source']['coordinateFrame']}};
   const current=()=>{if(!valid(ticket))throw new Error('Selection changed.');};
   setStatus(t('正在复用并核验 '+label+' 的已有图纸资料…','Verifying existing drawing data for '+label+'…'));
   const cached=indexCache.current.get(key),known=cached??(side.index?{resultId:side.index.indexResultId,sha256:side.index.indexResultSha256}:undefined)
    ??(i===0?preferredRefs.current.find(value=>value?.source.resourceId===side.file.resourceId&&value.source.fileId===side.file.fileId&&value.source.sourceSha256===side.file.sha256&&value.source.pageNumber===side.number):undefined);
   let reference=known??null;
   if(!reference){
    const historic=history.items.flatMap(item=>item.sources).find(source=>source.sourceResourceId===side.file.resourceId&&source.fileId===side.file.fileId&&source.expectedSourceSha256===side.file.sha256&&source.pageNumber===side.number&&source.pageFingerprint===side.frame.pageFingerprint);
    let lookup:'missing'|'window'|'unavailable'=typeof listDrawingDocumentIndices==='function'?'missing':'unavailable';
    let cursor:string|undefined,revision:string|undefined;const ids:string[]=[],cursors=new Set<string>();
    for(let page=0;page<8&&!reference&&lookup!=='unavailable';page++){
     const request=pdfNativeIndexCatalogRequest(origin,cursor),value=await listDrawingDocumentIndices(request);current();
     const catalog=readPdfNativeIndexCatalog(value,origin,authority,request,ids);
     if(revision!==undefined&&catalog.catalogRevisionSha256!==revision)throw new Error(t('已有资料列表已变化，请重新核验；没有重新解析图纸。','The existing-index catalog changed. Verify it again; drawings were not reread.'));
     revision=catalog.catalogRevisionSha256;ids.push(...catalog.items.map(item=>item.resultId));
     reference=catalog.items.find(item=>item.complete&&item.geometryComplete&&item.textComplete)??null;
     if(reference)break;
     if(!catalog.nextCursor)break;
     if(cursors.has(catalog.nextCursor))throw new Error('The existing-index catalog did not advance.');cursors.add(catalog.nextCursor);cursor=catalog.nextCursor;
     if(page===7)lookup='window';
    }
    if(!reference&&historic)reference={resultId:historic.indexResultId,sha256:historic.indexResultSha256};
    if(!reference)throw new Error(lookup==='window'?t(label+' 的已有资料列表尚未查完。请在 PDF 矢量栏选定索引后重试；没有自动新建索引。',label+' has more catalog records beyond this lookup window. Select an index in the PDF sidebar and retry; no index was created.')
     :lookup==='unavailable'?t(label+' 尚未选定已有资料。请在现有 PDF 矢量栏选择已读取索引；不会自动重新解析。',label+' has no selected existing index. Select a completed index in the PDF sidebar; no automatic reread is performed.')
     :t(label+' 尚无完整的已有图纸资料。请先在 PDF 矢量栏选择或显式读取该页，再回来对比；此处不会自动解析。',label+' has no complete existing index. Select or explicitly read that page in the PDF sidebar, then return; this action does not parse it.'));
   }
   if(!reference)throw new Error('Missing existing drawing index.');
   let checked:PdfCompareSide;
   try{const opened=await openApplicationResult({resultId:reference.resultId,sha256:reference.sha256});current();
    const bytes=await readBinary({resultId:reference.resultId,artifactIndex:0});current();
    checked=await readVisualCompareIndex(opened,bytes,side,authority.indexExpectation);current();
    if(checked.index!.indexResultId!==reference.resultId||checked.index!.indexResultSha256!==reference.sha256)throw new Error('Existing index reference changed.');
   }catch(cause){current();throw new Error(t(label+' 的已有资料未能通过来源、页码或页框核验。请选择该页的有效索引；没有重新解析。',label+' failed source, page or frame verification. Select a valid index for this page; it was not reread.'));}
   const fresh=readPdfNativeIndexReuseCapability(await getContext());current();if(!fresh||fresh.key!==authority.key)throw new Error(t('应用授权或版本已变化，请重新打开当前工作页；没有重新解析。','Application authority or publication changed. Reopen the current page; no reread was performed.'));
   indexCache.current.set(key,{resultId:checked.index!.indexResultId,sha256:checked.index!.indexResultSha256});
   setSides(currentSides=>currentSides.map(currentSide=>visualSideKey(currentSide)===key?checked:currentSide));
   prepared.push(checked);
  }
  return prepared;
 }
 async function establishIndexes(){
  if(sides.length!==2)return;const ticket=start();if(ticket===null)return;
  try{await ensureIndexes(ticket);if(valid(ticket))setStatus(t('已复用并核验两版图纸资料，可以开始对比。','Existing drawing data for both versions was verified. The comparison is ready.'));}
  catch(cause){if(valid(ticket))setError(message(cause));}finally{finish();}
 }
 async function compare(){
  if(sides.length!==2||!pairChecked||!alignmentChecked||!pairingReady||pointDraftPending||!rangeReady)return;
  const ticket=start();if(ticket===null)return;clearResult();
  try{
   await onTaskChange?.('running',undefined,{primary:{fileId:sides[0].file.fileId,resourceId:sides[0].file.resourceId,sha256:sides[0].file.sha256,pageNumber:sides[0].number},secondary:{fileId:sides[1].file.fileId,resourceId:sides[1].file.resourceId,sha256:sides[1].file.sha256,pageNumber:sides[1].number}});
   if(!valid(ticket))return;
   const targetBounds=pdfComparisonRangeBounds(comparisonRange,sides);
   if(matrix.some(value=>!value.trim()))throw new Error(t('请填写完整的对齐参数。','Complete all alignment parameters.'));
   const prepared=await ensureIndexes(ticket),values=matrix.map(Number),threshold=Number(tolerance);
   if(!Number.isSafeInteger(threshold)||threshold<0||threshold>64)throw new Error(t('像素容差须在 0–64 之间。','Pixel tolerance must be 0–64.'));
   if(!valid(ticket))return;setStatus(t(targetBounds?'正在对比所选范围…':'正在对比两版图纸…',targetBounds?'Comparing the selected region…':'Comparing the two drawings…'));
   const pairingNote=operatorReview.active?await pdfOperatorSheetReviewNote(prepared,operatorDrafts,pairing,pairingExplanation):pdfSheetPairingNote(pairing,pairingExplanation);
   if(!valid(ticket))return;
   if(!densityReady)throw new Error(t('固定目标密度须大于 0 且不超过 4 px/pt。','Fixed target density must be greater than 0 and at most 4 px/pt.'));
   const response=await runTool(COMPARE_TOOL,visualCompareRequest(prepared,values,threshold,targetBounds,pairingNote,alignmentProof?pdfPointAlignmentNote(alignmentProof):undefined,requestedDensity));
   if(!valid(ticket))return;const checked=readVisualCompare(response,prepared,values,{pixelsPerPagePoint:requestedDensity}),view=await resultView(checked,ticket);
   if(valid(ticket)){setSettingsOpen(false);setResult(view);setReceiptName((prepared[0].file.name+' p'+prepared[0].number+' ↔ '+prepared[1].file.name+' p'+prepared[1].number).slice(0,120));setStatus(t('对比完成，请复核标出的变化。','Comparison complete. Review the highlighted changes.'));await onTaskChange?.('completed',makePdfComparisonReceipt(view,prepared,(prepared[0].file.name+' ↔ '+prepared[1].file.name).slice(0,120)),{primary:{fileId:prepared[0].file.fileId,resourceId:prepared[0].file.resourceId,sha256:prepared[0].file.sha256,pageNumber:prepared[0].number},secondary:{fileId:prepared[1].file.fileId,resourceId:prepared[1].file.resourceId,sha256:prepared[1].file.sha256,pageNumber:prepared[1].number}});}else release(view.urls);
  }catch(cause){if(valid(ticket)){await onTaskChange?.('failed').catch(()=>{});const info=record(cause);setError(requestedDensity!==undefined&&info.code==='REQUEST_INVALID'&&info.phase==='tool'
   ?t('对比设置未被接受。请降低固定目标密度，或清空以自动采样；也可缩小比较范围后重试。','The comparison settings were not accepted. Lower the fixed target density, clear it for automatic sampling, or retry with a smaller comparison region.')
   :message(cause));}}finally{finish();}
 }
 async function saveResult(){
  if(!result)return;const ticket=start();if(ticket===null)return;setStatus(t('正在保存对比…','Saving comparison…'));
  try{
   const item=makePdfComparisonReceipt(result,sides,receiptName);resolvePdfComparisonSources(item,currentFiles.current);
   const opened=await openApplicationResult({resultId:item.resultId,sha256:item.sha256});if(!valid(ticket))return;
   readSavedPdfComparison(opened,item,sides);await history.save(item);await onTaskChange?.('completed',item,{primary:{fileId:sides[0].file.fileId,resourceId:sides[0].file.resourceId,sha256:sides[0].file.sha256,pageNumber:sides[0].number},secondary:{fileId:sides[1].file.fileId,resourceId:sides[1].file.resourceId,sha256:sides[1].file.sha256,pageNumber:sides[1].number}});
   if(valid(ticket))setStatus(t('对比已保存，可以关闭或刷新页面，稍后重新打开。','Comparison saved. You can close or refresh this page and reopen it later.'));
  }catch(cause){if(valid(ticket)){setStatus('');setError(message(cause));}}finally{finish();}
 }
 async function reopen(item:PdfComparisonReceipt){
  if(!pdfWorkspaceComparisonMatches(livePrimary.current,item.sources[0])){setError(t('保存对比的原版不是当前工作台这一页。','The saved original is not the current workspace page.'));return;}
  const ticket=start();if(ticket===null)return;clearResult();setComparisonRange(null);setRangePending(false);release(sides.map(side=>side.url));setSides([]);setHybrid([]);setOperatorDrafts([]);clearRegionPreviews();setPairChecked(false);setAlignmentChecked(false);setAlignmentProof(null);setPointDraftPending(false);setPairingExplanation('');
  setStatus(t('正在核验两份原图并重新打开对比…','Verifying both originals and reopening the comparison…'));
  let loaded:PdfCompareSide[]=[],view:PdfCompareResult|null=null;
  try{
   const chosen=resolvePdfComparisonSources(item,currentFiles.current);
   const opened=await openApplicationResult({resultId:item.resultId,sha256:item.sha256});if(!valid(ticket))return;
   loaded=await loadPages(chosen,item.sources.map(source=>source.pageNumber),ticket);
   const prepared=savedPdfComparisonSides(item,loaded);if(!matchesPrimary(prepared[0]))throw new Error('The saved original frame changed.');
   const checked=readSavedPdfComparison(opened,item,prepared);
   const operator=await readSavedPdfOperatorSheetReview(record(record(checked.response.result.comparison).sheetPairing).note,prepared);
   const savedAlignment=readSavedPdfPointAlignment(record(record(checked.response.result.comparison).alignment).note,prepared.map(side=>side.frame),item.matrix);
   const savedRange=readSavedPdfComparisonRange(checked.response.result.comparison,prepared);
   if(!valid(ticket)){release(loaded.map(side=>side.url));return;}
   view=await resultView(checked,ticket);
   if(!valid(ticket)){release(loaded.map(side=>side.url));release(view.urls);return;}
   setIds(chosen.map(file=>file.fileId));setNumbers(item.sources.map(source=>String(source.pageNumber)));setSides(prepared);setComparisonRange(savedRange);setMatrix(item.matrix.map(String));setAlignmentProof(savedAlignment);setTolerance(String(item.pixelTolerance));setFixedDensity(checked.requestedDensity===undefined?'':String(checked.requestedDensity));setSettingsOpen(false);setResult(view);setReceiptName(item.name);setOperatorDrafts(operator?.drafts??[]);setPairingExplanation(operator?.explanation??'');
   setStatus(t('已重新核验来源并打开保存的对比；再次运行前请重新确认图纸对应及对齐参数。','Sources verified and saved comparison reopened. Reconfirm sheet pairing and alignment before another run.'));
  }catch(cause){release(loaded.map(side=>side.url));if(view)release(view.urls);if(valid(ticket)){setStatus('');setError(message(cause));}}finally{finish();}
 }
 const filteredHistory=history.items.filter(item=>pdfWorkspaceComparisonMatches(primary,item.sources[0])).filter(item=>[item.name,...item.sources.map(source=>files.find(file=>file.fileId===source.fileId&&file.resourceId===source.sourceResourceId)?.name??source.fileId)].join(' ').toLocaleLowerCase().includes(historyQuery.trim().toLocaleLowerCase()));
 const savedCurrent=history.items.some(item=>item.resultId===result?.resultId&&item.sha256===result?.sha256);
 const selectedIndex=result?.regions.findIndex(region=>region.id===selected)??-1;
 function resumeComparison(){setTextFocusActive(false);setCanvasFocus(null);setTextFocusVersion(value=>value+1);setHybridFocusVersion(value=>value+1);setNativeFocusVersion(value=>value+1);}
 function cancelTextFocus(){flushSync(()=>{resumeComparison();setFocusRevision(nextPdfComparisonFocusRevision);});}
 function focusTextMatch(side:number){flushSync(()=>{setCanvasFocus(side===0||side===1?{side,state:'opening'}:null);setHybridFocusVersion(value=>value+1);setNativeFocusVersion(value=>value+1);setTextFocusActive(true);setOriginalSide(null);setSelected('');publish.current(null);});}
 function focusHybridRegion(side:number){flushSync(()=>{setCanvasFocus(side===0||side===1?{side,state:'opening'}:null);setTextFocusVersion(value=>value+1);setNativeFocusVersion(value=>value+1);setTextFocusActive(true);setOriginalSide(null);publish.current(null);});}
 function focusNativeRecord(side:number){flushSync(()=>{setCanvasFocus(side===0||side===1?{side,state:'opening'}:null);setTextFocusVersion(value=>value+1);setHybridFocusVersion(value=>value+1);setTextFocusActive(true);setOriginalSide(null);publish.current(null);});}
 function focusReady(side:number){setCanvasFocus(previous=>previous?.side===side?{side:previous.side,state:'ready'}:previous);}
 function acquireRegionFocus(){const ticket=start();if(ticket!==null)setRegionFocusBusy(true);return ticket;}
 function releaseRegionFocus(){if(mounted.current)setRegionFocusBusy(false);finish();}
 async function analyzeRegions(){
  if(!result||sides.length!==2||!textOpen.current)return;const ticket=start();if(ticket===null)return;
  const captured=result,region=result.regions.find(region=>region.id===selected),values=matrix.map(Number),current=()=>valid(ticket)&&textOpen.current;
  setHybridError('');setStatus(t('正在分析已有索引中的区域内容…','Analyzing regional content in the existing indexes…'));
  try{
   const prepared=await ensureIndexes(ticket);if(!current())return;
   const areas=pdfHybridComparisonAreas(prepared,values,captured.bounds,region?.bounds,captured.comparison.requestedBounds as number[]|undefined),maps:Array<PdfHybridRegionEvidence|null>=[null,null],expectations:Array<PdfHybridStoredExpectation|null>=[null,null];
   if(!areas[0])throw new Error('The selected area does not intersect the original page.');
   const authority=readPdfNativeIndexReuseCapability(await getContext());if(!current())return;if(!authority)throw new Error('Application authority changed.');
   for(const [i,side]of prepared.entries()){
    if(!areas[i])continue;
    const opened=await openApplicationResult({resultId:side.index!.indexResultId,sha256:side.index!.indexResultSha256});if(!current())return;
    const bytes=await readBinary({resultId:side.index!.indexResultId,artifactIndex:0});if(!current())return;
    const checked=await readVisualCompareIndex(opened,bytes,side,authority.indexExpectation);if(!current())return;
    const expected=pdfHybridStoredExpectation(opened,checked,authority.indexExpectation.projectId,authority.indexExpectation.resourceIds),request=pdfHybridAnalyzeRequest(checked,areas[i]!);
    const response=await runTool(COMPARE_TOOL,request);if(!current())return;
    maps[i]=readStoredPdfHybridRegionEvidence(response,checked,request,expected);expectations[i]=expected;
   }
   const fresh=readPdfNativeIndexReuseCapability(await getContext());if(!current())return;if(!fresh||fresh.key!==authority.key)throw new Error('Application authority changed.');
   setHybrid(maps);setHybridExpectations(expectations);setStatus(t('区域内容已分析；点击格子可在当前画布定位。不会自动识别图片文字。','Regional content is ready. Select a cell to locate it in the current canvas. Image text recognition does not run automatically.'));
  }catch(cause){if(current()){const capacity=cause instanceof PdfHybridCapacityError?cause:pdfHybridSdkCapacityFailure(cause);setHybridError(capacity?t('当前区域超出本次分析容量。请选择更小的差异区域，或在比较设置中缩小范围后再分析；已有索引和对比结果已保留，无需重新读取图纸。','This area exceeds the bounded analysis capacity. Choose a smaller difference region, or reduce the comparison extent before analyzing. Existing indexes and comparison results are retained; drawings do not need to be reread.'):t('当前区域缺少有效索引或来源核验未通过。请在 PDF 矢量栏选定该页已有索引后重试；没有重新解析或识别文字。','A valid existing index is missing or source verification failed. Select the page’s existing index in the PDF sidebar and retry. No parsing or image text recognition was run.'));setStatus('');}}
  finally{finish();}
 }
 async function prepareTextMatches(){
  const ticket=++textEpoch.current,sourceTicket=epoch.current;setTextSides([]);setTextError('');setTextLoading(true);
  const current=()=>mounted.current&&textOpen.current&&ticket===textEpoch.current&&sourceTicket===epoch.current;
  try{if(sides.length!==2||sides.some(side=>!side.index))throw new Error('Missing existing sealed indexes.');const prepared:PdfCompareSide[]=[];
   for(const side of sides){if(side.indexManifestSha256){prepared.push(side);continue;}const response=compareResponse(await openApplicationResult({resultId:side.index!.indexResultId,sha256:side.index!.indexResultSha256}),'index',side.file);if(!current())return;
    const manifest=record(response.result.index).manifestSha256;if(response.resultId!==side.index!.indexResultId||response.sha256!==side.index!.indexResultSha256||!sealedSha(manifest)||!sameValue((()=>{const f=compareFrame(record(response.result.page).coordinateFrame);return [f.coordinateSystem,f.pageNumber,f.width,f.height,f.rotation,f.cropBox,f.pageFingerprint];})(),[side.frame.coordinateSystem,side.frame.pageNumber,side.frame.width,side.frame.height,side.frame.rotation,side.frame.cropBox,side.frame.pageFingerprint]))throw new Error('The existing index changed.');prepared.push({...side,indexManifestSha256:manifest});}
   if(current())setTextSides(prepared);
  }catch{if(current())setTextError(t('当前两页缺少有效的已封存索引，暂不能匹配文字；不会自动重新读取图纸。','The current pages lack valid existing sealed indexes. Text matching is unavailable; drawings are not reread automatically.'));}
  finally{if(current())setTextLoading(false);}
 }
 function locateRegion(index:number|null){if(!result)return;const region=index===null?null:result.regions[index];if(index!==null&&!region)return;resumeComparison();if(selected!==(region?.id??'')){setHybrid([]);setHybridExpectations([]);setHybridError('');}setOriginalSide(null);setSelected(region?.id??'');setFocusRevision(nextPdfComparisonFocusRevision);}
 function regionNavigationKey(event:KeyboardEvent<HTMLDivElement>){
  if(displayBusy||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||!result?.regions.length)return;
  const target=event.target as HTMLElement;if(target.tagName!=='BUTTON'||!event.currentTarget.contains(target))return;
  const list=event.currentTarget===regionList.current,from=list?Number(target.getAttribute('data-comparison-region-index')):selectedIndex;
  if(list&&(!Number.isSafeInteger(from)||from<0||from>=result.regions.length))return;
  const index=event.key==='ArrowRight'||list&&event.key==='ArrowDown'?Math.min(result.regions.length-1,from+1)
   :event.key==='ArrowLeft'||list&&event.key==='ArrowUp'?Math.max(0,from-1)
   :event.key==='Home'?0:event.key==='End'?result.regions.length-1:null;
  if(index===null)return;event.preventDefault();event.stopPropagation();locateRegion(index);
  if(list){const button=regionList.current?.querySelector<HTMLButtonElement>('button[data-comparison-region-index="'+index+'"]');button?.focus({preventScroll:true});button?.scrollIntoView({block:'nearest',inline:'nearest'});}
 }

 function applyRange(){try{const bounds=rangeDraft.map(value=>value.trim()===''?NaN:Number(value));clearResult();setComparisonRange(makePdfComparisonRange(sides,bounds));setRangePending(false);setError('');}catch(cause){setError(message(cause));}}
 function changeOperator(index:number,key:'drawingId'|'title'|'revision',value:string){clearResult();setPairChecked(false);setOperatorDrafts(old=>old.map((draft,i)=>i===index?{...draft,[key]:value}:draft));}
 function changeOperatorBounds(index:number,axis:number,value:string){clearResult();setPairChecked(false);setOperatorDrafts(old=>old.map((draft,i)=>i===index?{...draft,bounds:(draft.bounds??[NaN,NaN,NaN,NaN]).map((n,j)=>j===axis?value.trim()===''?NaN:Number(value):n)}:draft));}
 const restoringSaved=!!launchPreset?.savedResult&&!result&&!error&&(busy||loadedPreset.current!==presetKey);
 const showSetup=(!result&&!restoringSaved)||settingsOpen;
 return <section className="cad-workspace-compare cad-designer-comparison" aria-label={pdfComparisonTitle(locale)}>
 <div className="cad-workspace-compare__scroll">
  {!primary?<p role="alert">{t('请先打开 PDF 原图。','Open an original PDF first.')}</p>:null}
  {result?<section className="cad-workspace-compare-review" aria-label={t('图面差异','Visual differences')}>
   <div className="cad-designer-comparison-count"><strong>{result.regions.length}</strong><span>{designer.regions}</span></div>
   {canvasFocus&&sides[canvasFocus.side]?<p role="status" data-comparison-canvas-side={canvasFocus.side===0?'A':'B'} data-comparison-focus-state={canvasFocus.state}>{canvasFocus.state==='opening'?t('正在定位：','Locating: '):t('当前画布：','Current canvas: ')}{canvasFocus.side===0?t('A 原版','A original'):t('B 修订版','B revision')} · {files.find(file=>file.resourceId===sides[canvasFocus.side].file.resourceId&&file.fileId===sides[canvasFocus.side].file.fileId&&file.sha256===sides[canvasFocus.side].file.sha256)?.name??sides[canvasFocus.side].file.name} · {t('页','p.')} {sides[canvasFocus.side].number}</p>:null}
   <div className="cad-workspace-compare-modes" role="group" aria-label={t('查看图纸','View drawing')}>
    {(['primary','secondary','overlay','difference'] as const).map(mode=><CadButton type="button" key={mode} disabled={displayBusy} aria-pressed={!textFocusActive&&originalSide===null&&displayMode===mode} onClick={()=>{resumeComparison();setOriginalSide(null);setDisplayMode(mode);}}>{designer[mode]}</CadButton>)}
   </div>
   {displayMode==='overlay'?<label className="cad-designer-opacity">{designer.opacity}<CadInput aria-label={designer.opacity} type="range" min="0" max="100" value={opacity} disabled={displayBusy||originalSide!==null} onChange={event=>{resumeComparison();setOpacity(event.target.value);}}/></label>:null}
   <div className="cad-workspace-compare-navigation" role="group" aria-label={t('差异导航','Difference navigation')} onKeyDown={regionNavigationKey}>
    <CadButton type="button" disabled={displayBusy||selectedIndex<=0} title={designer.previous} aria-label={t('上一处差异','Previous difference')} onClick={()=>locateRegion(selectedIndex-1)}>←</CadButton>
    <span aria-live="polite" aria-atomic="true">{selectedIndex<0?'—':selectedIndex+1} / {result.regions.length}</span>
    <CadButton type="button" disabled={displayBusy||selectedIndex>=result.regions.length-1} title={designer.next} aria-label={t('下一处差异','Next difference')} onClick={()=>locateRegion(selectedIndex+1)}>→</CadButton>
   </div>
   <CadButton type="button" className="cad-workspace-compare-overview" disabled={displayBusy} onClick={()=>locateRegion(null)}>{designer.fit}</CadButton>
   <small className="cad-designer-comparison-key">{designer.legend}</small>
   {result.comparison.regionsTruncated?<small>{t('这里只列出封存结果中的有限区域，不代表所有差异。','Only the bounded regions in the sealed result are listed; this is not every difference.')}</small>:null}
   {(previewState==='failed'||previewState==='opening')?<><p role="status">{previewState==='failed'?t('画布授权或显示失败；请重新打开有效结果。','Canvas authorization or display failed. Reopen a valid result.'):previewState==='opening'?t('正在核验当前画布…','Verifying the current canvas…'):t('结果在同一工作台画布显示；像素差异不是构件或工程量。','The result uses the same workspace canvas. Pixel differences are not components or quantities.')}</p></>:null}
   <div className="cad-designer-comparison-save">{savedCurrent?<span role="status">✓ {designer.saved}</span>:<CadButton type="button" disabled={uiBusy||!receiptName.trim()} onClick={()=>void saveResult()}>{designer.save}</CadButton>}</div>
  </section>:null}
  {status&&(busy||!result)?<p role="status">{status}</p>:null}
  {error?<p role="alert" className="cad-compare-error">{error}</p>:null}
  <details className="cad-designer-comparison-settings" open={showSetup} onToggle={event=>{if(event.target!==event.currentTarget)return;const open=event.currentTarget.open;setSettingsOpen(open);if(!open){textOpen.current=false;setTextReviewOpen(false);textEpoch.current++;setTextLoading(false);setHybridFocusVersion(value=>value+1);if(textFocusActive||regionFocusBusy)cancelTextFocus();}}}>
   <summary>{designer.settings}</summary>
   {showSetup?<div className="cad-designer-comparison-settings-body">
    <div className="cad-workspace-compare-current"><strong>{t('原版图纸','Original drawing')}</strong><span>{primary?.file.name??t('当前页不可用','Current page unavailable')} · {t('页','p.')} {primary?.number??'—'}</span></div>
    {result?<>
     <div className="cad-workspace-compare-result" aria-label={reviewLabels.current}><strong>{receiptName||reviewLabels.current}</strong><span>{result.comparison.renderScope==='selected_region'?reviewLabels.local:result.comparison.renderScope==='page_overview'?reviewLabels.page:reviewLabels.unknown}</span><small>A · {sides[0]?.file.name} · {t('页','p.')} {sides[0]?.number} ↔ B · {sides[1]?.file.name} · {t('页','p.')} {sides[1]?.number}</small></div>
     <details className="cad-designer-comparison-jump"><summary>{designer.jump}</summary><small id={regionHelpId}>{reviewLabels.keyboard}</small><div className="cad-workspace-compare-regions" ref={regionList} role="group" aria-label={reviewLabels.regions} aria-describedby={regionHelpId} onKeyDown={regionNavigationKey}>{result.regions.map((region,i)=><CadButton key={region.id} type="button" disabled={displayBusy} data-comparison-region-index={i} tabIndex={(selectedIndex>=0?selectedIndex:0)===i?0:-1} aria-label={t('查看差异区域','View difference region')+' '+(i+1)} aria-pressed={selected===region.id} onClick={()=>locateRegion(i)}>{t('变化','Change')} {i+1}</CadButton>)}</div></details>
     <details className="cad-comparison-display-help"><summary>{t("显示说明","Display help")}</summary><small data-comparison-automatic-clarity>{reviewLabels.clarity}</small><p>{t("红色为原版减少，绿色为修订版增加；像素差异需对照原图复核。","Red marks removed ink; green marks added ink. Review pixel differences against the originals.")}</p></details>
         <details onToggle={event=>{if(event.target!==event.currentTarget)return;const open=event.currentTarget.open;textOpen.current=open;setTextReviewOpen(open);if(open)void prepareTextMatches();else{textEpoch.current++;setTextLoading(false);setHybridFocusVersion(value=>value+1);if(textFocusActive||regionFocusBusy)cancelTextFocus();}}}>
     <summary>{t('详细复核','Detailed review')}</summary>
     {textLoading?<p role="status">{t('正在核验现有索引引用…','Verifying existing index references…')}</p>:null}{textError?<p role="status">{textError}</p>:null}
     {textReviewOpen&&textSides.length===2?<PdfComparisonTextMatches sides={textSides} busy={uiBusy} locale={locale} focusVersion={textFocusVersion} onFocusStart={focusTextMatch} onFocusReady={focusReady} onFocusCancel={cancelTextFocus} viewport={()=>{const rect=viewport?.();return rect?{id:previewId,...rect}:null;}}/>:null}
     {textReviewOpen&&textSides.length===2?<PdfNativeComparison sides={textSides} matrix={matrix} range={comparisonRange} visual={result} selectedRegion={selected} savedVisual={history.items.find(item=>item.resultId===result.resultId&&item.sha256===result.sha256)??null} review={{pairChecked,alignmentChecked,pairingReady,pointDraftPending,rangeReady}} notesKey={JSON.stringify([operatorDrafts,pairingExplanation,alignmentProof])} prepareNotes={async prepared=>({pairingNote:operatorReview.active?await pdfOperatorSheetReviewNote(prepared,operatorDrafts,pairing,pairingExplanation):pdfSheetPairingNote(pairing,pairingExplanation),alignmentNote:alignmentProof?pdfPointAlignmentNote(alignmentProof):'Explicit operator-reviewed affine alignment in canonical PDF page points; not engineering approval.'})} busy={displayBusy} locale={locale} acquire={acquireRegionFocus} release={releaseRegionFocus} onEnsureIndexes={establishIndexes} focusVersion={nativeFocusVersion} onFocusStart={focusNativeRecord} onFocusReady={focusReady} onFocusCancel={cancelTextFocus} viewport={()=>{const rect=viewport?.();return rect?{id:previewId,...rect}:null;}}/>:null}
     <CadButton type="button" disabled={uiBusy} onClick={()=>void analyzeRegions()}>{t('分析区域内容','Analyze regional content')}</CadButton>
     <p>{selected?t('分析所选差异区域及修订版对应范围。','Analyze the selected difference region and the corresponding revised area.'):t('分析当前比较范围及修订版对应范围。','Analyze the current comparison extent and the corresponding revised area.')} {t('只使用已有索引，不重新解析，也不会自动识别图片文字。','Uses existing indexes only, without rereading drawings or automatically recognizing image text.')}</p>
     {hybridError?<p role="alert">{hybridError}</p>:null}
     {textReviewOpen&&hybrid.length===2?<PdfHybridRegionReview sides={sides} maps={hybrid} busy={uiBusy} locale={locale} viewport={()=>{const rect=viewport?.();return rect?{id:previewId,...rect}:null;}} inlineReview={{expectations:hybridExpectations,focusVersion:hybridFocusVersion,activeSide:canvasFocus?.state==='ready'?canvasFocus.side:null,acquire:acquireRegionFocus,isCurrent:valid,release:releaseRegionFocus,onFocusStart:focusHybridRegion,onFocusReady:focusReady,onFocusCancel:cancelTextFocus}}/>:null}
     <PdfComparisonCoverage comparison={result.comparison} width={result.width} height={result.height} locale={locale}/><label>{t('对比名称','Comparison name')}<CadInput aria-label={t('对比名称','Comparison name')} maxLength={120} value={receiptName} disabled={uiBusy||savedCurrent} onChange={event=>setReceiptName(event.target.value)}/></label><CadButton disabled={uiBusy||savedCurrent||!receiptName.trim()} onClick={()=>void saveResult()}>{savedCurrent?t('已保存','Saved'):t('保存对比','Save comparison')}</CadButton>
    </details>
    </>:null}
      <details className="cad-workspace-compare-setup" open={!result}>
   <summary>{t('修订图纸与对齐','Revision and alignment')}</summary>
   <details className="cad-comparison-revision" open={sides.length!==2}><summary>{t('修订版 B','Revision B')}<span title={available.find(file=>file.fileId===ids[1])?.name}>{available.find(file=>file.fileId===ids[1])?.name??t('选择图纸','Choose drawing')}</span></summary><fieldset disabled={uiBusy||!primary}><legend>{t('修订版 B','Revision B')}</legend><label>{t('PDF 文件','PDF file')}<CadSelect aria-label={t('修订版 PDF','Revised PDF')} value={ids[1]} onChange={event=>{invalidateSources();setIds([primary?.file.fileId??'',event.target.value]);}}><option value="">{t('选择 PDF','Select a PDF')}</option>{available.map(file=><option key={file.fileId} value={file.fileId}>{file.name}</option>)}</CadSelect></label><label>{t('页码','Page')}<CadInput aria-label={t('修订版页码','Revised page')} type="number" min="1" max="500" value={numbers[1]} onChange={event=>{invalidateSources();setNumbers([String(primary?.number??1),event.target.value]);}}/></label><CadButton type="button" disabled={!ids[1]} onClick={()=>void preview()}>{t('加载两版原图','Load original pages')}</CadButton></fieldset></details>
   {sides.length===2?<>
    <div className="cad-workspace-compare-originals" role="group" aria-label={t('查看未对齐原图','View unaligned originals')}>{sides.map((side,i)=><CadButton key={i} type="button" disabled={uiBusy} aria-pressed={originalSide===i} onClick={()=>{resumeComparison();setOriginalSide(i);}}>{i===0?t('查看原图 A','View original A'):t('查看原图 B','View original B')}</CadButton>)}</div>
    {originalSide!==null?<p role="status">{t('正在查看原图，请核对图纸位置。','Original drawing: check its position.')}</p>:null}
    <details><summary>{t('核对图号与版本','Check drawing identity')}</summary>
     {sides.map((side,i)=><div key={i}><strong>{i===0?'A':'B'} · {side.file.name}</strong><small>{side.sheetEvidence?.clues.map(clue=>clue.value).join(' · ')||t('文字线索不足，不代表图上没有文字。','Text clues are insufficient; the drawing may still contain text.')}</small></div>)}
     <CadButton type="button" disabled={uiBusy} onClick={()=>{clearResult();setPairChecked(false);setOperatorDrafts(emptyPdfOperatorSheetDrafts());}}>{t('填写人工标题栏记录','Enter manual title-block record')}</CadButton>
     {operatorDrafts.map((draft,i)=><fieldset key={i} disabled={uiBusy}><legend>{i===0?'A':'B'} · {t('人工观察，不是原生文字或 OCR','Manual observation, not native text or OCR')}</legend>{(['drawingId','title','revision'] as const).map(key=><label key={key}>{({drawingId:t('逐字图号','Literal drawing ID'),title:t('标题（选填）','Title (optional)'),revision:t('修订文字（选填）','Revision (optional)')})[key]}<CadInput aria-label={String(i)+' '+key} value={draft[key]} onChange={event=>changeOperator(i,key,event.target.value)}/></label>)}<small>{t('标题栏范围，PDF 页点，Y 向上；请在主画布核对。','Title-block bounds in PDF page points, Y up. Review them in the main canvas.')}</small><div className="cad-workspace-compare-coordinates">{['x min','y min','x max','y max'].map((axis,j)=><label key={axis}>{axis}<CadInput aria-label={String(i)+' title '+axis} type="number" value={Number.isFinite(draft.bounds?.[j])?String(draft.bounds![j]):''} onChange={event=>changeOperatorBounds(i,j,event.target.value)}/></label>)}</div></fieldset>)}
     <label>{t('图纸对应复核说明','Sheet-pair review explanation')}<CadTextArea aria-label={t('图纸对应复核说明','Sheet-pair review explanation')} maxLength={500} value={pairingExplanation} disabled={uiBusy} onChange={event=>{clearResult();setPairChecked(false);setPairingExplanation(event.target.value);}}/></label>
     <small>{!pairingReady?t('图号线索缺失或冲突时，须填写有效人工记录和必要说明。','Missing or conflicting drawing IDs require valid manual records and an explanation.'):t('记录完整仍需显式确认，不自动勾选。','Complete records still require explicit confirmation.')}</small>
    </details>
    <fieldset disabled={uiBusy} className="cad-workspace-compare-gates"><legend>{t('确认图纸','Confirm drawings')}</legend>
     <label><CadInput aria-label={t('确认图纸对应','Confirm sheet pairing')} type="checkbox" checked={pairChecked} disabled={!pairingReady} onChange={event=>{if(!event.target.checked)clearResult();setPairChecked(event.target.checked);}}/>{t('已核对图号、楼层和版本对应','I checked drawing ID, floor and revision correspondence')}</label>
     <CadButton type="button" onClick={()=>{clearResult();setMatrix(['1','0','0','1','0',String(sides[0].frame.height-sides[1].frame.height)]);setAlignmentProof(null);setAlignmentChecked(false);setPointDraftPending(false);}}>{t('按页面对齐','Align page edges')}</CadButton>

     <label><CadInput aria-label={t('确认坐标对齐','Confirm alignment')} type="checkbox" checked={alignmentChecked} onChange={event=>{if(!event.target.checked)clearResult();setAlignmentChecked(event.target.checked);}}/>{t('两版图纸的位置已对齐','Both drawings are aligned')}</label>
    </fieldset>
    <details className="cad-comparison-advanced"><summary>{t("高级设置","Advanced settings")}</summary><details><summary>{t('坐标参数（修订版到原版）','Coordinates (revision to original)')}</summary><div className="cad-workspace-compare-coordinates">{['a','b','c','d','tx','ty'].map((label,i)=><label key={label}>{label}<CadInput aria-label={'PDF '+label} type="number" step="any" value={matrix[i]} onChange={event=>{clearResult();setAlignmentChecked(false);setAlignmentProof(null);setPointDraftPending(false);setMatrix(old=>old.map((n,j)=>i===j?event.target.value:n));}}/></label>)}</div></details><details><summary>{t('比较范围与采样','Comparison extent and sampling')}</summary><CadButton type="button" disabled={uiBusy} onClick={()=>{clearResult();setComparisonRange(makePdfComparisonRange(sides));setRangePending(false);}}>{t('使用原版整页','Use whole original page')}</CadButton><div className="cad-workspace-compare-coordinates">{['x min','y min','x max','y max'].map((axis,i)=><label key={axis}>{axis}<CadInput aria-label={'comparison '+axis} type="number" value={rangeDraft[i]} disabled={uiBusy} onChange={event=>{clearResult();setRangePending(true);setRangeDraft(old=>old.map((n,j)=>j===i?event.target.value:n));}}/></label>)}</div><CadButton type="button" disabled={uiBusy} onClick={applyRange}>{t('应用局部范围','Apply local bounds')}</CadButton><p>{comparisonRange?.scope==='selected_region'?t('局部范围','Local bounds')+': '+comparisonRange.bounds?.join(', '):t('原版整页','Whole original page')}</p><label>{t('像素容差','Pixel tolerance')}<CadInput aria-label="Pixel tolerance" type="number" min="0" max="64" value={tolerance} disabled={uiBusy} onChange={event=>{clearResult();setTolerance(event.target.value);}}/></label><label>{t('目标密度（空白为自动）','Target density (blank for auto)')}<CadInput aria-label="Fixed target density (blank for auto)" type="number" min="0" max="4" step="any" value={fixedDensity} disabled={uiBusy} onChange={event=>{clearResult();setFixedDensity(event.target.value);}}/></label></details></details>

   </>:null}
  </details>
  {filteredHistory.length>0||history.error?<details className="cad-workspace-compare-history">
   <summary>{history.error?t('已保存对比暂不可用','Saved comparisons unavailable'):t('当前原图的已保存对比','Saved comparisons for this original')}{!history.loading&&!history.error?<> · {filteredHistory.length}</>:null}</summary>
   <CadButton type="button" disabled={uiBusy||history.loading} onClick={()=>void history.load()}>{t('刷新已保存对比','Refresh saved comparisons')}</CadButton>
   {history.loading?<p role="status">{t('正在读取…','Loading…')}</p>:null}
   {history.error?<p role="alert">{message(history.error)}</p>:null}
   {filteredHistory.map(item=><CadButton className="cad-workspace-compare-saved" key={item.resultId} type="button" disabled={uiBusy} aria-pressed={item.resultId===result?.resultId&&item.sha256===result?.sha256} onClick={()=>void reopen(item)} aria-label={t('打开已保存对比','Open saved comparison')+' '+item.name}><strong>{item.name}</strong>{item.resultId===result?.resultId&&item.sha256===result?.sha256?<small className="cad-workspace-compare-active">{reviewLabels.opened}</small>:null}<small>{item.renderScope==='selected_region'?t('局部结果','Local result'):t('整页结果','Page result')} · {new Date(item.savedAt).toLocaleString(locale)}</small></CadButton>)}
   {!history.loading&&!history.error&&!filteredHistory.length?<p>{t('这一原图页暂无匹配的保存结果。不会自动打开其他图纸的对比。','No saved result matches this original page. Comparisons for other originals are not opened automatically.')}</p>:null}
  </details>:null}
    {status&&result&&!busy?<small role="status">{status}</small>:null}
   </div>:null}
  </details>
 </div>
 {showSetup?<footer className="cad-workspace-compare__footer"><CadButton type="button" className="cad-button primary" disabled={sides.length!==2||uiBusy||!pairChecked||!alignmentChecked||!pairingReady||pointDraftPending||!densityReady||!rangeReady} onClick={()=>void compare()}>{result?designer.recompare:designer.start}</CadButton></footer>:null}
 </section>;
}
