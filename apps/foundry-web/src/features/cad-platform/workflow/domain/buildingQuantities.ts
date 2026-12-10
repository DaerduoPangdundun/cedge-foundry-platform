import {record,records,text,unwrapToolResponse} from './value';
import {validateBuildingCircleAreaReview} from './buildingCircleAreaReview';
import {isCadPipeNominalBlockVariant,readCadEquipmentScheduleMark,reviewNativeSourceMembershipCoverage} from '#shared/agents';
import type {CadTaskDraft} from './types';
export type BuildingSource='spec_segments'|'spec_networks'|'spaces'|'quantity_primitives'|'rules'|'source_frames'|'walls'|'inserts'|'openings'|'annotation_specs';
// The saved task scope chooses the initial ledger; later user choices stay independent.
export function buildingSourceForTask(draft:Pick<CadTaskDraft,'task'|'scope'>):BuildingSource {
  if(draft.task==='candidates'&&draft.scope==='area'||draft.task==='measurements'&&draft.scope==='measure_area'||draft.task==='evidence'&&draft.scope==='polygons')return 'spaces';
  if(draft.task==='evidence'&&draft.scope==='annotations')return 'annotation_specs';
  if(draft.task==='measurements'&&['measure_length','measure_count'].includes(draft.scope)||draft.task==='candidates'&&draft.scope==='symbols')return 'quantity_primitives';
  return 'spec_segments';
}
export type QuantityCalculation={ruleId:string;label:string;formula:string;candidateQuantity:string|null;unit:string;status:string;missingFields:string[];inputs:Record<string,unknown>;issues:Array<Record<string,unknown>>};
export type BuildingIntervalStatus='selection_only'|'repeated_same_specification'|'conflicting_specifications'|'native_decimal_difference'|'blocked_target';
export type BuildingIntervalReview={status:BuildingIntervalStatus;duplicateSourceRow:boolean;repeatedSameSpecification:boolean;conflictingSpecifications:boolean;nativeDecimalDifference:boolean;nativeMinusEndpointRaw:string|null;targetRunSelectionComplete:boolean;targetIntervalCoverageComplete:boolean};
export type BuildingNativeInterval={startStationRaw:string|null;endStationRaw:string|null;targetLengthRaw:string;runIndex:string|null;runCount:string|null;rowKind:string;disposition:string};
export type BuildingNativeScope={containerType:string|null;containerName:string|null;quantityScope:string|null};
export type BuildingIntervalTarget={targetEntityId:string;selectedRows:number;targetRunSelectionComplete:boolean;targetIntervalCoverageComplete:boolean;rawLengths:{nativeClaimSum:string|null;endpointLengthSum:string|null;coveredUnion:string|null;overlapExcess:string|null;repeatedSameSpecificationCoverage:string|null;conflictingSpecificationCoverage:string|null;unselectedOrUncovered:string|null}};
export type BuildingIntervalPage={schemaVersion:'cad-building-quantity-interval-page.v1';scope:'selected_native_page';unit:'raw';selection:{offset:number;returnedRows:number;totalRows:number;complete:boolean};targetCount:number;targets:BuildingIntervalTarget[];scopeAdditive:false};
export type BuildingReferencedDefinition={schemaVersion:'cad-source-referenced-definition.v1';status:'resolved';sourceSha256:string;drawingId:string;
  parent:{entityId:string;handle:string;ownerBlockRecordHandle:string;containerType:'layout';containerName:string;blockName:string;blockRecordHandle:string};
  member:{entityId:string;handle:string;ownerBlockRecordHandle:string;containerType:'block';containerName:string;layer:string;blockName:string;blockRecordHandle:string};
  directSourceMemberCount:'1';targetDirectInsertCount:'0';relationshipMeaning:'literal_single_direct_source_INSERT_member';methodVersion:'source-single-child-insert-reference-v1';dimensionsInferredFromName:false;physicalObjectIdentityConfirmed:false;quantityEligible:false};
export type BuildingSpecificationReview={schemaVersion:'cad-source-specification-annotation-review.v1';sourceSha256:string;sourceTable:'annotation_specs';sourceRowId:string;sourceSnapshotId:string;originalNativeRow:Record<string,string>;associationStatus:'not_evaluated';unitEvidence:{status:string;sourceDeclarationVerified:boolean;parsedUnit:string|null;drawingUnitApplied:false};quantityMeaning:'source_specification_facts_not_components';professionalObjectIdentityConfirmed:false;quantityEligible:false;scopeAdditive:false};
export type BuildingItem={objectType?:string;id:string;viewKey:string;label:string;sourceTable:string;sourceRowId:string;sourceSnapshotId:string;sourceSha256:string;handles:string[];scope:Record<string,unknown>;raw:Record<string,unknown>;calculations:QuantityCalculation[];unitUnknown:boolean;status:string;
  layer?:string;networkReview?:Record<string,unknown>;areaReview?:Record<string,unknown>;scopeReview?:Record<string,unknown>;frameReview?:Record<string,unknown>;sourceFrameId?:string;sourceInstanceReview?:Record<string,unknown>;referencedDefinition?:BuildingReferencedDefinition;openingReview?:Record<string,unknown>;sourceSpecificationReview?:BuildingSpecificationReview;classificationStatus?:string;specification?:{kind:string;primary:string;secondary:string;unit:string};
  targetEntityId?:string;targetHandle?:string;nativeInterval?:BuildingNativeInterval;nativeScope?:BuildingNativeScope|null;intervalReview?:BuildingIntervalReview;
  rule?:{formula:string;unit:string;fields:Array<Record<string,unknown>>;version:string}};
