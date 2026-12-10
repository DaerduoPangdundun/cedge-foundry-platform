import { type CadCandidate, type CadDrawing, type CadMeasurementVisibility, type MpolygonBoundarySummary } from "./types";
import { decimalIdentity, record, records, sourceDecimal, text } from "./value";

/** Native summary values use the visible partition; provenance counts keep the complete source ledger. */
export function readMeasurementVisibility(row:Record<string,unknown>,context:Record<string,unknown>={}):CadMeasurementVisibility|undefined{
  const required=row.methodVersion==='recursive-insert-affine-aggregation-v5-source-visible'||row.valueBasis==='source_visible';
  let value:Record<string,unknown>;try{value=record(JSON.parse(text(row.evidenceJson)));}catch{if(required)throw Error('The source visibility evidence is missing.');return;}
  if(value.schemaVersion!=='cad-source-visibility-quantity.v1'){if(required)throw Error('The source visibility evidence is missing.');return;}
  const fail=()=>{throw Error('The source visibility evidence does not match the measurement.');};
  const keys=['schemaVersion','summaryId','sourceDrawingSha256','valueBasis','status','allSource','sourceVisible','sourceHidden','rawLedgerRowCount','visibleContributingLedgerRowCount','hiddenContributingLedgerRowCount','mixedLedgerRowCount','rawSourcePrimitiveContributions','visibleSourcePrimitiveContributions','hiddenSourcePrimitiveContributions','arrayMultiplicity','countMeaning','arrayMultiplicityAlreadyAppliedToValues','hiddenCauses','layerVisibilityApplied','physicalPresenceEstablished','allSourceLedgerPreserved','partitionArithmetic'];
  if(keys.some(key=>!Object.hasOwn(value,key))||Object.keys(value).some(key=>!keys.includes(key)&&key!=='projectUnitPolicy'))fail();
  const summaryId=text(row.sourceSummaryId)||text(row.summaryId),sources=[row.drawingSourceSha256,row.sourceSha256,context.sourceSha256,record(context.drawing).sourceSha256,record(context.page).sourceSha256].filter(v=>v!==undefined&&v!==null&&v!=='');
  if(!/^cad-summary:[a-f0-9]{32}$/u.test(summaryId)||value.summaryId!==summaryId||!sources.length||sources.some(sha=>typeof sha!=='string'||!/^[a-f0-9]{64}$/u.test(sha)||sha!==value.sourceDrawingSha256)
    ||value.valueBasis!=='source_visible'||!['source_visible','source_hidden','mixed','not_evaluated'].includes(text(value.status))
    ||value.countMeaning!=='source_primitive_contributions_before_array_multiplicity'||value.arrayMultiplicityAlreadyAppliedToValues!==true||value.layerVisibilityApplied!==false||value.physicalPresenceEstablished!==false||value.allSourceLedgerPreserved!==true
    ||value.partitionArithmetic!=='binary64_independent_sums_without_subtraction')fail();
  if(Object.hasOwn(value,'projectUnitPolicy')){const policy=record(value.projectUnitPolicy);if(policy.kind!=='project-cad-unit-policy.v1'||policy.sourceDrawingSha256!==value.sourceDrawingSha256||policy.engineeringScaleVerified!==false||typeof policy.applied!=='boolean'||typeof policy.overridesDeclaredSource!=='boolean'||!text(policy.mode)||!text(policy.projectId)||!text(policy.revision))fail();}
  const decimal=(v:unknown,nullable=false)=>nullable&&v===null||typeof v==='string'&&decimalIdentity(v)!==null&&Number.isFinite(Number(v));
  for(const key of ['allSource','sourceVisible','sourceHidden']){if(key!=='allSource'&&value.status==='not_evaluated'&&value[key]===null)continue;const part=record(value[key]);if(Object.keys(part).length!==2||!decimal(part.sourceValue)||!decimal(part.normalizedValue,true))fail();}
  const counts=['rawLedgerRowCount','visibleContributingLedgerRowCount','hiddenContributingLedgerRowCount','mixedLedgerRowCount'];
  if(counts.some(key=>typeof value[key]!=='number'||!Number.isSafeInteger(value[key])||Number(value[key])<0))fail();
  const raw=Number(value.rawLedgerRowCount),visible=Number(value.visibleContributingLedgerRowCount),hidden=Number(value.hiddenContributingLedgerRowCount),mixed=Number(value.mixedLedgerRowCount);
  if(mixed>visible||mixed>hidden||visible>raw||hidden>raw||value.status!=='not_evaluated'&&visible+hidden-mixed!==raw
    ||value.status==='source_visible'&&(hidden!==0||visible!==raw)||value.status==='source_hidden'&&(visible!==0||hidden!==raw)||value.status==='mixed'&&(!visible||!hidden))fail();
  for(const key of ['rawSourcePrimitiveContributions','visibleSourcePrimitiveContributions','hiddenSourcePrimitiveContributions'])if(typeof value[key]!=='string'||!/^\d+$/u.test(value[key] as string))fail();
  if(value.arrayMultiplicity!==null&&(typeof value.arrayMultiplicity!=='string'||!/^\d+$/u.test(value.arrayMultiplicity)||BigInt(value.arrayMultiplicity)<1n)
    ||!Array.isArray(value.hiddenCauses)||new Set(value.hiddenCauses).size!==value.hiddenCauses.length||value.hiddenCauses.some(cause=>!['root_insert','ancestor_insert','source_member'].includes(cause)))fail();
  const equal=(a:unknown,b:unknown)=>{const x=typeof a==='string'?decimalIdentity(a):null,y=typeof b==='string'?decimalIdentity(b):null;return x&&y&&x.digits===y.digits&&x.power===y.power;};
  const current=record(value.sourceVisible),sourceValue=value.sourceVisible===null?null:current.sourceValue,normalized=value.sourceVisible===null?null:current.normalizedValue;
  if(value.status==='not_evaluated'&&(value.sourceVisible!==null||value.sourceHidden!==null))fail();
  if(normalized===null?text(row.candidateQuantity??row.normalizedValue)!=='':!equal(text(row.candidateQuantity??row.normalizedValue),normalized))fail();
  if(row.sourceValue!==undefined&&(sourceValue===null?text(row.sourceValue)!=='':!equal(text(row.sourceValue),sourceValue)))fail();
  for(const key of ['itemCount','evidenceCount'])if(row[key]!==undefined&&(!/^\d+$/u.test(text(row[key]))||BigInt(text(row[key]))!==BigInt(raw)))fail();
  return {...value,evidenceJson:text(row.evidenceJson)} as CadMeasurementVisibility;
}

