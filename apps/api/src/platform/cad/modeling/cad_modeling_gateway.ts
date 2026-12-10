import {createHash} from "node:crypto";
import type {PlatformOperationContext} from "../../operations/platform_operation_registry.js";
import {cadSourceAuthority,withCadSourceBytes,type CadSourceServices} from "../cad_source.js";
import {requestCadSourceModel,CadSourceBusyError} from "../transport/platform_cad_transport.js";
import {requestCadModelingCapabilities,requestCadModelingPreview} from "../transport/platform_cad_modeling_transport.js";
import {CadModelingGatewayError,type CadModelingPreviewRequest,type CadModelingSourceRequest,type CadModelingFromSourceRequest,type CadModelingEntity} from "./cad_modeling_contract.js";

const SOURCE_FIELDS=["entityId","handle","fingerprint","entityType","layer","containerType","containerName"];
const sha=(value:unknown)=>typeof value==="string"&&/^[a-f0-9]{64}$/u.test(value);
const object=(value:unknown):Record<string,unknown>|undefined=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:undefined;
const changed=(message:string):never=>{throw new CadModelingGatewayError("cad_model_source_changed",message,409);};

/** Match the manual CAD owner's raw native parameter JSON digest, not cadDigest. */
export function completeCadSourceModelDigest(model:Record<string,unknown>):Record<string,unknown>{
  if(!object(model.parameters))throw new CadModelingGatewayError("cad_model_response_invalid","Native source model parameters are unavailable.",502);
  const digest=createHash("sha256").update(JSON.stringify(model.parameters)).digest("hex");
  if(model.modelDigest!==undefined&&model.modelDigest!==digest)
    throw new CadModelingGatewayError("cad_model_response_invalid","The native source model parameter digest is invalid.",502);
  return model.modelDigest===undefined?{...model,modelDigest:digest}:model;
}