export type BuildingSourceUnitReview={unitsCode:string|null;nativeInsUnits:string|null;unitSource:string;scaleToMeters:string|null;unitConflictDetected:boolean;engineeringScaleVerified:false;metadataSnapshotId:string};
export type BuildingAreaAssemblyScope={containerName:string;planeElevationRaw:number;assemblyWorkChecks?:number;assemblyWorkLimit?:number;assemblyWorkLimitReached?:boolean;pendingCutLimit?:number;pendingCutLimitReached?:boolean;splitPieceLimitReached?:boolean;boundaryValidationWorkChecks?:number;boundaryValidationWorkLimit?:number;boundaryValidationWorkLimitHitCount?:number}&Record<string,unknown>;
// Older native coverage does not report these budgets. Keep its source proof untouched.
export function buildingAreaAssemblyBudget(scope:BuildingAreaAssemblyScope){return {assemblyWorkChecks:scope.assemblyWorkChecks??null,assemblyWorkLimit:scope.assemblyWorkLimit??null,assemblyWorkLimitReached:scope.assemblyWorkLimitReached??null,pendingCutLimit:scope.pendingCutLimit??null,pendingCutLimitReached:scope.pendingCutLimitReached??null,splitPieceLimitReached:scope.splitPieceLimitReached??null,boundaryValidationWorkChecks:scope.boundaryValidationWorkChecks??null,boundaryValidationWorkLimit:scope.boundaryValidationWorkLimit??null,boundaryValidationWorkLimitHitCount:scope.boundaryValidationWorkLimitHitCount??null};}
export type BuildingAreaAssemblyReview={schemaVersion:'cad-building-area-assembly-review.v1';sourceSha256:string;nativeSnapshotId:string;unitMetadataSnapshotId:string;status:'available'|'unavailable';scope:'whole_source_non_block_horizontal_LINE_assembly';outlineInventoryCompleteWithinDeclaredPolicy:boolean|null;roomInventoryComplete:false;professionalRoomAcceptance:false;quantityEligible:false;reasonCodes:string[];nativeCoverage:({version:'native-LINE-assembly-coverage-v1';sourceSha256:string;scopes:BuildingAreaAssemblyScope[]}&Record<string,unknown>)|null};
function readAreaAssemblyReview(coverage:Record<string,unknown>,kind:BuildingSource,sha:string):BuildingAreaAssemblyReview|undefined{
  const value=coverage.areaAssemblyReview;if(value===undefined)return undefined;
  const invalid=():never=>{throw Error('Building area assembly source or snapshot changed');},proof=record(value),keys=['schemaVersion','sourceSha256','nativeSnapshotId','unitMetadataSnapshotId','status','scope','outlineInventoryCompleteWithinDeclaredPolicy','roomInventoryComplete','professionalRoomAcceptance','quantityEligible','reasonCodes','nativeCoverage'];
  if(kind!=='spaces'||!value||typeof value!=='object'||Array.isArray(value)||Object.keys(proof).length!==keys.length||keys.some(k=>!Object.hasOwn(proof,k))||proof.schemaVersion!=='cad-building-area-assembly-review.v1'||proof.sourceSha256!==sha||proof.scope!=='whole_source_non_block_horizontal_LINE_assembly'||!text(proof.nativeSnapshotId)||proof.nativeSnapshotId!==coverage.nativeSnapshotId||!text(proof.unitMetadataSnapshotId)||proof.unitMetadataSnapshotId!==record(coverage.areaUnitReview).unitSnapshotId||proof.unitMetadataSnapshotId!==record(coverage.sourceUnitReview).metadataSnapshotId||['roomInventoryComplete','professionalRoomAcceptance','quantityEligible'].some(k=>proof[k]!==false)||!Array.isArray(proof.reasonCodes)||proof.reasonCodes.some(v=>typeof v!=='string'||!v)||new Set(proof.reasonCodes).size!==proof.reasonCodes.length)return invalid();
  if(proof.status==='unavailable'){if(proof.outlineInventoryCompleteWithinDeclaredPolicy!==null||proof.nativeCoverage!==null||!proof.reasonCodes.includes('native_assembly_coverage_not_provided'))return invalid();}
  else if(proof.status==='available'){
    const native=record(proof.nativeCoverage),nativeKeys=['version','sourceSha256','scope','sourceGraphCompleteMeaning','faceTraversalCompletenessConservative','outlineInventoryCompleteWithinDeclaredPolicy','scopeCount','nonBlockLineRecordCount','excludedNonHorizontalLineRecordCount','scopes','roomInventoryComplete','professionalRoomAcceptance'];
    const hasMembership=Object.hasOwn(native,'sourceMembershipProjection');
    if(!proof.nativeCoverage||Object.keys(native).length!==nativeKeys.length+(hasMembership?1:0)||nativeKeys.some(k=>!Object.hasOwn(native,k))||native.version!=='native-LINE-assembly-coverage-v1'||native.sourceSha256!==sha||native.scope!=='non_block_horizontal_LINE_assembly_with_declared_geometry_policy'||native.sourceGraphCompleteMeaning!=='source_segment_input_only'||native.faceTraversalCompletenessConservative!==true||typeof proof.outlineInventoryCompleteWithinDeclaredPolicy!=='boolean'||native.outlineInventoryCompleteWithinDeclaredPolicy!==proof.outlineInventoryCompleteWithinDeclaredPolicy||native.roomInventoryComplete!==false||native.professionalRoomAcceptance!==false||!Array.isArray(native.scopes)||native.scopeCount!==native.scopes.length||['scopeCount','nonBlockLineRecordCount','excludedNonHorizontalLineRecordCount'].some(k=>!Number.isSafeInteger(native[k])||Number(native[k])<0))return invalid();
    if(hasMembership)reviewNativeSourceMembershipCoverage(native.sourceMembershipProjection);
    const counters=['assembledOutlineCount','directedGraphEdgesAvailable','directedGraphEdgesVisited','faceWalkCount','faceWalkEdgeLimit','faceWalkEdgeLimitHitCount','incompleteFaceWalkCount','sourceLineRecordCount','sourceSegmentLimit','sourceSegmentsAvailable','sourceSegmentsUsed','splitPieceCount','splitPieceLimit','syntheticClosureEdgeCount','syntheticClosureLimit'],flags=['faceOutputLimitApplied','faceTraversalComplete','outlineInventoryCompleteWithinDeclaredPolicy','sourceInputComplete','syntheticClosureLimitReached'];
    const boundaryWorkKeys=['boundaryValidationWorkChecks','boundaryValidationWorkLimit','boundaryValidationWorkLimitHitCount'],optionalCounters=['assemblyWorkChecks','assemblyWorkLimit','pendingCutLimit','boundaryVertexLimit','boundaryVertexLimitHitCount',...boundaryWorkKeys],optionalFlags=['assemblyWorkLimitReached','pendingCutLimitReached','splitPieceLimitReached'],scopeKeys=['containerName','planeElevationRaw',...counters,...flags,...optionalCounters,...optionalFlags],workKeys=['assemblyWorkChecks','assemblyWorkLimit','assemblyWorkLimitReached'];
    for(const value of native.scopes){const scope=record(value);if(Object.keys(scope).some(k=>!scopeKeys.includes(k))||typeof scope.containerName!=='string'||!scope.containerName||typeof scope.planeElevationRaw!=='number'||!Number.isFinite(scope.planeElevationRaw)||counters.some(k=>!Number.isSafeInteger(scope[k])||Number(scope[k])<0)||flags.some(k=>typeof scope[k]!=='boolean')||optionalCounters.some(k=>scope[k]!==undefined&&(!Number.isSafeInteger(scope[k])||Number(scope[k])<0))||optionalFlags.some(k=>scope[k]!==undefined&&typeof scope[k]!=='boolean'))return invalid();
      if(workKeys.some(k=>scope[k]!==undefined)&&workKeys.some(k=>scope[k]===undefined)||(scope.pendingCutLimit===undefined)!==(scope.pendingCutLimitReached===undefined))return invalid();
      if((scope.boundaryVertexLimit===undefined)!==(scope.boundaryVertexLimitHitCount===undefined)||scope.boundaryVertexLimit!==undefined&&(scope.boundaryVertexLimit===0||Number(scope.boundaryVertexLimitHitCount)>Number(scope.faceWalkCount)||Number(scope.boundaryVertexLimitHitCount)>0&&scope.outlineInventoryCompleteWithinDeclaredPolicy===true))return invalid();
      if(boundaryWorkKeys.some(k=>scope[k]!==undefined)&&(boundaryWorkKeys.some(k=>scope[k]===undefined)||scope.boundaryValidationWorkLimit===0||Number(scope.boundaryValidationWorkChecks)>Number(scope.boundaryValidationWorkLimit)||Number(scope.boundaryValidationWorkLimitHitCount)>Number(scope.faceWalkCount)||Number(scope.boundaryValidationWorkLimitHitCount)>0&&(scope.boundaryValidationWorkChecks!==scope.boundaryValidationWorkLimit||scope.outlineInventoryCompleteWithinDeclaredPolicy===true)))return invalid();
      if(Number(scope.syntheticClosureEdgeCount)>Number(scope.syntheticClosureLimit)||Number(scope.sourceSegmentsUsed)>Number(scope.sourceSegmentsAvailable)||scope.outlineInventoryCompleteWithinDeclaredPolicy===true&&(scope.sourceInputComplete!==true||scope.faceTraversalComplete!==true||scope.faceOutputLimitApplied===true||scope.syntheticClosureLimitReached===true||optionalFlags.some(k=>scope[k]===true)))return invalid();
    }
  }else return invalid();
  return proof as BuildingAreaAssemblyReview;
}
export type BuildingPage={items:BuildingItem[];offset:number;total:number;next:number|null;snapshot:string;resultId:string;resultSha256?:string;sourceSha256:string;intervalReview?:BuildingIntervalPage;sourceUnitReview?:BuildingSourceUnitReview;areaAssemblyReview?:BuildingAreaAssemblyReview};
const strings=(value:unknown):string[]=>Array.isArray(value)?value.filter((v):v is string=>typeof v==='string'):[];
function parsed(value:unknown):unknown{if(typeof value!=='string'||value.length>32768)throw Error('Invalid building quantity cell');return JSON.parse(value);}
const intervalError=():never=>{throw Error('Building quantity interval review changed');};
function exact(value:unknown,keys:string[]):Record<string,unknown>{const row=record(value);if(Object.keys(row).length!==keys.length||keys.some(key=>!Object.hasOwn(row,key)))intervalError();return row;}
const nullableRaw=(value:unknown):value is string|null=>value===null||typeof value==='string'&&value.length>0;
const instanceError=():never=>{throw Error('Source INSERT reference evidence changed');};
function sourceUnitReview(value:unknown):BuildingSourceUnitReview|undefined{
  if(value===undefined)return;
  const row=record(value),keys=['unitsCode','nativeInsUnits','unitSource','scaleToMeters','unitConflictDetected','engineeringScaleVerified','metadataSnapshotId'];
  if(Object.keys(row).length!==keys.length||keys.some(key=>!Object.hasOwn(row,key))||['unitsCode','nativeInsUnits'].some(key=>row[key]!==null&&(typeof row[key]!=='string'||!/^\d{1,3}$/u.test(row[key] as string)))
    ||!['unknown','insunits','project_source_override','project_default'].includes(text(row.unitSource))||row.scaleToMeters!==null&&(typeof row.scaleToMeters!=='string'||!/^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/iu.test(row.scaleToMeters)||Number(row.scaleToMeters)<=0||!Number.isFinite(Number(row.scaleToMeters)))
    ||typeof row.unitConflictDetected!=='boolean'||row.engineeringScaleVerified!==false||!text(row.metadataSnapshotId))throw Error('Building source unit review changed');
  return row as BuildingSourceUnitReview;
}
function readSourceSpecification(row:Record<string,unknown>,raw:Record<string,unknown>,scope:Record<string,unknown>,specification:Record<string,unknown>,sha:string,calculationCount:number):BuildingSpecificationReview{
  const fail=():never=>{throw Error('Source specification annotation evidence changed');},exact=(value:unknown,keys:string[])=>{const object=record(value);if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(object).length!==keys.length||keys.some(key=>!Object.hasOwn(object,key)))return fail();return object;};
  const review=exact(parsed(row.sourceSpecificationReviewJson),['schemaVersion','sourceSha256','sourceTable','sourceRowId','sourceSnapshotId','originalNativeRow','associationStatus','unitEvidence','quantityMeaning','professionalObjectIdentityConfirmed','quantityEligible','scopeAdditive']);
  const original=exact(review.originalNativeRow,['specId','drawingId','sourceEntityId','sourceHandle','layer','containerName','rawText','specKind','valuePrimary','valueSecondary','unit','methodVersion','evidenceJson']);
  const unit=exact(review.unitEvidence,['status','sourceDeclarationVerified','parsedUnit','drawingUnitApplied']);let evidence:Record<string,unknown>;try{evidence=record(JSON.parse(String(original.evidenceJson)));}catch{return fail();}
  const value=(key:string)=>original[key]||null,handles=parsed(row.sourceHandlesJson);
  if(Object.values(original).some(v=>typeof v!=='string')||review.schemaVersion!=='cad-source-specification-annotation-review.v1'||review.sourceSha256!==sha||review.sourceTable!=='annotation_specs'||review.sourceRowId!==row.sourceRowId||review.sourceSnapshotId!==row.sourceSnapshotId
    ||row.objectType!=='source_specification_annotation'||row.objectId!==row.sourceRowId||original.specId!==row.objectId||!/^cad-spec:[a-f0-9]{32}$/u.test(String(row.objectId))||original.drawingId!==`cad-drawing:${sha.slice(0,32)}`||!/^cad-entity:[a-f0-9]{32}$/u.test(String(original.sourceEntityId))
    ||!Array.isArray(handles)||handles.length!==1||handles[0]!==original.sourceHandle||!/^[a-f0-9]{1,32}$/iu.test(String(original.sourceHandle))||row.sourceLayer!==original.layer||row.label!==original.rawText
    ||evidence.sourceDrawingSha256!==sha||evidence.textEntityId!==original.sourceEntityId||evidence.textHandle!==original.sourceHandle||evidence.rawText!==original.rawText||evidence.methodVersion!==original.methodVersion
    ||review.associationStatus!=='not_evaluated'||review.quantityMeaning!=='source_specification_facts_not_components'||['professionalObjectIdentityConfirmed','quantityEligible','scopeAdditive'].some(key=>review[key]!==false||row[key]!=='false')
    ||calculationCount!==0||row.calculationStatus!=='needs_review'||row.approvedQuantity!==''||row.installationQuantity!==''||row.classificationStatus!==(typeof evidence.classificationStatus==='string'?evidence.classificationStatus:'source_specification_observation')
    ||Object.keys(scope).length!==3||scope.containerType!=='not_established'||scope.containerName!==original.containerName||scope.quantityScope!=='source_specification_annotation'
    ||Object.keys(raw).length!==3||raw.specificationPrimary!==value('valuePrimary')||raw.specificationSecondary!==value('valueSecondary')||raw.parsedSpecificationUnit!==value('unit')
    ||Object.keys(specification).length!==4||specification.kind!==original.specKind||specification.primary!==value('valuePrimary')||specification.secondary!==value('valueSecondary')||specification.unit!==value('unit')
    ||unit.status!==(typeof evidence.unitEvidence==='string'?evidence.unitEvidence:'not_reported_by_native')||unit.sourceDeclarationVerified!==(evidence.unitExplicitlyDeclared===true)||unit.parsedUnit!==value('unit')||unit.drawingUnitApplied!==false)return fail();
  return review as BuildingSpecificationReview;
}
const instanceObject=(value:unknown):Record<string,unknown>=>{if(!value||typeof value!=='object'||Array.isArray(value))return instanceError();return value as Record<string,unknown>;};
function instanceExact(value:unknown,keys:string[]){const row=instanceObject(value);if(Object.keys(row).length!==keys.length||keys.some(key=>!Object.hasOwn(row,key)))return instanceError();return row;}
function sourceReferencedDefinition(geometry:Record<string,unknown>,identity:Record<string,unknown>,sha:string):BuildingReferencedDefinition|undefined{
  if(!Object.hasOwn(geometry,'sourceReferencedDefinitionEvidence'))return;
  const e=instanceExact(geometry.sourceReferencedDefinitionEvidence,['schemaVersion','status','sourceSha256','drawingId','parent','member','directSourceMemberCount','targetDirectInsertCount','relationshipMeaning','methodVersion','dimensionsInferredFromName','physicalObjectIdentityConfirmed','quantityEligible']);
  const parent=instanceExact(e.parent,['entityId','handle','ownerBlockRecordHandle','containerType','containerName','blockName','blockRecordHandle']),member=instanceExact(e.member,['entityId','handle','ownerBlockRecordHandle','containerType','containerName','layer','blockName','blockRecordHandle']);
  const bounded=(v:unknown):v is string=>typeof v==='string'&&v.length<=4096,handle=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{1,32}$/iu.test(v)&&!/^0+$/u.test(v),sameHandle=(a:unknown,b:unknown)=>handle(a)&&handle(b)&&a.toUpperCase()===b.toUpperCase();
  if(e.schemaVersion!=='cad-source-referenced-definition.v1'||e.status!=='resolved'||e.sourceSha256!==sha||e.drawingId!==identity.drawingId||e.drawingId!==`cad-drawing:${sha.slice(0,32)}`
    ||e.directSourceMemberCount!=='1'||e.targetDirectInsertCount!=='0'||e.relationshipMeaning!=='literal_single_direct_source_INSERT_member'||e.methodVersion!=='source-single-child-insert-reference-v1'
    ||e.dimensionsInferredFromName!==false||e.physicalObjectIdentityConfirmed!==false||e.quantityEligible!==false
    ||Object.values(parent).some(v=>!bounded(v))||Object.values(member).some(v=>!bounded(v))
    ||!/^cad-entity:[a-f0-9]{32}$/u.test(text(parent.entityId))||!/^cad-entity:[a-f0-9]{32}$/u.test(text(member.entityId))||parent.entityId!==identity.entityId||member.entityId===parent.entityId
    ||!sameHandle(parent.handle,identity.handle)||!sameHandle(parent.ownerBlockRecordHandle,identity.ownerHandle)||!handle(parent.blockRecordHandle)||!handle(member.handle)||!handle(member.blockRecordHandle)
    ||sameHandle(member.handle,parent.handle)||sameHandle(member.blockRecordHandle,parent.blockRecordHandle)||!sameHandle(member.ownerBlockRecordHandle,parent.blockRecordHandle)
    ||parent.containerType!=='layout'||parent.containerName!==identity.containerName||!text(parent.containerName)||parent.blockName!==geometry.name||!text(parent.blockName)
    ||member.containerType!=='block'||member.containerName!==parent.blockName||!text(member.blockName)||member.blockName===parent.blockName)return instanceError();
  return e as BuildingReferencedDefinition;
}
function sourceAuthoredName(geometry:Record<string,unknown>,rawName:string,sha:string):string|null{
  if(!Object.hasOwn(geometry,'sourceBlockNameEvidence'))return null;
  const e=instanceExact(geometry.sourceBlockNameEvidence,['schemaVersion','sourceSha256','drawingId','sourceBlockName','sourceBlockRecordHandle','status','reason','authoredName','authoredBlockRecordHandle','references','method','relationshipMeaning','dimensionsInferredFromName','quantityEligible']);
  const bounded=(value:unknown):value is string=>typeof value==='string'&&value.length<=4096,nullable=(value:unknown)=>value===null||bounded(value),handle=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{1,32}$/iu.test(value)&&!/^0+$/u.test(value);
  if(e.schemaVersion!=='cad-source-block-authored-name.v1'||e.sourceSha256!==sha||e.drawingId!==`cad-drawing:${sha.slice(0,32)}`||e.sourceBlockName!==rawName||!nullable(e.sourceBlockRecordHandle)||!nullable(e.authoredName)||!nullable(e.authoredBlockRecordHandle)||e.method!=='canonical_BLOCK_RECORD_AcDbBlockRepBTag_1005'||e.relationshipMeaning!=='source_name_alias_only'||e.dimensionsInferredFromName!==false||e.quantityEligible!==false||!Array.isArray(e.references)||e.references.length>16)return instanceError();
  const references=e.references.map(value=>{const r=instanceExact(value,['sourceBlockRecordHandle','sourceBlockName','targetBlockRecordHandle']);if(!Object.values(r).every(bounded))return instanceError();return r;});
  if(e.status==='unresolved'){
    if(e.authoredName!==null||e.authoredBlockRecordHandle!==null||!['invalid_source_identity','ambiguous_source_identity','invalid_reference','ambiguous_reference','dangling_reference','cyclic_reference','reference_depth_limit','target_name_unresolved','inventory_budget_exceeded'].includes(text(e.reason)))return instanceError();return null;
  }
  if(e.status!=='resolved'||e.reason!==null||!handle(e.sourceBlockRecordHandle)||!handle(e.authoredBlockRecordHandle)||!bounded(e.authoredName)||!e.authoredName)return instanceError();
  if(!references.length){if(e.sourceBlockRecordHandle!==e.authoredBlockRecordHandle||e.authoredName!==rawName)return instanceError();return null;}
  const seen=new Set<string>([e.sourceBlockRecordHandle]);let prior=e.sourceBlockRecordHandle;
  for(const[index,r]of references.entries()){
    if(!handle(r.sourceBlockRecordHandle)||!handle(r.targetBlockRecordHandle)||r.sourceBlockRecordHandle!==prior||seen.has(r.targetBlockRecordHandle)||index===0&&r.sourceBlockName!==rawName)return instanceError();seen.add(r.targetBlockRecordHandle);prior=r.targetBlockRecordHandle;
  }
  if(prior!==e.authoredBlockRecordHandle)return instanceError();
  return e.authoredName===rawName?null:e.authoredName;
}
const sourceSymbolReviews=[
  ['fireSymbolReview',['explicit_block_name_and_fire_layer','explicit_block_name_and_fire_alarm_layer']],
  ['electricalSymbolReview',['explicit_block_name_and_electrical_layer']],
  ['plumbingSymbolReview',['explicit_block_name_and_plumbing_layer','explicit_block_name_and_architectural_fixture_layer']],
  ['hvacSymbolReview',['explicit_block_name_and_hvac_layer']],
  ['structuralSymbolReview',['explicit_block_name_and_structural_layer']],
] as const;
const instanceEnrichments=['declaredOpeningAttributes','openingNoteReview','openingScheduleReview','openingAreaReview','equipmentScheduleReview','buswayRunReview',...sourceSymbolReviews.map(([field])=>field)];
const sprinklerDrawingFamilies=new Set(['sprinkler_pendent','sprinkler_upright','sprinkler_sidewall',
  'sprinkler_concealed','sprinkler_concealed_pendent','sprinkler_concealed_sidewall']);
