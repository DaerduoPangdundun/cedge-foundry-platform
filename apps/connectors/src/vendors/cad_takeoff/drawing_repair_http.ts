import {execFile,type ExecFileException} from "node:child_process";
import {CAD_DWG_REPAIR_MAX_BYTES,CAD_DXF_REPAIR_MAX_BYTES,cadDrawingRepairByteLimit} from "#shared/cad-drawing-repair-limits";
import {createHash} from "node:crypto";
import {createReadStream} from "node:fs";
import {lstat, mkdtemp, open, rm} from "node:fs/promises";
import type {IncomingMessage, ServerResponse} from "node:http";
import {tmpdir} from "node:os";
import {join, resolve} from "node:path";
import {pipeline} from "node:stream/promises";
import {z} from "zod";
import {BuildingModelError} from "./modeling/contract.js";
import {cadDwgProducerEnvironment} from "./bridge_dwg_producer_environment.js";
import {createNativeReadbackCache} from "./native_readback_cache.js";
import {createNativeIntegrityFileVerifier,hashNativeIntegrityFile} from "./runtime_integrity.js";
import {CadNativeComputeBusyError,withCadNativeCompute} from "./native_work_scheduler.js";

const path = "/cad/drawing-repair";
const maxCommandBytes = 64 * 1024;
const inspectionOutputBytes=512*1024;
const drawingFrameMediaType="application/vnd.cedge.cad-drawing-repair+frame";
const drawingFrameMetadataBytes=1024*1024;
const dwgFormat = new Map([
  ["AC1018","dwg-r2004"],["AC1021","dwg-r2007"],["AC1024","dwg-r2010"],["AC1027","dwg-r2013"],["AC1032","dwg-r2018"],
]);
const sha = z.string().regex(/^[a-f0-9]{64}$/u);
const handle = z.string().regex(/^[a-fA-F0-9]{1,16}$/u);
const coordinate = z.number().min(-1e12).max(1e12);
const point = z.tuple([coordinate, coordinate]);
const target = {handle, fingerprint:sha};
const annotationValue = z.string().max(8192).regex(/^[^\u0000-\u0008\u000b\u000c\u000e-\u001f]*$/u);
const annotationText = annotationValue.min(1);
const attributeValue = z.string().max(8192).regex(/^[^\u0000-\u001f\u007f]*$/u);
const radius = z.number().positive().max(1e12);
const angle = z.number().min(-360).max(360);
const scaleFactor = coordinate.refine(value=>value!==0);
const blockScale = z.tuple([scaleFactor,scaleFactor,scaleFactor]);
const vertexMove = z.strictObject({vertexIndex:z.number().int().nonnegative().max(16383),deltaDrawingUnits:point});
const commandSchema = z.discriminatedUnion("operation", [
  z.strictObject({operation:z.literal("inspect"), sourceSha256:sha,
    handle:handle.optional(), region:z.tuple([coordinate,coordinate,coordinate,coordinate]).optional(),
    textQuery:z.string().trim().min(1).max(120).regex(/^[^\u0000-\u001f\u007f]+$/u).optional(),
    offset:z.number().int().nonnegative().max(4_000_000).optional(), limit:z.number().int().min(1).max(100).optional()}),
  z.strictObject({operation:z.literal("repair"), sourceSha256:sha, commands:z.array(z.discriminatedUnion("operation", [
    z.strictObject({...target, operation:z.literal("move"), deltaDrawingUnits:point}),
    z.strictObject({...target, operation:z.literal("move-vertex"), deltaDrawingUnits:point, vertexIndex:z.number().int().nonnegative().max(16383)}),
    z.strictObject({...target, operation:z.literal("move-vertices"), vertices:z.array(vertexMove).min(1).max(256)}),
    z.strictObject({...target, operation:z.literal("set-layer"), layerHandle:handle}),
    z.strictObject({...target, operation:z.literal("set-text"), text:annotationText, textFormat:z.literal("plain").optional()}),
    z.strictObject({...target, operation:z.literal("replace-text"), fromText:annotationText, text:annotationValue}),
    z.strictObject({...target, operation:z.literal("set-attribute"), value:attributeValue}),
    z.strictObject({...target, operation:z.literal("set-curve"), radiusDrawingUnits:radius, startAngleDegrees:angle.optional(), endAngleDegrees:angle.optional()}),
    z.strictObject({...target, operation:z.literal("set-block-transform"), scale:blockScale.optional(), rotationDegrees:angle.optional()}),
    z.strictObject({...target, operation:z.literal("erase")}),
  ])).min(1).max(40)}),
  z.strictObject({operation:z.literal("draw"),sourceSha256:sha,anchorHandle:handle.optional(),entities:z.array(z.discriminatedUnion("kind",[
    z.strictObject({kind:z.literal("line"),start:point,end:point,layerHandle:handle.optional()}),
    z.strictObject({kind:z.literal("polyline"),points:z.array(point).min(2).max(256),closed:z.boolean(),layerHandle:handle.optional()}),
    z.strictObject({kind:z.literal("circle"),center:point,radiusDrawingUnits:radius,layerHandle:handle.optional()}),
    z.strictObject({kind:z.literal("arc"),center:point,radiusDrawingUnits:radius,startAngleDegrees:angle,endAngleDegrees:angle,layerHandle:handle.optional()}),
    z.strictObject({kind:z.literal("text"),position:point,heightDrawingUnits:radius,text:attributeValue.min(1),layerHandle:handle.optional()}),
  ])).min(1).max(40)}),
]);

