import {createPlatformMcpClient} from '../../../shared/platform-mcp';
import type {CadProjectDrawing} from '../modeling/cadModelingContracts';
import {buildingQuantityMcpPage} from '../workflow/domain/buildingQuantities';
import {record} from '../workflow/domain/value';
import {authorizeCadStoredSourcePage,createCadQuantityReader,readCadQuantityPage,readCadQuantityPins,type CadQuantityPins,type CadQuantitySourceMetadata} from './cadMcpQuantities';
import {readCadAreaOriginalEvidence} from './cadMcpAreaEvidence';
import type {CadEvidenceProgress} from './cadMcpSourceEvidence';
import {cadLineFrameBatchSize,cadLineFramePageSize,readCadLineFrameReview,type CadLineFrameSelection} from './cadMcpLineFrameReview';

const samePins=(a:CadQuantityPins,b:CadQuantityPins)=>Object.entries(a).every(([key,value])=>b[key as keyof CadQuantityPins]===value);
/** Current desktop MCP path. Only published business rows are read. */
export function createCadMcpPipelineReader(projectId:string,file:CadProjectDrawing,signal:AbortSignal){
  return createCadBusinessReader(projectId,file,signal,'spec_segments');
}
export function createCadMcpAreaReader(projectId:string,file:CadProjectDrawing,signal:AbortSignal){
  return createCadBusinessReader(projectId,file,signal,'spaces');
}
export type CadAreaSourceScope={layer?:string;layoutName?:string;sourceFrameId?:string};
export type CadAreaSourceFrame={id:string;layoutName:string;handle:string};
/** Share pin, source and continuation rules; source-family selectors stay explicit. */
function createCadBusinessReader(projectId:string,selectedFile:CadProjectDrawing,signal:AbortSignal,family:'spec_segments'|'spaces'){
  const file=Object.freeze({...selectedFile});
  const source={projectId,resourceId:file.resourceId,fileId:file.fileId};
  const client=createPlatformMcpClient(projectId,{resourceId:file.resourceId,resourceType:'upload-files'});
  const snapshots=new Map<string,{target:string;pins:CadQuantityPins;total:number;source:Record<string,unknown>;areaIds:Set<string>;sourceFrameId?:string}>();
  let metadataReader:ReturnType<typeof createCadQuantityReader>|undefined,metadata:CadQuantitySourceMetadata|undefined;
  let frameCatalog:{pins:CadQuantityPins;items:CadAreaSourceFrame[]}|undefined;
  let lineFrameReview:{selection:string;snapshot:string;total:number;pins:CadQuantityPins;areaIds:Set<string>;layoutName:string}|undefined;
  let lineFrameDetail:{snapshot:string;spaceId:string;pins:CadQuantityPins;source:Record<string,unknown>}|undefined;
  let closed=false,lastPins:CadQuantityPins|undefined;
  const active=()=>{signal.throwIfAborted();if(closed)throw Error('Pipeline reader closed');};
  return {
    get pins(){return !closed&&!signal.aborted&&lastPins?{...lastPins}:undefined;},
    async metadata(){
      active();metadataReader??=createCadQuantityReader(projectId,file);
      const value=await metadataReader.metadata(signal);active();metadata=value;lastPins=Object.freeze({...value.pins});
      return {layers:[...value.layers],layouts:[...value.layouts],pins:{...value.pins}};
    },
    async frames():Promise<CadAreaSourceFrame[]>{
      active();
      if(family!=='spaces')throw Error('Source frames require area review');
      frameCatalog=undefined;
      const pins=readCadQuantityPins(await client.call('platform.cad.files.list.v1',{}, {signal}));
      const items:CadAreaSourceFrame[]=[],seen=new Set<string>();
      let snapshot:string|undefined,total:number|undefined,offset:number|null=0;
      for(let index=0;offset!==null;index++){
        active();
        if(index>=20)throw Error('Native frame catalog exceeds bounded selection');
        const response=await client.call('platform.cad.query.v1',{...pins,fileId:file.fileId,sourceSha256:file.sha256,table:'building_quantity_objects',offset,limit:50,
          filters:{quantitySource:'source_frames'},...(snapshot?{expectedSnapshotId:snapshot}:{})},{signal});
        active();if(!samePins(pins,readCadQuantityPins(response)))throw Error('Area frame catalog policy changed');
        readCadQuantityPage(response,projectId,file,'building_quantity_objects',offset,snapshot);
        const page=buildingQuantityMcpPage(record(response).value,file.sha256,offset,snapshot,source,'source_frames');
        if(total!==undefined&&page.total!==total)throw Error('Area frame catalog inventory changed');
        for(const item of page.items){
          if(seen.has(item.id))throw Error('Duplicate native source frame occurrence');
          seen.add(item.id);
          if(item.frameReview?.status==='supported'&&typeof item.frameReview.layoutName==='string'&&item.frameReview.layoutName){
            items.push({id:item.id,layoutName:item.frameReview.layoutName,handle:item.handles[0]??''});
          }
        }
        snapshot=page.snapshot;total=page.total;offset=page.next;
      }
      frameCatalog={pins,items};
      return items.map(item=>({...item}));
    },
    async lineFrames(selection:CadLineFrameSelection,offset=0,snapshot?:string,limit=cadLineFramePageSize){
      active();
      const {layoutName,frameLayer,titleLayer}=selection;
      if(family!=='spaces'||!metadata?.layouts.includes(layoutName)||!metadata.layers.includes(frameLayer)||!metadata.layers.includes(titleLayer))throw Error('Select a current source layout and layers first.');
      const key=JSON.stringify([layoutName,frameLayer,titleLayer]),previous=lineFrameReview;
      if(!Number.isSafeInteger(limit)||limit<1||limit>cadLineFrameBatchSize)throw Error('The area frame page exceeds its row limit.');
      if(!Number.isSafeInteger(offset)||offset<0||offset>1_000_000||offset>0&&!snapshot||snapshot&&(previous?.snapshot!==snapshot||previous.selection!==key))throw Error('The area frame review selection changed.');
      if(!snapshot){lineFrameReview=undefined;lineFrameDetail=undefined;}
      const pins=snapshot?previous!.pins:readCadQuantityPins(await client.call('platform.cad.files.list.v1',{}, {signal}));
      active();if(!samePins(pins,metadata.pins))throw Error('The source directory changed.');
      const result=await client.call('platform.cad.source.views.v1',{...pins,fileId:file.fileId,sourceSha256:file.sha256,layoutName,frameLayer,titleLayer,includeLineFrames:true,
        areaFramePage:{offset,limit,...(snapshot?{expectedSnapshotId:snapshot}:{})}},{signal});
      active();if(!samePins(pins,readCadQuantityPins(result))||!samePins(pins,readCadQuantityPins(record(record(result).value).source)))throw Error('The source view pins changed.');
      const page=readCadLineFrameReview(result,projectId,file,selection,offset,snapshot,limit);
      if(snapshot&&previous!.total!==page.total)throw Error('The area frame inventory changed.');
      const areaIds=new Set(snapshot?previous!.areaIds:undefined);
      for(const row of page.entries){areaIds.delete(row.spaceId);areaIds.add(row.spaceId);}
      while(areaIds.size>5000)areaIds.delete(areaIds.values().next().value!);
      lineFrameReview={selection:key,snapshot:page.snapshot,total:page.total,pins,areaIds,layoutName};return page;
    },
    async lineFrameArea(snapshot:string,spaceId:string){
      active();const previous=lineFrameReview;
      if(!previous||previous.snapshot!==snapshot||!previous.areaIds.has(spaceId))throw Error('Select a current area candidate first.');
      lineFrameDetail=undefined;
      const {pins,layoutName}=previous;
      const response=await client.call('platform.cad.query.v1',{...pins,fileId:file.fileId,sourceSha256:file.sha256,table:'building_quantity_objects',offset:0,limit:1,
        filters:{quantitySource:'spaces',spaceId,containerType:'layout',containerName:layoutName}},{signal});
      active();if(lineFrameReview?.snapshot!==snapshot||!samePins(pins,readCadQuantityPins(response)))throw Error('The area frame source changed.');
      const native=readCadQuantityPage(response,projectId,file,'building_quantity_objects',0);
      const page=buildingQuantityMcpPage(record(response).value,file.sha256,0,undefined,source,'spaces');
      const item=page.items[0];
      if(page.total!==1||page.items.length!==1||!item||item.sourceRowId!==spaceId||item.scope.containerType!=='layout'||item.scope.containerName!==layoutName
        ||!samePins(pins,readCadQuantityPins(native.source)))throw Error('The exact original area candidate is unavailable.');
      lineFrameDetail={snapshot,spaceId,pins,source:structuredClone(native.source)};return item;
    },
    async lineFrameAreaEvidence(snapshot:string,spaceId:string,operationSignal:AbortSignal,onProgress:(value:CadEvidenceProgress)=>void){
      active();const detail=lineFrameDetail;
      if(!detail||detail.snapshot!==snapshot||detail.spaceId!==spaceId||lineFrameReview?.snapshot!==snapshot)throw Error('Read the exact area candidate first.');
      const combined=AbortSignal.any([signal,operationSignal]);
      const evidence=await readCadAreaOriginalEvidence((name,input,currentSignal)=>client.call(name,input,{signal:currentSignal}),detail.pins,projectId,file,detail.source,[spaceId],combined,onProgress);
      active();combined.throwIfAborted();if(lineFrameDetail!==detail)throw Error('The selected area candidate changed.');return evidence;
    },
    async read(offset=0,snapshot?:string,selector?:string|CadAreaSourceScope){
      active();let targetEntityId:string|undefined;const areaScope:CadAreaSourceScope={};
      if(family==='spec_segments'){
        if(selector!==undefined&&(typeof selector!=='string'||!/^cad-entity:[a-f0-9]{32}$/u.test(selector)))throw Error('Invalid pipeline target');
        targetEntityId=selector as string|undefined;
      }else if(selector!==undefined){
        if(!selector||typeof selector!=='object'||Array.isArray(selector)||Object.keys(selector).some(key=>!['layer','layoutName','sourceFrameId'].includes(key)))throw Error('Invalid area source scope');
        for(const key of ['layer','layoutName'] as const){const value=selector[key];if(value===undefined||value==='')continue;if(typeof value!=='string'||value.length>256)throw Error('Invalid area source scope');areaScope[key]=value;}
        if(selector.sourceFrameId!==undefined&&selector.sourceFrameId!==''){
          const frame=frameCatalog?.items.find(item=>item.id===selector.sourceFrameId);
          if(!frame||areaScope.layoutName&&frame.layoutName!==areaScope.layoutName)throw Error('Select an exact authorized source frame first');
          areaScope.sourceFrameId=frame.id;
        }
      }
      if(areaScope.layer&&(!metadata||!metadata.layers.includes(areaScope.layer))||areaScope.layoutName&&(!metadata||!metadata.layouts.includes(areaScope.layoutName)))throw Error('Select an exact authorized source layer or layout first');
      const target=family==='spec_segments'?targetEntityId??'':JSON.stringify(areaScope),previous=snapshot?snapshots.get(snapshot):undefined;
      if(offset>0&&!previous||snapshot&&(!previous||previous.target!==target))throw Error('Pipeline snapshot selection changed');
      const pins=offset===0?readCadQuantityPins(await client.call('platform.cad.files.list.v1',{}, {signal})):previous!.pins;
      active();if(previous&&!samePins(pins,previous.pins))throw Error('Pipeline source policy changed');
      if((areaScope.layer||areaScope.layoutName)&&!samePins(pins,metadata!.pins))throw Error('Area source directory policy changed');
      if(areaScope.sourceFrameId&&!samePins(pins,frameCatalog!.pins))throw Error('Area frame catalog policy changed');
      const response=await client.call('platform.cad.query.v1',{...pins,fileId:file.fileId,sourceSha256:file.sha256,table:'building_quantity_objects',offset,limit:50,
        filters:{quantitySource:family,...(targetEntityId?{targetEntityId}:{}),...(areaScope.layer?{layer:areaScope.layer}:{}),...(areaScope.layoutName?{containerType:'layout',containerName:areaScope.layoutName}:{}),...(areaScope.sourceFrameId?{sourceFrameId:areaScope.sourceFrameId}:{})},...(snapshot?{expectedSnapshotId:snapshot}:{})},{signal});
      active();if(!samePins(pins,readCadQuantityPins(response)))throw Error('Pipeline response policy changed');
      const native=readCadQuantityPage(response,projectId,file,'building_quantity_objects',offset,snapshot);
      if(previous&&native.page.totalRows!==previous.total)throw Error('Pipeline inventory changed');
      const value=record(response).value,page=buildingQuantityMcpPage(value,file.sha256,offset,snapshot,source,family);
      if(areaScope.sourceFrameId){
        if(record(record(value).coverage).selectedSourceFrameId!==areaScope.sourceFrameId||page.items.some(item=>
          item.scopeReview?.fullGeometryEstablished!==true||item.scopeReview?.recognizedFrameProjectionComplete!==true||
          !Array.isArray(item.scopeReview.frameIds)||!item.scopeReview.frameIds.includes(areaScope.sourceFrameId)))throw Error('Area source frame selection changed');
      }
      if(targetEntityId&&page.items.some(item=>item.targetEntityId!==targetEntityId))throw Error('Pipeline target selection changed');
      if(page.items.some(item=>areaScope.layer&&item.layer!==areaScope.layer||areaScope.layoutName&&(item.scope.containerType!=='layout'||item.scope.containerName!==areaScope.layoutName)))throw Error('Area source scope selection changed');
      const areaIds=new Set(previous?.areaIds);
      if(family==='spaces')for(const item of page.items)if(item.sourceTable==='spaces')areaIds.add(item.sourceRowId);
      snapshots.set(page.snapshot,{target,pins,total:page.total,source:structuredClone(native.source),areaIds,sourceFrameId:areaScope.sourceFrameId});lastPins=Object.freeze({...pins});return page;
    },
    async authorizeFrameExport(snapshot:string,sourceFrameId:string,pins:CadQuantityPins,operationSignal:AbortSignal){
      active();const selected=snapshots.get(snapshot);
      if(family!=='spaces'||!selected||selected.sourceFrameId!==sourceFrameId||!samePins(pins,selected.pins))throw Error('Select a current area frame page first');
      const combined=AbortSignal.any([signal,operationSignal]);
      await authorizeCadStoredSourcePage({projectId,file,source:selected.source,accepted:pins,signal:combined,
        call:(name,input,currentSignal)=>client.call(name,input,{signal:currentSignal})});
      active();combined.throwIfAborted();
    },
    async originalEvidence(snapshot:string,spaceIds:readonly string[],operationSignal?:AbortSignal,onProgress?:(value:CadEvidenceProgress)=>void){
      active();const selected=snapshots.get(snapshot);
      if(family!=='spaces'||!selected||spaceIds.some(id=>!selected.areaIds.has(id)))throw Error('Read and select an authorized source boundary first');
      const combined=operationSignal?AbortSignal.any([signal,operationSignal]):signal;
      const result=await readCadAreaOriginalEvidence((name,input,currentSignal)=>client.call(name,input,{signal:currentSignal}),selected.pins,projectId,file,selected.source,spaceIds,combined,onProgress);
      active();combined.throwIfAborted();return result;
    },
    async dispose(){closed=true;lastPins=undefined;frameCatalog=undefined;lineFrameReview=undefined;lineFrameDetail=undefined;snapshots.clear();await Promise.allSettled([client.dispose(),...(metadataReader?[metadataReader.dispose()]:[])]);},
  };
}
