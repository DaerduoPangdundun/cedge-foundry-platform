import {createHash} from "node:crypto";
import {cadDwgProducerEnvironment} from "./bridge_dwg_producer_environment.js";
import {realpath} from "node:fs/promises";
import {resolve, relative, isAbsolute, join, dirname} from "node:path";
import {readBoundCadRegularFile,sameCadFileIdentity,type CadBoundFileIdentity} from "./bridge_file_identity.js";
import type {CadBridgeRequest} from "./bridge_contract.js";
import type {CadSourceClassInventory} from "./bridge_dwg_source_class_inventory.js";
import {parseCadSurfaceSab, MAX_CAD_SURFACE_SAB_BYTES, type CadSurfaceSabEvidence} from "./bridge_dwg_surface_sab.js";
import {prepareCadExtrudedMetadata,MAX_CAD_EXTRUDED_METADATA_BYTES,type CadExtrudedMetadataEvidence} from "./bridge_dwg_extruded_metadata.js";
import {prepareCadAc1018InlineSurface,MAX_CAD_AC1018_INLINE_SURFACE_BYTES,type CadAc1018InlineSurfaceEvidence} from "./bridge_dwg_ac1018_inline_surface.js";
import type {SourceObjectIdentity} from "./bridge_dwg_source_object_observer.js";
import {cadExecutionRemainingMs} from "./bridge_execution.js";
import {parseCadSourceIndex, createCadSourceIndexVerifier, validCadSourceIndexDigest, MAX_CAD_SOURCE_INDEX_BYTES, type CadSourceIndexReceipt} from "./bridge_dwg_source_index.js";

// The pinned producer emits uncompressed DXF that can be much larger than its DWG input.
const MAX_CAD_AC1018_CANONICAL_DXF_BYTES = 64 * 1024 * 1024;

export interface CadSourceIndexProducerOptions {
  readonly sourceSha256: string;
  readonly readerSha256: string;
  /** Position of the original-source operand in this trusted producer profile. */
  readonly sourceArgumentIndex: number;
  /** Recheck the actual reader dependencies against the host's original toolchain pin. */
  readonly assertToolchain: () => Promise<void>;
  readonly onVerified?: (receipt: Readonly<CadSourceIndexReceipt>) => void | Promise<void>;
  /** Private AC1018 origin, independent of AcDs and AC1024 inline modelers. */
  readonly inlineCustomSurface?: {
    readonly classInventory:(catalog:unknown)=>Readonly<CadSourceClassInventory>;
    readonly onVerified:(evidence:Readonly<CadAc1018InlineSurfaceEvidence>)=>void|Promise<void>;
    /** Optional actual producer output, provisional until the spool resolves. */
    readonly onCanonicalDxf?:(bytes:Buffer,sha256:string)=>void|Promise<void>;
    /** Internal pre-parser hook; data remains provisional until commit. */
    readonly onCanonicalDxfPrepared?:(path:string)=>void|Promise<void>;
  };
  /** Trusted opt-in only. Callback evidence is provisional until the spool resolves. */
  readonly surfaceSab?: {
    readonly extrudedMetadata?: {readonly onVerified:(evidence:Readonly<CadExtrudedMetadataEvidence>)=>void|Promise<void>};
    readonly acdsReadEvidence?:true;
    readonly sourcePayloadOrigins?:true;
    readonly classInventory: (catalog: unknown) => Readonly<CadSourceClassInventory>;
    readonly onVerified: (evidence: Readonly<CadSurfaceSabEvidence>) => void | Promise<void>;
  };
}
export function cadSourceIndexEnvironment(path?: string, surfacePath?: string, acdsReadEvidence=false,sourcePayloadOrigins=false,extrudedPath?:string): NodeJS.ProcessEnv {
  const env = cadDwgProducerEnvironment();
  if (path !== undefined) env.CEDGE_CAD_DWG_SOURCE_INDEX = path;
  if (surfacePath !== undefined) {
    if (path === undefined) throw new Error("CAD surface SAB requires owned source-index evidence.");
    env.CEDGE_CAD_DWG_SURFACE_SAB = surfacePath;
  }
  if(acdsReadEvidence){
    if(path===undefined||surfacePath===undefined)throw new Error("CAD AcDs evidence requires owned source-index and surface evidence.");
    env.CEDGE_CAD_DWG_ACDS_EVIDENCE=sourcePayloadOrigins?"2":"1";
  }
  if(sourcePayloadOrigins&&!acdsReadEvidence)throw new Error("CAD source payload origins require AcDs diagnostics.");
  if(extrudedPath!==undefined){
    if(typeof extrudedPath!=="string"||!extrudedPath||path===undefined||surfacePath===undefined||!sourcePayloadOrigins||!acdsReadEvidence)throw new Error("CAD extruded metadata requires owned typed source-storage evidence.");
    env.CEDGE_CAD_DWG_EXTRUDED_METADATA=extrudedPath;
  }
  return env;
}
const identity=sameCadFileIdentity;
async function readRegular(path:string,request:CadBridgeRequest,retainLimit?:number){
  return readBoundCadRegularFile(path,request,{retainLimit});
}