export function reviewCandidates(value:unknown,sourceSha256:string):CadCandidate[]{return records(value).flatMap(row=>{
  if(row.hidden===true||row.sourceSha256!==sourceSha256||!text(row.markId)||!["length","area","count"].includes(text(row.kind)))return[];
  const qty=row.quantity===null?null:sourceDecimal(text(row.quantity)),source=record(row.source);
  return [{id:`review:${text(row.markId)}`,reviewMarkId:text(row.markId),label:text(row.text)||text(row.categoryName)||text(row.markId),specification:text(row.categoryName),quantity:row.quantityEligible===true?qty:null,sourceQuantity:qty??"",unit:text(row.unit),layer:"",container:"",scope:text(row.basis),sourceTable:"manual_review",handles:text(source.handle)?[text(source.handle)]:[],sourceFingerprint:text(row.sourceFingerprint),quantityEligible:row.quantityEligible===true,quantityBasis:text(row.quantityBasis),category:text(row.categoryName),tags:Array.isArray(row.tags)?row.tags.filter((v):v is string=>typeof v==="string"):[],nativeQuantity:source.nativeQuantity===null?null:text(source.nativeQuantity)||null,nativeUnit:text(source.nativeUnit)}];
});}

export function mpolygonBoundarySummary(row: Record<string, unknown>): MpolygonBoundarySummary | null {
  if (row.entityType !== "MPOLYGON") return null;
  let geometry: Record<string, unknown>;
  try {geometry = record(typeof row.geometryJson === "string" ? JSON.parse(row.geometryJson) : row.geometryJson);} catch {return null;}
  if (geometry.type !== "MPOLYGON" || geometry.displayOnly !== true || geometry.quantityEligible !== false || !Array.isArray(geometry.boundaryPaths) || !geometry.boundaryPaths.length) return null;
  const result: MpolygonBoundarySummary = {loops: geometry.boundaryPaths.length, outerRings: 0, holes: 0, annotations: 0, curvedVertices: 0, sourceSrid: text(geometry.sourceSrid), quantityEligible: false};
  for (const value of geometry.boundaryPaths) {
    const path = record(value), depth = path.areaNestingDepth;
    if (path.closed !== true || typeof path.boundaryAnnotation !== "boolean" || !Number.isSafeInteger(depth) || Number(depth) < 0 || Number(depth) >= result.loops || !Array.isArray(path.sourcePoints) || !Array.isArray(path.sourceBulges) || path.sourcePoints.length !== path.sourceBulges.length || !path.sourceBulges.every(b => typeof b === "number" && Number.isFinite(b))) return null;
    if (path.boundaryAnnotation) ++result.annotations;
    else if (Number(depth) % 2) ++result.holes;
    else ++result.outerRings;
    result.curvedVertices += path.sourceBulges.filter(b => b !== 0).length;
  }
  return result;
}

