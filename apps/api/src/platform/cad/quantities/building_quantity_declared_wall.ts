import {createHash} from 'node:crypto';
import {CAD_QUANTITY_COVERAGE_FIELDS} from '../cad_quantity_coverage_projection.js';
import {buildingQuantityCatalog,buildingQuantityField} from './building_quantity_catalog.js';
import {calculateBuildingQuantity,type QuantityFact} from './building_quantity_engine.js';
import {projectBuildingWall,readBuildingWallUnits} from './building_quantity_walls.js';
import {validateBuildingQuantityFilters} from './building_quantity_filters.js';
import type {NativeQuantityPage} from './building_quantity_native.js';
import {quantityAdd,quantityDecimal,quantityFormat,quantityMultiply,quantitySubtract,type QuantityDecimal} from './quantity_decimal.js';
import {readPrimitiveUnitBinding,type PrimitiveUnitBinding} from './building_quantity_primitive_units.js';
import {readDeclaredOpeningEvidence} from './building_quantity_declared_opening_evidence.js';
import {queryBuildingInsertReferences,type BuildingInsertNativeQuery} from './building_quantity_inserts.js';

type Dimension={value:string;unit:string;reason:string;reference?:string};
const declaredGrossLengthBasis='declared_gross_wall_face_length' as const;
type Interpretation={kind:'requester_declared';role:'wall';lengthBasis:'selected_overlap_as_wall_measurement_length'|'selected_source_line_as_wall_measurement_length'|typeof declaredGrossLengthBasis;reason:string;reference?:string};
type OpeningSourceReference={sourceHandle?:string};
type RectangularOpening=OpeningSourceReference&{kind:'rectangle';id:string;reference?:string;reason:string;widthMm:string;heightMm:string;heightEvidence:string};
type SourceOpening={kind:'source_opening_area';id:string;sourceHandle:string;reason:string;reference?:string};
type OpeningDeduction=(Dimension&OpeningSourceReference&{id:string})|RectangularOpening|SourceOpening;
type Deductions={kind:'none';reason:string;reference?:string}|{kind:'explicit_opening_areas';items:OpeningDeduction[]};
export type DeclaredWallPins={sourceSha256:string;expectedCatalogSha256:string;expectedUnitPolicySha256:string;expectedEngineRevision:string};
export type DeclaredWallCalculationRequest=DeclaredWallPins&{
  expectedSnapshotId:string;ruleCatalogSha256:string;
  object:{sourceTable:'walls'|'quantity_primitives';objectId:string;offset:number;limit:number;filters?:Record<string,string|string[]>};
  ruleId:'wall.net_face_area'|'wall.volume';
  declarations:{interpretation?:Interpretation;grossLength?:Dimension;rise?:Dimension;thickness?:Dimension;deductions?:Deductions};
};
export type DeclaredWallNativeQuery={table:BuildingInsertNativeQuery['table']|'walls'|'quantity_coverage'|'openings';offset:number;limit:number;expectedSnapshotId?:string;filters?:Record<string,string|string[]>;fieldNames?:string[]};
export class DeclaredWallCalculationError extends Error {
  constructor(readonly status:400|409|503,readonly code:string,message:string){super(message);this.name='DeclaredWallCalculationError';}
}
/** Private server port from an already authorized exact-source lease; never caller JSON. */
export interface DeclaredWallSourcePort {
  readonly sourceSha256:string;
  validatePins(pins:Readonly<DeclaredWallPins>):Promise<void>;
  assertCurrent():Promise<void>;
  query(request:Readonly<DeclaredWallNativeQuery>):Promise<NativeQuantityPage>;
  queryInitialPair?(request:readonly [Readonly<DeclaredWallNativeQuery>,Readonly<DeclaredWallNativeQuery>]):Promise<[NativeQuantityPage,NativeQuantityPage]>;
  readonly supportsOpeningLookup?:true;
  readonly signal?:AbortSignal;
}
const linear=['m','mm','cm','ft','in'],area=['m2','mm2','cm2','ft2','in2'];
const textSchema={type:'string',minLength:1,maxLength:2000};
const openingIdSchema={type:'string',minLength:1,maxLength:128};
const openingMillimetrePattern=/^\d{1,9}(?:\.\d{1,3})?$/u;
const openingMillimetreSchema={type:'string',pattern:openingMillimetrePattern.source};
const openingHandlePattern=/^[A-Fa-f0-9]{1,16}$/u;
const openingSourceHandleSchema={type:'string',pattern:openingHandlePattern.source};
const dimensionSchema=(units:string[],extra:Record<string,unknown>={},optional:Record<string,unknown>={})=>({type:'object',additionalProperties:false,
  required:['value','unit','reason',...Object.keys(extra)],properties:{value:{type:'string',minLength:1,maxLength:80},unit:{enum:units},reason:textSchema,reference:textSchema,...extra,...optional}});
