import {captureCadDraftingInput,compileCadDraftingInWorker} from './cad_drafting_compile_async.js';
import {draftSplineMatchesGeometry,draftSplineVerifiedArea,draftSplineLengthMatches} from './cad_drafting_spline.js';
import type {PlatformOperationContribution,PlatformOperationContext} from '../../operations/platform_operation_registry.js';
import {PlatformOperationError} from '../../operations/platform_operation_registry.js';
import type {PlatformOperationOwner,PlatformOperationSdkAuthoritySnapshot,PlatformOperationTarget} from '#shared/platform-operations';
import type {CadSourceServices} from '../cad_source.js';
import {cadDigest} from '../cad_source.js';
import {modelingAuthority,modelingCredentialIdentity,authorizeModelingTarget} from '../modeling/cad_modeling_authority.js';
import {CAD_DRAFTING_CREATE,CAD_DRAFTING_AUTHORITY,CAD_DRAFTING_LIMITS,cadDraftingInputSchema,cadDraftingOutputSchema} from './cad_drafting_contract.js';
import {compileDraftingDxf} from './cad_drafting_dxf.js';
import {verifyCadDraftingTextScene} from './cad_drafting_text_verification.js';
import {CadSourceCapacityError} from '../transport/platform_cad_transport.js';
import {withCadSourceSession} from '../transport/platform_cad_source_session.js';
import {bindPlatformLiveOutputProvenance,readPlatformLiveOutputProvenance,isCurrentPlatformLiveOutputInvocation} from '../../operations/platform_operation_live_output.js';

