import type {CadReviewCoordinateFrame} from '#shared/applications';
import type {DrawingDocumentVisualComparison} from '../../free-application/documents/freeApplicationDrawingDocumentVisualComparison';
import {drawingDocumentCoordinateFrame} from '../../free-application/documents/freeApplicationDrawingDocument';
import {drawingDocumentTransformPoint,drawingDocumentViewTransform} from '../../free-application/documents/freeApplicationDrawingDocumentIndex';
import {cadMultiplyMatrix,type CadMatrix} from './CadInsertTransform';
import {cadReviewRasterImage} from './CadReviewRaster';
import {readFreeApplicationComparisonRegion,type FreeApplicationComparisonRegionBinding,type FreeApplicationComparisonRegionRequest,type FreeApplicationComparisonRegionMetadata} from '../../free-application/documents/freeApplicationComparisonRegion';
import type {CadComparisonLodTile,CadComparisonLodBatch} from './CadPreviewComparisonLod';
import {freeApplicationComparisonBatchRequest,readFreeApplicationComparisonBatch,type FreeApplicationComparisonBatchRequest} from '../../free-application/documents/freeApplicationComparisonBatch';

type Bounds=[number,number,number,number];
export type CadVisualComparisonMode='primary'|'secondary'|'overlay'|'difference';
export type CadPreviewVisualComparisonBinding={pageResultId:string;pageResultSha256:string;sourceSha256:string;frame:CadReviewCoordinateFrame;
 comparisonResultId:string;comparisonResultSha256:string;comparisonSha256:string;canonicalFrame:CadReviewCoordinateFrame};
type Layer=DrawingDocumentVisualComparison['artifacts'][number];
export type CadPreviewVisualComparisonLod={binding:FreeApplicationComparisonRegionBinding;canonicalToView:CadMatrix;read:(request:FreeApplicationComparisonRegionRequest,signal:AbortSignal)=>Promise<Response>;readBatch?:(request:FreeApplicationComparisonBatchRequest,signal:AbortSignal)=>Promise<Response>;finish:(signal:AbortSignal)=>void};
export type CadPreviewVisualComparisonTile={metadata:FreeApplicationComparisonRegionMetadata;images:readonly HTMLImageElement[]};
export type CadPreviewVisualComparison=Readonly<{key:string;binding:CadPreviewVisualComparisonBinding;mode:CadVisualComparisonMode;opacity:number;
 pixelWidth:number;pixelHeight:number;imageToView:CadMatrix;coverageBounds:Bounds;focusRegionId?:string;focusRevision?:number;focusBounds?:Bounds;
 lod?:Readonly<CadPreviewVisualComparisonLod>;layers:readonly Layer[];read:(artifactIndex:number,signal:AbortSignal)=>Promise<Response>;revalidate:(signal:AbortSignal)=>Promise<void>}>;
export type CadPreviewVisualComparisonImages={key:string;images:readonly HTMLImageElement[]};
const issued=new WeakSet<object>();
const sha=(v:string)=>/^[a-f0-9]{64}$/u.test(v),uuid=(v:string)=>/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(v);
const sameFrame=(a:CadReviewCoordinateFrame,b:CadReviewCoordinateFrame)=>a.coordinateSystem===b.coordinateSystem&&a.pageNumber===b.pageNumber&&a.pageFingerprint===b.pageFingerprint
 &&a.width===b.width&&a.height===b.height&&a.rotation===b.rotation&&a.cropBox.every((n,i)=>n===b.cropBox[i]);