/** A source-list task never accepts a geometric family or approved quantities. */
function electricalContextTable(context:Record<string,unknown>):string {
  const encoded=context.sourceEvidenceEncoding==="root_source_context_v1"&&context.schema==="eplan-source-parts-list-draft-v1"&&context.sourceTable==="inserts"
    ||context.sourceEvidenceEncoding==="root_source_context_and_table_refs_v1"&&context.schema==="cad-text-source-parts-list-draft-v1"&&context.sourceTable==="texts";
  return encoded&&/^[a-f0-9]{64}$/u.test(text(context.sourceSha256))&&text(context.sourceSnapshotId)?text(context.sourceTable):"";
}

export function assertElectricalBomResult(result:Record<string,unknown>) {
  const sourceTables:Record<string,string>={"eplan-source-parts-list-draft-v1":"inserts","cad-text-source-parts-list-draft-v1":"texts"};
  const sourceTable=sourceTables[text(result.schema)];
  if (!sourceTable || result.sourceTable!==sourceTable || record(result.coverageAssessment).candidateFamily!=="electrical_parts_list"
    || result.approvedQuantity!==null || result.installationQuantity!==null || result.automaticPromotionAllowed!==false
    || records(result.lines).some(row=>(row.sourceTable??electricalContextTable(result))!==sourceTable || row.quantityUnit!=="source_parts_list_count"
      ||["sourceSha256","sourceSnapshotId","containerName"].some(key=>Object.hasOwn(row,key)&&row[key]!==result[key]))) {
    throw new Error("The electrical parts-list result does not match the selected task.");
  }
}

/** Formatting only: asterisks, spelling and source placeholders remain literal. */
export function electricalSourceCellText(value:unknown):string {
  const raw=text(value),formatted=/\\[fFACHQTWpcLlOoKkP~]/u.test(raw);
  const decoded=raw.replace(/\\U\+([\da-f]{4})/giu,(_,hex:string)=>String.fromCharCode(Number.parseInt(hex,16)))
    .replace(/\\[fFACHQTWpc][^;]*;/gu,"").replace(/\\[LlOoKk]/gu,"").replace(/\\P/gu," ").replace(/\\~/gu," ");
  return (formatted?decoded.replace(/[{}]/gu,""):decoded).trim();
}