type Services=CadSourceServices&{ready?:()=>boolean};
const denied=(message:string,status=403):never=>{throw new PlatformOperationError('cad_drafting_unavailable',message,status);};
/** Bounded authoring and export in one synchronous call. No file writes, caches or fabricated source files. */
export function cadDraftingOperations(services:Services,owner:PlatformOperationOwner):PlatformOperationContribution[]{
  const proofBrand=Symbol('native-verified-2d-drawing'),proofOwner=Object.freeze({});
  const scope=(context:PlatformOperationContext)=>cadDigest({actor:context.actor,organizationId:context.organizationId,spaceId:context.spaceId,projectId:context.access.projectId,resourceId:context.access.resourceId,resourceType:context.access.resourceType,principal:context.access.principal,mode:context.access.mode,operation:context.operation,surface:context.surface});
  // Project-only authority uses the established original credential/ACL lease; no OCCT runtime is requested.
  const authority={...services,runtime:async()=>({status:503,body:{}})};
  const prepared=new WeakMap<PlatformOperationContext,Awaited<ReturnType<typeof prepare>>>();
  async function identity(signal?:AbortSignal){const result=await services.engine.identity(signal);if(!result.provider||!/^[a-f0-9]{64}$/u.test(result.revision))return denied('A verified native parser is required.',503);return result;}
  async function prepare(input:Readonly<Record<string,unknown>>,context:PlatformOperationContext){
    const captured=captureCadDraftingInput(input);
    const assertInput=()=>{context.signal?.throwIfAborted();if(cadDigest(input)!==captured.digest)return denied('The admitted drawing request changed.',409);};
    const hasSpline=captured.input.entities.some(entity=>entity.kind==='spline');
    let draft=hasSpline?undefined:compileDraftingDxf(captured.input);
    assertInput();
    const lease=await modelingAuthority(authority,context,{write:true,source:false});assertInput();
    const credential=await modelingCredentialIdentity(context);assertInput();
    const engine=await identity(context.signal);assertInput();
    if(captured.input.expectedEngineRevision!==undefined&&captured.input.expectedEngineRevision!==engine.revision)return denied('The native drafting validator changed; refresh the exact grant.',409);
    await lease.assertCurrent();assertInput();
    if(hasSpline){
      draft=await compileCadDraftingInWorker(captured.input,context.signal);assertInput();
      await lease.assertCurrent();assertInput();
      const closingCredential=await modelingCredentialIdentity(context);assertInput();
      if(closingCredential.digest!==credential.digest)return denied('The original drafting credential changed.',409);
      const closingEngine=await identity(context.signal);assertInput();
      if(cadDigest(closingEngine)!==cadDigest(engine))return denied('The native drafting validator changed during reference compilation.',409);
    }
    return {draft:draft!,lease,credential,engine,assertInput,requestDigest:captured.digest,receiptDigest:undefined as string|undefined};
  }
  async function current(state:Awaited<ReturnType<typeof prepare>>,context:PlatformOperationContext){
    state.assertInput();await state.lease.assertCurrent();state.assertInput();
    const credential=await modelingCredentialIdentity(context);state.assertInput();
    if(credential.digest!==state.credential.digest)return denied('The original drafting credential changed.',409);
    context.signal?.throwIfAborted();
  }
  async function query(state:Awaited<ReturnType<typeof prepare>>,context:PlatformOperationContext,table:string,fields:string[],limit:number){
    await current(state,context);
    const response=await services.engine.query({fileName:'cedge-drawing.dxf',content:state.draft.bytes,projectUnitPolicy:null,
      query:{table,limit,offset:0,fieldNames:fields},authorize:()=>current(state,context)},context.signal);
    await current(state,context);
    if(response.ok!==true||response.masked===true||response.sourceSha256!==state.draft.sha256||!response.page||response.page.sourceSha256!==state.draft.sha256||response.page.offset!==0||response.page.nextOffset!==null||response.page.totalRows!==response.rows.length||response.page.returnedRows!==response.rows.length||response.rowCount!==response.rows.length||response.rows.some(row=>row.length!==fields.length)||response.fields.length!==fields.length||!fields.every(name=>response.fields.some(field=>field.name===name)))return denied('Native drawing verification was incomplete or mismatched.',422);
    return response.rows.map(row=>Object.fromEntries(response.fields.map((field,i)=>[field.name,row[i]])));
  }
  const assertTarget=(target:Readonly<PlatformOperationTarget>,context:PlatformOperationContext)=>{
    if(target.kind!=='project'||!context.access.projectId||context.access.resourceId||context.access.resourceType)return denied('Drafting requires an exact project-only target.');
  };
  async function grant(target:Readonly<PlatformOperationTarget>,requested:Readonly<PlatformOperationSdkAuthoritySnapshot>|undefined,context:PlatformOperationContext){
    assertTarget(target,context);const lease=await modelingAuthority(authority,context,{write:true,source:false}),engine=await identity(context.signal);
    const value={provider:CAD_DRAFTING_AUTHORITY,revision:cadDigest({authority:lease.fingerprint,engine}),values:{actorId:context.actor,projectId:context.access.projectId!,authorityFingerprint:lease.fingerprint,engineRevision:engine.revision}};
    if(requested&&cadDigest(requested)!==cadDigest(value))return denied('Drafting authority or native validator changed; refresh the grant.',409);
    await lease.assertCurrent();return value;
  }
  async function safe<T>(run:()=>Promise<T>){
    try{return await run();}
    catch(error){
      if(error instanceof PlatformOperationError)throw error;
      if(error instanceof CadSourceCapacityError)throw new PlatformOperationError(error.code,error.publicMessage,error.status);
      const status=(error as {status?:number})?.status;
      throw new PlatformOperationError('cad_drafting_unavailable','Native drawing verification or its original authority is unavailable.',status&&status>=400&&status<=599?status:503);
    }
  }
  return [{definition:{operationId:'platform.cad.drafting.create',apiName:CAD_DRAFTING_CREATE,version:'1.0.0',owner,
    title:'Create and export a native-verified 2D drawing',
    description:'Create an explicit bounded metre-based 2D document with declared layers and line, polyline, arc, circle, control-point spline or plain text entities. Spline control points use world XY metres, while knot parameters and positive weights retain their authored values. Degree, knots, closure and periodicity are explicit. A closed spline must have continuous matching parameter endpoints. Native spline area is nullable when its boundary does not qualify for native area measurement. Text anchors and local heights use metres; xAxis and yAxis are dimensionless affine basis vectors. Text supports Unicode, paragraphs, mirror, shear, width factor and MTEXT attachment; it carries zero geometric length and area. Both basis vectors may be omitted for identity. Fit and Aligned text require a second alignment endpoint and are unsupported by this document contract. Arc angles are counterclockwise degrees in [0,360). Closed polylines must be simple boundaries. Returns real UTF-8 DXF bytes and SHA only after the native parser verifies every entity and measurement. This synchronous ephemeral export does not save project files, edit an existing drawing, open a live editor or establish professional room/BoQ identity. Maximum 64 entities; no local paths or external URLs.',
    scope:'project',projectAccess:'write',effect:'compute',execution:'sync',resultAccess:'custom',resultRetention:'ephemeral',externalInteraction:false,
    requiredPermissions:[],allowedPrincipalSources:['verified_session','mcp_oauth'],surfaces:['http','mcp'],
    sdk:{target:'project',authority:{provider:CAD_DRAFTING_AUTHORITY},requestPins:{expectedEngineRevision:'engineRevision'}},inputSchema:cadDraftingInputSchema,outputSchema:cadDraftingOutputSchema},
    isReady:()=>Boolean(services.projects()&&services.auth()?.resolveObjectSecurityPrincipal&&(services.ready?.()??true)),
    authorize:(input,context)=>safe(async()=>{prepared.set(context,await prepare(input,context));}),
    authorizeTarget:(target,context)=>safe(async()=>{assertTarget(target,context);await authorizeModelingTarget(authority,context,{write:true,source:false});}),
    resolveSdkGrant:(target,requested,context)=>safe(()=>grant(target,requested,context)),
    execute:(input,context)=>safe(()=>withCadSourceSession(async()=>{
      const state=prepared.get(context);if(!state||state.requestDigest!==cadDigest(input))return denied('The admitted drawing request changed.',409);
      const drawings=await query(state,context,'drawings',['unitsCode','nativeScanStatus','entityCount'],1);
      if(drawings.length!==1||String(drawings[0]!.unitsCode)!=='6'||drawings[0]!.nativeScanStatus!=='validated'||Number(drawings[0]!.entityCount)!==state.draft.nativeRows.length)return denied('Native drawing units, scan or entity count did not validate.',422);
      const hasText=state.draft.textPlans.length>0;
      const fields=['handle','entityType','layer','length','area','geometryJson',...(hasText?['containerType','containerName']:[])];
      const entities=await query(state,context,'entities',fields,hasText?CAD_DRAFTING_LIMITS.nativeEntities:CAD_DRAFTING_LIMITS.entities);
      if(entities.length!==state.draft.nativeRows.length)return denied('Native entity verification is incomplete.',422);
      if(hasText){
        // Match the entire physical record set before reading the complete raw
        // scene. A logical text can own a text leaf and two placed INSERTs.
        const byHandle=new Map<string,Record<string,unknown>>();
        for(const row of entities){
          const handle=String(row.handle).toUpperCase();
          if(byHandle.has(handle))return denied('Native physical entity identities are ambiguous.',422);
          byHandle.set(handle,row);
        }
        for(const expected of state.draft.nativeRows){
          const row=byHandle.get(expected.handle);
          if(!row||row.entityType!==expected.entityType||row.layer!==expected.layer||row.containerType!==expected.containerType||row.containerName!==expected.containerName)return denied('Native text block containment did not match the authored drawing.',422);
        }
        await current(state,context);
        const scene=await services.engine.scene({fileName:'cedge-drawing.dxf',content:state.draft.bytes,projectUnitPolicy:null,authorize:()=>current(state,context)},context.signal);
        await current(state,context);
        verifyCadDraftingTextScene({sourceSha256:state.draft.sha256,roots:state.draft.rootRows,textPlans:state.draft.textPlans.map(text=>text.plan),scene});
      }
      const used=new Set<string>(),close=(actual:number,expected:number)=>Number.isFinite(actual)&&Math.abs(actual-expected)<=1e-10*Math.max(1,Math.abs(expected));
      const verified=state.draft.rows.map((expected,index)=>{
        const matches=entities.filter(row=>String(row.handle).toUpperCase()===expected.handle);if(matches.length!==1||used.has(expected.handle))return denied('Native entity identity did not validate.',422);
        used.add(expected.handle);const row=matches[0]!,length=Number(row.length),area=row.area===''||row.area===null||row.area===undefined?null:Number(row.area);
        const authored=state.draft.input.entities[index]!;
        const matchesArea=authored.kind==='spline'||expected.area===null||area!==null&&close(area,expected.area);
        const matchesLength=authored.kind==='spline'?draftSplineLengthMatches(length,expected.length):close(length,expected.length);
        if(row.entityType!==expected.entityType||row.layer!==expected.layer||!matchesLength||!matchesArea)return denied('Native entity geometry did not match the authored drawing.',422);
        if(authored.kind==='text'){
          if(length!==0||area!==null)return denied('Native text must carry zero geometric quantities.',422);
          return {id:expected.id,handle:expected.handle,rootHandle:expected.rootHandle!,entityType:expected.entityType,layer:String(row.layer),length:0,area:null};
        }
        let geometry:Record<string,unknown>;try{const parsed:unknown=JSON.parse(String(row.geometryJson));if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))return denied('Native entity geometry evidence is unavailable.',422);geometry=parsed as Record<string,unknown>;}catch{return denied('Native entity geometry evidence is unavailable.',422);}
        const point=(actual:unknown,xy:number[])=>Array.isArray(actual)&&actual.length===3&&close(Number(actual[0]),xy[0]!)&&close(Number(actual[1]),xy[1]!)&&Number(actual[2])===0;
        let matchesGeometry=geometry.type===expected.entityType;
        if(authored.kind==='line')matchesGeometry=matchesGeometry&&point(geometry.start,authored.start)&&point(geometry.end,authored.end);
        else if(authored.kind==='polyline')matchesGeometry=matchesGeometry&&geometry.closed===authored.closed&&Number(geometry.elevation)===0&&Array.isArray(geometry.points)&&geometry.points.length===authored.points.length&&geometry.points.every((p:Record<string,unknown>,i:number)=>close(Number(p.x),authored.points[i]![0]!)&&close(Number(p.y),authored.points[i]![1]!)&&Number(p.bulge??0)===0&&Number(p.startWidth??0)===0&&Number(p.endWidth??0)===0);
        else if(authored.kind==='spline')matchesGeometry=matchesGeometry&&draftSplineMatchesGeometry(geometry,authored);
        else {matchesGeometry=matchesGeometry&&point(geometry.center,authored.center)&&close(Number(geometry.radius),authored.radius);if(authored.kind==='arc')matchesGeometry=matchesGeometry&&close(Number(geometry.startAngle),authored.startAngleDegrees)&&close(Number(geometry.endAngle),authored.endAngleDegrees);}
        if(!matchesGeometry)return denied('Native coordinate evidence did not match the authored drawing.',422);
        if(authored.kind==='spline'){
          const measurement=draftSplineVerifiedArea(geometry,area,expected.area,expected.referenceAreaErrorEstimate);
          return {id:expected.id,handle:expected.handle,entityType:expected.entityType,layer:String(row.layer),length,...measurement};
        }
        return {id:expected.id,handle:expected.handle,entityType:expected.entityType,layer:String(row.layer),length,area};
      });
      const closingEngine=await identity(context.signal);if(cadDigest(closingEngine)!==cadDigest(state.engine))return denied('The native drafting validator changed during validation.',409);
      await current(state,context);
      const receipt={kind:'cad_drafting_creation_receipt',units:'m',persisted:false,quantityEligible:false,requestSha256:cadDigest({units:state.draft.input.units,layers:state.draft.input.layers,entities:state.draft.input.entities}),
        artifact:{fileName:'cedge-drawing.dxf',mediaType:'application/dxf',encoding:'utf8',content:state.draft.content,sha256:state.draft.sha256,sizeBytes:state.draft.bytes.length},
        nativeValidation:{status:'validated',sourceSha256:state.draft.sha256,engine:state.engine,entityCount:verified.length,unitsCode:6,...(hasText?{physicalEntityCount:state.draft.nativeRows.length}:{}),entities:verified}};
      state.receiptDigest=cadDigest(receipt);
      bindPlatformLiveOutputProvenance(receipt,{[proofBrand]:true,owner:proofOwner,scope:scope(context),request:state.requestDigest,output:state.receiptDigest,authority:state.lease.fingerprint,credential:state.credential.digest,engine:cadDigest(state.engine)});
      return receipt;
    })),
    authorizeResult:(input,data,context)=>safe(async()=>{
      const state=prepared.get(context),proof=readPlatformLiveOutputProvenance(data) as Record<string|symbol,unknown>|undefined;
      if(!state||state.requestDigest!==cadDigest(input))return denied('The verified drawing request changed.',409);
      if(proof){
        if(proof[proofBrand]!==true||proof.owner!==proofOwner||!isCurrentPlatformLiveOutputInvocation(data)||proof.scope!==scope(context)||proof.request!==state.requestDigest||proof.output!==cadDigest(data)||proof.authority!==state.lease.fingerprint||proof.credential!==state.credential.digest||proof.engine!==cadDigest(state.engine))return denied('The original native-verified drawing invocation changed.',409);
      }else if(!state.receiptDigest||state.receiptDigest!==cadDigest(data))return denied('The verified drawing receipt changed.',409);
      const engine=await identity(context.signal);if(cadDigest(engine)!==cadDigest(state.engine))return denied('The native drafting validator changed before delivery.',409);
      await current(state,context);
    })}];
}
