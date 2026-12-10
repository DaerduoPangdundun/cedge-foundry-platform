import type {CadAreaSourceScope} from './cadMcpPipelineReview';
import type {BuildingPage} from '../workflow/domain/buildingQuantities';
import type {CadQuantityPins} from './cadMcpQuantities';

const MAX_ROWS = 5_000;
const MAX_BYTES = 16 * 1024 * 1024;
type FrameScope = CadAreaSourceScope & {sourceFrameId:string};
type EvidenceSource = {projectId:string;resourceId:string;fileId:string;sourceSha256:string};

/** Collect only the requested frame's projected candidate records. The native
 * single-boundary download remains the source of original coordinate arrays. */
export async function collectCadAreaFrameEvidence({scope,source,snapshot,displayedPage,signal,read,getPins,authorize}:{
  scope:FrameScope;source:EvidenceSource;snapshot:string;signal:AbortSignal;
  displayedPage?:BuildingPage;
  read:(offset:number,snapshot:string|undefined,scope:FrameScope)=>Promise<BuildingPage>;
  getPins:()=>CadQuantityPins|undefined;
  authorize:(pins:CadQuantityPins,signal:AbortSignal)=>Promise<void>;
}):Promise<{blob:Blob;rowCount:number}>{
  const frozenScope={...scope},seen=new Set<string>(),rows:string[]=[];
  const encoder=new TextEncoder();
  let bytes=0,offset:number|null=0,total:number|undefined;
  let pinned:CadQuantityPins|undefined;
  while(offset!==null){
    signal.throwIfAborted();
    const page:BuildingPage=displayedPage?.offset===offset&&displayedPage.snapshot===snapshot?displayedPage:await read(offset,snapshot,frozenScope);
    signal.throwIfAborted();
    const pins=getPins();
    if(!pins||pinned&&Object.keys(pinned).some(key=>pinned![key as keyof CadQuantityPins]!==pins[key as keyof CadQuantityPins]))throw Error('Area evidence policy changed');
    pinned??={...pins};total??=page.total;
    if(total>MAX_ROWS)throw Error('Selected frame exceeds the 5,000 candidate export limit');
    if(page.offset!==offset||page.total!==total||page.snapshot!==snapshot||offset+page.items.length>total||
      page.next!==(offset+page.items.length<total?offset+page.items.length:null)||!page.items.length&&page.next!==null)throw Error('Selected frame inventory changed');
    for(const item of page.items){
      const scopeReview=item.scopeReview;
      if(item.sourceSha256!==source.sourceSha256||item.sourceTable!=='spaces'||!item.sourceRowId||seen.has(item.sourceRowId)||
        scopeReview?.quantityEligible!==false||scopeReview.fullGeometryEstablished!==true||scopeReview.recognizedFrameProjectionComplete!==true||
        !Array.isArray(scopeReview.frameIds)||!scopeReview.frameIds.includes(frozenScope.sourceFrameId))throw Error('Selected frame evidence changed');
      seen.add(item.sourceRowId);
      const {viewKey:_viewKey,...row}=item;
      const encoded=JSON.stringify(row);
      bytes+=encoder.encode(encoded).byteLength+1;
      if(bytes>MAX_BYTES)throw Error('Selected frame exceeds the 16 MiB evidence export limit');
      rows.push(encoded);
    }
    offset=page.next;
  }
  if(seen.size!==total||!snapshot||!pinned)throw Error('Selected frame evidence was incomplete');
  const header=JSON.stringify({kind:'cad-area-frame-evidence.v1',source,pins:pinned,scope:frozenScope,snapshotId:snapshot,rowCount:total,
    rowInventoryComplete:true,candidateOnly:true,quantityEligible:false,scopeAdditive:false,professionalBoqComplete:false});
  if(bytes+encoder.encode(header).byteLength+20>MAX_BYTES)throw Error('Selected frame exceeds the 16 MiB evidence export limit');
  await authorize(pinned,signal);
  signal.throwIfAborted();
  return {blob:new Blob([header.slice(0,-1),',"records":[',rows.join(','),']}'],{type:'application/json;charset=utf-8'}),rowCount:total};
}