export function buildingSourceSymbol(review:Record<string,unknown>){
  const matches=sourceSymbolReviews.filter(([field])=>Object.hasOwn(review,field));
  if(!matches.length)return;
  if(matches.length!==1)return instanceError();
  const [field,bases]=matches[0]!,symbol=instanceObject(review[field]);
  const family=text(symbol.family),quantity=text(symbol.sourceSymbolCount),count=Number(quantity);
  if(!/^[a-z][a-z_]{1,79}$/u.test(family)||!/^[1-9]\d{0,15}$/u.test(quantity)||!Number.isSafeInteger(count)||
    (count>1?symbol.sourceCountBasis!=='verified_array_placements':symbol.sourceCountBasis!==undefined)||symbol.sourceTable!=='quantity_primitives'||
    !(bases as readonly string[]).includes(text(symbol.basis))||symbol.physicalObjectIdentityConfirmed!==false||symbol.quantityEligible!==false||
    ['sourceRowId','sourceSnapshotId','layerSnapshotId'].some(key=>!text(symbol[key])))return instanceError();
  const authoredBlockName=Object.hasOwn(symbol,'authoredBlockName')?text(symbol.authoredBlockName):undefined;
  if(authoredBlockName!==undefined&&(!authoredBlockName||authoredBlockName.startsWith('*')))return instanceError();
  const sourceBlockTag=Object.hasOwn(symbol,'sourceBlockTag')?text(symbol.sourceBlockTag):undefined;
  if(sourceBlockTag!==undefined&&!/^(?:[A-Z]{1,6}[-_]?\d{1,6}[A-Z]?|\d{1,6})$/u.test(sourceBlockTag))return instanceError();
  const sourceBlockVariant=Object.hasOwn(symbol,'sourceBlockVariant')?text(symbol.sourceBlockVariant):undefined;
  const pipeNominalVariant=field==='plumbingSymbolReview'&&sourceBlockVariant!==undefined&&isCadPipeNominalBlockVariant(sourceBlockVariant);
  if(sourceBlockVariant!==undefined&&(sourceBlockTag!==undefined||!(pipeNominalVariant||/^[1-9]\d{0,5}(?:[X×][1-9]\d{0,5}){0,2}$/u.test(sourceBlockVariant))))return instanceError();
  const nestedSource=Object.hasOwn(symbol,'nestedSource')?
    instanceExact(symbol.nestedSource,['memberEntityId','memberHandle','effectiveLayer','rootLayerSnapshotId']):undefined;
  if(nestedSource&&(authoredBlockName||Object.values(nestedSource).some(value=>!text(value))))return instanceError();
  let drawingFamily=family;
  if(field==='fireSymbolReview'&&family==='sprinkler_head'&&symbol.sprinklerTypeReview!==undefined){
    const sprinklerType=instanceObject(symbol.sprinklerTypeReview);
    const declaredFamily=text(sprinklerType.drawingFamily);
    if(sprinklerType.status==='declared'&&sprinklerDrawingFamilies.has(declaredFamily))drawingFamily=declaredFamily;
  }
  return {family,drawingFamily,count,sourceRowId:text(symbol.sourceRowId),authoredBlockName,nestedSource,sourceBlockTag,sourceBlockVariant};
}
const insertCalculationScopes:Readonly<Record<string,readonly string[]>>={
  'opening.rectangular_area':['source_declared_rectangular_opening'],
  'column.rectangular_volume':['source_declared_rectangular_column_dimensions'],
  'column.circular_solid_volume':['source_declared_circular_column_dimensions'],
  'column.circular_hollow_volume':['source_declared_circular_column_dimensions'],
  'foundation.rectangular_volume':['source_declared_isolated_footing_dimensions','source_declared_pile_cap_dimensions'],
  'pile.rectangular_solid_volume':['source_declared_pile_dimensions'],
  'pile.square_solid_volume':['source_declared_pile_dimensions'],
  'pile.circular_solid_volume':['source_declared_pile_dimensions'],
  'pile.circular_hollow_volume':['source_declared_pile_dimensions'],
};
function scheduleRowTargetsModel(row:Record<string,unknown>){
  if(row.targetLayout!==undefined)return record(row.targetLayout).declaredValue==='Model'&&!!text(row.sourceLayout);
  return row.sourceLayout===undefined||row.sourceLayout==='Model';
}
function validateOpeningScheduleInputs(review:Record<string,unknown>,calculation:QuantityCalculation,sha:string){
  const schedule=record(review.openingScheduleReview);
  if(schedule.status==='conflicting_dimensions'||schedule.status==='incomplete_dimensions'||schedule.status==='search_incomplete')return instanceError();
  const attributes=record(review.declaredOpeningAttributes);
  for(const [axis,field] of [['width','openingWidth'],['height','openingHeight']] as const){
    const fact=record(calculation.inputs[field]),witness=record(fact.witness);
    if(witness.table!=='entities')continue;
    if(schedule.schemaVersion!=='cad-opening-mark-schedule-review.v1'||schedule.status!=='matched_schedule_candidates'||
      schedule.quantityEligible!==false||schedule.sourceSha256!==sha||witness.sourceSha256!==sha||
      !text(schedule.sourceEntitySnapshotId)||witness.snapshotId!==schedule.sourceEntitySnapshotId)return instanceError();
    const matching=records(schedule.rows).some(row=>{
      const cell=record(record(row.dimensions)[axis]),{column,cellIndex}=cell;
      const familySource=record(row.familySource);
      return scheduleRowTargetsModel(row)&&row.entityId===witness.rowId&&row.family===attributes.family&&row.mark===attributes.mark&&
        typeof row.row==='number'&&Number.isSafeInteger(row.row)&&row.row>=3&&
        typeof row.columnCount==='number'&&Number.isSafeInteger(row.columnCount)&&row.columnCount>=1&&
        (row.familySource===undefined||familySource.family===row.family&&!!text(familySource.rawText)&&
          typeof familySource.column==='number'&&Number.isSafeInteger(familySource.column)&&familySource.column>=1&&familySource.column<=row.columnCount)&&
        typeof column==='number'&&Number.isSafeInteger(column)&&column>=1&&column<=row.columnCount&&
        cellIndex===(row.row-1)*row.columnCount+column-1&&witness.field===`sourceTableLiteralCells.cells[${cellIndex}]`&&
        cell.declaredValue===fact.value&&cell.canonicalUnit===fact.unit;
    });
    if(!matching)return instanceError();
  }
}
function validateFoundationScheduleInputs(schedule:Record<string,unknown>,review:Record<string,unknown>,
  calculation:QuantityCalculation,sha:string,family:string){
  const mark=record(schedule.markSource),source=records(schedule.rows)[0];
  if(calculation.ruleId!=='foundation.rectangular_volume'||schedule.schemaVersion!=='cad-foundation-mark-schedule-review.v1'||
    schedule.status!=='matched_schedule_row'||schedule.sourceSha256!==sha||schedule.family!==family||schedule.quantityEligible!==false||
    !text(schedule.sourceEntitySnapshotId)||schedule.matchCount!==1||records(schedule.rows).length!==1||!source||
    !/^[A-Z]{1,8}-?\d{1,6}[A-Z]?$/u.test(text(schedule.mark))||text(mark.value).trim().toUpperCase()!==schedule.mark||
    record(review.attributes)[text(mark.tag)]!==mark.value||!records(review.attributeEvidence).some(entry=>
      entry.tag===mark.tag&&entry.attributeEntityId===mark.attributeEntityId&&entry.attributeHandle===mark.attributeHandle&&entry.value===mark.value)||
    !scheduleRowTargetsModel(source)||!text(source.layerSnapshotId)||
    !/^cad-entity:[a-f0-9]{32}$/u.test(text(source.entityId))||!/^[a-f0-9]{1,32}$/iu.test(text(source.handle))||
    text(record(source.mark).declaredValue).toUpperCase()!==schedule.mark||!text(record(source.profile).declaredValue)||
    typeof source.row!=='number'||!Number.isSafeInteger(source.row)||source.row<3||
    typeof source.columnCount!=='number'||!Number.isSafeInteger(source.columnCount)||source.columnCount<1)return instanceError();
  if(source.foundationFamily!==undefined){
    const layoutType=record(source.foundationFamily);
    if(layoutType.family!==family||!text(layoutType.rawText).trim()||typeof layoutType.column!=='number'||
      !Number.isSafeInteger(layoutType.column)||layoutType.column<1||layoutType.column>source.columnCount)return instanceError();
  }
  const dimensions=record(source.dimensions);
  const length=record(dimensions.planLength),width=record(dimensions.planWidth);
  if(length.column===width.column){
    const sides=text(length.rawText).trim().split(/\s*[x×]\s*/iu);
    const lengthPart=record(length.valuePart),widthPart=record(width.valuePart);
    const a=lengthPart.index,b=widthPart.index;
    if(sides.length!==2||length.rawText!==width.rawText||
      !(a===0&&b===1||a===1&&b===0)||sides[a]!==lengthPart.rawText||sides[b]!==widthPart.rawText)return instanceError();
  }else if(length.valuePart!==undefined||width.valuePart!==undefined)return instanceError();
  for(const field of ['planLength','planWidth','thickness']){
    const fact=record(calculation.inputs[field]),witness=record(fact.witness);
    const cell=record(dimensions[field]),{column,cellIndex}=cell;
    if(typeof column!=='number'||!Number.isSafeInteger(column)||column<1||column>source.columnCount||
      cellIndex!==(source.row-1)*source.columnCount+column-1||witness.field!==`sourceTableLiteralCells.cells[${cellIndex}]`||
      witness.kind!=='source_annotation'||witness.table!=='entities'||witness.rowId!==source.entityId||
      witness.sourceSha256!==sha||witness.snapshotId!==schedule.sourceEntitySnapshotId||
      cell.declaredValue!==fact.value||cell.canonicalUnit!==fact.unit)return instanceError();
  }
}
function validateBuswayRun(review:Record<string,unknown>,attributes:Record<string,unknown>,sha:string,
  symbol:ReturnType<typeof buildingSourceSymbol>){
  const link=instanceObject(review.buswayRunReview),status=text(link.status);
  const needsMark=!['run_mark_missing','run_mark_unverified'].includes(status);
  const count=link.matchCount;
  if(!symbol||!symbol.family.startsWith('busway_')||!Object.hasOwn(review,'electricalSymbolReview')||
    link.schemaVersion!=='cad-busway-accessory-run-review.v1'||link.sourceSha256!==sha||link.family!==symbol.family||
    link.associationBasis!=='owned_run_mark_matches_same_layout_centerline_mark'||link.physicalRouteAssociationConfirmed!==false||
    link.quantityEligible!==false||!['matched_run','run_mark_missing','run_mark_unverified','run_not_found','ambiguous_run_mark',
      'run_geometry_unverified','run_search_incomplete'].includes(status)||typeof count!=='number'||!Number.isSafeInteger(count)||count<0||
    !Array.isArray(link.runs)||link.runs.length!==Math.min(count,4))return instanceError();
  if(needsMark){
    const mark=record(link.markSource);
    if(symbol.nestedSource||!/^[A-Z]{1,6}-?[0-9]{1,6}[A-Z]?$/u.test(text(link.mark))||
      text(mark.value).trim().toUpperCase()!==link.mark||attributes[text(mark.tag)]!==mark.value||
      !records(review.attributeEvidence).some(entry=>entry.tag===mark.tag&&entry.attributeEntityId===mark.attributeEntityId&&
        entry.attributeHandle===mark.attributeHandle&&entry.value===mark.value))return instanceError();
  }else if(link.mark!==undefined||link.markSource!==undefined)return instanceError();
  if((status==='matched_run'||status==='run_geometry_unverified')?count!==1:
    status==='ambiguous_run_mark'?count<2:count!==0)return instanceError();
  if(needsMark&&status!=='run_search_incomplete'?!text(link.sourceLayerSnapshotId):link.sourceLayerSnapshotId!==undefined)return instanceError();
  const handles=new Set<string>(),layers=new Set<string>();
  for(const entry of link.runs){
    const run=instanceObject(entry),layer=text(run.sourceLayer),total=run.sourceEntityCount,segments=run.segmentCount;
    if(!layer||layers.has(layer)||typeof total!=='number'||!Number.isSafeInteger(total)||total<1||
      typeof segments!=='number'||!Number.isSafeInteger(segments)||segments<0||segments>total||
      !Array.isArray(run.segments)||run.segments.length!==Math.min(segments,8)||status==='matched_run'&&total!==segments)return instanceError();
    layers.add(layer);
    for(const detail of run.segments){
      const segment=instanceObject(detail),handle=text(segment.sourceHandle),geometry=text(segment.geometryStatus);
      if(!/^[a-f0-9]{1,32}$/iu.test(handle)||handles.has(handle)||!/^cad-entity:[a-f0-9]{32}$/u.test(text(segment.sourceEntityId))||
        !text(segment.geometrySnapshotId)||!text(segment.ledgerSnapshotId)||
        !['measured','geometry_unverified','units_unverified','overlap'].includes(geometry)||status==='matched_run'&&geometry!=='measured'||
        (geometry==='measured'?typeof segment.measuredLengthM!=='number'||!Number.isFinite(segment.measuredLengthM)||segment.measuredLengthM<=0:
          segment.measuredLengthM!==null))return instanceError();
      handles.add(handle);
    }
  }
}
function readSourceInstance(row:Record<string,unknown>,raw:Record<string,unknown>,scope:Record<string,unknown>,sha:string,calculations:QuantityCalculation[]){
  const source=instanceObject(parsed(row.sourceInstanceReviewJson));
  const enrichments=instanceEnrichments.filter(key=>Object.hasOwn(source,key));
  for(const key of enrichments)instanceObject(source[key]);
  const review=instanceExact(source,['schemaVersion','sourceSha256','sourceTable','sourceRowId','sourceSnapshotId','identity','sourceName','nameStatus','attributes','attributeEvidence','sourceGroups','sourceGeometryJson','rawTransform','unitEvidence','sourceSnapshots','quantityMeaning','dimensionsInferredFromName','nestedDefinitionsExpanded','declaredArraysExpanded','physicalObjectIdentityConfirmed','professionalObjectIdentityConfirmed','quantityEligible','scopeAdditive',...enrichments]);
  const identity=instanceExact(review.identity,['drawingId','entityId','handle','ownerHandle','containerType','containerName','layer']),snapshots=instanceExact(review.sourceSnapshots,['entitiesSnapshotId','insertsSnapshotId','unitSnapshotId']);
  if(review.schemaVersion!=='cad-source-insert-reference-review.v1'||review.sourceSha256!==sha||review.sourceTable!=='inserts'||review.sourceRowId!==row.sourceRowId||review.sourceSnapshotId!==row.sourceSnapshotId
    ||row.objectType!=='source_insert_reference'||row.objectId!==row.sourceRowId||!/^cad-entity:[a-f0-9]{32}$/u.test(text(row.objectId))||calculations.length>1
    ||['quantityEligible','professionalObjectIdentityConfirmed','scopeAdditive'].some(key=>row[key]!=='false')||row.approvedQuantity!==''||row.installationQuantity!==''||row.calculationStatus!==(calculations[0]?.status??'needs_review')
    ||review.quantityMeaning!=='source_reference_ledger'||['dimensionsInferredFromName','nestedDefinitionsExpanded','declaredArraysExpanded','physicalObjectIdentityConfirmed','professionalObjectIdentityConfirmed','quantityEligible','scopeAdditive'].some(key=>review[key]!==false)
    ||Object.values(identity).some(value=>typeof value!=='string')||identity.drawingId!==`cad-drawing:${sha.slice(0,32)}`||identity.entityId!==row.objectId||identity.containerType!=='layout'||!text(identity.containerName)||identity.layer!==row.sourceLayer
    ||!/^[a-f0-9]{1,32}$/iu.test(text(identity.handle))||Object.values(snapshots).some(value=>typeof value!=='string'||!value)||snapshots.insertsSnapshotId!==row.sourceSnapshotId
    ||Object.keys(scope).length!==3||scope.containerType!=='layout'||scope.containerName!==identity.containerName||scope.quantityScope!=='top_level_source_insert_reference')return instanceError();
  const handles=parsed(row.sourceHandlesJson);if(!Array.isArray(handles)||handles.length!==1||handles[0]!==identity.handle)return instanceError();
  if(typeof review.sourceName!=='string'||review.sourceName.length>4096||review.nameStatus!==(review.sourceName===''?'unnamed_unresolved':review.sourceName.startsWith('*')?'anonymous_unresolved':'source_named')
    ||row.classificationStatus!==(review.nameStatus==='source_named'?'source_named_reference':'unresolved_source_reference')||row.label!==(review.sourceName||`INSERT · ${identity.handle}`))return instanceError();
  const attributes=instanceObject(review.attributes);if(Object.values(attributes).some(value=>typeof value!=='string')||[review.attributeEvidence,review.sourceGroups].some(value=>!Array.isArray(value)||value.some(item=>!item||typeof item!=='object'||Array.isArray(item))))return instanceError();
  if((review.sourceGroups as Record<string,unknown>[]).some(value=>Object.hasOwn(value,'sourceSha256')&&value.sourceSha256!==sha))return instanceError();
  const transform=instanceExact(review.rawTransform,['insertX','insertY','insertZ','scaleX','scaleY','scaleZ','rotation','rowCount','columnCount']);
  const scalar=(value:unknown):value is string=>typeof value==='string'&&value.length<=128&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/iu.test(value)&&Number.isFinite(Number(value));
  if(['insertX','insertY','insertZ','scaleX','scaleY','scaleZ','rotation'].some(key=>!scalar(transform[key]))||['rowCount','columnCount'].some(key=>typeof transform[key]!=='string'||!/^\d{1,10}$/u.test(transform[key] as string)))return instanceError();
  const rows=BigInt(transform.rowCount as string),columns=BigInt(transform.columnCount as string);if(rows<1n||columns<1n||rows>4294967295n||columns>4294967295n)return instanceError();
  const symbol=buildingSourceSymbol(review),calculation=calculations[0];
  if(review.buswayRunReview)validateBuswayRun(review,attributes,sha,symbol);
  if(review.equipmentScheduleReview){
    const schedule=instanceObject(review.equipmentScheduleReview),mark=instanceObject(schedule.markSource);
    const markKey=readCadEquipmentScheduleMark(text(mark.value));
    if(!symbol||symbol.nestedSource||symbol.count!==1||schedule.schemaVersion!=='cad-equipment-mark-schedule-review.v1'||
      schedule.sourceSha256!==sha||!text(schedule.sourceEntitySnapshotId)||schedule.scheduleCountIncludedInDrawingQuantity!==false||
      schedule.quantityEligible!==false||schedule.physicalEquipmentIdentityConfirmed!==false||
      !markKey||markKey!==schedule.mark||
      attributes[text(mark.tag)]!==mark.value||!records(review.attributeEvidence).some(entry=>
        entry.attributeEntityId===mark.attributeEntityId&&entry.attributeHandle===mark.attributeHandle&&entry.value===mark.value)||
      !['matched_schedule_candidates','conflicting_declarations','incomplete_declarations','search_incomplete'].includes(text(schedule.status))||
      typeof schedule.matchCount!=='number'||!Number.isSafeInteger(schedule.matchCount)||schedule.matchCount<0||
      !Array.isArray(schedule.rows)||schedule.rows.length!==Math.min(schedule.matchCount,6))return instanceError();
    for(const entry of schedule.rows){
      const source=instanceObject(entry);
      const tag=record(source.mark),model=record(source.model),count=record(source.declaredCount);
      if(!/^cad-entity:[a-f0-9]{32}$/u.test(text(source.entityId))||!/^[a-f0-9]{1,32}$/iu.test(text(source.handle))||
        !text(source.layerSnapshotId)||typeof source.row!=='number'||!Number.isSafeInteger(source.row)||source.row<3||
        readCadEquipmentScheduleMark(text(tag.declaredValue))!==markKey||!scheduleRowTargetsModel(source)||
        schedule.status==='matched_schedule_candidates'&&!text(model.declaredValue)||
        source.declaredCount!==undefined&&!/^[1-9]\d{0,6}$/u.test(text(count.declaredValue)))return instanceError();
    }
  }
  if((symbol||calculation)&&identity.containerName!=='Model'||calculation&&(rows!==1n||columns!==1n)||
    symbol&&BigInt(symbol.count)!==rows*columns)return instanceError();
  if(calculation){
    if(symbol?.nestedSource)return instanceError();
    if(calculation.ruleId==='opening.rectangular_area'){
      const area=instanceObject(review.openingAreaReview);
      if(symbol||area.status!==calculation.status||area.hostWallOwnershipConfirmed!==false||calculation.unit!=='m2')return instanceError();
      validateOpeningScheduleInputs(review,calculation,sha);
    }else{
      const structural=instanceObject(review.structuralSymbolReview);
      const volume=instanceObject(structural.columnVolumeReview??structural.foundationVolumeReview??structural.pileVolumeReview);
      if(!symbol||volume.status!==calculation.status||calculation.unit!=='m3')return instanceError();
      if(volume.scheduleReview!==undefined)validateFoundationScheduleInputs(instanceObject(volume.scheduleReview),review,calculation,sha,symbol.family);
      else if(calculation.ruleId==='foundation.rectangular_volume'&&
        Object.values(calculation.inputs).some(fact=>record(record(fact).witness).table==='entities'))return instanceError();
    }
  }
  instanceExact(raw,['sourceReferenceCount','declaredArrayCount','unitSource']);if(raw.sourceReferenceCount!=='1'||raw.declaredArrayCount!==(rows*columns).toString())return instanceError();
  const unit=instanceExact(review.unitEvidence,['metadataTable','metadataSnapshotId','unitsCode','nativeInsUnits','unitSource','inferredScaleToMeters','declaredScaleToMeters','unitConflictDetected','unitConflictReason']);
  if(unit.metadataTable!=='drawings'||unit.metadataSnapshotId!==snapshots.unitSnapshotId||!['insunits','project_source_override','project_default','unknown'].includes(text(unit.unitSource))||raw.unitSource!==unit.unitSource
    ||[unit.unitsCode,unit.nativeInsUnits].some(value=>!scalar(value)||!Number.isSafeInteger(Number(value))||Number(value)<0)||typeof unit.unitConflictDetected!=='boolean'||typeof unit.unitConflictReason!=='string'
    ||[unit.inferredScaleToMeters,unit.declaredScaleToMeters].some(value=>value!==''&&(!scalar(value)||Number(value)<0))||unit.unitSource!=='unknown'&&(!scalar(unit.inferredScaleToMeters)||Number(unit.inferredScaleToMeters)<=0))return instanceError();
  const geometry=instanceObject(parsed(review.sourceGeometryJson)),vector=(value:unknown):value is number[]=>Array.isArray(value)&&value.length===3&&value.every(n=>typeof n==='number'&&Number.isFinite(n));
  if(geometry.type!=='INSERT'||geometry.name!==review.sourceName||geometry.insertCoordinateSpace!=='source_ocs'||!vector(geometry.insert)||!vector(geometry.scale)||!vector(geometry.extrusion)||geometry.extrusion.every(n=>n===0)
    ||geometry.rowCount!==Number(rows)||geometry.columnCount!==Number(columns)||['rotation','rowSpacing','columnSpacing'].some(key=>typeof geometry[key]!=='number'||!Number.isFinite(geometry[key]))
    ||Number(transform.rotation)!==geometry.rotation||['insertX','insertY','insertZ'].some((key,index)=>Number(transform[key])!==(geometry.insert as number[])[index])||['scaleX','scaleY','scaleZ'].some((key,index)=>Number(transform[key])!==(geometry.scale as number[])[index]))return instanceError();
  if(symbol&&(rows>1n&&geometry.rowSpacing===0||columns>1n&&geometry.columnSpacing===0))return instanceError();
  const authoredName=sourceAuthoredName(geometry,review.sourceName,sha);
  if(symbol?.authoredBlockName!==undefined&&symbol.authoredBlockName!==authoredName)return instanceError();
  const referencedDefinition=sourceReferencedDefinition(geometry,identity,sha),nested=symbol?.nestedSource;
  if(nested&&(!referencedDefinition||nested.memberEntityId!==referencedDefinition.member.entityId||
    nested.memberHandle!==referencedDefinition.member.handle||
    nested.effectiveLayer!==(referencedDefinition.member.layer==='0'?identity.layer:referencedDefinition.member.layer)))return instanceError();
  const suffix=symbol?.sourceBlockTag??symbol?.sourceBlockVariant;
  if(suffix){
    const sourceName=(nested?referencedDefinition!.member.blockName:authoredName??review.sourceName).normalize('NFKC').trim().toUpperCase();
    const suffixStart=sourceName.length-suffix.length;
    if(suffixStart<1||!sourceName.endsWith(suffix)||!/^[ \t._\-#号]$/u.test(sourceName[suffixStart-1]!))return instanceError();
  }
  return {review,referencedDefinition};
}
/** A proven source alias is an additional name, never a change to row/group/quantity identity. */
export function buildingSourceAuthoredName(item:BuildingItem):string|null{const r=item.sourceInstanceReview;if(!r)return null;return sourceAuthoredName(instanceObject(parsed(r.sourceGeometryJson)),text(r.sourceName),item.sourceSha256);}
function readIntervalRow(row:Record<string,unknown>){
  const columns=['targetEntityId','targetHandle','nativeIntervalJson','nativeScopeJson','intervalReviewJson'];if(!columns.some(key=>Object.hasOwn(row,key)))return{};
  if(columns.some(key=>!Object.hasOwn(row,key))||typeof row.targetEntityId!=='string'||typeof row.targetHandle!=='string')return intervalError();
  const review=exact(parsed(row.intervalReviewJson),['status','duplicateSourceRow','repeatedSameSpecification','conflictingSpecifications','nativeDecimalDifference','nativeMinusEndpointRaw','targetRunSelectionComplete','targetIntervalCoverageComplete']);
  if(!['selection_only','repeated_same_specification','conflicting_specifications','native_decimal_difference','blocked_target'].includes(String(review.status))
    ||['duplicateSourceRow','repeatedSameSpecification','conflictingSpecifications','nativeDecimalDifference','targetRunSelectionComplete','targetIntervalCoverageComplete'].some(key=>typeof review[key]!=='boolean')||!nullableRaw(review.nativeMinusEndpointRaw)
    ||review.status==='repeated_same_specification'&&!review.repeatedSameSpecification||review.status==='conflicting_specifications'&&!review.conflictingSpecifications||review.status==='native_decimal_difference'&&!review.nativeDecimalDifference)return intervalError();
  const interval=exact(parsed(row.nativeIntervalJson),['startStationRaw','endStationRaw','targetLengthRaw','runIndex','runCount','rowKind','disposition']);
  if(!nullableRaw(interval.startStationRaw)||!nullableRaw(interval.endStationRaw)||typeof interval.targetLengthRaw!=='string'||!interval.targetLengthRaw||!nullableRaw(interval.runIndex)||!nullableRaw(interval.runCount)||typeof interval.rowKind!=='string'||typeof interval.disposition!=='string'
    ||review.status!=='blocked_target'&&(interval.startStationRaw===null||interval.endStationRaw===null||interval.runIndex===null||interval.runCount===null||!row.targetEntityId))return intervalError();
  if([interval.runIndex,interval.runCount].some(value=>value!==null&&!/^[1-9]\d*$/u.test(value as string)))return intervalError();
  const rawScope=parsed(row.nativeScopeJson),nativeScope=rawScope===null?null:exact(rawScope,['containerType','containerName','quantityScope']);
  if(nativeScope&&Object.values(nativeScope).some(value=>!nullableRaw(value)))return intervalError();
  return{targetEntityId:row.targetEntityId,targetHandle:row.targetHandle,nativeInterval:interval as BuildingNativeInterval,nativeScope:nativeScope as BuildingNativeScope|null,intervalReview:review as BuildingIntervalReview};
}
function readIntervalPage(value:unknown,offset:number,length:number,total:number):BuildingIntervalPage|undefined{
  if(value===undefined)return undefined;const page=exact(value,['schemaVersion','scope','unit','selection','targetCount','targets','scopeAdditive']),selection=exact(page.selection,['offset','returnedRows','totalRows','complete']);
  if(page.schemaVersion!=='cad-building-quantity-interval-page.v1'||page.scope!=='selected_native_page'||page.unit!=='raw'||page.scopeAdditive!==false||selection.offset!==offset||selection.returnedRows!==length||selection.totalRows!==total||typeof selection.complete!=='boolean'
    ||selection.complete&&(offset!==0||length!==total)||!Array.isArray(page.targets)||page.targetCount!==page.targets.length||page.targets.length>length)return intervalError();
  const targets=page.targets.map(value=>{const target=exact(value,['targetEntityId','selectedRows','targetRunSelectionComplete','targetIntervalCoverageComplete','rawLengths']),rawLengths=exact(target.rawLengths,['nativeClaimSum','endpointLengthSum','coveredUnion','overlapExcess','repeatedSameSpecificationCoverage','conflictingSpecificationCoverage','unselectedOrUncovered']);
    if(typeof target.targetEntityId!=='string'||!target.targetEntityId||!Number.isSafeInteger(target.selectedRows)||Number(target.selectedRows)<1||Number(target.selectedRows)>length||typeof target.targetRunSelectionComplete!=='boolean'||typeof target.targetIntervalCoverageComplete!=='boolean'||Object.values(rawLengths).some(value=>!nullableRaw(value)))return intervalError();return{...target,rawLengths} as BuildingIntervalTarget;});
  if(new Set(targets.map(target=>target.targetEntityId)).size!==targets.length)return intervalError();return{...page,selection,targets} as BuildingIntervalPage;
}
const openingError=():never=>{throw Error('Source opening candidate evidence changed');};
function readSourceOpening(row:Record<string,unknown>,raw:Record<string,unknown>,scope:Record<string,unknown>,sha:string,calculationCount:number){
  const keys=['schemaVersion','sourceSha256','sourceTable','sourceRowId','sourceSnapshotId','originalNativeRow','dimensionsMeaning','physicalObjectIdentityConfirmed','professionalObjectIdentityConfirmed','quantityEligible','scopeAdditive'];
  const value=parsed(row.sourceInstanceReviewJson),review=record(value);
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(review).length!==keys.length||keys.some(key=>!Object.hasOwn(review,key)))return openingError();
  const original=record(review.originalNativeRow),sourceKeys=['drawingId','openingId','entityId','handle','containerName','layer','methodVersion','placementCount','widthRaw','heightRaw','widthNormalizedM','heightNormalizedM','blockName','tag','evidenceJson'];
  if(Object.values(original).some(value=>typeof value!=='string')||sourceKeys.some(key=>!Object.hasOwn(original,key))
    ||review.schemaVersion!=='cad-source-opening-candidate-review.v1'||review.sourceSha256!==sha||review.sourceTable!=='openings'||review.sourceRowId!==row.sourceRowId||review.sourceSnapshotId!==row.sourceSnapshotId
    ||review.dimensionsMeaning!=='native_source_symbol_extents_when_available_not_verified_opening_dimensions'
    ||['physicalObjectIdentityConfirmed','professionalObjectIdentityConfirmed','quantityEligible','scopeAdditive'].some(key=>review[key]!==false)
    ||row.objectType!=='source_opening_candidate'||row.objectId!==row.sourceRowId||!/^cad-opening:[a-f0-9]{32}$/u.test(text(row.objectId))||original.openingId!==row.objectId
    ||original.drawingId!==`cad-drawing:${sha.slice(0,32)}`||!/^cad-entity:[a-f0-9]{32}$/u.test(text(original.entityId))||!/^[a-f0-9]{1,32}$/iu.test(text(original.handle))
    ||original.layer!==row.sourceLayer||!text(original.containerName)||Object.keys(scope).length!==3||scope.containerType!=='layout'||scope.containerName!==original.containerName||scope.quantityScope!=='source_opening_symbol_candidate'
    ||calculationCount!==0||row.calculationStatus!=='needs_review'||row.approvedQuantity!==''||row.installationQuantity!==''||['quantityEligible','professionalObjectIdentityConfirmed','scopeAdditive'].some(key=>row[key]!=='false'))return openingError();
  const method=text(original.methodVersion),rectangular=method==='source-arc-rectangular-leaf-opening-candidate-v1';
  const arc=rectangular||method==='source-arc-radial-leaf-opening-candidate-v1';
  const glazing=method==='source-three-line-glazing-candidate-v1';
  if(!arc&&!glazing&&!['door-window-role-instances-v5','door-window-role-instances-v6','door-window-role-instances-v7'].includes(method))return openingError();
  const evidence=record(parsed(original.evidenceJson));
  if(evidence.sourceDrawingSha256!==sha||evidence.entityId!==original.entityId||evidence.handle!==original.handle||evidence.methodVersion!==method
    ||evidence.professionalObjectIdentityConfirmed!==false||evidence.quantityEligible!==false||evidence.approvedQuantity!==null||evidence.installationQuantity!==null
    ||row.classificationStatus!==evidence.classificationStatus||row.label!==(original.tag||original.blockName||`${arc?'ARC':glazing?'LINE':'INSERT'} ${original.handle}`))return openingError();
  const finiteTree=(value:unknown):boolean=>typeof value==='number'?Number.isFinite(value):Array.isArray(value)?value.every(finiteTree):value!==null&&typeof value==='object'?Object.values(value).every(finiteTree):true;
  if(!finiteTree(evidence))return openingError();
  const decimal=(value:unknown):value is string=>typeof value==='string'&&value.length>0&&value.length<=128&&/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?$/iu.test(value)&&Number.isFinite(Number(value));
  if(!decimal(original.placementCount)||!Number.isSafeInteger(Number(original.placementCount))||Number(original.placementCount)<1
    ||Object.keys(raw).length!==6||raw.sourceCandidateCount!=='1'||raw.sourcePlacementCount!==original.placementCount)return openingError();
  for(const key of ['widthRaw','heightRaw','widthNormalizedM','heightNormalizedM']){
    const value=original[key];if(value!==''&&(!decimal(value)||Number(value)<0)||raw[key]!==((value==='')?null:value)||(arc||glazing)&&value!=='')return openingError();
  }
  const handles=parsed(row.sourceHandlesJson),expected=[original.handle];
  if(Object.hasOwn(evidence,'sourceMemberHandles')){
    if(!Array.isArray(evidence.sourceMemberHandles)||evidence.sourceMemberHandles.some(value=>typeof value!=='string'||!/^[a-f0-9]{1,32}$/iu.test(value)))return openingError();
    for(const handle of evidence.sourceMemberHandles)if(!expected.includes(handle))expected.push(handle);
  }
  if(!Array.isArray(handles)||handles.length!==expected.length||handles.some((handle,index)=>handle!==expected[index]))return openingError();
  if(arc||glazing){
    const members=evidence.sourceMemberHandles,ids=evidence.sourceMemberEntityIds,lines=evidence.lineMembers,sourceScope=record(evidence.sourceScope),sourceArc=record(evidence.sourceArc);
    const candidateKind=glazing?'source_three_line_glazing_graphic':rectangular?'source_arc_rectangular_leaf_graphic':'source_arc_radial_leaf_graphic';
    const countMeaning=glazing?'source_glazing_graphic_candidates_not_verified_physical_openings':'source_arc_graphic_candidates_not_verified_physical_openings';
    if(evidence.schemaVersion!==(glazing?'cad-source-glazing-graphic-review.v1':'cad-source-swing-graphic-review.v1')||evidence.drawingId!==original.drawingId||evidence.candidateKind!==candidateKind
      ||evidence.countMeaning!==countMeaning||evidence.completeSourceMemberEvidence!==true||evidence.scopeAdditive!==false||evidence.inventoryComplete!==false
      ||evidence.placementCount!==1||evidence.sourceSymbolCount!==1||!Array.isArray(members)||!Array.isArray(ids)||members.length!==evidence.sourceMemberCount||ids.length!==members.length||new Set(members).size!==members.length||new Set(ids).size!==ids.length
      ||!ids.includes(original.entityId)||!members.includes(original.handle)||ids.some(value=>typeof value!=='string'||!/^cad-entity:[a-f0-9]{32}$/u.test(value))||!Array.isArray(lines)
      ||lines.some(value=>{const line=record(value);return !ids.includes(line.entityId)||!members.includes(line.handle);})
      ||sourceScope.containerType!=='layout'||sourceScope.containerName!==original.containerName||sourceScope.layer!==original.layer||sourceScope.rootInstanceId!==null||!Array.isArray(sourceScope.insertPath)||sourceScope.insertPath.length!==0)return openingError();
    const vector=(value:unknown)=>Array.isArray(value)&&value.length===3&&value.every(n=>typeof n==='number'&&Number.isFinite(n));
    if(glazing){
      if(ids.length!==3||lines.length!==3||Number(original.placementCount)!==1||
        [evidence.graphicSpanRaw,evidence.graphicRailSpacingRaw].some(value=>typeof value!=='number'||value<=0)||
        lines.some((value,index)=>{
          const line=record(value);
          return line.handle!==members[index]||line.entityId!==ids[index]||!vector(line.startRaw)||!vector(line.endRaw)||
            line.role!==['middle','first_outer','second_outer'][index];
        })||members[0]!==original.handle||ids[0]!==original.entityId)return openingError();
      return review;
    }
    const lineHandles=evidence.lineHandles;
    if(sourceArc.entityId!==original.entityId||sourceArc.handle!==original.handle||
      !Array.isArray(lineHandles)||lineHandles.length!==lines.length||new Set(lineHandles).size!==lineHandles.length||
      !vector(sourceArc.centerRaw)||!vector(sourceArc.startEndpointRaw)||!vector(sourceArc.endEndpointRaw)||typeof sourceArc.radiusRaw!=='number'||sourceArc.radiusRaw<=0)return openingError();
    if(rectangular){
      const leaf=record(evidence.rectangularLeaf),tolerance=leaf.contactToleranceRaw;
      if(lines.length!==0||ids.length!==2||!ids.includes(leaf.entityId)||leaf.entityId===original.entityId||
        !members.includes(leaf.handle)||leaf.handle===original.handle||!Array.isArray(leaf.verticesRaw)||leaf.verticesRaw.length!==4||!leaf.verticesRaw.every(vector)||
        !['start','end'].includes(text(leaf.matchedArcEndpoint))||typeof leaf.lengthRaw!=='number'||typeof leaf.thicknessRaw!=='number'||leaf.thicknessRaw<=0||leaf.thicknessRaw>=leaf.lengthRaw||
        typeof tolerance!=='number'||tolerance<=0||[leaf.hingeResidualRaw,leaf.endpointResidualRaw].some(value=>typeof value!=='number'||value<0||value>tolerance))return openingError();
    }else if(!lines.length||ids.length!==lines.length+1||
      lines.some(value=>{const line=record(value);return line.entityId===original.entityId||!lineHandles.includes(line.handle)||!vector(line.startRaw)||!vector(line.endRaw);}))return openingError();
  }
  return review;
}
export function buildingOpeningEvidence(item:BuildingItem):Record<string,unknown>{
  if(item.sourceTable!=='openings'||!item.openingReview)return {};
  return record(parsed(record(item.openingReview.originalNativeRow).evidenceJson));
}

export function buildingQuantityRequest(source:{fileId?:string;sourceScope:string;sourceResourceId?:string},sha:string,kind:BuildingSource,offset=0,snapshot?:string,sourceFrameId?:string){
  if(source.sourceScope!=='project_file'||!source.fileId||!/^[a-f0-9]{64}$/u.test(sha))throw Error('A verified project drawing is required');
  if(sourceFrameId&&(!['spec_segments','spaces'].includes(kind)||!/^cad-source-frame:[a-f0-9]{32}$/u.test(sourceFrameId)))throw Error('Invalid building quantity frame selection');
  return {operation:'query_evidence',sourceScope:'project_file',fileId:source.fileId,expectedSourceSha256:sha,
    table:kind==='rules'?'building_quantity_rules':'building_quantity_objects',
    ...(kind==='rules'?{}:{quantitySource:kind}),...(sourceFrameId?{sourceFrameId}:{}),previewFirst:false,offset,limit:50,...(snapshot?{expectedSnapshotId:snapshot}:{})};
}
export function buildingQuantityPage(value:unknown,sha:string,kind:BuildingSource,offset:number,snapshot?:string,expectedSource?:{fileId?:string;sourceScope:string;sourceResourceId?:string}):BuildingPage{
  return decodeBuildingQuantityPage(unwrapToolResponse(value),sha,kind,offset,snapshot,expectedSource);
}
/** MCP reads have source/snapshot authority but no persisted legacy tool-result identity. */
export function buildingQuantityMcpPage(value:unknown,sha:string,offset:number,snapshot:string|undefined,source:{projectId:string;resourceId:string;fileId:string},kind:'spec_segments'|'spaces'|'openings'|'source_frames'|'annotation_specs'='spec_segments'):BuildingPage{
  return decodeMcpPage(value,sha,offset,snapshot,source,kind,50);
}
/** Prepared area artifacts retain native 200-row pages; interactive reads stay capped at 50. */
export function buildingQuantityAreaSnapshotPage(value:unknown,sha:string,offset:number,snapshot:string|undefined,source:{projectId:string;resourceId:string;fileId:string}):BuildingPage{
  if(record(value).table!=='building_area_objects')throw Error('Area snapshot table changed');
  return decodeMcpPage(value,sha,offset,snapshot,source,'spaces',200);
}
function decodeMcpPage(value:unknown,sha:string,offset:number,snapshot:string|undefined,source:{projectId:string;resourceId:string;fileId:string},kind:'spec_segments'|'spaces'|'openings'|'source_frames'|'annotation_specs',maxRows:50|200):BuildingPage{
  const result=record(value),origin=record(result.source);
  if(origin.projectId!==source.projectId||origin.resourceId!==source.resourceId||origin.resourceType!=='upload-files'||origin.fileId!==source.fileId||origin.sourceSha256!==sha)throw Error('MCP pipeline source changed');
  const drawing={sourceScope:'project_file',sourceResourceId:source.resourceId,fileId:source.fileId,sourceSha256:sha};
  return decodeBuildingQuantityPage({result:{...result,kind:'agent_cad',rows:result.records,drawing},resultId:''},sha,kind,offset,snapshot,drawing,maxRows);
}
function decodeBuildingQuantityPage(response:ReturnType<typeof unwrapToolResponse>,sha:string,kind:BuildingSource,offset:number,snapshot?:string,expectedSource?:{fileId?:string;sourceScope:string;sourceResourceId?:string},maxRows:50|200=50):BuildingPage{
  const result=response.result,page=record(result.page),raw=records(result.rows);
  const drawing=record(result.drawing);
  if(!Number.isSafeInteger(offset)||offset<0||result.kind!=='agent_cad'||result.schema!=='cad-building-quantity-table-v1'||result.sourceSha256!==sha||page.sourceSha256!==sha||page.offset!==offset
    ||page.returnedRows!==raw.length||raw.length>maxRows||!Number.isSafeInteger(page.totalRows)||Number(page.totalRows)<offset+raw.length
    ||raw.length===0&&Number(page.totalRows)>offset
    ||expectedSource&&(drawing.sourceSha256!==sha||drawing.sourceScope!==expectedSource.sourceScope||drawing.fileId!==expectedSource.fileId||expectedSource.sourceResourceId!==undefined&&drawing.sourceResourceId!==expectedSource.sourceResourceId)
    ||!text(page.snapshotId)||snapshot&&page.snapshotId!==snapshot||page.nextOffset!==(offset+raw.length<Number(page.totalRows)?offset+raw.length:null))throw Error('Building quantity source or snapshot changed');
  const items:BuildingItem[]=raw.map((row,index)=>{
    const viewKey=JSON.stringify([text(page.snapshotId),offset+index,text(row.objectId??row.id)]);
    if(kind==='rules')return {id:text(row.id),viewKey,label:text(row.label),sourceTable:'building_quantity_rules',sourceRowId:text(row.id),sourceSnapshotId:text(page.snapshotId),sourceSha256:sha,handles:[],scope:{},raw:{},calculations:[],unitUnknown:false,status:'rule',
      rule:{formula:text(row.formula),unit:text(row.unit),fields:records(parsed(row.requiredFieldsJson)),version:text(row.ruleVersion)}};
    if(row.sourceSha256!==sha||row.sourceTable!==kind||!text(row.sourceRowId)||!text(row.sourceSnapshotId))throw Error('Building quantity row source changed');
    const scope=record(parsed(row.scopeJson)),calculations=records(parsed(row.calculationsJson)).map(calc=>{
      const calculationScope=record(calc.scope);
      const insertScope=kind==='inserts'&&insertCalculationScopes[text(calc.ruleId)]?.includes(text(calculationScope.quantityScope));
      if(calc.sourceSha256!==sha||calc.objectId!==row.objectId||calc.ruleCatalogSha256!==result.ruleCatalogSha256||!['calculated','needs_input','needs_review'].includes(text(calc.status))
        ||calc.candidateQuantity!==null&&(typeof calc.candidateQuantity!=='string'||!/^\d+(?:\.\d+)?$/u.test(calc.candidateQuantity))||calc.approvedQuantity!==null
        ||kind==='inserts'&&!insertScope||Object.keys(calculationScope).length!==Object.keys(scope).length||
        Object.entries(scope).some(([key,value])=>!(insertScope&&key==='quantityScope')&&calculationScope[key]!==value))throw Error('Building quantity calculation provenance changed');
      for(const fact of Object.values(record(calc.inputs))){const witness=record(record(fact).witness);if(witness.sourceSha256!==undefined&&witness.sourceSha256!==sha)throw Error('Building quantity input source changed');}
      return {ruleId:text(calc.ruleId),label:text(calc.label),formula:text(calc.formula),candidateQuantity:calc.candidateQuantity as string|null,unit:text(calc.unit),status:text(calc.status),missingFields:strings(calc.missingFields),inputs:record(calc.inputs),issues:records(calc.issues)};
    });
    const raw=record(parsed(row.rawMeasurementJson));const specification=record(parsed(row.specificationJson));
    const sourceSpecificationReview=kind==='annotation_specs'?readSourceSpecification(row,raw,scope,specification,sha,calculations.length):undefined;
    if(kind==='walls'){
      const review=record(raw.wallReview),plane=record(review.sourceScope);
      if(!/^cad-wall:[a-f0-9]{32}$/u.test(text(row.objectId))||row.sourceRowId!==row.objectId||review.schemaVersion!=='cad-building-wall-line-review.v1'
        ||review.sourceSha256!==sha||review.sourceRowId!==row.sourceRowId||review.sourceSnapshotId!==row.sourceSnapshotId||!text(review.unitSnapshotId)
        ||!['parallel-pair-role-layers-layout-horizontal-plane-v2','parallel-pair-role-layers-layout-horizontal-plane-v3'].includes(text(review.methodVersion))
        ||review.physicalWallIdentityConfirmed!==false||review.quantityEligible!==false||review.scopeAdditive!==false||row.quantityEligible!=='false'||row.professionalObjectIdentityConfirmed!=='false'
        ||plane.containerType!=='layout'||!text(plane.containerName)||scope.containerName!==plane.containerName||scope.containerType!=='layout'||scope.quantityScope!=='parallel_line_overlap_candidate'
        ||plane.horizontalEstablished!==true||plane.instanceExpansionApplied!==false||['primaryPlaneZ','secondaryPlaneZ','planeToleranceRaw'].some(key=>typeof plane[key]!=='number'||!Number.isFinite(plane[key]))
        ||Number(plane.planeToleranceRaw)<=0||Math.abs(Number(plane.primaryPlaneZ)-Number(plane.secondaryPlaneZ))>Number(plane.planeToleranceRaw)
        ||[review.primaryEntityId,review.secondaryEntityId].some(id=>!/^cad-entity:[a-f0-9]{32}$/u.test(text(id)))
        ||[review.primaryHandle,review.secondaryHandle].some(handle=>!/^[a-f0-9]{1,32}$/iu.test(text(handle)))||review.unitSource!==raw.unitSource
        ||!['available','units_unresolved','not_representable'].includes(text(review.normalizationStatus))
        ||calculations.length!==1||calculations[0]!.ruleId!=='geometry.path_length'||Object.values(calculations[0]!.inputs).some(fact=>record(record(fact).witness).table!=='walls'))throw Error('Building wall-line provenance changed');
      if(review.normalizationStatus==='units_unresolved'&&(raw.lengthM!==null||raw.spacingM!==null||review.scaleToMeters!==null))throw Error('Unconfirmed wall units have a metric value');
      if(text(review.methodVersion).endsWith('-v3')&&(['primarySegmentIndex','secondarySegmentIndex'].some(key=>!Number.isSafeInteger(review[key])||Number(review[key])<0)
        ||review.primaryEntityId===review.secondaryEntityId&&review.primarySegmentIndex===review.secondarySegmentIndex))throw Error('Wall-line segment identity changed');
      if(text(review.methodVersion).endsWith('-v3')&&(review.centerConstruction!=='source_points_at_shared_overlap_station'||review.professionalObjectIdentityConfirmed!==false
        ||['primaryCenterPoint','secondaryCenterPoint'].some(key=>!Array.isArray(review[key])||review[key].length!==2||(review[key] as unknown[]).some(value=>typeof value!=='number'||!Number.isFinite(value)))))throw Error('Wall-line center evidence changed');
    }
    const interval=kind==='spec_segments'?readIntervalRow(row):{},instance=kind==='inserts'?readSourceInstance(row,raw,scope,sha,calculations):undefined,sourceInstanceReview=instance?.review;
    const openingReview=kind==='openings'?readSourceOpening(row,raw,scope,sha,calculations.length):undefined;
    const reviews:Partial<BuildingItem>={};for(const key of ['networkReview','areaReview'] as const){const cell=row[key+'Json'];if(typeof cell==='string'){const data=parsed(cell);if(data!==null)reviews[key]=record(data);}}
    if(reviews.networkReview){const meta=reviews.networkReview;
      if(kind!=='spec_networks'||meta.schemaVersion!=='cad-building-network-row-review.v1'||meta.geometryOnly!==true||meta.physicalConnectionsConfirmed!==false||meta.alongRunSpecificationCoverageEstablished!==false
        ||['nativeMemberCount','openEndpointCount','branchNodeCount'].some(key=>!Number.isSafeInteger(meta[key])||Number(meta[key])<0)||typeof meta.duplicateSourceRow!=='boolean')throw Error('Building quantity network review changed');}
    if(reviews.areaReview){const meta=reviews.areaReview;
      if(kind!=='spaces'||meta.schemaVersion!=='cad-building-area-review.v1'||meta.sourceRowId!==row.sourceRowId||meta.sourceSnapshotId!==row.sourceSnapshotId||meta.roomIdentityConfirmed!==false||meta.secondDeductionAllowed!==false
        ||!Number.isSafeInteger(meta.holeCount)||Number(meta.holeCount)<0||typeof meta.sourceHolesAlreadyDeducted!=='boolean')throw Error('Building quantity area review changed');
      if(meta.siteBoundaryReview!==undefined){
        const site=record(meta.siteBoundaryReview),aliases=site.equivalentBoundaryHandles,handles=parsed(row.sourceHandlesJson);
        if(!['parcel_boundary','building_footprint'].includes(text(site.role))||
          row.classificationStatus!==`source_site_${site.role}_candidate`||scope.containerType!=='layout'||scope.containerName!=='Model'||
          !['source_closed_polygon','source_hatch_path_nesting'].includes(text(meta.boundaryStatus))||
          !Array.isArray(aliases)||new Set(aliases).size!==aliases.length||!Array.isArray(handles)||!handles.includes(meta.sourceHandle)||
          aliases.some(handle=>typeof handle!=='string'||!/^[a-f0-9]{1,32}$/iu.test(handle)||handle===meta.sourceHandle||!handles.includes(handle)))
          throw Error('Site boundary source evidence changed');
      }
      if(meta.areaMethod==='analytic_full_conic_area_sampled_containment_v1'){
        // The API verifies the source curve integral. Here retain its typed, source-bound display proof.
        const typedProof=(value:unknown,keys:string[])=>{const proof=record(value);if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(proof).length!==keys.length||keys.some(key=>!Object.hasOwn(proof,key)))throw Error('Building conic area proof changed');return proof;};
        const units=typedProof(meta.unitVerification,['metadataSnapshotId','unitSource','scaleToMeters','unitConflictDetected','normalizationStatus','nativeNormalizationVerified']);
        if(!text(units.metadataSnapshotId)||units.unitSource!==meta.unitSource||units.unitSource!==raw.unitSource||units.scaleToMeters!==null&&typeof units.scaleToMeters!=='string'||typeof units.unitConflictDetected!=='boolean'||!['available','units_unresolved','not_representable'].includes(text(units.normalizationStatus))||units.nativeNormalizationVerified!==true||units.normalizationStatus==='available'&&typeof meta.normalizedM2!=='string'||units.normalizationStatus!=='available'&&meta.normalizedM2!==null||(units.unitConflictDetected===true||units.normalizationStatus==='not_representable')&&meta.requiresBoundaryReview!==true)throw Error('Building conic area unit proof changed');
        const proof=typedProof(meta.fullConicAreaReview,['schemaVersion','coordinatePlane','areaCalculation','containmentMethod','instanceTransformApplied','outputAreaRaw','paths','quantityEligible']);
        if(proof.schemaVersion!=='cad-full-conic-area-review.v1'||proof.coordinatePlane!=='containing_entity_horizontal_XY'||proof.areaCalculation!=='analytic_source_conic_integral_binary64'||proof.containmentMethod!=='sampled_XY_path_nesting'||proof.instanceTransformApplied!==false||proof.quantityEligible!==false||typeof proof.outputAreaRaw!=='number'||!Number.isFinite(proof.outputAreaRaw)||proof.outputAreaRaw<=0||!Array.isArray(proof.paths)||proof.paths.length!==Number(meta.holeCount)+1)throw Error('Building conic area proof changed');
        const indices=new Set<number>();let outers=0;
        const vector=(value:unknown,size:number)=>Array.isArray(value)&&value.length===size&&value.every(n=>typeof n==='number'&&Number.isFinite(n));
        for(const value of proof.paths){const path=typedProof(value,['sourcePathIndex','role','edgeType','centerRaw','majorAxisRaw','ratio','rawStart','rawEnd','rawAngleUnits','counterClockwise','planeNormal','elevationRaw','outputXYAbsDet','areaRaw','sourceFullSpanConfirmed']);
          if(!Number.isSafeInteger(path.sourcePathIndex)||Number(path.sourcePathIndex)<0||indices.has(Number(path.sourcePathIndex))||!['outer','hole'].includes(text(path.role))||![2,3].includes(Number(path.edgeType))||typeof path.edgeType!=='number'||!vector(path.centerRaw,2)||!vector(path.majorAxisRaw,2)||['ratio','areaRaw'].some(key=>typeof path[key]!=='number'||!Number.isFinite(path[key])||Number(path[key])<=0)||['rawStart','rawEnd','elevationRaw'].some(key=>typeof path[key]!=='number'||!Number.isFinite(path[key]))||!['dxf_polar_degrees','dwg_parameter_radians'].includes(text(path.rawAngleUnits))||typeof path.counterClockwise!=='boolean'||!vector(path.planeNormal,3)||(path.planeNormal as number[])[0]!==0||(path.planeNormal as number[])[1]!==0||Math.abs((path.planeNormal as number[])[2]!)!==1||path.outputXYAbsDet!==1||path.sourceFullSpanConfirmed!==true)throw Error('Building conic area path changed');
          indices.add(Number(path.sourcePathIndex));if(path.role==='outer')outers++;
        }
        if(outers!==1)throw Error('Building conic outer path changed');
      }else if(meta.fullConicAreaReview!==undefined&&meta.fullConicAreaReview!==null)throw Error('Unexpected conic area proof');
      validateBuildingCircleAreaReview(meta,raw);
    }
    const frameCell=row.frameReviewJson,scopeCell=row.scopeReviewJson;
    if(typeof frameCell==='string'&&parsed(frameCell)!==null){const meta=record(parsed(frameCell));
      if(kind!=='source_frames'||!/^cad-source-frame:[a-f0-9]{32}$/u.test(text(row.objectId))||!/^cad-entity:[a-f0-9]{32}$/u.test(text(meta.sourceOutlineEntityId))
        ||!Array.isArray(meta.cornersWcs)||meta.cornersWcs.length!==4||meta.cornersWcs.some(point=>!Array.isArray(point)||point.length!==3||point.some(n=>typeof n!=='number'||!Number.isFinite(n)))
        ||meta.methodVersion!=='source-role-outline-insert-scope-v1'||record(meta.role).quantityEligible!==false||record(meta.role).genericRectanglePromoted!==false)throw Error('Building source frame evidence changed');
      reviews.frameReview=meta;
    }
    if(kind==='source_frames'&&!reviews.frameReview)throw Error('Missing native source frame occurrence');
    if(typeof scopeCell==='string'&&parsed(scopeCell)!==null){const meta=record(parsed(scopeCell)),ids=meta.frameIds;
      if(!['spec_segments','spaces'].includes(kind)||meta.schemaVersion!=='cad-source-frame-scope.v1'||meta.sourceSha256!==sha||meta.drawingId!==`cad-drawing:${sha.slice(0,32)}`
        ||meta.sourceTable!==kind||meta.sourceRowId!==row.sourceRowId||meta.targetEntityId!==(kind==='spec_segments'?row.targetEntityId:null)
        ||!Array.isArray(ids)||ids.length>256||ids.some(id=>typeof id!=='string'||!/^cad-source-frame:[a-f0-9]{32}$/u.test(id))||new Set(ids).size!==ids.length
        ||!['unique_inside','multiple_inside','not_proven_inside','unresolved_geometry'].includes(text(meta.status))
        ||meta.roomIdentityEstablished!==false||meta.scopeAdditive!==false||meta.quantityEligible!==false||meta.installationMultiplier!==null||meta.methodVersion!=='source-role-outline-insert-scope-v1'
        ||['authoritative','fullGeometryEstablished','recognizedFrameProjectionComplete'].some(key=>typeof meta[key]!=='boolean')
        ||meta.authoritative!==(meta.status==='unique_inside')||meta.status==='unique_inside'&&(!meta.fullGeometryEstablished||!meta.recognizedFrameProjectionComplete||ids.length!==1||meta.sourceFrameId!==ids[0])
        ||meta.status!=='unique_inside'&&meta.sourceFrameId!==null||text(row.sourceFrameId)!==(meta.sourceFrameId??''))throw Error('Building quantity scope binding changed');
      reviews.scopeReview=meta;reviews.sourceFrameId=text(row.sourceFrameId);
    }
    if(row.objectType!==undefined&&typeof row.objectType!=='string')throw Error('Building quantity object type changed');
    return {objectType:text(row.objectType),id:text(row.objectId),viewKey,label:text(row.label),sourceTable:text(row.sourceTable),sourceRowId:text(row.sourceRowId),sourceSnapshotId:text(row.sourceSnapshotId),sourceSha256:sha,handles:strings(parsed(row.sourceHandlesJson)).filter(handle=>/^[a-f0-9]{1,32}$/iu.test(handle)),...interval,...reviews,
      ...(sourceInstanceReview?{sourceInstanceReview,...(instance?.referencedDefinition?{referencedDefinition:instance.referencedDefinition}:{})}:{}),...(openingReview?{openingReview}:{}),...(sourceSpecificationReview?{sourceSpecificationReview,classificationStatus:text(row.classificationStatus)}:{}),layer:text(row.sourceLayer),specification:{kind:text(specification.kind),primary:text(specification.primary),secondary:text(specification.secondary),unit:text(specification.unit)},scope,raw,calculations,unitUnknown:raw.unitSource==='unknown'||kind==='openings'&&(['width','height'].some(key=>raw[key+'Raw']!==null&&raw[key+'NormalizedM']===null)),status:text(row.calculationStatus)};
  });
  if(items.some(item=>!item.id))throw Error('Invalid building quantity identity');
  const seen=new Map<string,BuildingItem>();for(const item of items){const previous=seen.get(item.id);if(previous){const evidence=(value:BuildingItem)=>{const{viewKey:_view,...source}=value;return JSON.stringify(source);};const repeated=kind==='spec_segments'?item.intervalReview?.duplicateSourceRow&&previous.intervalReview?.duplicateSourceRow:kind==='spec_networks'?item.networkReview?.duplicateSourceRow&&previous.networkReview?.duplicateSourceRow:false;if(!repeated||evidence(item)!==evidence(previous))throw Error('Duplicate building quantity identities');}else seen.set(item.id,item);}
  const intervalReview=kind==='spec_segments'?readIntervalPage(record(result.coverage).intervalReview,offset,items.length,Number(page.totalRows)):undefined;
  if(items.some(item=>item.intervalReview)!==Boolean(intervalReview)&&items.length>0)throw Error('Building quantity interval review coverage changed');
  if(intervalReview&&items.some(item=>!item.intervalReview))throw Error('Building quantity interval review rows changed');
  if(intervalReview){const targets=new Map(intervalReview.targets.map(target=>[target.targetEntityId,target]));for(const target of targets.values()){const rows=items.filter(item=>item.targetEntityId===target.targetEntityId);if(rows.length!==target.selectedRows||rows.some(item=>item.intervalReview!.targetRunSelectionComplete!==target.targetRunSelectionComplete||item.intervalReview!.targetIntervalCoverageComplete!==target.targetIntervalCoverageComplete))throw Error('Building quantity interval target coverage changed');}if(items.some(item=>item.targetEntityId&&!targets.has(item.targetEntityId)))throw Error('Building quantity interval target changed');}
  if(kind==='inserts'){
    const meta=instanceObject(record(result.coverage).sourceInstanceReview),snapshots=['entitiesSnapshotId','insertsSnapshotId','unitSnapshotId'];
    if(meta.schemaVersion!=='cad-source-insert-reference-page.v1'||meta.scope!=='selected_native_page'||meta.containerPolicy!=='top_level_layout_only'||meta.rowMeaning!=='one_top_level_source_insert_reference'||meta.sourceReferenceCountMeaning!=='native_source_reference_not_physical_objects'
      ||meta.selectedRows!==items.length||meta.entityTotalRows!==page.totalRows||!Number.isSafeInteger(meta.insertTotalRows)||Number(meta.insertTotalRows)<Number(page.totalRows)||snapshots.some(key=>typeof meta[key]!=='string'||!meta[key])
      ||['declaredArraysExpanded','nestedDefinitionsExpanded','physicalObjectIdentityConfirmed','quantityEligible','scopeAdditive'].some(key=>meta[key]!==false)||!Array.isArray(meta.joinSnapshotIds)||meta.joinSnapshotIds.length!==Math.ceil(items.length/16)||meta.joinSnapshotIds.some(value=>typeof value!=='string'||!value)
      ||items.some(item=>snapshots.some(key=>record(item.sourceInstanceReview!.sourceSnapshots)[key]!==meta[key])))return instanceError();
  }
  if(kind==='annotation_specs'){
    const proof=record(record(result.coverage).sourceSpecificationReview),distinct=new Set(items.map(item=>item.sourceSpecificationReview!.originalNativeRow.sourceEntityId));
    if(proof.scope!=='selected_native_page'||proof.sourceFactRows!==items.length||proof.distinctSourceTextRows!==distinct.size||proof.countMeaning!=='specification_facts_and_distinct_text_sources_not_components'||proof.associationStatus!=='not_evaluated'||['containerTypeEstablished','professionalObjectIdentityConfirmed','quantityEligible','scopeAdditive','drawingBoqComplete'].some(key=>proof[key]!==false))throw Error('Source specification page coverage changed');
  }
  const units=sourceUnitReview(record(result.coverage).sourceUnitReview),areaAssemblyReview=readAreaAssemblyReview(record(result.coverage),kind,sha);
  return {items,offset,total:Number(page.totalRows),next:page.nextOffset as number|null,snapshot:text(page.snapshotId),resultId:response.resultId,resultSha256:response.sha256,sourceSha256:sha,...(intervalReview?{intervalReview}:{}),...(units?{sourceUnitReview:units}:{}),...(areaAssemblyReview?{areaAssemblyReview}:{})};
}

