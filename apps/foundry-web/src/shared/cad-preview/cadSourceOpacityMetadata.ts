/** Evidence-bound source-opacity metadata only; not geometry, scene completeness or authorization admission. */
export const SOURCE_OPACITY_CAPABILITY='cad-source-explicit-opacity.v1';
export interface SourceOpacityContext {readonly requestedCapabilities:readonly unknown[];readonly sourceSha256:string;readonly catalogSha256:string;readonly expectedProofIndexSha256:string;readonly trustedIndexBytes:Uint8Array}
export interface SourceOpacityRecord {readonly containerType:'layout'|'block';readonly containerName:string;readonly handle:string;readonly entityType:string;readonly sourceObjectIndex:number;readonly sourceProofSha256:string;readonly sourceIndexProofSha256:string;readonly opacity:Readonly<{method:'explicit_alpha';alphaRaw:number;alphaType:2;alphaByte:number;value:number}>}
declare const admittedOpacity:unique symbol;
export interface AdmittedSourceOpacity {readonly [admittedOpacity]:true;readonly sourceSha256:string;readonly catalogSha256:string;readonly proofIndexSha256:string;readonly capabilities:readonly string[]}
const admissions=new WeakMap<object,readonly SourceOpacityRecord[]>();
const snapshots=new WeakMap<object,string>();
function canonical(value:unknown):string{if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';if(value!==null&&typeof value==='object'){const row=value as Record<string,unknown>;return '{'+Object.keys(row).sort().map(key=>JSON.stringify(key)+':'+canonical(row[key])).join(',')+'}';}return JSON.stringify(value)??'undefined';}
/** A real token must match the exact validated extension, not just its source hash. */
export function assertAdmittedSourceOpacityMatches(value:AdmittedSourceOpacity,extension:unknown):void{if(!isAdmittedSourceOpacity(value)||snapshots.get(value)!==canonical(extension))throw Error('Source opacity metadata changed after admission.');}
export const isAdmittedSourceOpacity=(value:unknown):value is AdmittedSourceOpacity=>typeof value==='object'&&value!==null&&admissions.has(value);
export function getAdmittedSourceOpacityRecords(value:AdmittedSourceOpacity):readonly SourceOpacityRecord[]{if(!isAdmittedSourceOpacity(value))throw Error('Unadmitted source opacity metadata.');return admissions.get(value)!;}
function fail():never{throw Error('Invalid or unbound source opacity metadata.');}
const object=(x:unknown):Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:fail();
const keys=(x:Record<string,unknown>,names:readonly string[])=>{if(Object.keys(x).length!==names.length||names.some(name=>!Object.hasOwn(x,name)))fail();};
const sha=(x:unknown):string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)?x:fail();
const text=(x:unknown):string=>typeof x==='string'&&x.length>0?x:fail();
const integer=(x:unknown,max=Number.MAX_SAFE_INTEGER):number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0&&x<=max?x:fail();
function capabilities(x:unknown):readonly string[]{if(!Array.isArray(x)||x.length!==1||x[0]!==SOURCE_OPACITY_CAPABILITY)fail();return [SOURCE_OPACITY_CAPABILITY];}
function owner(x:Record<string,unknown>):Pick<SourceOpacityRecord,'containerType'|'containerName'|'handle'|'entityType'|'sourceObjectIndex'>{const containerType=x.containerType;if(containerType!=='layout'&&containerType!=='block')fail();return {containerType,containerName:text(x.containerName),handle:text(x.handle),entityType:text(x.entityType),sourceObjectIndex:integer(x.sourceObjectIndex)};}
const ownerKey=(x:ReturnType<typeof owner>)=>JSON.stringify([x.containerType,x.containerName,x.handle,x.entityType,x.sourceObjectIndex]);
function alpha(raw:unknown,type:unknown,byte:unknown){const alphaRaw=integer(raw,0xffffffff),alphaByte=integer(byte,255);if(type!==2||alphaRaw!==0x02000000+alphaByte)fail();return {alphaRaw,alphaType:2 as const,alphaByte};}
export async function admitSourceOpacity(sourceDisplay:unknown,context:SourceOpacityContext):Promise<AdmittedSourceOpacity>{
 // Snapshot every caller-owned value before the first await. The same copied bytes are hashed and parsed.
 let payload:unknown,requested:unknown,bytes:Uint8Array;
 const sourceSha256=sha(context.sourceSha256),catalogSha256=sha(context.catalogSha256),proofIndexSha256=sha(context.expectedProofIndexSha256);
 try{payload=structuredClone(sourceDisplay);requested=structuredClone(context.requestedCapabilities);if(!(context.trustedIndexBytes instanceof Uint8Array))fail();bytes=new Uint8Array(context.trustedIndexBytes);}catch{fail();}
 const caps=capabilities(requested),display=object(payload);
 keys(display,['schemaVersion','requiredCapabilities','satisfiedCapabilities','sourceSha256','catalogSha256','proofIndexSha256','records']);
 if(display.schemaVersion!=='cad-scene-source-display.v1'||display.sourceSha256!==sourceSha256||display.catalogSha256!==catalogSha256||display.proofIndexSha256!==proofIndexSha256)fail();
 capabilities(display.requiredCapabilities);capabilities(display.satisfiedCapabilities);
 const digest=await crypto.subtle.digest('SHA-256',bytes!.buffer as ArrayBuffer),actual=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');if(actual!==proofIndexSha256)fail();
 let parsed:unknown;try{parsed=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes!));}catch{fail();}
 const index=object(parsed);keys(index,['schemaVersion','sourceSha256','catalogSha256','sourceProofSha256','sourceIndexProofSha256','entries']);
 if(index.schemaVersion!=='cad-source-opacity-index.v1'||index.sourceSha256!==sourceSha256||index.catalogSha256!==catalogSha256)fail();
 const proof=sha(index.sourceProofSha256),indexProof=sha(index.sourceIndexProofSha256);
 if(!Array.isArray(index.entries)||!index.entries.length||!Array.isArray(display.records)||display.records.length!==index.entries.length)fail();
 const trusted=new Map<string,ReturnType<typeof alpha>>(),trustedOrdinals=new Set<number>();
 for(const raw of index.entries){const entry=object(raw);keys(entry,['containerType','containerName','handle','entityType','sourceObjectIndex','alphaRaw','alphaType','alphaByte']);const identity=owner(entry),key=ownerKey(identity);if(trusted.has(key)||trustedOrdinals.has(identity.sourceObjectIndex))fail();trusted.set(key,alpha(entry.alphaRaw,entry.alphaType,entry.alphaByte));trustedOrdinals.add(identity.sourceObjectIndex);}
 const seen=new Set<string>(),ordinals=new Set<number>(),records:SourceOpacityRecord[]=[];
 for(const raw of display.records){const entry=object(raw);keys(entry,['containerType','containerName','handle','entityType','sourceObjectIndex','sourceProofSha256','sourceIndexProofSha256','opacity']);const identity=owner(entry),key=ownerKey(identity),expected=trusted.get(key);if(!expected||seen.has(key)||ordinals.has(identity.sourceObjectIndex)||entry.sourceProofSha256!==proof||entry.sourceIndexProofSha256!==indexProof)fail();
  const opacity=object(entry.opacity);keys(opacity,['method','alphaRaw','alphaType','alphaByte','value']);const facts=alpha(opacity.alphaRaw,opacity.alphaType,opacity.alphaByte);if(opacity.method!=='explicit_alpha'||facts.alphaRaw!==expected.alphaRaw||typeof opacity.value!=='number'||!Number.isFinite(opacity.value)||opacity.value!==facts.alphaByte/255)fail();
  records.push(Object.freeze({...identity,sourceProofSha256:proof,sourceIndexProofSha256:indexProof,opacity:Object.freeze({method:'explicit_alpha' as const,...facts,value:opacity.value})}));seen.add(key);ordinals.add(identity.sourceObjectIndex);
 }
 const result=Object.freeze({sourceSha256,catalogSha256,proofIndexSha256,capabilities:Object.freeze([...caps])}) as AdmittedSourceOpacity;admissions.set(result,Object.freeze(records));snapshots.set(result,canonical(payload));return result;
}
