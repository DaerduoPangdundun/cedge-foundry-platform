import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {createCadEvidenceRepresentationStore} from './cad_evidence_representation_store.js';
import type {CadReadRequest,CadSourcePin} from './cad_contract.js';
import {CadError} from './cad_source.js';

export const CAD_SOURCE_EVIDENCE_WINDOW_BYTES=16*1024;
export const CAD_SOURCE_EVIDENCE_MAX_BYTES=16*1024*1024;
export const CAD_SOURCE_EVIDENCE_BUNDLE_MAX_ITEMS=20;
export const CAD_SOURCE_EVIDENCE_BUNDLE_MAX_BYTES=32*1024*1024;
export const CAD_SOURCE_EVIDENCE_BUNDLE_HEADER_BYTES=8192;
export type CadSourceEvidenceProfile=Readonly<{
  table:'quantity_primitives'|'spaces'|'entities';idField:'quantityId'|'spaceId'|'entityId';idsField:'quantityIds'|'spaceIds'|'entityIds';
  evidenceField:'evidenceJson'|'identityEvidenceJson'|'geometryJson';idPrefix:'cad-quantity:'|'cad-space:'|'cad-entity:';
  label:'quantity'|'area'|'entity';bundleSchema:string;bundleMagic:string;bundleMediaType:string;
}>;
export const CAD_QUANTITY_EVIDENCE_PROFILE:CadSourceEvidenceProfile=Object.freeze({
  table:'quantity_primitives',idField:'quantityId',idsField:'quantityIds',evidenceField:'evidenceJson',idPrefix:'cad-quantity:',label:'quantity',
  bundleSchema:'cad-quantity-evidence-bundle.v1',bundleMagic:'CEDGE-CAD-EVIDENCE-V1\n',bundleMediaType:'application/vnd.cedge.cad-quantity-evidence-bundle'});
export const CAD_AREA_EVIDENCE_PROFILE:CadSourceEvidenceProfile=Object.freeze({
  table:'spaces',idField:'spaceId',idsField:'spaceIds',evidenceField:'identityEvidenceJson',idPrefix:'cad-space:',label:'area',
  bundleSchema:'cad-area-evidence-bundle.v1',bundleMagic:'CEDGE-CAD-AREA-EVIDENCE-V1\n',bundleMediaType:'application/vnd.cedge.cad-area-evidence-bundle'});
export const CAD_ENTITY_EVIDENCE_PROFILE:CadSourceEvidenceProfile=Object.freeze({
  table:'entities',idField:'entityId',idsField:'entityIds',evidenceField:'geometryJson',idPrefix:'cad-entity:',label:'entity',
  bundleSchema:'cad-entity-evidence-bundle.v1',bundleMagic:'CEDGE-CAD-ENTITY-EVIDENCE-V1\n',bundleMediaType:'application/vnd.cedge.cad-entity-evidence-bundle'});