/** UI discovery is limited to literal, source-authored references; the host rechecks access. */
export function electricalBomReferenceTargets(result:Record<string,unknown>):string[] {
  const family=text(record(result.coverageAssessment).candidateFamily),schema=text(result.schema);
  if(!(family==="electrical_parts_list"&&["eplan-source-parts-list-draft-v1","cad-text-source-parts-list-draft-v1"].includes(schema)
    ||family==="electrical_schematic"&&["cad-electrical-schematic-review-v1","cad-electrical-unit-text-review-v1"].includes(schema))
    ||records(result.lines).length||records(result.blocked).length
    ||result.automaticPromotionAllowed!==false)return [];
  const targets=new Set<string>();
  for(const ref of records(result.sourceDocumentReferences)){
    if(ref.referenceType!=="bill_of_materials"||ref.quantityTransferAllowed!==false||!text(ref.referenceId)||!text(ref.sourceHandle)
      ||!Array.isArray(ref.targetDrawingNumbers)||!ref.targetDrawingNumbers.length
      ||!ref.targetDrawingNumbers.every(value=>typeof value==="string"&&/^[A-Z]{1,4}\d{1,4}[-.]\d{1,4}[A-Z]?$/iu.test(value)))continue;
    for(const target of ref.targetDrawingNumbers as string[])targets.add(target.toUpperCase());
  }
  return [...targets];
}

export function electricalBomReferenceDrawing(drawings:CadDrawing[],sourceResourceId:string,target:string):CadDrawing {
  if(!sourceResourceId||!/^[A-Z]{1,4}\d{1,4}[-.]\d{1,4}[A-Z]?$/iu.test(target))throw new Error("Invalid literal BOM reference.");
  const escaped=target.replace(/\./gu,"\\."),name=new RegExp('(?:^|[ _.-])'+escaped+'$','iu');
  const matches=drawings.filter(drawing=>drawing.sourceScope==="project_file"&&drawing.sourceResourceId===sourceResourceId
    &&name.test(drawing.name.replace(/\.(?:dwg|dxf)$/iu,"")));
  const drawing=matches[0];
  if(matches.length!==1||!drawing?.fileId||!/^[a-f0-9]{64}$/u.test(drawing.sourceSha256??""))
    throw new Error("The referenced drawing was not resolved to a unique verified source.");
  return {id:text(drawing.id)||text(drawing.fileId),name:text(drawing.name),sourceScope:"project_file",fileId:text(drawing.fileId),sourceResourceId,sourceSha256:text(drawing.sourceSha256)};
}

export function schematicFunctionText(item:CadCandidate):string{
  const values=[...new Set((item.schematic?.componentFacts??[]).flatMap(fact=>[text(fact.functionText),text(fact.engravingText)]).filter(Boolean))];
  return values.filter(value=>!values.some(other=>other!==value&&other.split(" / ").includes(value))).join(" · ");
}

export function schematicTerminalText(item:CadCandidate):string{
  return [...new Set((item.schematic?.componentFacts??[]).flatMap(fact=>[
    ...(Array.isArray(fact.terminals)?fact.terminals.map(text):[]),text(record(fact.terminalProperties).pinOrTerminal),
    text(record(fact.terminalProperties).pointWithDisplayedDt)
  ]).filter(Boolean))].join(" / ");
}

