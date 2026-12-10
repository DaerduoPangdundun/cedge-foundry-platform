import {createHash} from 'node:crypto';
import type {CadBridgeResponse} from './bridge_contract.js';

export const SOURCE_HATCH_FIELDS=['failureId','drawingId','entityId','sourceOrdinal','handle','ownerHandle','entityType','containerType','containerName','layer','failureCode','failureReason','diagnosticBasis','detailsAvailable','methodVersion'] as const;
export const SOURCE_HATCH_FILTERS=new Set(['failureId','entityId','handle','containerType','containerName','layer','failureCode']);
const method='source-hatch-failure-inventory-v1',schema='2026-11-10.cad-schema.v156';
const invalid=():never=>{throw Error('Invalid source-bound native HATCH diagnostic page');};
const object=(value:unknown):Record<string,unknown>=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:invalid();
export function validateSourceHatchRequest(request:{fieldNames?:unknown;filters?:unknown},sourceBound:boolean){
 if(!sourceBound||request.fieldNames!==undefined)throw Error('Source HATCH diagnostics require a governed source and their fixed15 fields');
 if(request.filters===undefined)return;const filters=object(request.filters);if(Object.keys(filters).length>7)invalid();
 for(const [key,raw]of Object.entries(filters)){const values=Array.isArray(raw)?raw:[raw];if(!SOURCE_HATCH_FILTERS.has(key)||!values.length||values.length>16||new Set(values).size!==values.length||values.some(v=>typeof v!=='string'||v.length>256||/[\uD800-\uDFFF]/u.test(v)))invalid();}
}
function quotedBytes(value:string){let n=2;for(const c of Buffer.from(value))n+=c<32?6:c===34||c===92?2:1;return n;}
export function readSourceHatchDiagnostics(result:CadBridgeResponse,sourceSha256:string,offset:number,limit:number,filters:Record<string,string|string[]>={}){
 const raw=object(result);if(!/^[a-f0-9]{64}$/.test(sourceSha256)||result.sourceSha256!==sourceSha256||raw.table!=='source_hatch_failures'||raw.methodVersion!==method||result.schemaVersion!==schema||raw.scope!=='all_decoded_source_hatch_failures'||raw.countMeaning!=='source_objects_not_instances'||raw.quantityEligible!==false||raw.professionalQuantityApproved!==false)invalid();
 if(!result.ok||!result.schema||result.schema.length!==15||result.schema.some((f,i)=>f.name!==SOURCE_HATCH_FIELDS[i]||f.type!==(i===13?'BOOLEAN':'CHAR'))||!Array.isArray(result.rows)||!Number.isSafeInteger(result.rowCount)||result.rowCount!<0||result.rows.length>limit||offset+result.rows.length>result.rowCount!||result.rows.length===0&&offset<result.rowCount!)invalid();
 const resultRows=result.rows;if(!resultRows)return invalid();const ids=new Set<string>(),ordinals=new Set<string>();
 for(const row of resultRows){if(!Array.isArray(row)||row.length!==15||row.some(v=>typeof v!=='string'||Buffer.byteLength(v)>4096))invalid();let bytes=2;for(let i=0;i<15;i++)bytes+=quotedBytes(SOURCE_HATCH_FIELDS[i]!)+quotedBytes(row[i]!)+2;if(bytes>16384)invalid();
  const [id,drawing,entity,ordinal,,,,container,,,,reason,basis,details,rowMethod]=row;
  if(!ordinal||!/^(0|[1-9]\d*)$/.test(ordinal)||BigInt(ordinal)>18446744073709551615n||!entity||!/^cad-entity:[a-f0-9]{32}$/.test(entity)||drawing!=='cad-drawing:'+sourceSha256.slice(0,32)||row[6]!=='HATCH'||!['block','layout'].includes(container!)||basis!=='retained_native_stream'||!['true','false'].includes(details!)||rowMethod!==method||row[10]!==reason!.split(':',1)[0])invalid();
  for(const [name,value]of Object.entries(filters)){const actual=row[SOURCE_HATCH_FIELDS.indexOf(name as typeof SOURCE_HATCH_FIELDS[number])];if(!(Array.isArray(value)?value:[value]).includes(actual!))invalid();}
  const expected='cad-hatch-failure:'+createHash('sha256').update(method+'\n'+sourceSha256+'\n'+ordinal).digest('hex').slice(0,32);if(id!==expected||ids.has(id)||ordinals.has(ordinal))invalid();ids.add(id);ordinals.add(ordinal);
 }
 return {projectionVersion:'cad.source-hatch-diagnostics.v1',nativeSchemaVersion:result.schemaVersion,methodVersion:raw.methodVersion,scope:raw.scope,countMeaning:raw.countMeaning,quantityEligible:false,professionalQuantityApproved:false,selectedListComplete:offset===0&&resultRows.length===result.rowCount};
}
