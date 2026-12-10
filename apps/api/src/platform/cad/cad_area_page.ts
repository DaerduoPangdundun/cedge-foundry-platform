import type {CadSourcePin} from './cad_contract.js';
import {cadDenied,cadDigest} from './cad_source.js';
import {BUILDING_AREA_TABLE} from './quantities/building_quantity_native.js';

export type CadAreaPage={source:CadSourcePin;table:string;schema:string;sourceSha256:string;fields:Array<{name:string;type:string}>;records:Record<string,string>[];
 page:{snapshotId:string;sourceSha256:string;offset:number;returnedRows:number;totalRows:number;nextOffset:number|null};candidateOnly:boolean;quantityEligible:boolean;coverage:unknown;projectionVersion?:unknown;ruleVersion?:unknown;ruleCatalogSha256?:unknown};
const fail=(message:string):never=>cadDenied(message,502);
/** One job-local inventory verifier. It holds identities, never authorization decisions or page bodies. */
export function createCadAreaPageVerifier(source:CadSourcePin,maxRows:number,maxPages:number){
 const ids=new Set<string>();let offset=0,snapshot:string|undefined,total:number|undefined,fields:string|undefined,policy:string|undefined,pages=0,done=false;
 return {
  get offset(){return offset;},get snapshot(){return snapshot;},get pages(){return pages;},get total(){return total;},
  accept(value:unknown){
   if(done)return fail('Area snapshot has data after its complete inventory.');
   if(pages>=maxPages)return cadDenied(`Complete area snapshot exceeds its bounded ${maxPages}-page capacity.`,413);
   if(!value||typeof value!=='object'||Array.isArray(value))return fail('Area snapshot requires a business table page.');
   const p=value as CadAreaPage;
   if(p.table!==BUILDING_AREA_TABLE||p.schema!=='cad-building-quantity-table-v1'||p.sourceSha256!==source.sourceSha256||!p.source||typeof p.source!=='object'||cadDigest(p.source)!==cadDigest(source)
     ||p.candidateOnly!==true||p.quantityEligible!==false||!Array.isArray(p.fields)||p.fields.length>256||!Array.isArray(p.records)||p.records.length>200||!p.page
     ||p.page.sourceSha256!==source.sourceSha256||p.page.offset!==offset||p.page.returnedRows!==p.records.length||!Number.isSafeInteger(p.page.totalRows)||p.page.totalRows<offset+p.records.length
     ||typeof p.page.snapshotId!=='string'||!/^cad-building-quantities:[a-f0-9]{64}$/u.test(p.page.snapshotId))return fail('Area snapshot source, selection or page changed.');
   if(p.page.totalRows>maxRows)return cadDenied(`Complete area snapshot exceeds its ${maxRows.toLocaleString('en-US')}-row capacity.`,413);
   const next=offset+p.records.length<p.page.totalRows?offset+p.records.length:null;
   if(p.page.nextOffset!==next||!p.records.length&&next!==null||snapshot&&snapshot!==p.page.snapshotId||total!==undefined&&total!==p.page.totalRows)return fail('Area snapshot continuation changed.');
   if(!p.coverage||typeof p.coverage!=='object'||Array.isArray(p.coverage))return fail('Area snapshot coverage evidence is missing.');
   const coverage=p.coverage as Record<string,unknown>;
   if(coverage.sourceTable!=='spaces'||coverage.scopeAdditive!==false||coverage.drawingBoqComplete!==false)return fail('Area snapshot coverage changed.');
   const names=new Set<string>();
   for(const field of p.fields){if(!field||typeof field.name!=='string'||!field.name||typeof field.type!=='string'||names.has(field.name))return fail('Area snapshot fields changed.');names.add(field.name);}
   const currentFields=JSON.stringify(p.fields);if(fields!==undefined&&fields!==currentFields)return fail('Area snapshot fields changed.');fields=currentFields;
   const currentPolicy=JSON.stringify([p.schema,p.projectionVersion,p.ruleVersion,p.ruleCatalogSha256]);if(policy!==undefined&&policy!==currentPolicy)return fail('Area snapshot rule policy changed.');policy=currentPolicy;
   for(const row of p.records){
    if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).length!==names.size||Object.entries(row).some(([key,value])=>!names.has(key)||typeof value!=='string'||Buffer.byteLength(value)>32768)
      ||row.sourceSha256!==source.sourceSha256||row.sourceTable!=='spaces'||!row.objectId||!/^[A-Za-z0-9_.:-]{1,256}$/u.test(row.objectId)||row.objectId!==row.sourceRowId||ids.has(row.objectId)
      ||row.quantityEligible!=='false'||row.scopeAdditive!=='false'||row.professionalObjectIdentityConfirmed!=='false'||row.approvedQuantity!==''||row.installationQuantity!=='')return fail('Area snapshot row evidence changed.');
    ids.add(row.objectId);
   }
   snapshot??=p.page.snapshotId;total??=p.page.totalRows;offset+=p.records.length;pages++;done=next===null;
   return {page:p,next};
  },
  finish(){if(!done||pages<1||ids.size!==total||offset!==total)return fail('Area snapshot inventory is incomplete.');return {rowCount:offset,pageCount:pages,snapshotId:snapshot!};}
 };
}
