import {cadEvidenceRequests,hydrateCadQuantityEvidence,type CadEvidenceProgress} from './cadMcpQuantityEvidence';
import {createPlatformMcpClient} from '../../../shared/platform-mcp';
import type {CadProjectDrawing} from '../modeling/cadModelingContracts';
import type {CadSourceDisplayBinding} from '../source/cadSourceDisplayContracts';
import {buildingQuantityMcpPage} from '../workflow/domain/buildingQuantities';
import {cadWallOpeningAnchor,cadWallOverlapProximity,type CadOpeningAnchorBasis,type CadWallAnchorProximity} from './cadWallCandidateOverlap';
import {isCadWallOpeningSpanProjection} from '#shared/agents';

export const cadQuantityProjectionFields=['quantityId','drawingId','entityId','sourceInstanceEntityId','handle','containerType','containerName','layer','entityType','definitionName','quantityScope','quantityKind','sourceValue','sourceUnitCode','normalizedValue','normalizedUnit','calculation','geometrySource','methodVersion'];
export const cadQuantityTables = ['quantity_primitives','takeoff_summary','quantity_coverage','building_quantity_objects','source_hatch_failures','dimension_audit'] as const;
export type CadQuantityTable = typeof cadQuantityTables[number];
export const cadQuantityKinds=['length','area','count'] as const;
export type CadQuantityScope={handle?:string|string[];layer?:string;layoutName?:string;quantityKind?:typeof cadQuantityKinds[number];entityType?:'ELLIPSE';rootInsertHandle?:string};
const sourceHandlePattern=/^[A-F0-9]{1,16}$/;
export function cadSourceHandleFilter(text:string,multiple:boolean):string|string[]|undefined|null{
  if(!text.trim())return undefined;
  const handles=text.split(',').map(value=>value.trim().toUpperCase());
  if(handles.length>(multiple?20:1)||handles.some(value=>!sourceHandlePattern.test(value)))return null;
  const unique=[...new Set(handles)].sort();
  return unique.length===1?unique[0]!:unique;
}
export type CadQuantitySourceMetadata={layers:string[];layouts:string[];pins:CadQuantityPins};
export type CadQuantityPage = {table:CadQuantityTable;fields:{name:string}[];records:Record<string,string>[];
  page:{snapshotId:string;offset:number;returnedRows:number;totalRows:number;nextOffset:number|null};
  source:Record<string,unknown>;coverage:Record<string,unknown>;sourceDiagnostics?:Record<string,unknown>;ruleCatalogSha256?:string;scope?:CadQuantityScope};
export type CadWallOpeningCandidate = {id:string; label:string; handle:string; layer?:string; wallDistance?:{raw:number;meters?:number};
  anchorBasis?:CadOpeningAnchorBasis;parallelLeafHandles?:string[];wallProjection?:Omit<CadWallAnchorProximity,'distance'>};
export type CadWallOpeningCandidatePage = {
  items: CadWallOpeningCandidate[];
  offset:number; total:number; next:number|null; snapshot:string;
  canRankByWallDistance?:boolean;
};
export type CadQuantityPins = {expectedCatalogSha256:string;expectedUnitPolicySha256:string;expectedEngineRevision:string};
export type CadQuantityCall = (operation:string,input:Record<string,unknown>,signal?:AbortSignal)=>Promise<unknown>;
function object(value:unknown):Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid MCP CAD evidence');return value as Record<string,unknown>;}
function digest(value:unknown):string{if(typeof value!=='string'||!/^\w{64}$/u.test(value)||!/^[a-f0-9]+$/u.test(value))throw Error('Invalid MCP CAD digest');return value;}
export function readCadQuantityPins(value:unknown):CadQuantityPins{
  const result=object(value);return {expectedCatalogSha256:digest(result.catalogSha256),expectedUnitPolicySha256:digest(result.unitPolicySha256),expectedEngineRevision:digest(object(result.engine).revision)};
}
function readSourcePage(value:unknown,projectId:string,file:CadProjectDrawing,table:string,offset:number,snapshotId?:string){
  const result=object(value),body=object(result.value),source=object(body.source),page=object(body.page);
  if(source.projectId!==projectId||source.resourceId!==file.resourceId||source.resourceType!=='upload-files'||source.fileId!==file.fileId||source.sourceSha256!==file.sha256
    ||body.table!==table||page.sourceSha256!==file.sha256||typeof page.snapshotId!=='string'||!page.snapshotId
    ||snapshotId!==undefined&&page.snapshotId!==snapshotId||page.offset!==offset||!Number.isSafeInteger(page.totalRows)||Number(page.totalRows)<offset
    ||!Array.isArray(body.fields)||!Array.isArray(body.records)||body.records.length>50||page.returnedRows!==body.records.length
    ||Number(page.totalRows)<offset+body.records.length||page.nextOffset!==(offset+body.records.length<Number(page.totalRows)?offset+body.records.length:null)
    ||!body.records.length&&page.nextOffset!==null)throw Error('MCP CAD evidence does not match the selected file or snapshot');
  const fields=body.fields.map(item=>{const field=object(item);if(typeof field.name!=='string'||!field.name)throw Error('Invalid MCP CAD column');return {name:field.name};});
  if(new Set(fields.map(field=>field.name)).size!==fields.length)throw Error('Duplicate MCP CAD columns');
  const records=body.records.map(item=>{const row=object(item);if(fields.some(field=>typeof row[field.name]!=='string'))throw Error('Invalid MCP CAD row');return row as Record<string,string>;});
  return {table,fields,records,page:page as CadQuantityPage['page'],source,coverage:object(body.coverage),
    ...(typeof body.ruleCatalogSha256==='string'?{ruleCatalogSha256:digest(body.ruleCatalogSha256)}:{})};
}
const hatchDiagnosticFields = [
  'failureId','drawingId','entityId','sourceOrdinal','handle','ownerHandle','entityType','containerType',
  'containerName','layer','failureCode','failureReason','diagnosticBasis','detailsAvailable','methodVersion',
];
const dimensionAuditFields = new Set([
  'auditId','drawingId','dimensionEntityId','handle','layer','containerName','dimensionType',
  'annotatedValue','measuredValue','differenceRaw','deviationPct','severity','methodVersion',
]);