const selectionSchema=(table:string,idPattern:string,basis:string,filterKeys:string[])=>({
  if:{properties:{object:{properties:{sourceTable:{const:table}}}}},
  then:{properties:{object:{properties:{objectId:{pattern:idPattern},filters:{propertyNames:{enum:filterKeys}}}},declarations:{properties:{interpretation:{properties:{lengthBasis:{enum:[basis,declaredGrossLengthBasis]}}}}}}}
});
/** Body schema; the host adds its normal authorized project/file selector. No witness/approval input. */
export const declaredWallCalculationInputSchema={type:'object',additionalProperties:false,
  required:['sourceSha256','expectedCatalogSha256','expectedUnitPolicySha256','expectedEngineRevision','expectedSnapshotId','ruleCatalogSha256','object','ruleId','declarations'],
  allOf:[selectionSchema('walls','^cad-wall:[a-f0-9]{32}$','selected_overlap_as_wall_measurement_length',['drawingId','layer','centerX','centerY']),
    selectionSchema('quantity_primitives','^cad-quantity:[a-f0-9]{32}$','selected_source_line_as_wall_measurement_length',['drawingId','layer','handle','containerType','containerName','quantityId','quantityKind']),
    {if:{properties:{declarations:{required:['grossLength']}}},then:{properties:{ruleId:{const:'wall.net_face_area'},declarations:{
      required:['interpretation'],properties:{interpretation:{properties:{lengthBasis:{const:declaredGrossLengthBasis}}}}
    }}},else:{properties:{declarations:{properties:{interpretation:{properties:{lengthBasis:{not:{const:declaredGrossLengthBasis}}}}}}}}}],
  properties:{sourceSha256:{type:'string',pattern:'^[a-f0-9]{64}$'},expectedCatalogSha256:{type:'string',pattern:'^[a-f0-9]{64}$'},
    expectedUnitPolicySha256:{type:'string',pattern:'^[a-f0-9]{64}$'},expectedEngineRevision:{type:'string',minLength:1,maxLength:512},
    expectedSnapshotId:{type:'string',minLength:1,maxLength:512},ruleCatalogSha256:{type:'string',pattern:'^[a-f0-9]{64}$'},
    object:{type:'object',additionalProperties:false,required:['sourceTable','objectId','offset','limit'],properties:{sourceTable:{enum:['walls','quantity_primitives']},
      objectId:{type:'string',pattern:'^cad-(?:wall|quantity):[a-f0-9]{32}$'},offset:{type:'integer',minimum:0,maximum:1000000},limit:{type:'integer',minimum:1,maximum:200},
      filters:{type:'object',additionalProperties:false,properties:Object.fromEntries(['drawingId','layer','centerX','centerY','handle','containerType','containerName','quantityId','quantityKind'].map(key=>[key,{oneOf:[{type:'string',maxLength:256},{type:'array',maxItems:20,items:{type:'string',maxLength:256}}]}]))}}},
    ruleId:{enum:['wall.net_face_area','wall.volume']},declarations:{type:'object',additionalProperties:false,properties:{
      interpretation:{type:'object',additionalProperties:false,required:['kind','role','lengthBasis','reason'],properties:{kind:{const:'requester_declared'},role:{const:'wall'},
        lengthBasis:{enum:['selected_overlap_as_wall_measurement_length','selected_source_line_as_wall_measurement_length',declaredGrossLengthBasis]},reason:textSchema,reference:textSchema}},grossLength:dimensionSchema(linear),rise:dimensionSchema(linear),thickness:dimensionSchema(linear),
      deductions:{oneOf:[{type:'object',additionalProperties:false,required:['kind','reason'],properties:{kind:{const:'none'},reason:textSchema,reference:textSchema}},
        {type:'object',additionalProperties:false,required:['kind','items'],properties:{kind:{const:'explicit_opening_areas'},items:{type:'array',minItems:1,maxItems:100,
          items:{oneOf:[dimensionSchema(area,{id:openingIdSchema},{sourceHandle:openingSourceHandleSchema}),{
            type:'object',additionalProperties:false,required:['kind','id','reason','widthMm','heightMm','heightEvidence'],
            properties:{kind:{const:'rectangle'},id:openingIdSchema,reason:textSchema,reference:textSchema,sourceHandle:openingSourceHandleSchema,widthMm:openingMillimetreSchema,heightMm:openingMillimetreSchema,heightEvidence:textSchema},
          },{
            type:'object',additionalProperties:false,required:['kind','id','reason','sourceHandle'],
            description:'Use the source-calculated rectangular opening area from an exact, visible INSERT handle in the selected wall layout. State the reason it belongs to the selected wall. The deduction remains a candidate.',
            properties:{kind:{const:'source_opening_area'},id:openingIdSchema,reason:textSchema,reference:textSchema,sourceHandle:openingSourceHandleSchema},
          }]}}}}]}}}}} as const;