const verifier = createNativeIntegrityFileVerifier(4);
const wireError = (code:string, message:string, status=400) => new BuildingModelError(code, message, status);

async function native(path:string, args:string[], input:string, signal:AbortSignal) {
  const deadline=AbortSignal.any([signal,AbortSignal.timeout(16_000)]);
  type Result={error:ExecFileException|null;stdout:string;stderr:string};
  const {error,stdout,stderr}=await new Promise<Result>((accept,reject) => {
    let result:Result|undefined;
    const child=execFile(path,args,{signal:deadline,maxBuffer:inspectionOutputBytes,encoding:"utf8",windowsHide:true,
      env:cadDwgProducerEnvironment()},(error,stdout,stderr)=>{
      result={error,stdout,stderr};
    });
    let termination:ReturnType<typeof setTimeout>|undefined;
    const stop=()=>{
      termination=setTimeout(()=>{child.kill("SIGKILL");},250);
      termination.unref();
    };
    deadline.addEventListener("abort",stop,{once:true});
    if(deadline.aborted)stop();
    // execFile's error callback may fire before an interrupted child exits.
    child.once("close",()=>{
      clearTimeout(termination);
      deadline.removeEventListener("abort",stop);
      if(result)accept(result);
      else reject(wireError("cad_drawing_protocol","Invalid native drawing repair response.",502));
    });
    child.stdin?.on("error",()=>{});
    child.stdin?.end(input);
  });
  if(deadline.aborted || error?.killed)throw wireError("cad_drawing_timeout","The drawing repair worker timed out.",504);
  if(error?.signal==="SIGKILL")throw wireError("cad_drawing_busy","The drawing repair worker stopped before completion. Retry shortly.",429);
  if(error){
    const message=stderr.trim();
    if(/^DWG output exceeds the file byte budget: \d+ > \d+\r?$/mu.test(message))
      throw wireError("cad_drawing_budget","The repaired drawing is too large to deliver.",413);
    const code=/valid ASCII DXF with one ENTITIES section|DWG format (requires|is protected)|Unsupported DWG (object section layout|append)|Unknown drawing repair command/u.test(message)?"cad_drawing_format_unsupported"
      :message==="DWG text search is unavailable"?"cad_drawing_text_query_unavailable"
      :/revision changed|fingerprint changed/u.test(message)?"cad_drawing_selection_stale"
      :/drawing layer is unavailable|layer reference is unavailable|DWG layer is unchanged/u.test(message)?"cad_drawing_layer_invalid"
      :/dependent DWG dimension|linked DWG dimension|drawing reference|application-owned|unsupported geometry or metadata/u.test(message)?"cad_drawing_dependent_entity"
      :message==="CAD annotation text is not a unique match"?"cad_drawing_text_match"
      :message.startsWith("Unsupported CAD annotation formatting")?"cad_drawing_text_format"
      :/(?:DXF|DWG|CAD) annotation|DWG TEXT requires/u.test(message)?"cad_drawing_annotation_invalid"
      :/\bDWG attributes?\b|attached attributes/u.test(message)?"cad_drawing_attribute_invalid"
      :/DWG curve|DWG arc/u.test(message)?"cad_drawing_curve_invalid"
      :/DWG block (?:edit|scale|rotation|placement)/u.test(message)?"cad_drawing_block_invalid"
      :/cannot keep the selected coordinate record length|cannot keep its original compressed length/u.test(message)?"cad_drawing_record_length"
      :/outside the verified DWG drawing extents/u.test(message)?"cad_drawing_extent_unsupported"
      :/collapse an adjacent edge/u.test(message)?"cad_drawing_boundary_invalid":"cad_drawing_repair_failed";
    throw wireError(code,"The drawing worker could not verify this edit.",code==="cad_drawing_selection_stale"?409:422);
  }
  try{
    const value=JSON.parse(stdout) as Record<string,unknown>;
    if(value?.protocol!=="cad-drawing-repair.v1")throw new Error();
    return value;
  }catch{throw wireError("cad_drawing_protocol","Invalid native drawing repair response.",502);}
}