export const cadSourceEvidenceProfile=(table:string)=>table==='quantity_primitives'?CAD_QUANTITY_EVIDENCE_PROFILE:table==='spaces'?CAD_AREA_EVIDENCE_PROFILE:table==='entities'?CAD_ENTITY_EVIDENCE_PROFILE:undefined;
export function cadSourceEvidenceBundleBudgets(profile:CadSourceEvidenceProfile){
  const maximumRawBytes=CAD_SOURCE_EVIDENCE_BUNDLE_MAX_BYTES+CAD_SOURCE_EVIDENCE_BUNDLE_HEADER_BYTES+Buffer.byteLength(profile.bundleMagic)+4;
  return {maximumRawBytes,maximumWireBytes:maximumRawBytes+64*1024};
}
type Query=Extract<CadReadRequest,{action:'query'}>;
export type CadSourceEvidenceWindowPlan={rowId:string;offset:number;length:number;expectedSha256?:string;compression?:'identity'|'gzip'};
export type CadSourceEvidenceBundlePlan={rowIds:string[];offset:number;length:number;expectedSha256?:string};
export type CadSourceEvidenceDelivery={fields?:Set<string>;window?:CadSourceEvidenceWindowPlan;bundle?:CadSourceEvidenceBundlePlan};
const sha=/^[a-f0-9]{64}$/u;
const invalid=(message:string):never=>{throw new CadError('cad_invalid_request',message,400);};
const changed=(message:string):never=>{throw new CadError('cad_changed',message,409);};
const digest=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
const representations=createCadEvidenceRepresentationStore();
function representationKey(profile:CadSourceEvidenceProfile,source:CadSourcePin,snapshotId:string,
  rowIds:readonly string[],compression:string,texts:readonly string[]){
  const hash=createHash('sha256').update(JSON.stringify([profile,source,snapshotId,rowIds,compression]));
  for(const text of texts){
    hash.update(String(Buffer.byteLength(text,'utf8'))).update(':').update(text,'utf8');
  }
  return hash.digest('hex');
}
const validId=(profile:CadSourceEvidenceProfile,value:unknown):value is string=>typeof value==='string'&&value.startsWith(profile.idPrefix)&&/^[a-f0-9]{32}$/u.test(value.slice(profile.idPrefix.length));
function pins(request:Query,offset:number,expectedSha256:unknown){
  for(const name of ['expectedCatalogSha256','expectedUnitPolicySha256','expectedEngineRevision'] as const)
    if(typeof request[name]!=='string'||!sha.test(request[name]!))invalid('Evidence windows require exact catalog, unit policy and engine pins.');
  if(expectedSha256!==undefined&&(typeof expectedSha256!=='string'||!sha.test(expectedSha256)))invalid('Expected evidence SHA256 must be lowercase hex.');
  if(offset>0&&(!request.expectedSnapshotId||!expectedSha256))invalid('Evidence continuation requires its selection snapshot and complete representation SHA256.');
}