function object(value:unknown,allowed:string[]):Record<string,unknown>{
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!allowed.includes(key)))throw Error('Invalid declared wall calculation fields');
  return value as Record<string,unknown>;
}
function text(value:unknown,max=2000):string{
  if(typeof value!=='string'||!value.trim()||value.length>max)throw Error('Invalid declared wall calculation text');return value.trim();
}
function sha(value:unknown):string{if(typeof value!=='string'||!/^[a-f0-9]{64}$/u.test(value))throw Error('Invalid declared wall identity');return value;}
function integer(value:unknown,min:number,max:number):number{if(typeof value!=='number'||!Number.isSafeInteger(value)||value<min||value>max)throw Error('Invalid declared wall page');return value;}
function dimension(value:unknown,units:string[],deduction=false):Dimension&{id?:string}{
  const row=object(value,['value','unit','reason','reference',...(deduction?['id']:[])]),numeric=text(row.value,80),unit=text(row.unit,8);
  const number=quantityDecimal(numeric);if(number.n<0n||!deduction&&number.n===0n||!units.includes(unit))throw Error('Invalid declared wall dimension');
  return {value:numeric,unit,reason:text(row.reason),...(row.reference!==undefined?{reference:text(row.reference)}:{}),...(deduction?{id:text(row.id,128)}:{})};
}
function openingDeduction(value:unknown):OpeningDeduction{
  const kind=!!value&&typeof value==='object'&&'kind' in value?value.kind:undefined;
  const {sourceHandle,...row}=object(value,['id','reference','reason','sourceHandle',
    ...(kind==='rectangle'?['kind','widthMm','heightMm','heightEvidence']:kind==='source_opening_area'?['kind']:['value','unit'])]);
  if(sourceHandle!==undefined&&(typeof sourceHandle!=='string'||!openingHandlePattern.test(sourceHandle)))throw Error('Invalid opening source handle');
  const source=sourceHandle===undefined?{}:{sourceHandle:sourceHandle.toUpperCase().replace(/^0+(?=[0-9A-F])/u,'')};
  if(kind==='source_opening_area'){
    if(!source.sourceHandle||source.sourceHandle==='0')throw Error('An exact opening INSERT handle is required');
    return {kind,id:text(row.id,128),reason:text(row.reason),sourceHandle:source.sourceHandle,
      ...(row.reference!==undefined?{reference:text(row.reference)}:{})};
  }
  if(kind!=='rectangle')return {...dimension(row,area,true) as Dimension&{id:string},...source};
  const parseMm=(input:unknown)=>{
    const numeric=text(input,13);
    if(!openingMillimetrePattern.test(numeric)||quantityDecimal(numeric).n<=0n)throw Error('Invalid opening dimension');
    return numeric;
  };
  return {kind:'rectangle',id:text(row.id,128),reason:text(row.reason),widthMm:parseMm(row.widthMm),heightMm:parseMm(row.heightMm),
    heightEvidence:text(row.heightEvidence),...(row.reference!==undefined?{reference:text(row.reference)}:{}),...source};
}
function parseRequest(value:unknown):DeclaredWallCalculationRequest{
  const row=object(value,['sourceSha256','expectedCatalogSha256','expectedUnitPolicySha256','expectedEngineRevision','expectedSnapshotId','ruleCatalogSha256','object','ruleId','declarations']);
  const selected=object(row.object,['sourceTable','objectId','offset','limit','filters']),objectId=text(selected.objectId,64);
  const sourceTable=selected.sourceTable;
  if(sourceTable!=='walls'&&sourceTable!=='quantity_primitives')throw Error('Unsupported declared wall source');
  let filters:Record<string,string|string[]>|undefined;
  if(selected.filters!==undefined){const original=object(selected.filters,sourceTable==='walls'?['drawingId','layer','centerX','centerY']:['drawingId','layer','handle','containerType','containerName','quantityId','quantityKind']);validateBuildingQuantityFilters(sourceTable,original as Record<string,string|string[]>);filters=structuredClone(original) as Record<string,string|string[]>;}
  if(!(sourceTable==='walls'?/^cad-wall:[a-f0-9]{32}$/u:/^cad-quantity:[a-f0-9]{32}$/u).test(objectId)||!['wall.net_face_area','wall.volume'].includes(String(row.ruleId)))throw Error('Unsupported declared wall object or rule');
  const declarations=object(row.declarations,['interpretation','grossLength','rise','thickness','deductions']);
  const grossLength=declarations.grossLength===undefined?undefined:dimension(declarations.grossLength,linear);
  let interpretation:Interpretation|undefined,deductions:Deductions|undefined;
  if(declarations.interpretation!==undefined){const entry=object(declarations.interpretation,['kind','role','lengthBasis','reason','reference']);
    const lengthBasis=grossLength?declaredGrossLengthBasis:sourceTable==='walls'?'selected_overlap_as_wall_measurement_length':'selected_source_line_as_wall_measurement_length';
    if(entry.kind!=='requester_declared'||entry.role!=='wall'||entry.lengthBasis!==lengthBasis)throw Error('Invalid declared wall interpretation');
    interpretation={kind:'requester_declared',role:'wall',lengthBasis,reason:text(entry.reason),...(entry.reference!==undefined?{reference:text(entry.reference)}:{})};}
  if(grossLength&&(!interpretation||row.ruleId!=='wall.net_face_area'))throw Error('Declared gross face length requires a wall face interpretation');
  if(declarations.deductions!==undefined){const entry=object(declarations.deductions,['kind','reason','reference','items']);
    if(entry.kind==='none'){if(entry.items!==undefined)throw Error('Invalid declared no-opening evidence');deductions={kind:'none',reason:text(entry.reason),...(entry.reference!==undefined?{reference:text(entry.reference)}:{})};}
    else if(entry.kind==='explicit_opening_areas'){
      if(entry.reason!==undefined||entry.reference!==undefined||!Array.isArray(entry.items)||entry.items.length<1||entry.items.length>100)throw Error('Invalid declared wall deductions');
      const items=entry.items.map(openingDeduction);
      const handles=items.flatMap(item=>item.sourceHandle?[item.sourceHandle]:[]);
      if(new Set(items.map(item=>item.id)).size!==items.length||new Set(handles).size!==handles.length)throw Error('Duplicate declared wall deduction');
      deductions={kind:'explicit_opening_areas',items};
    }else throw Error('Invalid declared wall deduction kind');}
  return {sourceSha256:sha(row.sourceSha256),expectedCatalogSha256:sha(row.expectedCatalogSha256),expectedUnitPolicySha256:sha(row.expectedUnitPolicySha256),
    expectedEngineRevision:text(row.expectedEngineRevision,512),expectedSnapshotId:text(row.expectedSnapshotId,512),ruleCatalogSha256:sha(row.ruleCatalogSha256),
    object:{sourceTable,objectId,offset:integer(selected.offset,0,1000000),limit:integer(selected.limit,1,200),...(filters?{filters}:{})},ruleId:row.ruleId as DeclaredWallCalculationRequest['ruleId'],
    declarations:{...(interpretation?{interpretation}:{}),...(grossLength?{grossLength}:{}),...(declarations.rise!==undefined?{rise:dimension(declarations.rise,linear)}:{}),
      ...(declarations.thickness!==undefined?{thickness:dimension(declarations.thickness,linear)}:{}),...(deductions?{deductions}:{})}};
}
export function normalizeDeclaredWallCalculationRequest(value:unknown):DeclaredWallCalculationRequest{
  try{return parseRequest(value);}catch{throw new DeclaredWallCalculationError(400,'cad_quantity_invalid_input','Invalid declared wall calculation request');}
}
function readPage(page:NativeQuantityPage,request:DeclaredWallNativeQuery,sourceSha256:string){
  const meta=page?.page;
  if(page?.ok!==true||page.sourceSha256!==sourceSha256||!meta||meta.sourceSha256!==sourceSha256||!meta.snapshotId||typeof meta.snapshotId!=='string'||meta.snapshotId.length>512
    ||request.expectedSnapshotId!==undefined&&meta.snapshotId!==request.expectedSnapshotId||meta.offset!==request.offset
    ||!Number.isSafeInteger(meta.totalRows)||meta.totalRows<request.offset||!Array.isArray(page.fields)||page.fields.length>256||!Array.isArray(page.rows)
    ||page.rows.length>request.limit||meta.returnedRows!==page.rows.length||meta.totalRows<request.offset+page.rows.length
    ||meta.nextOffset!==(request.offset+page.rows.length<meta.totalRows?request.offset+page.rows.length:null)||!page.rows.length&&meta.nextOffset!==null
    ||page.fields.some(field=>!field||typeof field.name!=='string'||!field.name)||new Set(page.fields.map(field=>field.name)).size!==page.fields.length
    ||page.rows.some(row=>!Array.isArray(row)||row.length!==page.fields.length||row.some(cell=>typeof cell!=='string')))throw new DeclaredWallCalculationError(409,'cad_quantity_source_changed','Invalid declared wall native page identity');
  return page.rows.map(row=>Object.fromEntries(page.fields.map((field,index)=>[field.name,row[index]!])));
}
function publicPage(page:NonNullable<NativeQuantityPage['page']>){
  return {offset:page.offset,returnedRows:page.returnedRows,totalRows:page.totalRows,nextOffset:page.nextOffset,snapshotId:page.snapshotId,sourceSha256:page.sourceSha256};
}
const factors:Record<string,string>={m:'1',mm:'0.001',cm:'0.01',ft:'0.3048',in:'0.0254',m2:'1',mm2:'0.000001',cm2:'0.0001',ft2:'0.09290304',in2:'0.00064516'};
const normalized=(fact:QuantityFact)=>quantityMultiply(quantityDecimal(fact.value),quantityDecimal(factors[fact.unit]!));
const millimetresToMetres=quantityDecimal('0.001');
function exceedsMetres(millimetres:string,bound:QuantityDecimal):boolean{
  const metres=quantityMultiply(quantityDecimal(millimetres),millimetresToMetres);
  return metres.n*bound.d>bound.n*metres.d;
}
async function readSourceOpeningAreas(sha:string,layout:string,handles:string[],query:Parameters<typeof queryBuildingInsertReferences>[0]['query']){
  const results=new Map<string,{fact:QuantityFact;width:QuantityFact;height:QuantityFact;mark:string;family:string}>();
  for(let index=0;index<handles.length;index+=20){
    const requested=handles.slice(index,index+20);
    const page=await queryBuildingInsertReferences({sourceSha256:sha,offset:0,limit:requested.length,filters:{containerName:layout},
      sourceHandles:requested,query});
    if(page.page.nextOffset!==null)continue;
    const seen=new Set<string>(),ambiguous=new Set<string>();
    for(const record of page.records){
      const handle=record.sourceHandles[0]!.toUpperCase().replace(/^0+(?=[0-9A-F])/u,'');
      if(!requested.includes(handle)||record.scope.containerName!==layout)throw new DeclaredWallCalculationError(409,'cad_quantity_source_changed','Opening area selection changed');
      if(seen.has(handle))ambiguous.add(handle);
      seen.add(handle);
      const declaredOpening=record.sourceInstanceReview.declaredOpeningAttributes;
      const area=record.calculations.find(item=>item.ruleId==='opening.rectangular_area'&&item.status==='calculated'&&item.unit==='m2');
      if(!declaredOpening||!area)continue;
      const width=area.inputs.openingWidth,height=area.inputs.openingHeight;
      if(!width||!height||Array.isArray(width)||Array.isArray(height))continue;
      const squareMetres=quantityMultiply(normalized(width),normalized(height));
      const fact:QuantityFact={value:quantityFormat(squareMetres,48),unit:'m2',basis:buildingQuantityField('openingAreas').basis,
        witness:{sourceSha256:sha,snapshotId:record.sourceSnapshotId,table:'inserts',rowId:record.objectId,
          field:'opening.rectangular_area',kind:'source_annotation'}};
      results.set(handle,{fact,width,height,mark:declaredOpening.mark,family:declaredOpening.family});
    }
    for(const handle of ambiguous)results.delete(handle);
  }
  return results;
}
const unitMetadataFields=['drawingId','sha256','unitsCode','nativeInsUnits','unitSource','inferredScaleToMeters','declaredScaleToMeters','unitConflictDetected','unitConflictReason'];
// Match the existing public quantity metadata projection; do not change the
// selected page's snapshot by adding a quantity-ID filter or evidence columns.
const sourceLineFields=['quantityId','drawingId','entityId','sourceInstanceEntityId','handle','containerType','containerName','layer','entityType','definitionName','quantityScope','quantityKind','sourceValue','sourceUnitCode','normalizedValue','normalizedUnit','calculation','geometrySource','methodVersion'];
function projectDeclaredSourceLine(row:Record<string,string>,sha:string,snapshotId:string,units:ReturnType<typeof readBuildingWallUnits>){
  if(row.drawingId!==`cad-drawing:${sha.slice(0,32)}`||!/^cad-quantity:[a-f0-9]{32}$/.test(row.quantityId??'')||!/^cad-entity:[a-f0-9]{32}$/.test(row.entityId??'')
    ||row.entityType!=='LINE'||row.quantityKind!=='length'||row.containerType!=='layout'||!row.containerName||row.containerName.length>512
    ||row.quantityScope!=='placed_entity'||row.sourceInstanceEntityId!==''||!row.layer||!/^\w{1,32}$/.test(row.handle??'')||!/^[a-f0-9]+$/i.test(row.handle)
    ||!row.sourceValue||row.sourceValue.length>80||!row.methodVersion||row.methodVersion.length>256)throw Error('Invalid native source line selection');
  const raw=quantityDecimal(row.sourceValue);if(raw.n<=0n)throw Error('Source line length must be positive');
  let lengthM:string|null=null;
  if(units.scaleToMeters!==null){const exact=quantityMultiply(raw,quantityDecimal(units.scaleToMeters)),value=quantityFormat(exact,48);
    // Preserve a valid native source when the exact converted value cannot be
    // represented by the existing bounded quantity-input decimal contract.
    try{const roundtrip=quantityDecimal(value);if(exact.n*roundtrip.d===roundtrip.n*exact.d)lengthM=value;}catch{lengthM=null;}}
  return {classificationStatus:'source_line_with_requester_declared_wall_role',scope:{containerType:row.containerType,containerName:row.containerName,quantityScope:row.quantityScope},
    sourceHandles:[row.handle],rawMeasurement:{pathLength:row.sourceValue,thickness:null,lengthM,spacingM:null,unitSource:units.unitSource}};
}
function canonical(value:unknown):unknown{return Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>[key,canonical(item)])):value;}