async function readBody(request:IncomingMessage,original:string,signal:AbortSignal) {
  const maximum=CAD_DWG_REPAIR_MAX_BYTES+maxCommandBytes+1;
  if(Number(request.headers["content-length"])>maximum){request.resume();throw wireError("cad_drawing_budget","The drawing exceeds its current byte limit.",413);}
  const header=Buffer.allocUnsafe(maxCommandBytes);
  const signature=Buffer.allocUnsafe(6);
  const digest=createHash("sha256");
  let bytes=0, headerBytes=0, sourceBytes=0, signatureBytes=0;
  let sourceLimit=CAD_DWG_REPAIR_MAX_BYTES;
  let command:z.infer<typeof commandSchema>|undefined;
  const file=await open(original,"wx");
  try{
    for await(const item of request.iterator({destroyOnReturn:false})){
      signal.throwIfAborted();
      let chunk=item as Buffer;
      bytes+=chunk.length;
      if(bytes>maximum)throw wireError("cad_drawing_budget","The drawing exceeds its current byte limit.",413);
      if(!command){
        const end=chunk.indexOf(10);
        const length=end<0?chunk.length:end;
        if(headerBytes+length>maxCommandBytes)
          throw wireError("cad_drawing_request_invalid","Invalid drawing request framing.");
        chunk.copy(header,headerBytes,0,length);
        headerBytes+=length;
        if(end<0)continue;
        if(headerBytes===0)throw wireError("cad_drawing_request_invalid","Invalid drawing request framing.");
        let unparsed:unknown;
        try{unparsed=JSON.parse(header.toString("utf8",0,headerBytes));}catch{throw wireError("cad_drawing_request_invalid","Invalid drawing repair command.");}
        const parsed=commandSchema.safeParse(unparsed);
        if(!parsed.success)throw wireError("cad_drawing_request_invalid","Invalid drawing repair command.");
        command=parsed.data;
        chunk=chunk.subarray(end+1);
      }
      sourceBytes+=chunk.length;
      if(signatureBytes<signature.length){
        signatureBytes+=chunk.copy(signature,signatureBytes,0,signature.length-signatureBytes);
        if(signatureBytes===signature.length)sourceLimit=cadDrawingRepairByteLimit(dwgFormat.has(signature.toString("ascii"))?"dwg":"dxf");
      }
      if(sourceBytes>sourceLimit)throw wireError("cad_drawing_budget","The drawing exceeds its current byte limit.",413);
      digest.update(chunk);
      if(chunk.length)await file.writeFile(chunk,{signal});
    }
    signal.throwIfAborted();
    if(!command)throw wireError("cad_drawing_request_invalid","Invalid drawing request framing.");
    if(digest.digest("hex")!==command.sourceSha256)throw wireError("cad_drawing_selection_stale","The source drawing revision changed.",409);
    return {sourceBytes,acadVersion:signature.toString("ascii",0,signatureBytes),command};
  }finally{
    await file.close();
  }
}

async function drawingSignature(path:string) {
  const file=await open(path,"r");
  try{
    const bytes=Buffer.alloc(6);
    const {bytesRead}=await file.read(bytes,0,bytes.length,0);
    return bytes.toString("ascii",0,bytesRead);
  }finally{await file.close();}
}