/** A fresh private artifact and exact original-source/reader pins are mandatory.
 * This is an internal producer profile, never a client-supplied approval grant.
 */
export async function prepareCadSourceIndexBinding(config: CadSourceIndexProducerOptions, command: string, args: readonly string[], owned: string, request: CadBridgeRequest) {
  const sourceSha256 = config.sourceSha256, readerSha256 = config.readerSha256;
  const operand = config.sourceArgumentIndex, onVerified = config.onVerified, assertToolchain = config.assertToolchain;
  const surfaceInventory = config.surfaceSab?.classInventory, onSurfaceVerified = config.surfaceSab?.onVerified;
  const acdsReadEvidence=config.surfaceSab?.acdsReadEvidence===true;
  const sourcePayloadOrigins=config.surfaceSab?.sourcePayloadOrigins===true;
  const extrudedConfig=config.surfaceSab?.extrudedMetadata;
  const inlineConfig=config.inlineCustomSurface;
  if(inlineConfig!==undefined&&(!inlineConfig||typeof inlineConfig.classInventory!=="function"||typeof inlineConfig.onVerified!=="function"))throw new Error("CAD AC1018 inline surface profile is invalid.");
  if(inlineConfig?.onCanonicalDxf!==undefined&&typeof inlineConfig.onCanonicalDxf!=="function")throw new Error("CAD AC1018 canonical DXF callback is invalid.");
  if(inlineConfig?.onCanonicalDxfPrepared!==undefined&&typeof inlineConfig.onCanonicalDxfPrepared!=="function")throw new Error("CAD AC1018 canonical preparation callback is invalid.");
  if(extrudedConfig!==undefined&&(!extrudedConfig||typeof extrudedConfig.onVerified!=="function"||!sourcePayloadOrigins))throw new Error("CAD extruded metadata profile is invalid.");
  if(config.surfaceSab?.sourcePayloadOrigins!==undefined&&config.surfaceSab.sourcePayloadOrigins!==true)throw new Error("CAD source payload origin profile is invalid.");
  if(sourcePayloadOrigins&&!acdsReadEvidence)throw new Error("CAD source payload origins require AcDs diagnostics.");
  if(config.surfaceSab?.acdsReadEvidence!==undefined&&config.surfaceSab.acdsReadEvidence!==true)throw new Error("CAD AcDs evidence profile is invalid.");
  if (config.surfaceSab !== undefined && (typeof surfaceInventory !== "function" || typeof onSurfaceVerified !== "function")) throw new Error("CAD surface SAB profile is invalid.");
  if (!validCadSourceIndexDigest(sourceSha256) || !validCadSourceIndexDigest(readerSha256) || !Number.isSafeInteger(operand) || operand < 0 || operand >= args.length || !request.file || typeof assertToolchain !== "function" || (onVerified !== undefined && typeof onVerified !== "function")) throw new Error("CAD source-index producer pins or source operand are invalid.");
  const root = await realpath(request.sourceRoot), source = await realpath(resolve(request.sourceRoot, request.file));
  const sourceRelative = relative(root, source);
  if (!sourceRelative || isAbsolute(sourceRelative) || sourceRelative === ".." || sourceRelative.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`) || await realpath(args[operand]) !== source) throw new Error("CAD source-index producer operand differs from its original source scope.");
  const executable = await realpath(command), canonicalOwned = await realpath(owned), proofPath = join(canonicalOwned, "source.index.jsonl");
  const reader = await readRegular(executable, request), original = await readRegular(source, request);
  if (reader.sha256 !== readerSha256 || original.sha256 !== sourceSha256) throw new Error("CAD source-index original source or reader SHA mismatch.");
  await assertToolchain(); cadExecutionRemainingMs(request);
  const invocation = [...args]; invocation[operand] = source;
  let proofIdentity: Readonly<CadBoundFileIdentity> | undefined, proofSha256: string | undefined;
  let verifier: ReturnType<typeof createCadSourceIndexVerifier> | undefined;
  let parsedProof: ReturnType<typeof parseCadSourceIndex> | undefined;
  const surfacePath = join(canonicalOwned,"surface.sab.jsonl");
  let surface: Awaited<ReturnType<typeof readRegular>> | undefined;
  const extrudedPath=join(canonicalOwned,"extruded.metadata.jsonl");
  let extruded:Awaited<ReturnType<typeof readRegular>>|undefined;
  let extrudedObserver:ReturnType<typeof prepareCadExtrudedMetadata>|undefined;
  let extrudedTransaction:ReturnType<ReturnType<typeof prepareCadExtrudedMetadata>["bind"]>|undefined;
  // Derived from the owned proof path; no new environment-controlled alias.
  const inlinePath=proofPath+".inline-surfaces.jsonl";
  const inlineCanonicalPath=proofPath+".canonical.dxf";
  let inline:Awaited<ReturnType<typeof readRegular>>|undefined;
  let inlineCanonical:Awaited<ReturnType<typeof readRegular>>|undefined;
  let inlineObserver:ReturnType<typeof prepareCadAc1018InlineSurface>|undefined;
  let inlineTransaction:ReturnType<ReturnType<typeof prepareCadAc1018InlineSurface>["bind"]>|undefined;
  let inlineReady=false;
  const assertSourceAndReader = async () => {
    await assertToolchain(); cadExecutionRemainingMs(request);
    const nowReader = await readRegular(executable, request), nowSource = await readRegular(source, request);
    if (nowReader.sha256 !== readerSha256 || !identity(nowReader.identity, reader.identity) || nowSource.sha256 !== sourceSha256 || !identity(nowSource.identity, original.identity)) throw new Error("CAD source-index source or reader changed during invocation.");
  };
  return {
    command: executable,
    args: invocation,
    env: cadSourceIndexEnvironment(proofPath, surfaceInventory ? surfacePath : undefined,acdsReadEvidence,sourcePayloadOrigins,extrudedConfig?extrudedPath:undefined),
    async readAfterProducer() {
      await assertSourceAndReader();
      if (dirname(await realpath(proofPath)) !== canonicalOwned) throw new Error("CAD source-index proof escaped its owned invocation.");
      const proof = await readRegular(proofPath, request, MAX_CAD_SOURCE_INDEX_BYTES);
      proofIdentity = proof.identity; proofSha256 = proof.sha256;
      parsedProof = parseCadSourceIndex(proof.bytes!, {sourceSha256, readerSha256, proofSha256});
      verifier = createCadSourceIndexVerifier(parsedProof);
      if (surfaceInventory) {
        if (dirname(await realpath(surfacePath)) !== canonicalOwned) throw new Error("CAD surface SAB escaped its owned invocation.");
        surface = await readRegular(surfacePath,request,MAX_CAD_SURFACE_SAB_BYTES);
      }
      if(extrudedConfig){
        if(dirname(await realpath(extrudedPath))!==canonicalOwned)throw new Error("CAD extruded metadata escaped its owned invocation.");
        extruded=await readRegular(extrudedPath,request,MAX_CAD_EXTRUDED_METADATA_BYTES);
        extrudedObserver=prepareCadExtrudedMetadata(extruded.bytes!,parsedProof);
      }
      if(inlineConfig){
        if(dirname(await realpath(inlinePath))!==canonicalOwned)throw new Error("CAD AC1018 inline surface escaped its owned invocation.");
        inline=await readRegular(inlinePath,request,MAX_CAD_AC1018_INLINE_SURFACE_BYTES);
        inlineObserver=prepareCadAc1018InlineSurface(inline.bytes!,parsedProof,proof.bytes!);
        // Keep identity and digest for the post-parse verification.
        inline={...inline,bytes:undefined};
        if(inlineConfig.onCanonicalDxf||inlineConfig.onCanonicalDxfPrepared){
          if(dirname(await realpath(inlineCanonicalPath))!==canonicalOwned)throw new Error("CAD AC1018 canonical DXF escaped its owned invocation.");
          inlineCanonical=await readRegular(inlineCanonicalPath,request,MAX_CAD_AC1018_CANONICAL_DXF_BYTES);
          await inlineConfig.onCanonicalDxfPrepared?.(inlineCanonicalPath);cadExecutionRemainingMs(request);
        }
      }
      if(extrudedObserver||inlineObserver){
        const checked=verifier,extrudedBody=extrudedObserver,inlineBody=inlineObserver;
        return Object.freeze({observe:checked.observe,finish:checked.finish,
          ...(inlineBody?{retainBody:inlineBody.retainBody}:{}),
          observeRetained(identity:Readonly<SourceObjectIdentity>,raw:unknown){
            extrudedBody?.observeRetained(identity,raw);inlineBody?.observeRetained(identity,raw);
          }});
      }
      return verifier;
    },
    async finish(catalog?: unknown) {
      try {
      if (!verifier || !proofIdentity || !proofSha256) throw new Error("CAD source-index producer evidence was not loaded.");
      const receipt = verifier.finish(); await onVerified?.(receipt); cadExecutionRemainingMs(request);
      if (surfaceInventory && onSurfaceVerified) {
        if (!surface?.bytes || !parsedProof) throw new Error("CAD surface SAB evidence was not loaded.");
        const inventory=surfaceInventory(catalog);
        const evidence = parseCadSurfaceSab(surface.bytes,parsedProof,receipt,inventory,acdsReadEvidence,sourcePayloadOrigins);
        cadExecutionRemainingMs(request); await onSurfaceVerified(evidence); cadExecutionRemainingMs(request);
        if(extrudedConfig){
          if(!extrudedObserver||!extruded?.bytes)throw new Error("CAD extruded metadata evidence was not loaded.");
          extrudedTransaction=extrudedObserver.bind(receipt,inventory,evidence);
          await extrudedConfig.onVerified(extrudedTransaction.evidence);cadExecutionRemainingMs(request);
          const finalExtruded=await readBoundCadRegularFile(extrudedPath,request,{retainLimit:MAX_CAD_EXTRUDED_METADATA_BYTES,retainBytes:false});
          if(!identity(extruded.identity,finalExtruded.identity)||extruded.sha256!==finalExtruded.sha256)throw new Error("CAD extruded metadata changed during catalog parsing.");
        }
        const finalSurface = await readBoundCadRegularFile(surfacePath,request,{retainLimit:MAX_CAD_SURFACE_SAB_BYTES,retainBytes:false});
        if (!identity(surface.identity,finalSurface.identity) || surface.sha256 !== finalSurface.sha256) throw new Error("CAD surface SAB changed during catalog parsing.");
      }
      if(inlineConfig){
        if(!inlineObserver||!inline)throw new Error("CAD AC1018 inline surface evidence was not loaded.");
        if(inlineConfig.onCanonicalDxf||inlineConfig.onCanonicalDxfPrepared){
          if(!inlineCanonical?.bytes)throw new Error("CAD AC1018 canonical DXF was not loaded.");
          await inlineConfig.onCanonicalDxf?.(Buffer.from(inlineCanonical.bytes),inlineCanonical.sha256);cadExecutionRemainingMs(request);
        }
        inlineTransaction=inlineObserver.bind(receipt,inlineConfig.classInventory(catalog));
        await inlineConfig.onVerified(inlineTransaction.evidence);cadExecutionRemainingMs(request);
        const finalInline=await readBoundCadRegularFile(inlinePath,request,{retainLimit:MAX_CAD_AC1018_INLINE_SURFACE_BYTES,retainBytes:false});
        if(!identity(inline.identity,finalInline.identity)||inline.sha256!==finalInline.sha256)throw new Error("CAD AC1018 inline surface changed during catalog parsing.");
        if(inlineConfig.onCanonicalDxf||inlineConfig.onCanonicalDxfPrepared){
          const finalCanonical=await readBoundCadRegularFile(inlineCanonicalPath,request,{retainLimit:MAX_CAD_AC1018_CANONICAL_DXF_BYTES,retainBytes:false});
          if(!inlineCanonical||!identity(inlineCanonical.identity,finalCanonical.identity)||inlineCanonical.sha256!==finalCanonical.sha256)throw new Error("CAD AC1018 canonical DXF changed during catalog parsing.");
        }
      }
      const final = await readBoundCadRegularFile(proofPath, request, {retainLimit:MAX_CAD_SOURCE_INDEX_BYTES,retainBytes:false});
      if (!identity(proofIdentity, final.identity) || final.sha256 !== proofSha256) throw new Error("CAD source-index proof changed during catalog parsing.");
      await assertSourceAndReader();inlineReady=true;return receipt;
      }catch(error){extrudedTransaction?.revoke();inlineTransaction?.revoke();inlineReady=false;throw error;}
    },
    complete(){
      if(extrudedConfig&&!extrudedTransaction)throw new Error("CAD extruded metadata transaction was not prepared.");
      if(inlineConfig&&(!inlineTransaction||!inlineReady))throw new Error("CAD AC1018 inline surface postconditions are incomplete.");
      extrudedTransaction?.commit();
      inlineTransaction?.commit();
    },
    revoke(){extrudedTransaction?.revoke();
      inlineTransaction?.revoke();inlineReady=false;
    }
  };
}
