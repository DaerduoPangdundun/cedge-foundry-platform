import {inspectCanonicalBlockInventory} from "./bridge_dwg_canonical_blocks.js";
import {createHash} from "node:crypto";
import {realpath} from "node:fs/promises";
import {resolve,relative,isAbsolute,sep} from "node:path";
import {readBoundCadRegularFile,sameCadFileIdentity} from "./bridge_file_identity.js";
import type {CadBridgeRequest} from "./bridge_contract.js";
import {cadExecutionRequest,cadExecutionRemainingMs} from "./bridge_execution.js";
import {readCadCatalogThroughSpool} from "./bridge_dwg_catalog_spool.js";
import {createLibreDwgCatalogParser,type LibreDwgCatalogRecords} from "./bridge_dwg_class_catalog.js";
import {indexedClassCatalogAdmission} from "./bridge_dwg_source_class_inventory.js";
import {createCadAc1018InlineSurfaceClassCatalog,type CadAc1018InlineSurfaceEvidence} from "./bridge_dwg_ac1018_inline_surface.js";
import type {CadSourceClassInventory} from "./bridge_dwg_source_class_inventory.js";

/** Internal deployment configuration. Never accept this profile from a client DTO. */
export interface CadAc1018ProducerProfile {
  readonly wrapperPath:string;
  readonly wrapperSha256:string;
  readonly producerPath:string;
  readonly producerSha256:string;
}
const digestPattern=/^[a-f0-9]{64}$/;
const same=sameCadFileIdentity;
async function fingerprint(file:string,request:CadBridgeRequest,source=false){
  return readBoundCadRegularFile(file,request,{sourceHeader:source?"AC1018":undefined});
}

/** Prepare one invocation; snapshots pins before any process can start. */
export async function prepareCadAc1018ProducerProfile(profile:CadAc1018ProducerProfile,request:CadBridgeRequest){
  const config={...profile};
  if(!config||!isAbsolute(config.wrapperPath??"")||!isAbsolute(config.producerPath??"")||!digestPattern.test(config.wrapperSha256??"")||!digestPattern.test(config.producerSha256??""))throw new Error("AC1018 producer profile requires explicit absolute paths and SHA pins.");
  if(!request.file||isAbsolute(request.file))throw new Error("AC1018 profile requires a relative source file.");
  const root=await realpath(request.sourceRoot),source=await realpath(resolve(root,request.file)),scope=relative(root,source);
  if(!scope||isAbsolute(scope)||scope===".."||scope.startsWith(`..${sep}`))throw new Error("AC1018 source escaped its governed root.");
  const wrapper=await realpath(config.wrapperPath),producer=await realpath(config.producerPath);
  if(wrapper===producer)throw new Error("AC1018 wrapper and producer must have distinct identities.");
  const original=await fingerprint(source,request,true),checkedWrapper=await fingerprint(wrapper,request),checkedProducer=await fingerprint(producer,request);
  if(checkedWrapper.sha256!==config.wrapperSha256||checkedProducer.sha256!==config.producerSha256)throw new Error("AC1018 producer profile SHA mismatch.");
  const assertSource=async()=>{const now=await fingerprint(source,request,true);if(now.sha256!==original.sha256||!same(now.identity,original.identity))throw new Error("AC1018 original source changed after profile preparation.");};
  const assertToolchain=async()=>{
    const nextWrapper=await fingerprint(wrapper,request),nextProducer=await fingerprint(producer,request);
    if(nextWrapper.sha256!==checkedWrapper.sha256||!same(nextWrapper.identity,checkedWrapper.identity)||nextProducer.sha256!==checkedProducer.sha256||!same(nextProducer.identity,checkedProducer.identity))throw new Error("AC1018 wrapper or producer changed after profile preparation.");
  };
  const producerProfileIdentity=createHash("sha256").update(`cad-ac1018-inline-producer.v1\0${checkedWrapper.sha256}\0${checkedProducer.sha256}`).digest("hex");
  // This qualified historical wrapper executes exactly /producer/reader.
  // A hash-valid file at some other path must not attest that dependency.
  const assertInvocationLayout=()=>{
    if(process.platform!=="linux"||producer!=="/producer/reader"||checkedWrapper.sha256!=="3f7ab2799ba19f29cac44d549b4a8bbc53248d3d4d3a89f986962384cc5bd1e6"||checkedProducer.sha256!=="c576c1a81b9f86899c5392b5c4ce20fa12ac90e10c343aa2524dc8daff99cf4b")throw new Error("AC1018 producer has no qualified execution layout.");
  };
  return Object.freeze({command:wrapper,args:Object.freeze(["-v0","-O","minJSON",source]),sourceArgumentIndex:3,
    sourceSha256:original.sha256,readerSha256:checkedWrapper.sha256,producerSha256:checkedProducer.sha256,
    producerProfileIdentity,assertSource,assertToolchain,assertInvocationLayout});
}