async function sendArtifact(response:ServerResponse,path:string,size:number,data:Record<string,unknown>,signal:AbortSignal,framed:boolean) {
  const json=JSON.stringify(data);
  if(framed){
    const metadata=Buffer.from(json);
    if(metadata.length>drawingFrameMetadataBytes)
      throw wireError("cad_drawing_protocol","The drawing receipt exceeds its wire limit.",502);
    // Two big-endian lengths, receipt JSON, then the unchanged artifact bytes.
    const lengths=Buffer.alloc(8);
    lengths.writeUInt32BE(metadata.length,0);
    lengths.writeUInt32BE(size,4);
    async function* chunks(){
      yield lengths;
      yield metadata;
      yield* createReadStream(path,{end:size-1,signal});
    }
    signal.throwIfAborted();
    response.writeHead(200,{"content-type":drawingFrameMediaType,"cache-control":"no-store",
      "content-length":lengths.length+metadata.length+size});
    await pipeline(chunks(),response,{signal});
    return;
  }
  const prefix=json.slice(0,-1)+',"artifact":"';
  const suffix='"}';
  async function* encode() {
    yield prefix;
    yield* createReadStream(path,{encoding:"base64",end:size-1,signal});
    yield suffix;
  }
  signal.throwIfAborted();
  response.writeHead(200,{"content-type":"application/json; charset=utf-8","cache-control":"no-store",
    "content-length":Buffer.byteLength(prefix)+4*Math.ceil(size/3)+suffix.length});
  await pipeline(encode(),response,{signal});
}