/** Source profiles share the same complete, bounded original-JSON protocol. */
export function cadSourceEvidenceSelection(request:Query,profile:CadSourceEvidenceProfile|undefined,allowed:ReadonlySet<string>|undefined):CadSourceEvidenceDelivery{
  if(request.fields===undefined&&request.evidenceWindow===undefined&&request.evidenceBundleWindow===undefined)return {};
  if(request.fields!==undefined){
    if(request.evidenceBundleWindow!==undefined||request.evidenceWindow!==undefined)
      return invalid('Field selection cannot be combined with an evidence window.');
    if(!allowed||profile&&request.table!==profile.table)return invalid('Explicit fields are unavailable for this CAD table.');
    if(!Array.isArray(request.fields)||request.fields.length<1||request.fields.length>64||request.fields.some(field=>typeof field!=='string'||!allowed.has(field))||new Set(request.fields).size!==request.fields.length)
      return invalid('fields must select 1..64 distinct public source fields.');
    return {fields:new Set(request.fields)};
  }
  if(!profile||request.table!==profile.table)return invalid('Evidence windows are supported for quantity_primitives, spaces and entities.');
  if(request.evidenceBundleWindow!==undefined)return {bundle:cadSourceEvidenceBundleSelection(request,profile)};
  const window=request.evidenceWindow;
  if(!window||typeof window!=='object'||Array.isArray(window)||Object.keys(window).some(key=>!['offset','length','expectedSha256','compression'].includes(key)))return invalid('Invalid source evidence byte window.');
  const compression=window.compression===undefined?'identity':window.compression,
    offset=window.offset===undefined?0:window.offset,length=window.length===undefined?CAD_SOURCE_EVIDENCE_WINDOW_BYTES:window.length;
  if(compression!=='identity'&&compression!=='gzip')return invalid('Evidence compression must be identity or gzip.');
  if(!Number.isSafeInteger(offset)||offset<0||offset>CAD_SOURCE_EVIDENCE_MAX_BYTES||!Number.isSafeInteger(length)||length<1||length>CAD_SOURCE_EVIDENCE_WINDOW_BYTES)return invalid('Evidence offset must be bounded and length must be 1..16384 bytes.');
  if(request.offset!==undefined&&request.offset!==0||request.limit!==undefined&&request.limit!==1)return invalid('Evidence windows select one row at row offset zero; omit limit or use 1.');
  const filters=request.filters,rowId=filters?.[profile.idField];
  if(!filters||Object.keys(filters).length!==1||!validId(profile,rowId))return invalid(`Evidence windows require exactly one scalar ${profile.idField} filter.`);
  pins(request,offset,window.expectedSha256);
  return {window:{rowId,offset,length,compression,...(window.expectedSha256?{expectedSha256:window.expectedSha256}:{})}};
}
export function cadSourceEvidenceBundleSelection(request:Query,profile:CadSourceEvidenceProfile):CadSourceEvidenceBundlePlan{
  if(request.table!==profile.table||request.fields!==undefined||request.evidenceWindow!==undefined)return invalid('Evidence bundle windows cannot be combined with fields or a single-row window.');
  const window=request.evidenceBundleWindow;
  if(!window||typeof window!=='object'||Array.isArray(window)||Object.keys(window).some(key=>!['offset','length','expectedSha256'].includes(key)))return invalid('Invalid source evidence bundle window.');
  const offset=window.offset===undefined?0:window.offset,length=window.length===undefined?CAD_SOURCE_EVIDENCE_WINDOW_BYTES:window.length;
  if(!Number.isSafeInteger(offset)||offset<0||offset>cadSourceEvidenceBundleBudgets(profile).maximumWireBytes||!Number.isSafeInteger(length)||length<1||length>CAD_SOURCE_EVIDENCE_WINDOW_BYTES)return invalid('Evidence bundle windows require a bounded offset and 1..16384 bytes.');
  const rowIds=request.filters?.[profile.idField];
  if(!request.filters||Object.keys(request.filters).length!==1||!Array.isArray(rowIds)||rowIds.length<1||rowIds.length>CAD_SOURCE_EVIDENCE_BUNDLE_MAX_ITEMS||rowIds.some(value=>!validId(profile,value))||new Set(rowIds).size!==rowIds.length)return invalid(`Evidence bundles require 1..20 distinct ${profile.idField} values and no other filters.`);
  if(request.offset!==undefined&&request.offset!==0||request.limit!==undefined&&request.limit!==rowIds.length)return invalid('Evidence bundles select exactly the requested IDs at row offset zero.');
  pins(request,offset,window.expectedSha256);
  return {rowIds:[...rowIds],offset,length,...(window.expectedSha256?{expectedSha256:window.expectedSha256}:{})};
}
function evidenceText(profile:CadSourceEvidenceProfile,text:unknown):string{
  if(typeof text!=='string')throw new CadError('cad_invalid_result','Native source evidence must be a JSON string.',502);
  const size=Buffer.byteLength(text,'utf8');
  if(!size||size>CAD_SOURCE_EVIDENCE_MAX_BYTES)throw new CadError(`cad_${profile.label}_evidence_budget`,'Complete source evidence exceeds its 16 MiB budget; no bytes were truncated.',413);
  return text;
}
function validateJson(profile:CadSourceEvidenceProfile,source:CadSourcePin,text:string):string{
  let value:unknown;try{value=JSON.parse(text);}catch{throw new CadError('cad_invalid_result','Native source evidence is not valid JSON.',502);}
  if(profile.table==='spaces'&&(!value||typeof value!=='object'||Array.isArray(value)||(value as Record<string,unknown>).sourceSha256!==source.sourceSha256))return changed('Original area evidence does not match its exact source.');
  return text;
}
function columns(profile:CadSourceEvidenceProfile,fields:ReadonlyArray<{name:string}>){
  const names=fields.map(field=>field.name),idIndex=names.indexOf(profile.idField),evidenceIndex=names.indexOf(profile.evidenceField);
  if(new Set(names).size!==names.length||idIndex<0||evidenceIndex<0)throw new CadError('cad_invalid_result','Native source evidence fields are missing or ambiguous.',502);
  return {idIndex,evidenceIndex};
}
export function projectCadSourceEvidenceWindow(profile:CadSourceEvidenceProfile,plan:CadSourceEvidenceWindowPlan,source:CadSourcePin,snapshotId:string,
  fields:ReadonlyArray<{name:string}>,rows:ReadonlyArray<ReadonlyArray<unknown>>,totalRows:number){
  if(totalRows!==1||rows.length!==1)throw new CadError(`cad_${profile.label}_evidence_unavailable`,'Evidence selection must resolve exactly one native source row.',404);
  const {idIndex,evidenceIndex}=columns(profile,fields),row=rows[0]!;
  if(row[idIndex]!==plan.rowId)return changed('Native source evidence identity changed.');
  const text=evidenceText(profile,row[evidenceIndex]),compression=plan.compression??'identity';
  const key=representationKey(profile,source,snapshotId,[plan.rowId],compression,[text]);
  const {bytes,sha256,uncompressedSha256,uncompressedBytes}=representations.read(key,()=>{
    const original=Buffer.from(validateJson(profile,source,text),'utf8');
    const uncompressedSha256=digest(original),bytes=compression==='gzip'?gzipSync(original,{level:6}):original;
    if(bytes.length>CAD_SOURCE_EVIDENCE_MAX_BYTES)throw new CadError(`cad_${profile.label}_evidence_budget`,'Encoded source evidence exceeds its 16 MiB budget; no bytes were truncated.',413);
    return {bytes,uncompressedSha256,uncompressedBytes:original.length,sha256:compression==='identity'?uncompressedSha256:digest(bytes)};
  });
  if(plan.expectedSha256&&plan.expectedSha256!==sha256)return changed('Complete source evidence representation SHA256 changed.');
  if(plan.offset>bytes.length)return invalid('Evidence byte offset exceeds its complete length.');
  const chunk=bytes.subarray(plan.offset,Math.min(bytes.length,plan.offset+plan.length)),end=plan.offset+chunk.length;
  return {source,table:profile.table,[profile.idField]:plan.rowId,candidateOnly:true,quantityEligible:false,evidence:{field:profile.evidenceField,
    mediaType:compression==='gzip'?'application/gzip':'application/json; charset=utf-8',encoding:'base64',compression,content:chunk.toString('base64'),
    uncompressedSha256,uncompressedBytes,uncompressedMediaType:'application/json; charset=utf-8',sha256,chunkSha256:digest(chunk),snapshotId,totalBytes:bytes.length,
    offset:plan.offset,returnedBytes:chunk.length,nextOffset:end<bytes.length?end:null,eof:end===bytes.length,complete:plan.offset===0&&end===bytes.length,
    maximumWindowBytes:CAD_SOURCE_EVIDENCE_WINDOW_BYTES,maximumEvidenceBytes:CAD_SOURCE_EVIDENCE_MAX_BYTES}};
}
export function projectCadSourceEvidenceBundle(profile:CadSourceEvidenceProfile,plan:CadSourceEvidenceBundlePlan,source:CadSourcePin,snapshotId:string,
  fields:ReadonlyArray<{name:string}>,rows:ReadonlyArray<ReadonlyArray<unknown>>,totalRows:number){
  if(!plan.rowIds.length||plan.rowIds.length>CAD_SOURCE_EVIDENCE_BUNDLE_MAX_ITEMS||plan.rowIds.some(id=>!validId(profile,id))||new Set(plan.rowIds).size!==plan.rowIds.length)return invalid('Invalid evidence bundle source identities.');
  if(totalRows!==plan.rowIds.length||rows.length!==plan.rowIds.length)throw new CadError(`cad_${profile.label}_evidence_unavailable`,'Evidence bundle must resolve every selected native source exactly once.',404);
  const {idIndex,evidenceIndex}=columns(profile,fields),texts=new Map<string,string>();
  for(const row of rows){const id=row[idIndex];if(typeof id!=='string'||!plan.rowIds.includes(id)||texts.has(id))return changed('Evidence bundle contains duplicate or unselected source identities.');texts.set(id,evidenceText(profile,row[evidenceIndex]));}
  const orderedTexts=plan.rowIds.map(id=>{
    const text=texts.get(id);
    if(text===undefined)return changed('A selected source is missing from its evidence bundle.');
    return text;
  });
  const originalEvidenceBytes=orderedTexts.reduce((size,text)=>size+Buffer.byteLength(text,'utf8'),0);
  if(originalEvidenceBytes>CAD_SOURCE_EVIDENCE_BUNDLE_MAX_BYTES)throw new CadError(`cad_${profile.label}_evidence_budget`,'Complete evidence bundle exceeds its 32 MiB original-byte budget; select fewer source IDs. No bytes were truncated.',413);
  const key=representationKey(profile,source,snapshotId,plan.rowIds,'bundle-gzip',orderedTexts);
  const {bytes,sha256,uncompressedSha256,uncompressedBytes}=representations.read(key,()=>{
    const entries:Array<Record<string,string|number>>=[];
    const parts:Buffer[]=[];
    let offset=0;
    for(const [index,id]of plan.rowIds.entries()){
      const part=Buffer.from(validateJson(profile,source,orderedTexts[index]!),'utf8');
      entries.push({[profile.idField]:id,offset,sizeBytes:part.length,sha256:digest(part)});
      parts.push(part);
      offset+=part.length;
    }
    const header=Buffer.from(JSON.stringify({schema:profile.bundleSchema,entries}),'utf8');
    if(header.length>CAD_SOURCE_EVIDENCE_BUNDLE_HEADER_BYTES)throw new CadError(`cad_${profile.label}_evidence_budget`,'Evidence bundle header exceeds its bounded size.',413);
    const length=Buffer.alloc(4);
    length.writeUInt32BE(header.length);
    const raw=Buffer.concat([Buffer.from(profile.bundleMagic,'ascii'),length,header,...parts]);
    const bytes=gzipSync(raw,{level:6});
    if(bytes.length>cadSourceEvidenceBundleBudgets(profile).maximumWireBytes)throw new CadError(`cad_${profile.label}_evidence_budget`,'Encoded evidence bundle exceeds its bounded representation size.',413);
    return {bytes,sha256:digest(bytes),uncompressedSha256:digest(raw),uncompressedBytes:raw.length};
  });
  const budgets=cadSourceEvidenceBundleBudgets(profile);
  if(plan.expectedSha256&&plan.expectedSha256!==sha256)return changed('Complete source evidence bundle SHA256 changed.');
  if(plan.offset>bytes.length)return invalid('Evidence bundle byte offset exceeds its complete length.');
  const chunk=bytes.subarray(plan.offset,Math.min(bytes.length,plan.offset+plan.length)),end=plan.offset+chunk.length;
  return {source,table:profile.table,[profile.idsField]:plan.rowIds,candidateOnly:true,quantityEligible:false,evidenceBundle:{schema:profile.bundleSchema,field:profile.evidenceField,
    mediaType:'application/gzip',encoding:'base64',compression:'gzip',content:chunk.toString('base64'),sha256,chunkSha256:digest(chunk),snapshotId,totalBytes:bytes.length,
    offset:plan.offset,returnedBytes:chunk.length,nextOffset:end<bytes.length?end:null,eof:end===bytes.length,complete:plan.offset===0&&end===bytes.length,
    uncompressedSha256,uncompressedBytes,uncompressedMediaType:profile.bundleMediaType,originalEvidenceBytes,
    maximumWindowBytes:CAD_SOURCE_EVIDENCE_WINDOW_BYTES,maximumEvidenceBytes:CAD_SOURCE_EVIDENCE_MAX_BYTES,maximumBundleEvidenceBytes:CAD_SOURCE_EVIDENCE_BUNDLE_MAX_BYTES,
    maximumBundleUncompressedBytes:budgets.maximumRawBytes,maximumBundleBytes:budgets.maximumWireBytes,maximumHeaderBytes:CAD_SOURCE_EVIDENCE_BUNDLE_HEADER_BYTES}};
}