/** Explicit internal entry; callers still need a qualified packaged producer.
 * No business callback sees provisional canonical bytes or surface evidence.
 */
export async function readCadAc1018InlineSourceCatalog(profile:CadAc1018ProducerProfile,originalRequest:CadBridgeRequest,
  options:{timeoutMs:number;maximumStreamBytes:number;onPhase?:(phase:string,elapsedMs:number)=>void}){
  const timeoutMs=options.timeoutMs,maximumStreamBytes=options.maximumStreamBytes;
  if(!Number.isSafeInteger(maximumStreamBytes)||maximumStreamBytes<1||maximumStreamBytes>512*1024*1024)throw new Error("AC1018 source stream budget is invalid.");
  const request=cadExecutionRequest(originalRequest,timeoutMs),prepared=await prepareCadAc1018ProducerProfile(profile,request);
  prepared.assertInvocationLayout();
  let evidence:Readonly<CadAc1018InlineSurfaceEvidence>|undefined,canonical:Buffer|undefined,canonicalSha:string|undefined;
  let recoveryBlockNames:ReadonlySet<string>|undefined,canonicalBlockNamesByHeaderHandle:ReadonlyMap<string,string>|undefined;
  const records=await readCadCatalogThroughSpool<LibreDwgCatalogRecords>({request,command:prepared.command,args:[...prepared.args],
    assertSource:prepared.assertSource,timeoutMs,maximumStreamBytes,onPhase:options.onPhase,
    sourceObjectIndex:{sourceSha256:prepared.sourceSha256,readerSha256:prepared.readerSha256,sourceArgumentIndex:prepared.sourceArgumentIndex,
      assertToolchain:prepared.assertToolchain,inlineCustomSurface:{
        classInventory:catalog=>{const inventory=(catalog as LibreDwgCatalogRecords).sourceClassInventory;if(!inventory)throw new Error("AC1018 source class inventory missing.");return inventory as Readonly<CadSourceClassInventory>;},
        onCanonicalDxfPrepared:async file=>{const inventory=await inspectCanonicalBlockInventory(file);recoveryBlockNames=new Set(inventory.unboundNames);canonicalBlockNamesByHeaderHandle=inventory.namesByHeaderHandle;},
        onCanonicalDxf:(bytes,digest)=>{canonical=bytes;canonicalSha=digest;},onVerified:value=>{evidence=value;}}},
    createParser:observer=>createLibreDwgCatalogParser(undefined,undefined,false,recoveryBlockNames,canonicalBlockNamesByHeaderHandle,observer)});
  await prepared.assertSource();await prepared.assertToolchain();
  if(!evidence||!canonical||!canonicalSha||!records.sourceClassInventory)throw new Error("AC1018 committed source evidence is incomplete.");
  const catalog=createCadAc1018InlineSurfaceClassCatalog({...records,...indexedClassCatalogAdmission(records.sourceClassInventory),
    sourceSha256:prepared.sourceSha256,canonicalDxfSha256:canonicalSha},evidence);
  return Object.freeze({catalog,canonicalDxf:canonical,canonicalDxfSha256:canonicalSha,producerProfileIdentity:prepared.producerProfileIdentity});
}