export function createCadDrawingRepairHandler(token:string|undefined,config:{executable?:string;sha256?:string}={
  executable:process.env.CAD_DRAWING_REPAIR_EXECUTABLE,sha256:process.env.CAD_DRAWING_REPAIR_SHA256,
}) {
  const executable=config.executable?resolve(config.executable):undefined;
  const expected=sha.safeParse(config.sha256);
  const configured=Boolean(executable&&token&&expected.success);
  const inspections=createNativeReadbackCache(64,1024*1024,inspectionOutputBytes);
  let active=0;
  async function checkedExecutable(signal:AbortSignal) {
    if(!configured||!executable||!expected.success)throw wireError("cad_drawing_unavailable","The drawing repair worker is unavailable.",503);
    try {
      if((await verifier.hash(executable,64*1024*1024,signal)).sha256!==expected.data)throw new Error();
    } catch {
      signal.throwIfAborted();
      throw wireError("cad_drawing_unavailable","The drawing repair worker failed its integrity check.",503);
    }
    return executable;
  }
  return async(request:IncomingMessage,response:ServerResponse):Promise<boolean>=>{
    if(new URL(request.url??"/","http://cad.invalid").pathname!==path)return false;
    const send=(status:number,data:unknown)=>{if(!response.destroyed&&!response.writableEnded&&!response.headersSent){
      response.writeHead(status,{"content-type":"application/json; charset=utf-8","cache-control":"no-store"});response.end(JSON.stringify(data));
    }};
    if(!token||request.headers.authorization!==`Bearer ${token}`){request.resume();send(401,{error:"connector_service_unauthorized"});return true;}
    if(request.method!=="GET"&&request.method!=="POST"){request.resume();send(405,{error:"method_not_allowed"});return true;}
    if(active>=2){request.resume();send(429,{error:"cad_drawing_busy"});return true;}
    active++;
    const disconnectController=new AbortController();
    const disconnected=()=>{if(!response.writableFinished)disconnectController.abort();};
    request.once("aborted",disconnected);response.once("close",disconnected);
    const background=request.method==="POST"&&request.headers["x-cad-background-edit"]==="1";
    const readSignal=AbortSignal.any([disconnectController.signal,AbortSignal.timeout(24_000)]);
    const signal=background?AbortSignal.any([disconnectController.signal,AbortSignal.timeout(115_000)]):readSignal;
    let scratch:string|undefined;
    try{
      const executablePath=await checkedExecutable(signal);
      if(request.method==="GET"){
        const probe=await native(executablePath,["--probe"],"",signal);
        await checkedExecutable(signal);
        send(200,{ok:true,ready:true,protocol:probe.protocol,formats:probe.formats,drawFormats:probe.drawFormats});return true;
      }
      if(request.headers["content-type"]!=="application/octet-stream")throw wireError("cad_drawing_request_invalid","Expected original drawing bytes.",415);
      scratch=await mkdtemp(join(tmpdir(),"cedge-drawing-repair-"));
      const original=join(scratch,"source");
      const {sourceBytes,acadVersion,command}=await readBody(request,original,readSignal);
      const dwg=/^AC10[0-9]{2}$/u.test(acadVersion);
      const format=dwg?dwgFormat.get(acadVersion):"ascii-dxf";
      const wrongFormat=command.operation==="draw"
        ?dwg?Boolean(command.anchorHandle):!command.anchorHandle||command.entities.some(entity=>entity.layerHandle||(entity.kind!=="line"&&entity.kind!=="polyline"))
        :command.operation==="repair"&&!dwg&&command.commands.some(edit=>["set-layer","set-curve","set-block-transform","set-attribute","move-vertices"].includes(edit.operation));
      if(!format||wrongFormat)
        throw wireError("cad_drawing_format_unsupported","The drawing operation is unavailable for this format.",422);
      const extension=dwg?"dwg":"dxf";
      // This handler is bound to one pinned executable. Include the complete
      // query, so a different entity, region or page is always looked up anew.
      const inspectionKey=command.operation==="inspect"?JSON.stringify([format,command]):undefined;
      if(inspectionKey!==undefined){
        const receipt=await inspections.read(inspectionKey,signal);
        if(receipt){
          await checkedExecutable(signal);
          send(200,{ok:true,receipt});return true;
        }
      }
      const output=join(scratch,`revision.${extension}`);
      const inspect=command.operation==="inspect";
      const includeEditInspection=!inspect&&request.headers["x-cad-edit-inspection"]==="1";
      const args=[`--${command.operation}-${extension}`,original];
      if(!inspect)args.push(output);
      // A background edit may wait behind a long STEP job. The drawing child
      // still has its own execution timeout, starting only after admission.
      const requestBody=JSON.stringify(includeEditInspection?{...command,includeEditInspection:true}:command);
      const receipt=await withCadNativeCompute(()=>native(executablePath,args,requestBody,signal),signal,background?95_000:undefined);
      const kind=`cad_${extension}_${inspect?"editable_entities":command.operation}`;
      if(receipt.sourceSha256!==command.sourceSha256||receipt.format!==format||receipt.coordinateSpace!=="drawing_xy"||
        receipt.kind!==kind||(dwg&&receipt.acadVersion!==acadVersion))
        throw wireError("cad_drawing_protocol","The output did not match the selected drawing.",502);
      if(dwg&&command.operation==="inspect"&&command.textQuery){
        // Older native workers can return an unfiltered page for this input.
        if(receipt.textQueryApplied!==command.textQuery)
          throw wireError("cad_drawing_text_query_unavailable","The installed DWG worker did not verify the annotation search.",422);
        delete receipt.textQueryApplied;
      }
      await checkedExecutable(signal);
      if(inspectionKey!==undefined){
        await inspections.remember(inspectionKey,receipt,signal);
        send(200,{ok:true,receipt});return true;
      }
      const stat=await lstat(output);
      const framed=request.headers.accept?.split(",").some(media=>media.trim()===drawingFrameMediaType)===true;
      const outputLimit=framed?cadDrawingRepairByteLimit(extension):CAD_DXF_REPAIR_MAX_BYTES;
      if(!stat.isFile()||stat.size<1||stat.size>outputLimit||stat.size!==receipt.fileBytes)
        throw wireError("cad_drawing_budget","The repaired drawing is too large to deliver.",413);
      const {sha256,bytes}=await hashNativeIntegrityFile(output,outputLimit,signal);
      const relocated=receipt.relocatedRecords===true&&dwg;
      if(sha256!==receipt.artifactSha256||bytes!==stat.size||(dwg&&((command.operation==="repair"&&!relocated&&bytes!==sourceBytes)||await drawingSignature(output)!==acadVersion)))
        throw wireError("cad_drawing_protocol","The repaired drawing failed its file check.",502);
      const {editInspection,...publicReceipt}=receipt;
      await sendArtifact(response,output,bytes,{ok:true,receipt:publicReceipt,
        ...(includeEditInspection&&editInspection!==undefined?{editInspection}:{})},signal,
        framed);
    }catch(error){
      request.resume();
      if(error instanceof BuildingModelError)send(error.status,{ok:false,error:error.code});
      else if(signal.aborted||readSignal.aborted)send(504,{ok:false,error:"cad_drawing_timeout"});
      else if(error instanceof CadNativeComputeBusyError)send(429,{ok:false,error:"cad_drawing_busy"});
      else send(503,{ok:false,error:"cad_drawing_unavailable"});
    }finally{
      active--;request.off("aborted",disconnected);response.off("close",disconnected);
      if(scratch)await rm(scratch,{recursive:true,force:true,maxRetries:3,retryDelay:75})
        .catch(()=>console.warn("[cad-drawing-repair] Could not remove a temporary working directory."));
    }
    return true;
  };
}