// Display normalization only: original decimal evidence and source membership remain unchanged.
export function buildingDisplayDecimal(value:string){if(!/^\d+(?:\.\d+)?$/u.test(value))return value;const [integer,fraction='']=value.split('.');const left=integer.replace(/^0+(?=\d)/u,'');const right=fraction.replace(/0+$/u,'');return left+(right?'.'+right:'');}
// List presentation only. Exact source/calculation strings remain in details, tooltips and exports.
export function buildingDisplayMeasurement(value:string){if(value.length>256||!/^\d+(?:\.\d+)?$/u.test(value))return value;const numeric=Number(value);if(!Number.isFinite(numeric)||numeric===0&&/[1-9]/u.test(value))return value;const [mantissa,exponent]=numeric.toPrecision(6).split('e');return buildingDisplayDecimal(mantissa!)+(exponent?'e'+exponent:'');}
export type BuildingGroup={id:string;kind:'diameter'|'external_diameter'|'section'|'source_instance'|'opening_candidate'|'source_specification'|'other';label:string;items:BuildingItem[];reviewCount:number};
export function buildingSpecificationGroups(items:BuildingItem[],locale:string):BuildingGroup[]{
  const groups=new Map<string,BuildingGroup>();
  for(const item of items){const spec=item.specification,primary=buildingDisplayDecimal(spec?.primary??''),secondary=buildingDisplayDecimal(spec?.secondary??'');
    if(item.sourceTable==='annotation_specs'){
      const id=JSON.stringify(['source_specification',spec?.kind,primary,secondary,spec?.unit,item.scope.containerName]),label=[spec?.kind,[primary,secondary].filter(Boolean).join(' × ')+(spec?.unit?' '+spec.unit:''),String(item.scope.containerName??'')].filter(Boolean).join(' · ');
      let group=groups.get(id);if(!group){group={id,kind:'source_specification',label,items:[],reviewCount:0};groups.set(id,group);}group.items.push(item);group.reviewCount++;continue;
    }
    if(item.sourceTable==='inserts'){
      const name=typeof item.sourceInstanceReview?.sourceName==='string'?item.sourceInstanceReview.sourceName:'',status=String(item.sourceInstanceReview?.nameStatus??''),container=String(item.scope.containerName??'');
      const id=JSON.stringify(['source_instance',name,status,item.scope.containerType,container]),label=[name,container].filter(Boolean).join(' · ');
      let group=groups.get(id);if(!group){group={id,kind:'source_instance',label,items:[],reviewCount:0};groups.set(id,group);}group.items.push(item);group.reviewCount++;continue;
    }
    if(item.sourceTable==='openings'){
      const original=record(item.openingReview?.originalNativeRow),name=text(original.tag)||text(original.blockName),container=String(item.scope.containerName??''),method=text(original.methodVersion);
      const id=JSON.stringify(['opening_candidate',name,method,container,item.layer]),label=[name,container,item.layer].filter(Boolean).join(' · ');
      let group=groups.get(id);if(!group){group={id,kind:'opening_candidate',label,items:[],reviewCount:0};groups.set(id,group);}group.items.push(item);group.reviewCount++;continue;
    }
    const decimal=(value:string)=>/^\d+(?:\.\d+)?$/u.test(value)&&/[1-9]/u.test(value);
    const kind=spec?.kind==='diameter_nominal'&&decimal(primary)?'diameter':spec?.kind==='diameter_external'&&decimal(primary)?'external_diameter':spec?.kind==='section_size'&&decimal(primary)&&decimal(secondary)?'section':'other';
    const label=kind==='diameter'?'DN '+primary:kind==='external_diameter'?'De '+primary:kind==='section'?primary+'×'+secondary+(spec?.unit?' '+spec.unit:''):'';
    const id=kind==='other'?JSON.stringify([kind,item.sourceTable]):JSON.stringify([kind,primary,kind==='section'?secondary:'',spec?.unit??'']);
    let group=groups.get(id);if(!group){group={id,kind,label,items:[],reviewCount:0};groups.set(id,group);}group.items.push(item);if(item.status==='needs_review')group.reviewCount++;
  }
  const collator=new Intl.Collator(locale,{numeric:true}),order={diameter:0,external_diameter:1,section:2,source_instance:3,opening_candidate:4,source_specification:5,other:6};
  return [...groups.values()].sort((a,b)=>order[a.kind]-order[b.kind]||collator.compare(a.label,b.label));
}