/** Platform authority/file orchestration and HTTP relay only. The independent CAD owner builds every shape. */
export function createCadModelingGateway(services:CadSourceServices){
  async function source(context:PlatformOperationContext,request:CadModelingSourceRequest,authorize?:()=>Promise<void>){
    const selected=await cadSourceAuthority(services,context,{},request);
    if(!/\.(dwg|dxf)$/iu.test(selected.file!.fileName))
      throw new CadModelingGatewayError("cad_model_source_unsupported","Source modeling requires an original DWG or DXF project file.",422);
    const limit=request.limit??100,offset=request.offset??0,entityType=request.kind==='profile_extrusion'?'LWPOLYLINE':request.kind==='circle_extrusion'?'CIRCLE':'LINE';
    const readScope={...(request.layer!==undefined?{layer:request.layer}:{}),...(request.handle!==undefined?{handle:request.handle.toUpperCase()}: {})};
    return withCadSourceBytes(selected,context.signal,async content=>{
      const assertCurrent=async()=>{await selected.assertCurrent();await authorize?.();};
      await assertCurrent();
      const result=await services.engine.query({fileName:selected.file!.fileName,content,projectUnitPolicy:selected.units.policy,
        authorize:assertCurrent,query:{table:"entities",fieldNames:[...SOURCE_FIELDS,'geometryJson'],limit,offset,
          filters:{entityType,containerType:"layout",containerName:"Model",...readScope},
          ...(request.expectedSnapshotId?{expectedSnapshotId:request.expectedSnapshotId}:{})}},context.signal).catch(error=>{
        if(error instanceof CadSourceBusyError)throw new CadModelingGatewayError('cad_model_busy',error.publicMessage,429);
        if(typeof(error as {status?:unknown})?.status==="number")throw error;
        context.signal?.throwIfAborted();
        throw new CadModelingGatewayError("cad_model_source_unavailable","The CAD source entity service is unavailable or returned an inconsistent source identity.",503);
      });
      await assertCurrent();context.signal?.throwIfAborted();
      const page=result.page,metadata=object((result as unknown as Record<string,unknown>).cadNativeMetadata);
      if(result.ok!==true||result.sourceSha256!==request.sourceSha256||!Array.isArray(result.fields)||result.fields.length>32
        ||!Array.isArray(result.rows)||result.rows.length>limit||!page||!sha(page.snapshotId)||page.offset!==offset||page.returnedRows!==result.rows.length
        ||page.sourceSha256!==request.sourceSha256||!Number.isSafeInteger(page.totalRows)||page.totalRows<offset+result.rows.length
        ||page.nextOffset!==null&&(!Number.isSafeInteger(page.nextOffset)||page.nextOffset<=offset||page.nextOffset!==offset+result.rows.length||page.nextOffset>=page.totalRows)
        ||page.nextOffset===null&&offset+result.rows.length<page.totalRows||request.expectedSnapshotId!==undefined&&page.snapshotId!==request.expectedSnapshotId
        ||metadata?.schemaVersion!=="cad-native-preview-metadata.v1"||metadata.table!=="entities"||metadata.sourceSha256!==request.sourceSha256
        ||metadata.snapshotId!==page.snapshotId||!sha(metadata.kernelSha256))return changed("CAD source entity page does not match its native source and snapshot.");
      const names=result.fields.map(field=>field.name);
      if(new Set(names).size!==names.length||SOURCE_FIELDS.some(name=>!names.includes(name)))return changed("CAD source entity schema is incomplete or ambiguous.");
      const entities:CadModelingEntity[]=result.rows.map(values=>{
        if(!Array.isArray(values)||values.length!==names.length)return changed("CAD source entity row is incomplete.");
        const row=Object.fromEntries(SOURCE_FIELDS.map(name=>[name,values[names.indexOf(name)]]));
        if(typeof row.entityId!=="string"||!row.entityId||row.entityId.length>256||typeof row.handle!=="string"||!row.handle||row.handle.length>256
          ||!sha(row.fingerprint)||row.entityType!==entityType||row.containerType!=="layout"||row.containerName!=="Model"
          ||typeof row.layer!=="string"||row.layer.length>1024)return changed("CAD source entity lies outside the requested model-space selection.");
        if(readScope.layer!==undefined&&row.layer!==readScope.layer||readScope.handle!==undefined&&row.handle.toUpperCase()!==readScope.handle)return changed('CAD source entity lies outside the requested layer or handle scope.');
        let sourceGeometry:CadModelingEntity['sourceGeometry'],sourceProfile:CadModelingEntity['sourceProfile'],sourceCircle:CadModelingEntity['sourceCircle'];
        if(names.includes('geometryJson')){
          const raw=values[names.indexOf('geometryJson')];
          if(typeof raw!=='string'||raw.length>(entityType==='LINE'?65536:512*1024))return changed('CAD source geometry preview is unavailable.');
          let geometry:Record<string,unknown>|undefined;try{geometry=object(JSON.parse(raw));}catch{return changed('CAD source geometry preview is invalid.');}
          if(geometry?.type!==entityType)return changed('CAD source geometry type changed.');
          if(entityType==='LINE'){
            const start=geometry.start,end=geometry.end;
            if(![start,end].every(point=>Array.isArray(point)&&point.length===3&&point.every(value=>typeof value==='number'&&Number.isFinite(value))))return changed('CAD source LINE preview requires complete finite XYZ endpoints.');
            sourceGeometry={type:'LINE',coordinateSpace:'source_xyz',start:[...start as [number,number,number]],end:[...end as [number,number,number]]};
          }else if(entityType==='CIRCLE'){
            const center=geometry.center,radius=geometry.radius,extrusion=geometry.extrusion??[0,0,1];
            if(!Array.isArray(center)||center.length!==3||!center.every(value=>typeof value==='number'&&Number.isFinite(value))
              ||typeof radius!=='number'||!Number.isFinite(radius)||radius<=0||!Array.isArray(extrusion)||extrusion.length!==3||!extrusion.every(value=>typeof value==='number'&&Number.isFinite(value)))return changed('CAD source CIRCLE preview geometry is invalid.');
            sourceCircle={horizontal:extrusion[0]===0&&extrusion[1]===0&&extrusion[2]!==0};
            sourceGeometry={type:'CIRCLE',coordinateSpace:'source_ocs',center:[...center as [number,number,number]],radius,extrusion:[...extrusion as [number,number,number]]};
          }else{
            const points=geometry.points;
            if(!Array.isArray(points)||typeof geometry.closed!=='boolean'||typeof geometry.widthsValid!=='boolean'||points.some(point=>!object(point)||['x','y','bulge','startWidth','endWidth'].some(key=>typeof point[key]!=='number'||!Number.isFinite(point[key]))))return changed('CAD source profile preview geometry is invalid.');
            const normal=geometry.extrusion??[0,0,1],width=geometry.constantWidth??0;
            if(!Array.isArray(normal)||normal.length!==3||!normal.every(value=>typeof value==='number'&&Number.isFinite(value))||typeof width!=='number'||!Number.isFinite(width))return changed('CAD source profile OCS or width is invalid.');
            const first=object(points[0]),last=object(points.at(-1)),coincident=points.length>1&&first?.x===last?.x&&first?.y===last?.y;
            sourceProfile={closed:geometry.closed||coincident,vertexCount:points.length-(coincident?1:0),curved:points.some(point=>point.bulge!==0),
              hasWidth:geometry.widthsValid!==true||width!==0||points.some(point=>point.startWidth!==0||point.endWidth!==0),horizontal:normal[0]===0&&normal[1]===0&&normal[2]!==0};
            const elevation=geometry.elevation??0;
            if(typeof elevation!=='number'||!Number.isFinite(elevation))return changed('CAD source profile elevation is invalid.');
            // Publish bounded native OCS coordinates verbatim; the platform never reconstructs modeling geometry.
            if(sourceProfile.horizontal&&!sourceProfile.curved&&points.length>=2&&points.length<=257)
              sourceGeometry={type:'LWPOLYLINE',coordinateSpace:'source_ocs',points:points.map(point=>[point.x,point.y]),closed:geometry.closed,
                elevation,extrusion:[...normal as [number,number,number]]};
          }
        }
        return {...row,...(sourceGeometry?{sourceGeometry}:{}),...(sourceProfile?{sourceProfile}:{}),...(sourceCircle?{sourceCircle}:{})} as unknown as CadModelingEntity;
      });
      if(new Set(entities.map(entity=>entity.entityId)).size!==entities.length||new Set(entities.map(entity=>entity.handle)).size!==entities.length)
        return changed("CAD source entity page contains duplicate identities.");
      await assertCurrent();
      return {ok:true,source:{fileId:selected.file!.fileId,fileName:selected.file!.fileName,sourceSha256:selected.file!.sha256},entities,...(Object.keys(readScope).length?{readScope}:{}),
        page:{snapshotId:page.snapshotId,offset:page.offset,returnedRows:page.returnedRows,totalRows:page.totalRows,nextOffset:page.nextOffset,sourceSha256:selected.file!.sha256}};
    });
  }
  async function fromSource(context:PlatformOperationContext,request:CadModelingFromSourceRequest,authorize?:()=>Promise<void>):Promise<Record<string,unknown>>{
    const selected=await cadSourceAuthority(services,context,{},request);
    if(!/\.(dwg|dxf)$/iu.test(selected.file!.fileName))
      throw new CadModelingGatewayError("cad_model_source_unsupported","Source modeling requires an original DWG or DXF project file.",422);
    return withCadSourceBytes(selected,context.signal,async content=>{
      const {fileId,...parameters}=request;
      // The source lease refreshes its original primary credential and exact
      // file before and after its own IO. Finish each transport boundary with
      // the full current operation/parent authorization once.
      const assertCurrent=async()=>{await selected.assertCurrent();await authorize?.();};
      const model=await requestCadSourceModel({fileName:selected.file!.fileName,content},parameters,context.signal,assertCurrent);
      // The transport just completed that same final boundary after checking
      // native provenance. The operation performs its outer delivery fence.
      context.signal?.throwIfAborted();
      return {...completeCadSourceModelDigest(model),source:{...object(model.source),fileId,fileName:selected.file!.fileName,sourceSha256:selected.file!.sha256}};
    });
  }
  return {capabilities:async(signal?:AbortSignal):Promise<{status:number;body:Record<string,unknown>} >=>{const response=await requestCadModelingCapabilities(signal);return {...response,body:{...response.body,sourceReadScopes:['layer','handle']}};},
    preview:(parameters:CadModelingPreviewRequest,signal?:AbortSignal,authorize?:()=>Promise<void>)=>requestCadModelingPreview(parameters,signal,authorize),
    source,fromSource};
}