export function readCadQuantityPage(value:unknown,projectId:string,file:CadProjectDrawing,table:CadQuantityTable,offset:number,snapshotId?:string):CadQuantityPage {
  const page = readSourcePage(value,projectId,file,table,offset,snapshotId);
  if (table === 'dimension_audit' && (object(object(value).value).quantityEligible !== false
    || page.fields.filter(({name})=>dimensionAuditFields.has(name)).length !== dimensionAuditFields.size
    || page.fields.some(({name})=>name!=='annotationText'&&!dimensionAuditFields.has(name)))) {
    throw Error('Invalid MCP CAD dimension audit');
  }
  if (table === 'source_hatch_failures') {
    const body = object(object(value).value);
    const diagnostics = object(body.sourceDiagnostics);
    if (body.quantityEligible !== false || body.professionalQuantityApproved !== false
      || diagnostics.quantityEligible !== false || diagnostics.professionalQuantityApproved !== false
      || diagnostics.countMeaning !== 'source_objects_not_instances'
      || page.fields.length !== hatchDiagnosticFields.length
      || page.fields.some(({name},index) => name !== hatchDiagnosticFields[index])) {
      throw Error('Invalid MCP CAD HATCH failure diagnostics');
    }
    return {...page,table,sourceDiagnostics:diagnostics};
  }
  return {...page,table};
}
function normalizeScope(table:CadQuantityTable,input?:CadQuantityScope):CadQuantityScope{
  const scope:CadQuantityScope={};if(!input)return scope;
  if(typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(key=>!['handle','layer','layoutName','quantityKind','entityType','rootInsertHandle'].includes(key)))throw Error('Invalid source scope');
  for(const key of ['layer','layoutName'] as const){const value=input[key];if(value===undefined||value==='')continue;if(typeof value!=='string'||value.length>256)throw Error('Invalid source handle, layer or layout scope');scope[key]=value;}
  if(input.handle!==undefined&&input.handle!==''){
    const handles=Array.isArray(input.handle)?input.handle:[input.handle];
    if(!handles.length||handles.length>20||handles.some(value=>typeof value!=='string'||!sourceHandlePattern.test(value))||Array.isArray(input.handle)&&table!=='quantity_primitives')throw Error('Invalid source handle scope');
    scope.handle=Array.isArray(input.handle)?[...new Set(handles)].sort():input.handle;
  }
  if (table === 'source_hatch_failures' || table === 'dimension_audit') {
    if (scope.layer || scope.layoutName) throw Error('Source diagnostics support exact handle selection only');
  } else if (table === 'building_quantity_objects') {
    if(scope.handle||scope.layoutName)throw Error('Wall candidates support primary layer scope only; handle and layout are unavailable');
  } else if (table !== 'quantity_primitives' && Object.keys(scope).length) {
    throw Error('This source table does not support handle, layer or layout scope');
  }
  if(input.quantityKind!==undefined){
    if(table!=='quantity_primitives'||!cadQuantityKinds.includes(input.quantityKind))throw Error('Invalid source quantity kind');
    scope.quantityKind=input.quantityKind;
  }
  if(input.entityType!==undefined){
    if(table!=='quantity_primitives'||input.entityType!=='ELLIPSE')throw Error('Invalid source entity type');
    scope.entityType=input.entityType;
  }
  if(input.rootInsertHandle!==undefined){
    if(table!=='quantity_primitives'||scope.handle===undefined||!sourceHandlePattern.test(input.rootInsertHandle))throw Error('Invalid source block scope');
    scope.rootInsertHandle=input.rootInsertHandle;
  }
  return scope;
}
function sourceFilters({handle,layer,layoutName,quantityKind,entityType}:CadQuantityScope){
  return {...(handle?{handle}:{}),...(layer?{layer}:{}),
    ...(layoutName?{containerType:'layout',containerName:layoutName}:{}),
    ...(quantityKind?{quantityKind}:{}),...(entityType?{entityType}:{})};
}
export function cadSourceLineCanDeclare(row:Record<string,string>){
  return /^cad-quantity:[a-f0-9]{32}$/.test(row.quantityId??'')&&row.entityType==='LINE'&&row.quantityKind==='length'&&row.containerType==='layout'&&Boolean(row.containerName)&&row.quantityScope==='placed_entity'&&row.sourceInstanceEntityId===''&&Number.isFinite(Number(row.sourceValue))&&Number(row.sourceValue)>0;
}
export function cadWallOpeningLayout(table:CadQuantityTable,row:Record<string,string>):string|undefined{
  if(table==='quantity_primitives'&&cadSourceLineCanDeclare(row))return row.containerName;
  if(table!=='building_quantity_objects'||row.sourceTable!=='walls')return;
  try {
    const scope=JSON.parse(row.rawMeasurementJson).wallReview?.sourceScope;
    if(scope?.containerType==='layout'&&typeof scope.containerName==='string'&&scope.containerName.trim()&&scope.containerName.length<=256)return scope.containerName;
  } catch {return undefined;}
}
export function cadQuantityHasRootInsert(row:Record<string,string>){
  return row.containerType==='layout'&&row.containerName?.toLowerCase()==='model'&&
    /^cad-entity:[a-f0-9]{32}$/u.test(row.sourceInstanceEntityId??'')&&
    ['inserted_block_definition_geometry','nested_insert_instance','nested_insert_definition_rollup'].includes(row.quantityScope??'');
}
function completeQuantityRecords(page:CadQuantityPage,followingPages:readonly CadQuantityPage[]){
  if(page.page.offset!==0)return [];
  const records=[...page.records];
  let nextOffset=page.page.nextOffset;
  for(const next of followingPages){
    if(nextOffset===null||next.page.offset!==nextOffset||next.page.offset!==records.length||
      next.table!==page.table||next.page.snapshotId!==page.page.snapshotId||next.page.totalRows!==page.page.totalRows||
      next.source.sourceSha256!==page.source.sourceSha256||next.source.fileId!==page.source.fileId||next.source.resourceId!==page.source.resourceId)return [];
    records.push(...next.records);
    nextOffset=next.page.nextOffset;
  }
  if(nextOffset!==null||records.length!==page.page.totalRows||(!followingPages.length&&page.coverage.complete!==true))return [];
  return records;
}
export function cadPlacedPolylineAreaTotal(page:CadQuantityPage,layer:string,followingPages:readonly CadQuantityPage[]=[]){
  if(page.table!=='quantity_primitives')return;
  const records=completeQuantityRecords(page,followingPages);
  if(!records.length)return;
  const handles=new Set<string>();
  let total=0;
  for(const row of records){
    const area=Number(row.normalizedValue);
    if(row.layer!==layer||row.entityType!=='LWPOLYLINE'||row.quantityKind!=='area'||
      row.quantityScope!=='placed_entity'||row.containerType!=='layout'||row.sourceInstanceEntityId!==''||
      !sourceHandlePattern.test(row.handle??'')||handles.has(row.handle)||
      row.normalizedUnit!=='m2'||!Number.isFinite(area)||area<=0)return;
    handles.add(row.handle);
    total+=area;
  }
  if(Number.isFinite(total))return total;
}
export function cadSelectedQuantityTotals(page:CadQuantityPage,scope:CadQuantityScope,followingPages:readonly CadQuantityPage[]=[]){
  const handles=scope.handle;
  if(page.table!=='quantity_primitives'||!Array.isArray(handles)||handles.length<2||
    page.page.totalRows>handles.length*cadQuantityKinds.length)return [];
  const records=completeQuantityRecords(page,followingPages);
  const units={length:'m',area:'m2',count:'count'} as const;
  return cadQuantityKinds.flatMap(kind=>{
    const rows=records.filter(row=>row.quantityKind===kind);
    const covered=new Set(rows.map(row=>row.handle));
    if(rows.length!==handles.length||!handles.every(handle=>covered.has(handle)))return [];
    let total=0;
    for(const row of rows){
      const value=Number(row.normalizedValue);
      if(row.quantityScope!=='placed_entity'||row.containerType!=='layout'||row.sourceInstanceEntityId!==''||
        row.normalizedUnit!==units[kind]||!row.normalizedValue?.trim()||!Number.isFinite(value)||value<=0)return [];
      total+=value;
    }
    return Number.isFinite(total)?[{kind,unit:units[kind],total}]:[];
  });
}
function declaredQuantityIdentity(value:unknown):string{
  const normalized=(item:unknown):unknown=>typeof item==='string'?item.trim():Array.isArray(item)?item.map(normalized):item&&typeof item==='object'?Object.fromEntries(Object.entries(item).sort(([a],[b])=>a.localeCompare(b)).map(([key,value])=>[key,normalized(value)])):item;
  return JSON.stringify(normalized(value));
}
const samePins=(a:CadQuantityPins,b:CadQuantityPins)=>Object.entries(a).every(([key,value])=>b[key as keyof CadQuantityPins]===value);