function wallLineEvidence(projected:ReturnType<typeof projectBuildingWall>|ReturnType<typeof projectDeclaredSourceLine>){
  const measurement=projected.rawMeasurement;
  if(!('wallReview' in measurement))return undefined;
  const review=measurement.wallReview;
  const {containerType,containerName,primaryPlaneZ,secondaryPlaneZ,planeToleranceRaw}=review.sourceScope;
  return {
    schemaVersion:review.schemaVersion, methodVersion:review.methodVersion,
    sourceSha256:review.sourceSha256, sourceRowId:review.sourceRowId, sourceSnapshotId:review.sourceSnapshotId,
    sourceScope:{containerType,containerName,primaryPlaneZ,secondaryPlaneZ,planeToleranceRaw},
    primary:{entityId:review.primaryEntityId,handle:review.primaryHandle,segmentIndex:review.primarySegmentIndex,endpoints:review.segmentI},
    secondary:{entityId:review.secondaryEntityId,handle:review.secondaryHandle,segmentIndex:review.secondarySegmentIndex,endpoints:review.segmentJ},
  };
}

export async function calculateDeclaredWallQuantity(input:unknown,source:DeclaredWallSourcePort){
  const request=normalizeDeclaredWallCalculationRequest(input),catalog=buildingQuantityCatalog();
  if(request.ruleCatalogSha256!==catalog.sha256)throw new DeclaredWallCalculationError(409,'cad_quantity_rule_catalog_changed','Declared wall rule catalog changed');
  if(!source||typeof source.validatePins!=='function'||typeof source.assertCurrent!=='function'||typeof source.query!=='function')throw new DeclaredWallCalculationError(503,'cad_quantity_source_unavailable','Declared wall calculation requires a server source lease');
  if(source.sourceSha256!==request.sourceSha256)throw new DeclaredWallCalculationError(409,'cad_quantity_source_changed','Declared wall source changed');
  const pins=Object.freeze({sourceSha256:request.sourceSha256,expectedCatalogSha256:request.expectedCatalogSha256,expectedUnitPolicySha256:request.expectedUnitPolicySha256,expectedEngineRevision:request.expectedEngineRevision});
  const signal=source.signal;
  const barrier=async()=>{signal?.throwIfAborted();if(source.sourceSha256!==request.sourceSha256)throw new DeclaredWallCalculationError(409,'cad_quantity_source_changed','Declared wall source changed');
    await source.validatePins(pins);signal?.throwIfAborted();await source.assertCurrent();signal?.throwIfAborted();};
  const prepareQuery=(table:DeclaredWallNativeQuery['table'],offset:number,limit:number,expectedSnapshotId?:string)=>
    Object.freeze({table,offset,limit,...(expectedSnapshotId?{expectedSnapshotId}:{}),
      ...(table==='drawings'?{fieldNames:[...unitMetadataFields,...(request.object.sourceTable==='quantity_primitives'?['scaleInferenceEvidenceJson']:[])]}:table==='quantity_primitives'?{fieldNames:[...sourceLineFields]}:{}),...((table==='walls'||table==='quantity_primitives')&&request.object.filters?{filters:structuredClone(request.object.filters)}:{})});
  const validatePage=(response:NativeQuantityPage,nativeRequest:Readonly<DeclaredWallNativeQuery>)=>
    ({response,rows:readPage(response,nativeRequest,request.sourceSha256)});
  const runQuery=async(nativeRequest:Readonly<DeclaredWallNativeQuery>)=>{
    await barrier();
    const response=structuredClone(await source.query(nativeRequest));signal?.throwIfAborted();await barrier();
    return validatePage(response,nativeRequest);
  };
  const metadataQuery=prepareQuery('drawings',0,1);
  const selectedQuery=prepareQuery(request.object.sourceTable,request.object.offset,request.object.limit,request.expectedSnapshotId);
  let initialPair:[NativeQuantityPage,NativeQuantityPage]|undefined;
  if(source.queryInitialPair){
    await barrier();
    initialPair=structuredClone(await source.queryInitialPair([metadataQuery,selectedQuery]));
    signal?.throwIfAborted();await barrier();
    if(!Array.isArray(initialPair)||initialPair.length!==2)throw new DeclaredWallCalculationError(409,'cad_quantity_source_changed','Incomplete paired wall source evidence');
  }
  const metadata=initialPair?validatePage(initialPair[0],metadataQuery):await runQuery(metadataQuery);
  if(metadata.rows.length!==1||metadata.response.page!.totalRows!==1)throw new DeclaredWallCalculationError(409,'cad_quantity_source_changed','Declared wall source metadata unavailable');
  let units:ReturnType<typeof readBuildingWallUnits>;
  try{units=readBuildingWallUnits(metadata.rows[0]!,request.sourceSha256,metadata.response.page!.snapshotId);}catch{throw new DeclaredWallCalculationError(409,'cad_quantity_source_changed','Invalid declared wall unit evidence');}
  const selected=initialPair?validatePage(initialPair[1],selectedQuery):await runQuery(selectedQuery);
  const idField=request.object.sourceTable==='walls'?'wallId':'quantityId';
  if(selected.rows.some(row=>!row[idField])||new Set(selected.rows.map(row=>row[idField])).size!==selected.rows.length)throw new DeclaredWallCalculationError(409,'cad_quantity_source_changed','Duplicate declared wall source object');
  if(selected.rows.some(row=>Object.entries(request.object.filters??{}).some(([key,value])=>Array.isArray(value)?!value.includes(row[key]!):row[key]!==value)))throw new DeclaredWallCalculationError(409,'cad_quantity_source_changed','Selected source scope changed');
  const matches=selected.rows.filter(row=>row[idField]===request.object.objectId);
  if(matches.length!==1)throw new DeclaredWallCalculationError(409,'cad_quantity_source_changed','Declared wall object not resolved in selected page');
  let primitiveBinding:PrimitiveUnitBinding|undefined;
  if(request.object.sourceTable==='quantity_primitives'){
    try{primitiveBinding=readPrimitiveUnitBinding({sourceSha256:request.sourceSha256,row:metadata.rows[0]!,unitSnapshotId:metadata.response.page!.snapshotId,unitMetadata:metadata.response.cadNativeMetadata,
      nativeSnapshotId:selected.response.page!.snapshotId,nativeMetadata:selected.response.cadNativeMetadata});
      if(matches[0]!.sourceUnitCode!==primitiveBinding.sourceUnitCode)throw Error('Source unit code changed');units=primitiveBinding.units;
    }catch{throw new DeclaredWallCalculationError(409,'cad_quantity_source_changed','Native source-line unit and kernel binding changed');}
  }
  let projected:ReturnType<typeof projectBuildingWall>|ReturnType<typeof projectDeclaredSourceLine>;
  try{projected=request.object.sourceTable==='walls'?projectBuildingWall(matches[0]!,request.sourceSha256,request.expectedSnapshotId,units):projectDeclaredSourceLine(matches[0]!,request.sourceSha256,request.expectedSnapshotId,units);}catch{throw new DeclaredWallCalculationError(409,'cad_quantity_source_changed','Invalid declared wall native evidence');}
  const sourceFacts:{pathLength?:QuantityFact}={};
  if(projected.rawMeasurement.lengthM!==null)sourceFacts.pathLength={value:projected.rawMeasurement.lengthM,unit:'m',basis:buildingQuantityField('pathLength').basis,
    witness:{sourceSha256:request.sourceSha256,snapshotId:request.expectedSnapshotId,table:request.object.sourceTable,rowId:request.object.objectId,field:request.object.sourceTable==='walls'?'lengthRaw':'sourceValue',kind:'native_geometry'}};
  const pages:NativeQuantityPage[]=[],seen=new Set<string>();let coverageComplete=false,total:number|undefined,coverageSnapshot:string|undefined;
  for(let offset=0,index=0;index<16;index++){
    const result=await runQuery(prepareQuery('quantity_coverage',offset,200,coverageSnapshot)),meta=result.response.page!;
    coverageSnapshot??=meta.snapshotId;
    if(total!==undefined&&meta.totalRows!==total)throw new DeclaredWallCalculationError(409,'cad_quantity_source_changed','Declared wall coverage total changed');total=meta.totalRows;
    for(const row of result.rows){
      if(!row.coverageId||row.coverageId.length>512||row.drawingId!=='cad-drawing:'+request.sourceSha256.slice(0,32)||row.drawingSourceSha256!==request.sourceSha256
        ||!['true','false'].includes(row.quantityExpansionComplete!)||!['complete','partial'].includes(row.quantityExpansionStatus!)
        ||(row.quantityExpansionComplete==='true')!==(row.quantityExpansionStatus==='complete'))throw new DeclaredWallCalculationError(409,'cad_quantity_source_changed','Invalid declared wall coverage source');
      if(seen.has(row.coverageId))throw new DeclaredWallCalculationError(409,'cad_quantity_source_changed','Duplicate declared wall coverage row');seen.add(row.coverageId);
    }
    const columns=result.response.fields.map((field,index)=>({field,index})).filter(({field})=>CAD_QUANTITY_COVERAGE_FIELDS.has(field.name));
    pages.push({ok:true,sourceSha256:request.sourceSha256,fields:columns.map(({field})=>({name:field.name})),rows:result.response.rows.map(row=>columns.map(({index})=>row[index]!)),page:publicPage(meta)});
    if(meta.nextOffset===null){coverageComplete=total>0;break;}offset=meta.nextOffset;
  }
  const fields:Record<string,QuantityFact|QuantityFact[]>={};
  const declared=(field:string,value:string,unit:string,rowId=field):QuantityFact=>({value,unit,basis:buildingQuantityField(field).basis,
    witness:{sourceSha256:request.sourceSha256,snapshotId:request.expectedSnapshotId,table:'requester_declarations',rowId,field,kind:'requester_declared'}});
  const grossLength=request.declarations.grossLength;
  if(grossLength)fields.centerlineLength=declared('centerlineLength',grossLength.value,grossLength.unit,'declared_gross_wall_face_length');
  else if(request.declarations.interpretation&&sourceFacts.pathLength)fields.centerlineLength=declared('centerlineLength',sourceFacts.pathLength.value,'m','wall_measurement_baseline');
  if(request.declarations.rise)fields.rise=declared('rise',request.declarations.rise.value,request.declarations.rise.unit);
  if(request.declarations.thickness)fields.thickness=declared('thickness',request.declarations.thickness.value,request.declarations.thickness.unit);
  const deductions=request.declarations.deductions;
  const openingItems=deductions?.kind==='explicit_opening_areas'?deductions.items:[];
  const sourceOpeningHandles=openingItems.flatMap(item=>'kind' in item&&item.kind==='source_opening_area'?[item.sourceHandle]:[]);
  const sourceOpeningAreas=sourceOpeningHandles.length?await readSourceOpeningAreas(request.sourceSha256,String(projected.scope.containerName),
    sourceOpeningHandles,async query=>{
      const page=await runQuery(query);
      return {rows:page.rows,page:page.response.page!};
    }):undefined;
  const openingHandles=openingItems.flatMap(item=>item.sourceHandle&&!sourceOpeningHandles.includes(item.sourceHandle)?[item.sourceHandle]:[]);
  const openingEvidence=source.supportsOpeningLookup&&openingHandles.length?await readDeclaredOpeningEvidence({
    handles:openingHandles,layout:String(projected.scope.containerName),sourceSha256:request.sourceSha256,
    wallReview:'wallReview' in projected.rawMeasurement?projected.rawMeasurement.wallReview:undefined,
    read:async(handles,containerName)=>{
      const page=await runQuery({table:'openings',offset:0,limit:200,filters:{handle:handles,containerName}});
      return {rows:page.rows,snapshotId:page.response.page!.snapshotId,complete:page.response.page!.nextOffset===null};
    }
  }):undefined;
  if(deductions?.kind==='none')fields.openingAreas=[declared('openingAreas','0','m2','explicit_no_deductions')];
  const deductionFacts=openingItems.map(item=>{
    if(!('kind' in item))return declared('openingAreas',item.value,item.unit,item.id);
    if(item.kind==='source_opening_area')return sourceOpeningAreas?.get(item.sourceHandle)?.fact;
    const squareMillimetres=quantityMultiply(quantityDecimal(item.widthMm),quantityDecimal(item.heightMm));
    return declared('openingAreas',quantityFormat(squareMillimetres,6),'mm2',item.id);
  });
  if(deductionFacts.length&&deductionFacts.every(fact=>fact!==undefined))fields.openingAreas=deductionFacts;
  const calculated=calculateBuildingQuantity({objectId:request.object.objectId,objectType:'wall',sourceSha256:request.sourceSha256,scope:projected.scope,fields},request.ruleId);
  const lengthFact=fields.centerlineLength as QuantityFact|undefined,riseFact=fields.rise as QuantityFact|undefined;
  const wallLength=lengthFact?normalized(lengthFact):undefined,wallRise=riseFact?normalized(riseFact):undefined;
  const openingIssues:{field:string;code:string;openingId:string}[]=[];
  if(deductions?.kind==='explicit_opening_areas'){
    for(const item of deductions.items){
      if(!('kind' in item))continue;
      const native=item.kind==='source_opening_area'?sourceOpeningAreas?.get(item.sourceHandle):undefined;
      if(item.kind==='source_opening_area'&&!native){
        openingIssues.push({field:'openingAreas',code:'source_opening_area_unavailable',openingId:item.id});
        continue;
      }
      const exceeds=(fact:QuantityFact,bound:QuantityDecimal)=>{
        const dimension=normalized(fact);return dimension.n*bound.d>bound.n*dimension.d;
      };
      if(wallLength&&(item.kind==='rectangle'?exceedsMetres(item.widthMm,wallLength):exceeds(native!.width,wallLength))){
        openingIssues.push({field:'openingAreas',code:'opening_width_exceeds_wall_length',openingId:item.id});
      }
      if(wallRise&&(item.kind==='rectangle'?exceedsMetres(item.heightMm,wallRise):exceeds(native!.height,wallRise))){
        openingIssues.push({field:'openingAreas',code:'opening_height_exceeds_wall_rise',openingId:item.id});
      }
    }
  }
  const blockedReasons=[...(!coverageComplete?['source_coverage_unavailable_or_budget_exhausted']:[]),...(units.unitConflictDetected?['source_unit_conflict']:[]),...(!sourceFacts.pathLength?['source_units_or_length_unavailable']:[])];
  const calculation=blockedReasons.length||openingIssues.length?{...calculated,candidateQuantity:null,status:'needs_review' as const,
    issues:[...calculated.issues,...openingIssues,...blockedReasons.map(code=>({field:'source',code}))]}:calculated;
  let gross:QuantityDecimal|undefined,deductionTotal:QuantityDecimal|undefined,net:QuantityDecimal|undefined;
  if(wallLength&&wallRise)gross=quantityMultiply(wallLength,wallRise);
  if(Array.isArray(fields.openingAreas))deductionTotal=fields.openingAreas.reduce((sum,fact)=>quantityAdd(sum,normalized(fact)),quantityDecimal('0'));
  if(gross&&deductionTotal)net=quantitySubtract(gross,deductionTotal);
  const lineEvidence=wallLineEvidence(projected);
  const result={schema:'cad-declared-wall-calculation.v1',sourceSha256:request.sourceSha256,expectedSnapshotId:request.expectedSnapshotId,pins,
    ruleCatalogSha256:catalog.sha256,ruleCatalogVersion:catalog.version,selection:{...request.object},sourceFacts,
    sourceCandidate:{sourceTable:request.object.sourceTable,classificationStatus:projected.classificationStatus,scope:projected.scope,sourceHandles:projected.sourceHandles,
      rawMeasurement:{pathLength:projected.rawMeasurement.pathLength,thickness:projected.rawMeasurement.thickness,lengthM:projected.rawMeasurement.lengthM,
        spacingM:projected.rawMeasurement.spacingM,unitSource:projected.rawMeasurement.unitSource},
      ...(lineEvidence?{wallLineEvidence:lineEvidence}:{})},
    declarations:structuredClone(request.declarations),declarationProvenance:{kind:'requester_declared' as const,authenticatedHumanReview:false},
    sourceUnitReview:{...units,...(primitiveBinding?{kernelSha256:primitiveBinding.kernelSha256,sourceUnitCode:primitiveBinding.sourceUnitCode,policySha256:primitiveBinding.policySha256}:{}),engineeringScaleVerified:false},sourceCoverage:{pages,complete:coverageComplete,meaning:'unfiltered_supported_expansion_evidence_not_drawing_or_professional_completeness'},
    selectionCoverage:{objectResolved:true,pageWindowValidated:true,sourcePageSetComplete:request.object.offset===0&&selected.response.page!.nextOffset===null,
      wholeDrawingSelection:false,page:publicPage(selected.response.page!)},
    status:calculation.candidateQuantity!==null?'calculated_candidate':calculation.status,
    calculation,substitution:{lengthM:fields.centerlineLength?quantityFormat(normalized(fields.centerlineLength as QuantityFact),48):null,
      riseM:fields.rise?quantityFormat(normalized(fields.rise as QuantityFact),48):null,grossAreaM2:gross?quantityFormat(gross,48):null,
      deductionAreaM2:deductionTotal?quantityFormat(deductionTotal,48):null,netAreaM2:net?quantityFormat(net,48):null,
      ...(openingItems.some(item=>'kind' in item||item.sourceHandle)?
        {openingItems:openingItems.map((item,index)=>{
          const fact=deductionFacts[index],areaM2=fact?quantityFormat(normalized(fact),48):null;
          if('kind' in item&&item.kind==='source_opening_area'){
            const sourceAreaEvidence=sourceOpeningAreas?.get(item.sourceHandle);
            return {id:item.id,areaM2,sourceHandle:item.sourceHandle,
              sourceHandleStatus:sourceAreaEvidence?'source_insert_area_candidate' as const:'source_insert_area_unavailable' as const,
              ...(sourceAreaEvidence?{sourceAreaEvidence}:{})};
          }
          return {id:item.id,areaM2,
            ...(item.sourceHandle?{sourceHandle:item.sourceHandle,sourceHandleStatus:'requester_declared' as const,
              ...(openingEvidence?.has(item.sourceHandle)?{sourceCandidateEvidence:openingEvidence.get(item.sourceHandle)}:{})}:{})};
        })}:{}),
      thicknessM:fields.thickness?quantityFormat(normalized(fields.thickness as QuantityFact),48):null},
    requiresReview:true,quantityEligible:false,professionalObjectIdentityConfirmed:false,engineeringScaleVerified:false,
    approvedQuantity:null,installationQuantity:null,automaticPromotionAllowed:false,projectMeasurementStandardApplied:false,
    limitations:[request.object.sourceTable==='walls'?'selected_native_overlap_is_not_a_verified_wall_centerline':'selected_source_line_is_not_a_verified_wall_centerline',...(request.object.sourceTable==='quantity_primitives'?['source_line_plane_and_wall_role_not_verified']:[]),'requester_declarations_are_not_authenticated_human_review','opening_ownership_nonoverlap_and_containment_not_verified','wall_intersections_joins_and_double_counting_not_resolved','single_wall_face_not_both_sides','project_measurement_standard_not_applied'],
    inputFingerprint:createHash('sha256').update(JSON.stringify(canonical({request,sourceFacts,coverage:pages,
      ...(openingEvidence?{openingSourceEvidence:[...openingEvidence]}:{}),
      ...(sourceOpeningAreas?{sourceOpeningAreas:[...sourceOpeningAreas]}:{}),
      ...(lineEvidence?{wallLineEvidence:lineEvidence}:{})}))).digest('hex')};
  await barrier();return result;
}