export function candidateFromRow(row: Record<string, unknown>,context:Record<string,unknown>={}): CadCandidate | null {
  const id = text(row.lineId) || text(row.summaryId);
  if(context.schema==="cad-electrical-schematic-review-v1"){
    const references=records(row.references),displayed=text(row.sourceDisplayedTag)||text(row.definitionName),technical=Array.isArray(row.sourceTechnicalCharacteristics)?row.sourceTechnicalCharacteristics.filter((v):v is string=>typeof v==='string'&&!!v.trim()&&v.trim().replace(/^[-+]/,'')!==displayed.replace(/^[-+]/,'')):[];
    return {id,label:text(row.sourceDisplayedTag)||text(row.definitionName)||text(row.specification),specification:technical.join(" · "),quantity:null,sourceQuantity:"",unit:"",layer:"",container:"",scope:"single_drawing_reference_review",sourceTable:"inserts",handles:references.map(r=>text(r.sourceHandle)).filter(Boolean),quantityEligible:false,
      schematic:{displayedTag:displayed,manufacturer:text(row.manufacturer),catalogNumber:text(row.catalogNumber),technical,referenceCount:references.length,references,
        componentFacts:records(row.sourceComponentFacts).length?records(row.sourceComponentFacts):references.map(ref=>({sourceHandle:ref.sourceHandle,functionText:ref.functionText,engravingText:ref.sourceEngravingText,terminals:ref.terminals,terminalProperties:ref.sourceTerminalProperties})),
        sourceKind:"device_label",unresolvedFields:Array.isArray(row.unresolvedFields)?row.unresolvedFields.filter((v):v is string=>typeof v==='string'):[]}};
  }
  if(context.schema==="cad-electrical-symbol-properties-review-v1"||context.schema==="cad-electrical-text-annotation-review-v1"){
    const properties=record(row.sourceInstrumentProperties),annotation=context.schema==="cad-electrical-text-annotation-review-v1",label=annotation?text(row.sourceDescription)||text(row.sourceMarkerText):text(row.sourceSymbolLabel)||text(row.sourceCoilLabel)||text(properties.I_TAG)||text(properties.I_IDNO)||text(row.sourceBlock),handle=text(row.sourceHandle);
    return {id,label,specification:"",quantity:null,sourceQuantity:"",unit:"",layer:text(row.sourceLayer),container:"",scope:"single_drawing_reference_review",sourceTable:text(row.sourceTable),handles:handle?[handle]:[],quantityEligible:false,
      schematic:{displayedTag:label,manufacturer:text(row.manufacturer),catalogNumber:text(row.catalogNumber),technical:[],referenceCount:handle?1:0,references:handle?[row]:[],sourceKind:annotation?"text_annotation":"symbol_properties",unresolvedFields:Array.isArray(row.unresolvedFields)?row.unresolvedFields.filter((v):v is string=>typeof v==='string'):[]}};
  }
  if (!id) return null;
  const sourceTable=text(row.sourceTable)||electricalContextTable(context);
  if (row.quantityUnit === "source_parts_list_count" && ["inserts","texts"].includes(sourceTable)) {
    const sourceQuantityValue=sourceDecimal(text(row.sourceQuantity)),sourceQuantityText=text(row.sourceQuantityText);
    const fieldEvidence=record(row.fieldEvidence),quantityEvidence=record(fieldEvidence.quantity);
    const sourceQuantity=sourceQuantityValue??(sourceTable==="texts"&&row.sourceQuantity===null?sourceQuantityText:null);
    const sourceQuantityDisplay=Object.hasOwn(quantityEvidence,"rawValue")?electricalSourceCellText(quantityEvidence.rawValue):sourceQuantity;
    if (sourceQuantity === null || row.approvedQuantity !== null || row.installationQuantity !== null
      || row.automaticPromotionAllowed !== false || row.procurementEligible !== false) throw new Error("Unverified electrical source quantity.");
    const literal=(key:string)=>{const witness=record(fieldEvidence[key]);return electricalSourceCellText(Object.hasOwn(witness,"rawValue")?witness.rawValue:row[key]);};
    const deviceTag=literal("deviceTag"),sourceItemReference=literal("sourceItemReference"),description=literal("description"),handle=text(row.sourceHandle);
    const sourceCatalogNumber=text(row.catalogNumber),catalogNumber=!sourceCatalogNumber||sourceCatalogNumber.includes("***")?null:sourceCatalogNumber;
    const catalogEvidence=record(fieldEvidence.catalogNumber);
    const sourceCatalogNumberText=electricalSourceCellText(Object.hasOwn(catalogEvidence,"rawValue")?catalogEvidence.rawValue:row.catalogNumber);
    const unresolvedFields=Array.isArray(row.unresolvedFields)?row.unresolvedFields.filter((item):item is string=>typeof item==="string"):[];
    if(!catalogNumber&&!unresolvedFields.includes("catalogNumber"))unresolvedFields.push("catalogNumber");
    if(sourceQuantityValue===null&&!unresolvedFields.some(field=>field==="quantity"||field==="sourceQuantity"))unresolvedFields.push("quantity");
    return {id,label:[deviceTag,description].filter(Boolean).join(" · ") || id,specification:description,
      quantity:null,sourceQuantity:sourceQuantityDisplay??sourceQuantity,unit:"",layer:text(row.sourceLayer),container:text(row.containerName),
      scope:"electrical_parts_list",sourceTable,handles:handle?[handle]:[],
      quantityEligible:false,quantityBasis:"source_parts_list_count",
      electrical:{deviceTag,sourceItemReference,description,manufacturer:literal("manufacturer"),catalogNumber,sourceCatalogNumberText,sourceQuantityValue,sourceQuantityText,
        catalogNumberBasis:text(row.catalogNumberBasis),catalogNumberValidation:text(row.catalogNumberValidation),
        unresolvedFields,
        fieldEvidence:record(row.fieldEvidence),sourceEntityId:text(row.sourceEntityId),sourceHandle:handle,
        sourceSha256:text(row.sourceSha256??context.sourceSha256),sourceSnapshotId:text(row.sourceSnapshotId??context.sourceSnapshotId)}};
  }
  if(row.quantityUnit==="source_parts_list_count")throw new Error("The electrical source context is missing.");
  const measurementVisibility=readMeasurementVisibility(row,context);
  const quantityValue = measurementVisibility?measurementVisibility.sourceVisible?.normalizedValue:row.candidateQuantity ?? row.normalizedValue;
  const quantity = text(quantityValue);
  // Missing and unknown-unit evidence stays unavailable. Never manufacture a zero.
  const validQuantity = sourceDecimal(quantity);
  const unit = text(row.unit) || text(row.normalizedUnit);
  const handles = Array.isArray(row.sourceHandles) ? row.sourceHandles.filter((value): value is string => typeof value === "string") : [];
  let evidenceHandles: string[] = [];
  if (!handles.length && typeof row.evidenceEntityIdsJson === "string") {
    try { const value = JSON.parse(row.evidenceEntityIdsJson); if (Array.isArray(value)) evidenceHandles = value.filter((item): item is string => typeof item === "string"); } catch { /* unavailable provenance is left empty */ }
  }
  return {
    id, label: text(row.componentName) || text(row.definitionName) || text(row.specification) || text(row.layer) || id,
    specification: text(row.specification), quantity: validQuantity, sourceQuantity: quantity,
    unit: unit && !["unknown", "unconfirmed", "source_unit"].includes(unit) ? unit : "",
    layer: text(row.sourceLayer) || text(row.layer), container: text(row.containerName),
    scope: text(row.quantityScope) || text(row.relationshipKind),
    sourceTable: text(row.sourceTable) || "takeoff_summary", handles: handles.length ? handles : evidenceHandles,
    ...(measurementVisibility?{measurementVisibility,quantityBasis:'source_visible',quantityEligible:false}:{}),
    ...(Array.isArray(row.segmentIds) ? {segmentIds: row.segmentIds.filter((v): v is string => typeof v === "string")} : {}),
    ...(text(row.sourceSummaryId) ? {sourceSummaryId: text(row.sourceSummaryId)} : {}),
    ...(row.pricingEligible===false||row.quantityEligible===false||row.displayOnly===true?{quantityEligible:false}:{}),
    ...(Object.keys(record(row.primitiveQuery)).length ? {primitiveQuery: record(row.primitiveQuery)}
      : text(row.summaryId) ? {primitiveQuery: {table: "quantity_primitives", ...Object.fromEntries(
        ["layer", "entityType", "metricKind", "containerName", "containerType", "quantityScope", "calculation", "sourceUnitCode", "normalizedUnit", "definitionName"]
          .filter(key => typeof row[key] === "string" && row[key] !== "").map(key => [key, row[key]]))}} : {})
  };
}