export async function authorizeCadStoredSourcePage({call,projectId,file,source,accepted,signal}:{
  call:CadQuantityCall;projectId:string;file:CadProjectDrawing;source:CadQuantityPage['source'];accepted:CadQuantityPins;signal:AbortSignal;
}){
  signal.throwIfAborted();
  const result=await call('platform.cad.files.list.v1',{...accepted,limit:100},signal);
  signal.throwIfAborted();
  if(!samePins(accepted,readCadQuantityPins(result)))throw Error('MCP CAD source authority pins changed');
  const value=object(object(result).value);
  if(!Array.isArray(value.files)||!Number.isSafeInteger(value.total)||Number(value.total)<value.files.length||typeof value.truncated!=='boolean'||value.truncated!==(Number(value.total)>value.files.length))throw Error('Invalid MCP CAD file catalog');
  const selected=value.files.map(object).filter(item=>item.fileId===file.fileId);
  if(selected.length){
    const [current]=selected;
    if(selected.length!==1||current?.sha256!==file.sha256||current.fileName!==file.name)throw Error('MCP CAD source changed');
    return;
  }
  if(!value.truncated)throw Error('MCP CAD source is unavailable');
  const inspected=await call('platform.cad.file.inspect.v1',{...accepted,fileId:file.fileId,sourceSha256:file.sha256},signal);
  signal.throwIfAborted();
  if(!samePins(accepted,readCadQuantityPins(inspected)))throw Error('MCP CAD source authority pins changed');
  if(JSON.stringify(readSourcePage(inspected,projectId,file,'drawings',0).source)!==JSON.stringify(source))throw Error('MCP CAD source context changed');
}
function validateDeclaredWallResult(response:Record<string,unknown>,expected:{
  pins:CadQuantityPins; sourceSha256:string; expectedSnapshotId:string;
  ruleCatalogSha256:string; ruleId:string; selection:Record<string,unknown>; declarationIdentity:string;
}){
  if(!samePins(expected.pins,readCadQuantityPins(response)))throw Error('MCP CAD calculation pins changed');
  const result=object(response.value),selection=object(result.selection),provenance=object(result.declarationProvenance);
  if(result.schema!=='cad-declared-wall-calculation.v1'||result.sourceSha256!==expected.sourceSha256
    ||result.expectedSnapshotId!==expected.expectedSnapshotId||result.ruleCatalogSha256!==expected.ruleCatalogSha256
    ||object(result.calculation).ruleId!==expected.ruleId
    ||['sourceTable','objectId','offset','limit'].some(key=>selection[key]!==expected.selection[key])
    ||JSON.stringify(selection.filters??{})!==JSON.stringify(expected.selection.filters??{})
    ||declaredQuantityIdentity(result.declarations)!==expected.declarationIdentity
    ||provenance.kind!=='requester_declared'||provenance.authenticatedHumanReview!==false
    ||Object.entries(expected.pins).some(([key,value])=>object(result.pins)[key]!==value)
    ||result.professionalObjectIdentityConfirmed!==false||result.quantityEligible!==false
    ||result.approvedQuantity!==null||result.installationQuantity!==null||result.automaticPromotionAllowed!==false
    ||result.projectMeasurementStandardApplied!==false)throw Error('Calculation does not match the selected source, declarations or candidate-only contract');
  const deductions=(result.declarations as {deductions?:{items?:Array<{id:string;sourceHandle?:string;kind?:string}>}}).deductions?.items??[];
  if(deductions.some(item=>item.sourceHandle)){
    const items=object(result.substitution).openingItems;
    if(!Array.isArray(items)||items.length!==deductions.length||deductions.some((declared,index)=>{
      const receipt=object(items[index]);
      if(receipt.id!==declared.id||receipt.sourceHandle!==declared.sourceHandle)return true;
      if(declared.kind==='source_opening_area'){
        if(receipt.sourceHandleStatus==='source_insert_area_unavailable')
          return receipt.areaM2!==null||receipt.sourceAreaEvidence!==undefined||object(result.calculation).candidateQuantity!==null;
        const area=object(receipt.sourceAreaEvidence),fact=object(area.fact),witness=object(fact.witness);
        return receipt.sourceHandleStatus!=='source_insert_area_candidate'||typeof receipt.areaM2!=='string'||
          !/^\d+(?:\.\d+)?$/u.test(receipt.areaM2)||fact.value!==receipt.areaM2||fact.unit!=='m2'||
          witness.sourceSha256!==expected.sourceSha256||witness.table!=='inserts'||witness.field!=='opening.rectangular_area'||
          witness.kind!=='source_annotation'||!/^cad-entity:[a-f0-9]{32}$/u.test(String(witness.rowId))||
          typeof witness.snapshotId!=='string'||!witness.snapshotId||
          ['width','height'].some(field=>object(object(area[field]).witness).sourceSha256!==expected.sourceSha256);
      }
      if(receipt.sourceHandleStatus!==(declared.sourceHandle?'requester_declared':undefined))return true;
      if(receipt.sourceCandidateEvidence===undefined)return false;
      const evidence=object(receipt.sourceCandidateEvidence);
      if(!declared.sourceHandle||evidence.layout!==object(object(result.sourceCandidate).scope).containerName)return true;
      if(evidence.hingeToWallSpan!==undefined){
        const distance=object(evidence.hingeToWallSpan);
        const valid=(value:unknown)=>typeof value==='number'&&Number.isFinite(value)&&value>=0;
        if(evidence.status!=='matched_candidate'||!valid(distance.raw)||
          (distance.meters!==undefined&&!valid(distance.meters)))return true;
      }
      if(evidence.projection!==undefined&&(evidence.status!=='matched_candidate'||evidence.hingeToWallSpan===undefined||
        !isCadWallOpeningSpanProjection(evidence.projection)))return true;
      return evidence.status==='matched_candidate'
        ?typeof evidence.openingId!=='string'||!/^cad-opening:[a-f0-9]{32}$/u.test(evidence.openingId)
          ||typeof evidence.sourceEntityId!=='string'||!/^cad-entity:[a-f0-9]{32}$/u.test(evidence.sourceEntityId)
          ||typeof evidence.sourceSnapshotId!=='string'||!evidence.sourceSnapshotId
        :!['not_in_layout_candidates','ambiguous_candidate','incomplete_lookup'].includes(String(evidence.status));
    }))throw Error('CAD opening receipt does not match the declared source handles');
  }
  return result;
}
export function createCadQuantityReader(projectId:string,file:CadProjectDrawing,binding?:CadSourceDisplayBinding){
  if(binding&&(binding.kind!=='cad-source-display-binding.v1'||binding.projectId!==projectId||binding.resourceType!=='upload-files'||binding.resourceId!==file.resourceId||binding.fileId!==file.fileId||binding.fileName!==file.name||binding.sourceSha256!==file.sha256))throw Error('The source reader binding does not match the selected file');
  const fixedPins=binding?readCadQuantityPins({catalogSha256:binding.catalogSha256,unitPolicySha256:binding.unitPolicySha256,engine:{revision:binding.engineRevision}}):undefined;
  const client=createPlatformMcpClient(projectId,{resourceId:file.resourceId,resourceType:'upload-files'});
  let pins:CadQuantityPins|undefined=fixedPins;
  let metadata:CadQuantitySourceMetadata|undefined;
  const snapshots=new Map<string,{scopeKey:string;pins:CadQuantityPins;totalRows:number;schemaKey:string}>();
  const pagePins=new WeakMap<CadQuantityPage,{pins:CadQuantityPins;scopeKey:string;snapshot:string}>();
  let disposed=false;
  const exports=new Set<AbortController>();
  const assertOpen=()=>{if(disposed)throw Error('The source reader is disposed');};
  async function readModelInsert(pins:CadQuantityPins,filters:Record<string,string>,signal?:AbortSignal){
    const result=await client.call('platform.cad.query.v1',{...pins,fileId:file.fileId,sourceSha256:file.sha256,
      table:'entities',offset:0,limit:2,filters},{signal});
    assertOpen();signal?.throwIfAborted();
    const root=readSourcePage(result,projectId,file,'entities',0);
    const insert=root.records[0];
    if(!samePins(pins,readCadQuantityPins(result))||!samePins(pins,readCadQuantityPins(root.source))||
      root.page.totalRows!==1||!insert||!/^cad-entity:[a-f0-9]{32}$/u.test(insert.entityId??'')||
      insert.entityType!=='INSERT'||insert.containerType!=='layout'||insert.containerName?.toLowerCase()!=='model'||
      !sourceHandlePattern.test(insert.handle??''))throw Error('The source block does not resolve to one model-space INSERT');
    return insert;
  }
  async function authorizeStoredPage(page:CadQuantityPage,accepted:CadQuantityPins,signal:AbortSignal){
    assertOpen();
    await authorizeCadStoredSourcePage({projectId,file,source:page.source,accepted,signal,call:(name,input,currentSignal)=>{
      assertOpen();return client.call(name,input,{signal:currentSignal});
    }});
    assertOpen();
  }
  function openingSource(page:CadQuantityPage,row:Record<string,string>,layout:string){
    const binding=pagePins.get(page);
    if(!binding||JSON.stringify(page)!==binding.snapshot||!page.records.includes(row)||cadWallOpeningLayout(page.table,row)!==layout)
      throw Error('Select a current wall source first');
    return binding;
  }
  return {
    async revisitWallPage(page:CadQuantityPage,scope:CadQuantityScope,signal:AbortSignal){
      const binding=pagePins.get(page),scopeKey=JSON.stringify(normalizeScope('building_quantity_objects',scope));
      if(page.table!=='building_quantity_objects'||!binding||binding.scopeKey!==scopeKey||JSON.stringify(page)!==binding.snapshot)
        throw Error('The saved wall candidate page no longer matches the selected source scope');
      await authorizeStoredPage(page,binding.pins,signal);
      if(JSON.stringify(page)!==binding.snapshot)throw Error('The saved wall candidate page changed during authorization');
      return page;
    },
    async metadata(signal?:AbortSignal):Promise<CadQuantitySourceMetadata>{
      assertOpen();signal?.throwIfAborted();
      const accepted=fixedPins??readCadQuantityPins(await client.call('platform.cad.files.list.v1',{}, {signal}));
      async function names(table:'layers'|'layouts',field:'name'|'layoutName'){
        const values=new Set<string>();let offset=0,snapshotId:string|undefined,total:number|undefined;
        for(;;){assertOpen();signal?.throwIfAborted();const result=await client.call('platform.cad.query.v1',{...accepted,fileId:file.fileId,sourceSha256:file.sha256,table,offset,limit:50,...(snapshotId?{expectedSnapshotId:snapshotId}:{})},{signal});
          assertOpen();signal?.throwIfAborted();const page=readSourcePage(result,projectId,file,table,offset,snapshotId);
          if(!samePins(accepted,readCadQuantityPins(result))||!samePins(accepted,readCadQuantityPins(page.source))||total!==undefined&&page.page.totalRows!==total||page.page.totalRows>2048||!page.fields.some(item=>item.name===field))throw Error('Source layer/layout directory identity or budget changed');
          for(const row of page.records){const name=row[field];if(typeof name!=='string'||!name.length||name.length>256)throw Error('Invalid source layer/layout name');values.add(name);}
          total=page.page.totalRows;snapshotId=page.page.snapshotId;if(page.page.nextOffset===null)break;offset=page.page.nextOffset;
        }return [...values];
      }
      const layers=await names('layers','name');assertOpen();signal?.throwIfAborted();const layouts=await names('layouts','layoutName');assertOpen();signal?.throwIfAborted();
      metadata={layers,layouts,pins:{...accepted}};return {layers:[...layers],layouts:[...layouts],pins:{...accepted}};
    },
    async read(table:CadQuantityTable,offset=0,snapshotId?:string,signal?:AbortSignal,filter?:CadQuantityScope){
      assertOpen();signal?.throwIfAborted();
      const scope=normalizeScope(table,filter),scopeKey=JSON.stringify(scope);
      if(scope.layer&&(!metadata||!metadata.layers.includes(scope.layer))||scope.layoutName&&(!metadata||!metadata.layouts.includes(scope.layoutName)))throw Error('Select an exact authorized source layer or layout first');
      const continuation=snapshotId?snapshots.get(`${table}:${snapshotId}`):undefined;
      if(offset>0&&(!continuation||continuation.scopeKey!==scopeKey))throw Error('Read the first source page before continuing the same scope');
      if(offset===0&&snapshotId&&continuation&&continuation.scopeKey!==scopeKey)throw Error('The source snapshot scope changed');
      if(!pins||offset===0&&!fixedPins)pins=readCadQuantityPins(await client.call('platform.cad.files.list.v1',{}, {signal}));
      assertOpen();signal?.throwIfAborted();const accepted={...(continuation?.pins??pins)};
      if((scope.layer||scope.layoutName)&&!samePins(metadata!.pins,accepted))throw Error('The source directory pins changed; reopen the quantity view');
      let sourceInstanceEntityId:string|undefined;
      if(scope.rootInsertHandle){
        const insert=await readModelInsert(accepted,{handle:scope.rootInsertHandle},signal);
        if(insert.handle!==scope.rootInsertHandle)throw Error('The source block handle changed during verification');
        sourceInstanceEntityId=insert.entityId;
      }
      const filters={...sourceFilters(scope),...(sourceInstanceEntityId?{sourceInstanceEntityId}:{})};
      const result=await client.call('platform.cad.query.v1',{...accepted,fileId:file.fileId,sourceSha256:file.sha256,table,offset,limit:50,
        ...(snapshotId?{expectedSnapshotId:snapshotId}:{}),
        ...(table==='quantity_primitives'?{fields:cadQuantityProjectionFields}:{}),
        ...(table==='building_quantity_objects'?{filters:{quantitySource:'walls',...filters}}:Object.keys(filters).length?{filters}:{})},{signal});
      assertOpen();signal?.throwIfAborted();if(!samePins(accepted,readCadQuantityPins(result)))throw Error('MCP CAD source pins changed');
      const page=readCadQuantityPage(result,projectId,file,table,offset,snapshotId);cadEvidenceRequests(page,projectId,file,accepted);
      const schemaKey=JSON.stringify(page.fields.map(field=>field.name).sort());
      if(continuation&&(page.page.totalRows!==continuation.totalRows||schemaKey!==continuation.schemaKey))throw Error('The source snapshot row count or schema changed');
      if(page.records.some(row=>Object.entries(filters).some(([key,value])=>{
        const actual=row[table==='building_quantity_objects'&&key==='layer'?'sourceLayer':key];
        return Array.isArray(value)?!value.includes(actual??''):actual!==value;
      })))throw Error('MCP CAD source scope selection changed');
      page.scope=scope;pagePins.set(page,{pins:accepted,scopeKey,snapshot:JSON.stringify(page)});snapshots.set(`${table}:${page.page.snapshotId}`,{scopeKey,pins:accepted,totalRows:page.page.totalRows,schemaKey});return page;
    },
    async authorizeWallOpeningReview(page:CadQuantityPage,row:Record<string,string>,layout:string,signal:AbortSignal){
      const binding=openingSource(page,row,layout);
      await authorizeStoredPage(page,binding.pins,signal);
      openingSource(page,row,layout);
    },
    async readOpeningCandidates(page:CadQuantityPage,row:Record<string,string>,layout:string,offset:number,snapshot:string|undefined,signal:AbortSignal):Promise<CadWallOpeningCandidatePage>{
      assertOpen();signal.throwIfAborted();
      const binding=openingSource(page,row,layout);
      const result=await client.call('platform.cad.query.v1',{...binding.pins,fileId:file.fileId,sourceSha256:file.sha256,
        table:'building_quantity_objects',offset,limit:8,filters:{quantitySource:'openings',containerName:layout},
        ...(snapshot?{expectedSnapshotId:snapshot}:{})},{signal});
      assertOpen();signal.throwIfAborted();
      openingSource(page,row,layout);
      const body=object(result).value;
      if(!samePins(binding.pins,readCadQuantityPins(result))||!samePins(binding.pins,readCadQuantityPins(object(body).source)))throw Error('MCP CAD opening source pins changed');
      const {items,total,next,snapshot:openingSnapshot}=buildingQuantityMcpPage(body,file.sha256,offset,snapshot,{projectId,resourceId:file.resourceId,fileId:file.fileId},'openings');
      if(items.some(item=>item.scope.containerType!=='layout'||item.scope.containerName!==layout))throw Error('MCP CAD opening layout changed');
      const projectAnchor=cadWallOverlapProximity(row,file.sha256);
      return {offset,total,next,snapshot:openingSnapshot,canRankByWallDistance:Boolean(projectAnchor),items:items.map(({id,label,handles,layer,openingReview})=>{
        const native=openingReview?.originalNativeRow as Record<string,unknown>|undefined;
        const anchor=cadWallOpeningAnchor(row,file.sha256,native);
        const proximity=anchor?.point?projectAnchor?.(anchor.point):undefined;
        const wallDistance=proximity?.distance;
        return {id,label,handle:handles[0]?.toUpperCase()??'',layer,...(wallDistance?{wallDistance}:{}),
          ...(anchor?{anchorBasis:anchor.basis}:{}),
          ...(anchor?.parallelHandles?.length?{parallelLeafHandles:anchor.parallelHandles}:{}),
          ...(anchor?.basis==='hinge'&&proximity?{wallProjection:{position:proximity.position,offset:proximity.offset,beyondEnd:proximity.beyondEnd}}:{})};
      })};
    },
    async resolveRootInsertHandle(page:CadQuantityPage,row:Record<string,string>,signal?:AbortSignal){
      assertOpen();signal?.throwIfAborted();
      const accepted=pagePins.get(page);
      if(!accepted||page.table!=='quantity_primitives'||!page.records.includes(row)||
        JSON.stringify(page)!==accepted.snapshot||!cadQuantityHasRootInsert(row))throw Error('Select a current model-space block quantity first');
      const entityId=row.sourceInstanceEntityId;
      const insert=await readModelInsert(accepted.pins,{entityId},signal),handle=insert.handle!;
      const verified=await readModelInsert(accepted.pins,{handle},signal);
      if(insert.entityId!==entityId||verified.entityId!==entityId||verified.handle!==handle||
        JSON.stringify(page)!==accepted.snapshot)throw Error('The source block handle changed during verification');
      return handle;
    },
    async hydrateExport(page:CadQuantityPage,signal?:AbortSignal,onProgress?:(progress:CadEvidenceProgress)=>void){
      assertOpen();signal?.throwIfAborted();
      const accepted=pagePins.get(page);if(!accepted||JSON.stringify(normalizeScope(page.table,page.scope))!==accepted.scopeKey)throw Error('Read the current source page and scope before exporting evidence');
      const assertPage=()=>{assertOpen();if(JSON.stringify(page)!==accepted.snapshot)throw Error('MCP CAD export source page or snapshot changed');};
      assertPage();
      const captured=JSON.parse(accepted.snapshot) as CadQuantityPage;
      cadEvidenceRequests(captured,projectId,file,accepted.pins);
      const abort=new AbortController(),cancel=()=>abort.abort(signal?.reason);exports.add(abort);signal?.addEventListener('abort',cancel,{once:true});
      try{
        abort.signal.throwIfAborted();let networkReads=0;
        const prepared=await hydrateCadQuantityEvidence(async(name,input,requestSignal)=>{
          const response=await client.call(name,input,{signal:requestSignal});
          networkReads++;return response;
        },accepted.pins,projectId,file,captured,abort.signal,onProgress);
        assertPage();abort.signal.throwIfAborted();
        // Bounded network reads close their own current source/credential lease
        // at server delivery. A cached inline page needs one fresh closing read.
        if(networkReads===0)await authorizeStoredPage(captured,accepted.pins,abort.signal);
        assertPage();abort.signal.throwIfAborted();
        return prepared;
      }finally{signal?.removeEventListener('abort',cancel);exports.delete(abort);}
    },
    async calculate(page:CadQuantityPage,row:Record<string,string>,declarations:Record<string,unknown>,ruleId:'wall.net_face_area'|'wall.volume',signal?:AbortSignal){
      assertOpen();signal?.throwIfAborted();
      const binding=pagePins.get(page);
      if(!binding||JSON.stringify(page)!==binding.snapshot||page.table!=='building_quantity_objects'||!page.records.includes(row)||page.page.returnedRows<1||row.sourceTable!=='walls'||!row.sourceSnapshotId
        ||!/^cad-wall:[a-f0-9]{32}$/u.test(row.objectId??'')||!page.ruleCatalogSha256)throw Error('Select a current source-bound wall candidate first');
      const accepted=binding.pins,filters=sourceFilters(normalizeScope(page.table,page.scope));
      const selection={sourceTable:'walls',objectId:row.objectId,offset:page.page.offset,limit:page.page.returnedRows,filters};
      const declarationSnapshot=structuredClone(declarations);
      const expected={pins:accepted,sourceSha256:file.sha256,expectedSnapshotId:row.sourceSnapshotId,
        ruleCatalogSha256:page.ruleCatalogSha256,ruleId,selection,declarationIdentity:declaredQuantityIdentity(declarationSnapshot)};
      const abort=new AbortController(),cancel=()=>abort.abort(signal?.reason);
      exports.add(abort);signal?.addEventListener('abort',cancel,{once:true});
      try{
        const response=object(await client.call('platform.cad.quantity.calculate.v1',{...accepted,fileId:file.fileId,sourceSha256:file.sha256,
          expectedSnapshotId:expected.expectedSnapshotId,ruleCatalogSha256:expected.ruleCatalogSha256,
          object:selection,ruleId,declarations:declarationSnapshot},{signal:abort.signal}));
        assertOpen();abort.signal.throwIfAborted();
        if(JSON.stringify(page)!==binding.snapshot)throw Error('MCP CAD calculation source page or snapshot changed');
        return validateDeclaredWallResult(response,expected);
      }finally{signal?.removeEventListener('abort',cancel);exports.delete(abort);}
    },
    async calculateSourceLine(page:CadQuantityPage,row:Record<string,string>,declarations:Record<string,unknown>,ruleId:'wall.net_face_area'|'wall.volume',signal?:AbortSignal){
      assertOpen();signal?.throwIfAborted();
      const accepted=pagePins.get(page);
      if(!accepted||page.table!=='quantity_primitives'||page.scope?.rootInsertHandle||!page.records.includes(row)||!cadSourceLineCanDeclare(row))throw Error('Select a current directly placed source line first');
      const assertPage=()=>{assertOpen();if(JSON.stringify(page)!==accepted.snapshot)throw Error('MCP CAD calculation source page or snapshot changed');};
      assertPage();
      const captured=JSON.parse(accepted.snapshot) as CadQuantityPage,selected=captured.records[page.records.indexOf(row)]!;
      const filters=sourceFilters(normalizeScope(captured.table,captured.scope));
      const declarationSnapshot=structuredClone(declarations),declarationIdentity=declaredQuantityIdentity(declarationSnapshot);
      const abort=new AbortController(),cancel=()=>abort.abort(signal?.reason);exports.add(abort);signal?.addEventListener('abort',cancel,{once:true});
      try{
        const rules=await client.call('platform.cad.query.v1',{...accepted.pins,fileId:file.fileId,sourceSha256:file.sha256,table:'building_quantity_rules',offset:0,limit:50},{signal:abort.signal});
        assertPage();abort.signal.throwIfAborted();
        if(!samePins(accepted.pins,readCadQuantityPins(rules)))throw Error('MCP CAD rule catalog pins changed');
        const rulePage=readSourcePage(rules,projectId,file,'building_quantity_rules',0);
        if(!samePins(accepted.pins,readCadQuantityPins(rulePage.source))||!rulePage.ruleCatalogSha256||!rulePage.records.some(item=>item.id===ruleId&&item.ruleCatalogSha256===rulePage.ruleCatalogSha256))throw Error('The source-bound wall rule is unavailable');
        const selection={sourceTable:'quantity_primitives',objectId:selected.quantityId,offset:captured.page.offset,limit:50,...(Object.keys(filters).length?{filters}:{})};
        const response=object(await client.call('platform.cad.quantity.calculate.v1',{...accepted.pins,fileId:file.fileId,sourceSha256:file.sha256,expectedSnapshotId:captured.page.snapshotId,ruleCatalogSha256:rulePage.ruleCatalogSha256,object:selection,ruleId,declarations:declarationSnapshot},{signal:abort.signal}));
        assertPage();abort.signal.throwIfAborted();
        return validateDeclaredWallResult(response,{pins:accepted.pins,sourceSha256:file.sha256,expectedSnapshotId:captured.page.snapshotId,
          ruleCatalogSha256:rulePage.ruleCatalogSha256,ruleId,selection,declarationIdentity});
      }finally{signal?.removeEventListener('abort',cancel);exports.delete(abort);}
    },
    dispose:()=>{disposed=true;for(const abort of exports)abort.abort();exports.clear();return client.dispose();}
  };
}