function fail():never{throw new Error('The read-only comparison no longer matches the current original page.');}
function frozen<T>(v:T):T{if(v&&typeof v==='object'){for(const item of Object.values(v))frozen(item);Object.freeze(v);}return v;}
function mappedBounds(b:readonly number[],matrix:CadMatrix):Bounds{
 const points=[[b[0]!,b[1]!],[b[0]!,b[3]!],[b[2]!,b[1]!],[b[2]!,b[3]!]].map(p=>drawingDocumentTransformPoint(p as [number,number],matrix));
 return [Math.min(...points.map(p=>p[0])),Math.min(...points.map(p=>p[1])),Math.max(...points.map(p=>p[0])),Math.max(...points.map(p=>p[1]))];
}
/** Host issuer only. The bridge accepts sealed references, never these callbacks, matrices or image URLs. */
export function createCadPreviewVisualComparison(binding:CadPreviewVisualComparisonBinding,checked:DrawingDocumentVisualComparison,
 display:{mode:CadVisualComparisonMode;opacity:number;focusRegionId?:string;focusRevision?:number},read:CadPreviewVisualComparison['read'],revalidate:CadPreviewVisualComparison['revalidate'],lodOptions?:Omit<CadPreviewVisualComparisonLod,'canonicalToView'>):CadPreviewVisualComparison{
 const hasFocusRevision=Object.hasOwn(display,'focusRevision'),focusRevision=hasFocusRevision?display.focusRevision:undefined;
 if(hasFocusRevision&&(typeof focusRevision!=='number'||!Number.isSafeInteger(focusRevision)||focusRevision<0))fail();
 if(!uuid(binding.pageResultId)||!sha(binding.pageResultSha256)||!sha(binding.sourceSha256)||!uuid(binding.comparisonResultId)||!sha(binding.comparisonResultSha256)
  ||!sha(binding.comparisonSha256)||binding.comparisonSha256!==checked.comparisonSha256||typeof read!=='function'||typeof revalidate!=='function'
  ||!['primary','secondary','overlay','difference'].includes(display.mode)||!Number.isFinite(display.opacity)||display.opacity<0||display.opacity>1)fail();
 const copy=structuredClone(binding);copy.frame=drawingDocumentCoordinateFrame(copy.frame);copy.canonicalFrame=drawingDocumentCoordinateFrame(copy.canonicalFrame);
 if(!sameFrame(copy.canonicalFrame,checked.primaryFrame))fail();
 const rotation=((copy.frame.rotation-copy.canonicalFrame.rotation+360)%360) as 0|90|180|270;
 const transform=drawingDocumentViewTransform(copy.canonicalFrame,rotation);
 if(copy.frame.pageNumber!==copy.canonicalFrame.pageNumber||copy.frame.coordinateSystem!==copy.canonicalFrame.coordinateSystem||copy.frame.width!==transform.width||copy.frame.height!==transform.height
  ||copy.frame.rotation!==transform.rotation||!copy.frame.cropBox.every((n,i)=>n===copy.canonicalFrame.cropBox[i])||rotation===0&&copy.frame.pageFingerprint!==copy.canonicalFrame.pageFingerprint)fail();
 const focus=display.focusRegionId===undefined?undefined:checked.regions.find(r=>r.id===display.focusRegionId);if(display.focusRegionId!==undefined&&!focus)fail();
 const layers=structuredClone(checked.artifacts),imageToView=cadMultiplyMatrix(transform.matrix,checked.imageToPage),coverageBounds=mappedBounds(checked.bounds,transform.matrix);
 const key=JSON.stringify([copy,layers,checked.pixelWidth,checked.pixelHeight,checked.imageToPage]);
 let lod:CadPreviewVisualComparisonLod|undefined;if(lodOptions){const batchRead=lodOptions.readBatch;if(batchRead!==undefined&&typeof batchRead!=='function')fail();const expected=structuredClone(lodOptions.binding);if(expected.resultId!==copy.comparisonResultId||expected.resultSha256!==copy.comparisonResultSha256||expected.comparisonSha256!==copy.comparisonSha256||expected.primarySourceSha256!==copy.sourceSha256||!sameFrame(expected.primaryFrame,checked.primaryFrame)||!sameFrame(expected.secondaryFrame,checked.secondaryFrame)||typeof lodOptions.read!=='function'||typeof lodOptions.finish!=='function')fail();lod={binding:expected,canonicalToView:[...transform.matrix],read:lodOptions.read.bind(lodOptions),...(batchRead?{readBatch:batchRead.bind(lodOptions)}:{}),finish:lodOptions.finish.bind(lodOptions)};}
 const value=frozen({key,binding:copy,mode:display.mode,opacity:display.opacity,...(lod?{lod}:{}),...(hasFocusRevision?{focusRevision}:{}),pixelWidth:checked.pixelWidth,pixelHeight:checked.pixelHeight,imageToView,coverageBounds,
  ...(focus?{focusRegionId:focus.id,focusBounds:mappedBounds(focus.bounds,transform.matrix)}:{}),layers,read,revalidate});issued.add(value);return value;
}
/** A forged object or a capability from another source/frame never reaches the shared canvas. */
export function prepareCadPreviewVisualComparison(value:CadPreviewVisualComparison|undefined,sourceSha256:string|undefined,frame:CadReviewCoordinateFrame|undefined):CadPreviewVisualComparison|null{
 return value&&issued.has(value)&&frame&&value.binding.sourceSha256===sourceSha256&&sameFrame(value.binding.frame,frame)?value:null;
}
export async function cadPreviewVisualComparisonImages(value:CadPreviewVisualComparison,signal:AbortSignal):Promise<CadPreviewVisualComparisonImages>{
 if(!issued.has(value))fail();signal.throwIfAborted();const images:HTMLImageElement[]=[];
 try{for(const layer of value.layers){signal.throwIfAborted();
  const payloadUrl='/api/cad-visual-comparison/'+value.binding.comparisonResultId+'/'+layer.artifactIndex;
  images.push(await cadReviewRasterImage({width:value.pixelWidth,height:value.pixelHeight,payloadUrl,payloadSha256:layer.payload.sha256},
   (_url,requestSignal)=>value.read(layer.artifactIndex,requestSignal??signal),{signal,payloadUrl,maxBytes:6*1024*1024,sizeBytes:layer.payload.sizeBytes,pixelWidth:value.pixelWidth,pixelHeight:value.pixelHeight}));
  await value.revalidate(signal);signal.throwIfAborted();
 }signal.throwIfAborted();return {key:value.key,images};}catch(error){for(const image of images)image.src='';throw error;}
}
/** Existing camera maps y-up page coordinates to screen; sealed imageToPage supplies the pixel grid, including ROI rounding. */
export function cadPreviewVisualComparisonPaint(context:CanvasRenderingContext2D,value:CadPreviewVisualComparison,rendered:CadPreviewVisualComparisonImages,view:{x:number;y:number;scale:number}):void{
 if(!issued.has(value)||rendered.key!==value.key||rendered.images.length!==3)fail();
 const [a,b,c,d,e,f]=value.imageToView;
 const draw=(index:number,alpha=1)=>{context.save();context.globalAlpha=alpha;context.transform(a*view.scale,-b*view.scale,c*view.scale,-d*view.scale,view.x+e*view.scale,view.y-f*view.scale);
  context.drawImage(rendered.images[index]!,0,0,value.pixelWidth,value.pixelHeight);context.restore();};
 context.save();context.beginPath();const frame=value.binding.frame;context.rect(view.x,view.y-frame.height*view.scale,frame.width*view.scale,frame.height*view.scale);context.clip();
 if(value.mode==='overlay'){draw(0);draw(1,value.opacity);}else draw(value.mode==='primary'?0:value.mode==='secondary'?1:2);
 context.restore();context.save();context.strokeStyle='#7c3aed';context.lineWidth=1;context.setLineDash([5,4]);const box=value.coverageBounds;
 context.strokeRect(view.x+box[0]*view.scale,view.y-box[3]*view.scale,(box[2]-box[0])*view.scale,(box[3]-box[1])*view.scale);context.restore();
}
/** Atomic three-layer decode. The old overview remains usable until every current tile layer is checked. */
export async function cadPreviewVisualComparisonTile(value:CadPreviewVisualComparison,tile:CadComparisonLodTile,signal:AbortSignal):Promise<CadPreviewVisualComparisonTile>{
 if(!issued.has(value)||!value.lod)fail();signal.throwIfAborted();const lod=value.lod,request:FreeApplicationComparisonRegionRequest={sha256:value.binding.comparisonResultSha256,comparisonSha256:value.binding.comparisonSha256,pageFingerprint:lod.binding.primaryFrame.pageFingerprint,bounds:[...tile.bounds],pixelsPerPagePoint:tile.pixelsPerPagePoint},images:HTMLImageElement[]=[];
 const decode=new AbortController(),cancel=()=>decode.abort(signal.reason);signal.addEventListener('abort',cancel,{once:true});if(signal.aborted)cancel();
 try{
  const response=await lod.read(request,signal),rendered=await readFreeApplicationComparisonRegion(response,{request,binding:lod.binding},signal);
  const decoded=await Promise.allSettled(rendered.parts.map(async(bytes,i)=>{const part=rendered.metadata.parts[i]!,url='/api/cad-visual-comparison-region/'+value.binding.comparisonResultId+'/'+i;
   try{return await cadReviewRasterImage({width:rendered.metadata.pixelWidth,height:rendered.metadata.pixelHeight,payloadUrl:url,payloadSha256:part.sha256},async()=>new Response(new Uint8Array(bytes),{status:200,headers:{'Content-Type':'image/png','Content-Length':String(bytes.length)}}),{signal:decode.signal,payloadUrl:url,maxBytes:6*1024*1024,sizeBytes:part.sizeBytes,pixelWidth:rendered.metadata.pixelWidth,pixelHeight:rendered.metadata.pixelHeight});}
   catch(error){decode.abort(error);throw error;}
  }));
  for(const result of decoded)if(result.status==='fulfilled')images.push(result.value);
  const rejected=decoded.find(result=>result.status==='rejected');if(rejected?.status==='rejected')throw rejected.reason;
  signal.throwIfAborted();await value.revalidate(signal);signal.throwIfAborted();return{metadata:rendered.metadata,images};
 }catch(error){for(const image of images)image.src='';throw error;}finally{signal.removeEventListener('abort',cancel);lod.finish(signal);}
}
/** Only the route's explicit bounded-capacity response permits the existing single-tile transport. */
async function comparisonBatchSingleFallback(response:Response,signal:AbortSignal):Promise<boolean>{
 if(response.status!==413||response.headers.get('X-Comparison-Batch-Fallback')!=='single-tile')return false;
 const reader=response.body?.getReader();if(!reader)fail();let cancellation:Promise<void>|undefined;
 const cancel=()=>cancellation??=(async()=>{await reader.cancel().catch(()=>{});})();
 const aborted=()=>{void cancel();};signal.addEventListener('abort',aborted,{once:true});
 try{signal.throwIfAborted();const parts:Uint8Array[]=[];let size=0;for(;;){const next=await reader.read();signal.throwIfAborted();if(next.done)break;size+=next.value.byteLength;if(size>4096)fail();parts.push(next.value);}
  const bytes=new Uint8Array(size);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.length;}
  const value:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  if(!value||typeof value!=='object'||Array.isArray(value)||!('error' in value)||!value.error||typeof value.error!=='object'||Array.isArray(value.error)||!('code' in value.error)||value.error.code!=='comparison_batch_requires_single_tiles')fail();
  signal.throwIfAborted();return true;
 }catch(error){await cancel();throw error;}finally{signal.removeEventListener('abort',aborted);if(cancellation)await cancellation;reader.releaseLock();}
}
/** One batch transfers images only after every tile/layer and the final fresh authority fence succeeds. */
export async function cadPreviewVisualComparisonTiles(value:CadPreviewVisualComparison,tiles:CadComparisonLodBatch,signal:AbortSignal):Promise<readonly CadPreviewVisualComparisonTile[]>{
 if(!issued.has(value)||!value.lod?.readBatch)fail();signal.throwIfAborted();const lod=value.lod;
 const request=freeApplicationComparisonBatchRequest({sha256:value.binding.comparisonResultSha256,comparisonSha256:value.binding.comparisonSha256,pageFingerprint:lod.binding.primaryFrame.pageFingerprint,tiles:tiles.map(tile=>({bounds:[...tile.bounds],pixelsPerPagePoint:tile.pixelsPerPagePoint}))});
 const decode=new AbortController(),cancel=()=>decode.abort(signal.reason);signal.addEventListener('abort',cancel,{once:true});if(signal.aborted)cancel();const images:HTMLImageElement[]=[];
 try{
  const response=await lod.readBatch!(request,signal);
  if(await comparisonBatchSingleFallback(response,signal)){
   // The batch HTTP/FIFO lease has settled. Distinct child signals retain independent old single-read lifetimes.
   lod.finish(signal);const children=tiles.map(()=>new AbortController()),abortChildren=()=>{for(const child of children)child.abort(signal.reason);};signal.addEventListener('abort',abortChildren,{once:true});if(signal.aborted)abortChildren();
   try{const results=await Promise.allSettled(tiles.map((tile,i)=>cadPreviewVisualComparisonTile(value,tile,children[i]!.signal).catch(error=>{for(const child of children)child.abort(error);throw error;})));
    for(const result of results)if(result.status==='fulfilled')images.push(...result.value.images);const rejected=results.find(result=>result.status==='rejected');if(rejected?.status==='rejected')throw rejected.reason;
    signal.throwIfAborted();await value.revalidate(signal);signal.throwIfAborted();return results.map(result=>{if(result.status!=='fulfilled')fail();return result.value;});
   }finally{signal.removeEventListener('abort',abortChildren);}
  }
  const rendered=await readFreeApplicationComparisonBatch(response,{request,binding:lod.binding},signal);
  const decoded=await Promise.allSettled(rendered.flatMap((tile,tileIndex)=>tile.parts.map(async(bytes,i)=>{const part=tile.metadata.parts[i]!,url='/api/cad-visual-comparison-batch/'+value.binding.comparisonResultId+'/'+tileIndex+'/'+i;
   try{return await cadReviewRasterImage({width:tile.metadata.pixelWidth,height:tile.metadata.pixelHeight,payloadUrl:url,payloadSha256:part.sha256},async()=>new Response(new Uint8Array(bytes),{status:200,headers:{'Content-Type':'image/png','Content-Length':String(bytes.length)}}),{signal:decode.signal,payloadUrl:url,maxBytes:6*1024*1024,sizeBytes:part.sizeBytes,pixelWidth:tile.metadata.pixelWidth,pixelHeight:tile.metadata.pixelHeight});}
   catch(error){decode.abort(error);throw error;}
  })));
  for(const result of decoded)if(result.status==='fulfilled')images.push(result.value);const rejected=decoded.find(result=>result.status==='rejected');if(rejected?.status==='rejected')throw rejected.reason;
  signal.throwIfAborted();await value.revalidate(signal);signal.throwIfAborted();return rendered.map((tile,index)=>({metadata:tile.metadata,images:images.slice(index*3,index*3+3)}));
 }catch(error){for(const image of images)image.src='';throw error;}finally{signal.removeEventListener('abort',cancel);lod.finish(signal);}
}
export function cadPreviewVisualComparisonTilePaint(context:CanvasRenderingContext2D,value:CadPreviewVisualComparison,rendered:CadPreviewVisualComparisonTile,view:{x:number;y:number;scale:number}):void{
 if(!issued.has(value)||!value.lod||rendered.images.length!==3)fail();const metadata=rendered.metadata,matrix=cadMultiplyMatrix(value.lod.canonicalToView,metadata.imageToPage),[a,b,c,d,e,f]=matrix,clip=mappedBounds(metadata.requestedBounds,value.lod.canonicalToView);
 context.save();context.beginPath();context.rect(view.x+clip[0]*view.scale,view.y-clip[3]*view.scale,(clip[2]-clip[0])*view.scale,(clip[3]-clip[1])*view.scale);context.clip();const draw=(index:number,alpha=1)=>{context.save();context.globalAlpha=alpha;context.transform(a*view.scale,-b*view.scale,c*view.scale,-d*view.scale,view.x+e*view.scale,view.y-f*view.scale);context.drawImage(rendered.images[index]!,0,0,metadata.pixelWidth,metadata.pixelHeight);context.restore();};if(value.mode==='overlay'){draw(0);draw(1,value.opacity);}else draw(value.mode==='primary'?0:value.mode==='secondary'?1:2);context.restore();
}
const copy={
 'en-US':{hdLoading:"Updating high-resolution details…",hdReady:"High-resolution display",hdFailed:"Using the current image; high-resolution update unavailable.",hdLimited:"This zoom exceeds the bounded source preview resolution.",loading:'Loading verified comparison; the original remains visible.',ready:'Read-only image comparison',failed:'Comparison unavailable; showing the original.',coverage:'Only the outlined comparison area is shown. Outside it is not compared.',primary:'A original',secondary:'B aligned',overlay:'A/B overlay',difference:'Difference'},
 'zh-CN':{hdLoading:"正在更新高清细节…",hdReady:"高清显示",hdFailed:"高清更新暂不可用，继续显示当前图像。",hdLimited:"当前缩放已超过原图预览的清晰度上限。",loading:'正在载入已核验对比，当前仍显示原图。',ready:'只读图像对比',failed:'对比载入失败，继续显示原图。',coverage:'仅显示框定的对比范围，范围外未作对比。',primary:'A 原版',secondary:'B 已对齐',overlay:'A/B 叠加',difference:'差异'},
 'zh-HK':{hdLoading:"正在更新高清細節…",hdReady:"高清顯示",hdFailed:"高清更新暫不可用，繼續顯示目前影像。",hdLimited:"目前縮放已超過原圖預覽的清晰度上限。",loading:'正在載入已核驗對比，目前仍顯示原圖。',ready:'唯讀影像對比',failed:'對比載入失敗，繼續顯示原圖。',coverage:'只顯示框定的對比範圍，範圍外未作對比。',primary:'A 原版',secondary:'B 已對齊',overlay:'A/B 疊加',difference:'差異'},
 'ja-JP':{hdLoading:"高解像度の詳細を更新中…",hdReady:"高解像度表示",hdFailed:"高解像度を更新できません。現在の画像を表示します。",hdLimited:"現在のズームは元のプレビュー解像度の上限を超えています。",loading:'確認済み比較を読み込み中です。原図を表示しています。',ready:'読み取り専用の画像比較',failed:'比較を表示できません。原図を表示しています。',coverage:'枠内の比較範囲のみ表示します。範囲外は比較していません。',primary:'A 原版',secondary:'B 位置合わせ済み',overlay:'A/B 重ね合わせ',difference:'差分'},
 'de-DE':{hdLoading:"Hochauflösende Details werden aktualisiert…",hdReady:"Hochauflösende Anzeige",hdFailed:"Hochauflösende Aktualisierung nicht verfügbar; das aktuelle Bild bleibt sichtbar.",hdLimited:"Dieser Zoom überschreitet die begrenzte Vorschauauflösung der Vorlage.",loading:'Geprüfter Vergleich wird geladen; das Original bleibt sichtbar.',ready:'Schreibgeschützter Bildvergleich',failed:'Vergleich nicht verfügbar; das Original wird angezeigt.',coverage:'Nur der umrandete Vergleichsbereich wird angezeigt. Außerhalb wurde nicht verglichen.',primary:'A Original',secondary:'B ausgerichtet',overlay:'A/B Überlagerung',difference:'Differenz'},
 'fr-FR':{hdLoading:"Actualisation des détails haute résolution…",hdReady:"Affichage haute résolution",hdFailed:"Mise à jour haute résolution indisponible ; l’image actuelle reste affichée.",hdLimited:"Ce zoom dépasse la résolution limitée de l’aperçu source.",loading:'Chargement du comparatif vérifié ; l’original reste visible.',ready:'Comparaison d’images en lecture seule',failed:'Comparatif indisponible ; affichage de l’original.',coverage:'Seule la zone de comparaison délimitée est affichée. L’extérieur n’est pas comparé.',primary:'A original',secondary:'B aligné',overlay:'Superposition A/B',difference:'Différence'},
 'es-ES':{hdLoading:"Actualizando detalles de alta resolución…",hdReady:"Vista de alta resolución",hdFailed:"La actualización no está disponible; se mantiene la imagen actual.",hdLimited:"Este zoom supera la resolución limitada de la vista previa original.",loading:'Cargando la comparación verificada; se mantiene el original.',ready:'Comparación de imágenes de solo lectura',failed:'Comparación no disponible; se muestra el original.',coverage:'Solo se muestra el área delimitada de comparación. El exterior no se ha comparado.',primary:'A original',secondary:'B alineado',overlay:'Superposición A/B',difference:'Diferencia'}
} as const;
export const cadPreviewVisualComparisonCopy=(locale:string)=>copy[locale as keyof typeof copy]??copy['en-US'];
