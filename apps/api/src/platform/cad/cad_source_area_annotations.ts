import {cadAreaTerms,cadCableSpecificationTerms,cadDimensionAxisTerms,cadDimensionMarkFamilies,cadLinearDimensionTerms,cadMarkedDimensionShortTerms,cadOpeningAttributeTerms,cadPairedDimensionTerms,cadPipeSpecificationTerms,cadQualifiedPipeTerms,foldCadSourceTerm,indexCadSourceTerms} from './cad_source_terms.js';
import {bilingualCadSourceIdentifierParts,readCadSourceIdentifierConcept} from './cad_source_terms.js';
import {cadHvacRefrigerantAndDrainTerms,cadHydronicPipeSpecificationTerms} from './cad_source_terms.js';
import {cadSiteContourAnnotationLayerTerms,cadSiteContourLabelTerms,cadSiteParkingCountTerms,foldCadSourceIdentifier} from './cad_source_terms.js';
import {quantityAdd,quantityDecimal,quantityFormat} from './quantities/quantity_decimal.js';

const areaConcepts=indexCadSourceTerms(cadAreaTerms);
const dimensionConcepts=indexCadSourceTerms(cadLinearDimensionTerms);
const pairedConcepts=indexCadSourceTerms(cadPairedDimensionTerms);
const dimensionAxes=indexCadSourceTerms(cadDimensionAxisTerms);
const openingAxes=indexCadSourceTerms({width:cadOpeningAttributeTerms.width,height:cadOpeningAttributeTerms.height});
const markedDimensionConcepts=new Map(Object.entries(cadMarkedDimensionShortTerms)
  .map(([family,terms])=>[family,new Map(Object.entries(terms))]));
const areaDeclaration=/^([^:\uff1a\r\n]{1,100})[:\uff1a][^\S\r\n]*((?:0|[1-9][0-9]{0,14})(?:\.[0-9]{1,12})?)[^\S\r\n]*(平方米|㎡|m²|m2|sq\.?[ \t]+m\.?|square[ \t]+met(?:er|re)s?|ft²|ft2|sq\.?[ \t]+ft\.?|square[ \t]+(?:feet|foot))$/iu;
const linearNumber=String.raw`((?:0|[1-9][0-9]{0,14})(?:\.[0-9]{1,12})?)`;
const linearUnit=String.raw`(毫米|厘米|米|英寸|英尺|mm|cm|m|in\.?|inch(?:es)?|ft\.?|feet|foot|["′″'’”])`;
const gap=String.raw`[^\S\r\n]*`;
const dimensionDeclaration=new RegExp(String.raw`^([^:=\uff1a\uff1d\r\n]{1,100})[:=\uff1a\uff1d]${gap}${linearNumber}(?:${gap}[x×]${gap}${linearNumber})?${gap}${linearUnit}$`,'iu');
const linearValue=new RegExp(`^${linearNumber}${gap}${linearUnit}$`,'iu');
const dimensionLabelAndValue=/^([^:=\uff1a\uff1d\r\n]{1,100})[:=\uff1a\uff1d][^\S\r\n]*([^\r\n]+)$/u;
const architecturalFeet=/^((?:0|[1-9][0-9]{0,14}))[ \t]*(['′’])[ \t]*-?[ \t]*(.+)$/u;
const fractionalInches=/^(?:((?:0|[1-9][0-9]{0,14}))(?:[ \t]+|[ \t]*-[ \t]*))?([1-9][0-9]{0,3})\/([1-9][0-9]{0,3})[ \t]*("|″|”|in\.?|inch(?:es)?)$/iu;
const fractionGlyphInches=/^(?:((?:0|[1-9][0-9]{0,14}))[ \t\u00a0\u202f]*-?[ \t\u00a0\u202f]*)?([¼½¾⅕⅖⅗⅘⅛⅜⅝⅞⅒])[ \t\u00a0\u202f]*("|″|”|in\.?|inch(?:es)?)$/iu;

function linearAnnotationText(row:Record<string,string>,plainText:string,rawText:string){
 if(row.entityType!=='MTEXT'||!plainText.includes('\\S'))return plainText;
 const authored=[...rawText.matchAll(/(\\+)S([1-9][0-9]{0,3}[/#][1-9][0-9]{0,3});/gu)]
   .filter(match=>match[1]!.length===1).map(match=>match[2]);
 const stack=/(\{)?\\S([1-9][0-9]{0,3}[/#][1-9][0-9]{0,3});(\})?/gu;
 const displayed=[...plainText.matchAll(stack)];
 // The display projection also emits literal escapes. Bind each numeric stack
 // to a source MTEXT command before interpreting it as a fraction.
 if(!authored.length||authored.length!==displayed.length||
   displayed.some((match,index)=>Boolean(match[1])!==Boolean(match[3])||match[2]!==authored[index]))return plainText;
 return plainText.replace(stack,(_,_brace:string|undefined,fraction:string)=>' '+fraction.replace('#','/')+' ').replace(/\u00a0/gu,' ');
}

function sourceAnnotationEvidence(row:Record<string,string>,sourceSha256:string,snapshotId:string,kind:'area'|'dimension'|'cable'|'pipe'|'parking'|'contour'|'flange'){
 if(!/^[a-f0-9]{64}$/u.test(sourceSha256)||!snapshotId||snapshotId.length>256
   ||row.drawingId!=='cad-drawing:'+sourceSha256.slice(0,32)||!/^cad-entity:[a-f0-9]{32}$/u.test(row.entityId??'')
   ||!['TEXT','MTEXT'].includes(row.entityType??'')||!row.containerName||typeof row.layer!=='string'
   ||typeof row.handle!=='string'||row.handle.length>256||Buffer.byteLength(row.text!)>32768||Buffer.byteLength(row.plainText!)>32768)
   throw Error(`Source ${kind} annotation identity or text evidence changed`);
 return {sourceSha256,sourceSnapshotId:snapshotId,sourceTable:'texts' as const,entityId:row.entityId!,handle:row.handle,
   containerName:row.containerName,layer:row.layer,rawText:row.text!,plainText:row.plainText!,
   coordinateUnitApplied:false as const,associatedObjectId:null,measurementScopeConfirmed:false as const,
   professionalQuantityApproved:false as const,quantityEligible:false as const,scopeAdditive:false as const};
}

const diameterPrefix=String.raw`(?:%%C|[Ø⌀∅ΦФ])`;
const flangeDiameter=String.raw`([0-9]{1,7}(?:\.[0-9]{1,6})?) *(MM|IN|毫米|英寸|")?`;
const flangeHolePattern=new RegExp(
 `^([1-9][0-9]?)\\s*[X×] *${diameterPrefix} *${flangeDiameter} *(?:HOLES? +)?`+
 `(?:EQ\\.? *SP\\.? +ON|EQUALLY SPACED ON|均布于|均布在) *${diameterPrefix} *${flangeDiameter} *`+
 `(?:P\\.?C\\.?D\\.?|B\\.?C\\.?D\\.?|BOLT CIRCLE(?: DIAMETER)?|PITCH CIRCLE DIAMETER|分度圆|螺栓孔分布圆)$`,"u");

export function readSourceFlangeHoleAnnotations(records:readonly Record<string,string>[],sourceSha256:string,snapshotId:string){
 return records.flatMap(row=>{
  if(row.containerName!=='Model'||typeof row.plainText!=='string'||typeof row.text!=='string')return [];
  const match=flangeHolePattern.exec(foldCadSourceTerm(row.plainText));
  if(!match)return [];
  const [,count,hole,holeUnit,pitch,pitchUnit]=match;
  if(Number(count)<3||Number(hole)<=0||Number(pitch)<=0)return [];
  const unit=(suffix:string|undefined)=>suffix?suffix==="MM"||suffix==="毫米"?"mm" as const:"in" as const:null;
  const at=[row.insertX,row.insertY,row.insertZ].map(cell=>cell?.trim()?Number(cell):NaN);
  const height=Number(row.height);
  return [{...sourceAnnotationEvidence(row,sourceSha256,snapshotId,'flange'),declaredHoleCount:Number(count),
    holeDiameter:{value:hole!,unit:unit(holeUnit)},pitchDiameter:{value:pitch!,unit:unit(pitchUnit)},equalSpacingDeclared:true as const,
    anchorRaw:at.every(Number.isFinite)?at as [number,number,number]:null,labelHeightRaw:Number.isFinite(height)&&height>0?height:null}];
 });
}

const parkingConcepts=indexCadSourceTerms(cadSiteParkingCountTerms);
const parkingLabelFirst=/^([^:=\r\n]{1,80}?)(?: *[:=] *| +)(0|[1-9][0-9]{0,5}) *(SPACES?|STALLS?|BAYS?|个|辆)?$/u;
const compactHanParking=/^([\p{Script=Han}]+)(0|[1-9][0-9]{0,5}) *(个|辆)?$/u;
const parkingCountFirst=/^(0|[1-9][0-9]{0,5})(?: +| *(?:个|辆) *)([^:=\r\n]{1,80})$/u;

export function readSourceParkingAnnotations(records:readonly Record<string,string>[],sourceSha256:string,snapshotId:string){
 return records.flatMap(row=>{
  if(typeof row.plainText!=='string'||typeof row.text!=='string')return [];
  const text=foldCadSourceTerm(row.plainText);
  const labeled=parkingLabelFirst.exec(text)??compactHanParking.exec(text);
  const counted=labeled?null:parkingCountFirst.exec(text);
  const label=labeled?.[1]??counted?.[2],count=labeled?.[2]??counted?.[1];
  if(!label||count===undefined)return [];
  const declarationConcept=readCadSourceIdentifierConcept(parkingConcepts,label.trim());
  if(!declarationConcept||label.trim()==='PARKING'&&!/^(?:SPACES?|STALLS?|BAYS?)$/u.test(labeled?.[3]??''))return [];
  return [{...sourceAnnotationEvidence(row,sourceSha256,snapshotId,'parking'),declarationConcept,declaredCount:Number(count)}];
 });
}

const contourLabels=indexCadSourceTerms(cadSiteContourLabelTerms);
const contourAnnotationLayers=indexCadSourceTerms(cadSiteContourAnnotationLayerTerms,foldCadSourceIdentifier);
const contourValue=/^(?:([^:\r\n]{1,80}): *)?([+-]?(?:0|[1-9][0-9]{0,8})(?:\.[0-9]{1,6})?) *(M|METERS?|METRES?|米|FT|FEET|FOOT|英尺)?$/u;

export function readSourceContourAnnotations(records:readonly Record<string,string>[],sourceSha256:string,snapshotId:string){
 return records.flatMap(row=>{
  if(row.containerName!=='Model'||typeof row.plainText!=='string'||typeof row.text!=='string'||
    typeof row.layer!=='string'||row.layer.includes('|'))return [];
  const match=contourValue.exec(foldCadSourceTerm(row.plainText));
  if(!match)return [];
  const [,label,value,unit]=match;
  if(label?!readCadSourceIdentifierConcept(contourLabels,label.trim()):
    !/^[+-][0-9]+\.[0-9]+$/u.test(value!)||
    !readCadSourceIdentifierConcept(contourAnnotationLayers,foldCadSourceIdentifier(row.layer)))return [];
  const coordinates=[row.insertX,row.insertY,row.insertZ].map(cell=>cell?.trim()?Number(cell):NaN);
  const height=Number(row.height);
  return [{...sourceAnnotationEvidence(row,sourceSha256,snapshotId,'contour'),declaredElevation:value!,
    declaredUnit:unit?/^(?:M|METERS?|METRES?|米)$/u.test(unit)?'m' as const:'ft' as const:null,
    anchorRaw:coordinates.every(Number.isFinite)?coordinates as [number,number,number]:null,
    labelHeightRaw:Number.isFinite(height)&&height>0?height:null}];
 });
}

/** Explicit source text declarations, independent of drawing-coordinate units.
 * This is neither geometric normalization nor approval of a measurement scope. */
export function reviewSourceAreaAnnotations(records:readonly Record<string,string>[],sourceSha256:string,snapshotId:string){
 const items=[];
 for(const row of records){
  // Retained providers may lack the dedicated text projection. Keep ordinary
  // text reading available without fabricating a normalized annotation.
  if(typeof row.plainText!=='string'||typeof row.text!=='string')continue;
  const match=areaDeclaration.exec(row.plainText.trim());
  if(!match)continue;
  const declarationLabel=match[1]!.trim(),declarationConcept=readCadSourceIdentifierConcept(areaConcepts,foldCadSourceTerm(declarationLabel));
  if(!declarationConcept)continue;
  const explicitTextUnit=match[3]!;
  const canonicalUnit=/ft|feet|foot/iu.test(explicitTextUnit)?'ft2' as const:'m2' as const;
  items.push({...sourceAnnotationEvidence(row,sourceSha256,snapshotId,'area'),
    declarationLabel,declarationConcept,declaredValue:match[2]!,explicitTextUnit,canonicalUnit});
 }
 return {schemaVersion:'cad-source-area-annotation-review.v1' as const,methodVersion:'explicit-area-text-declaration-v1' as const,
  sourceSha256,sourceSnapshotId:snapshotId,scope:'selected_native_text_page' as const,inspectedRows:records.length,recognizedRows:items.length,
  items,drawingAnnotationInventoryComplete:false as const,geometryScaleInferred:false as const,duplicateDeclarationsSummed:false as const,
  professionalBoqComplete:false as const,limitations:['explicit_source_declarations_only','unrecognized_text_is_retained_in_records','no_floor_or_boundary_assignment','no_geometric_recalculation','no_measurement_standard_applied']};
}

const linearUnits:Readonly<Record<string,string>>={mm:'mm',毫米:'mm',cm:'cm',厘米:'cm',m:'m',米:'m',
  in:'in','in.':'in',inch:'in',inches:'in',英寸:'in','"':'in','″':'in','”':'in',
  ft:'ft','ft.':'ft',foot:'ft',feet:'ft',英尺:'ft',"'":'ft','′':'ft','’':'ft'};

function readDecimalLinearValue(text:string){
 const match=linearValue.exec(text);
 if(!match)return;
 return {declaredValue:match[1]!,explicitTextUnit:match[2]!,canonicalUnit:linearUnits[match[2]!.toLowerCase()]!};
}

function readInchFraction(text:string){
 const glyph=fractionGlyphInches.exec(text);
 const fraction=glyph?`${glyph[1]??''} ${glyph[2]!.normalize('NFKC').replace('⁄','/')} ${glyph[3]}`.trim():text;
 const match=fractionalInches.exec(fraction);
 if(!match)return;
 const [,whole,numerator,denominator,unit]=match;
 const n=BigInt(numerator!),d=BigInt(denominator!);
 if(n>=d)return;
 const value=quantityAdd(quantityDecimal(whole??'0'),{n,d});
 if(10n**12n%value.d!==0n)return;
 return {declaredValue:quantityFormat(value,12),explicitTextUnit:unit!,canonicalUnit:'in',
   sourceNotation:'fractional_inches' as const};
}

export function readCadSourceLinearValue(text:string):{
 declaredValue:string;explicitTextUnit:string;canonicalUnit:string;
 sourceNotation?:'fractional_inches'|'architectural_feet_inches';
}|undefined{
 const value=text.trim();
 const decimal=readDecimalLinearValue(value);
 if(decimal)return Number(decimal.declaredValue)>0?decimal:undefined;
 const feet=architecturalFeet.exec(value);
 if(!feet)return readInchFraction(value);
 const inchesText=feet[3]!.trim();
 const inches=readDecimalLinearValue(inchesText)??readInchFraction(inchesText);
 if(inches?.canonicalUnit!=='in'||Number(inches.declaredValue)>=12)return;
 const total=quantityAdd({n:BigInt(feet[1]!)*12n,d:1n},quantityDecimal(inches.declaredValue));
 if(total.n<=0n)return;
 return {declaredValue:quantityFormat(total,12),explicitTextUnit:feet[2]!+inches.explicitTextUnit,
   canonicalUnit:'in',sourceNotation:'architectural_feet_inches' as const};
}

export function readCadSourceDiameterValue(text:string){
 const value=text.trim();
 const prefix=/^(%%C|[⌀ØΦФ])[^\S\r\n]*/iu.exec(value);
 const measure=readCadSourceLinearValue(prefix?value.slice(prefix[0].length):value);
 return measure?{...measure,...(prefix?{diameterSymbol:prefix[1]!}:{})}:undefined;
}

function readDimensionAxis(label:string,tray:boolean){
 const term=foldCadSourceTerm(label);
 return readCadSourceIdentifierConcept(dimensionAxes,term)??
   (tray&&readCadSourceIdentifierConcept(markedDimensionConcepts.get("cable_tray")!,term)==="cable_tray_depth"?"depth":undefined);
}

function readPairedDimension(label:string,first:string,second:string){
 const normalized=foldCadSourceTerm(label);
 const completeConcept=readCadSourceIdentifierConcept(pairedConcepts,normalized);
 const order=completeConcept?null:/^(.+?)\s*\(([^()×]+?)[X×]([^()×]+?)\)$/u.exec(normalized);
 const declarationConcept=completeConcept??(order&&readCadSourceIdentifierConcept(pairedConcepts,order[1]!.trim()));
 if(!declarationConcept)return;
 const tray=declarationConcept==="cable_tray_size";
 const firstAxis=order&&readDimensionAxis(order[2]!,tray),secondAxis=order&&readDimensionAxis(order[3]!,tray);
 if(order&&(!firstAxis||!secondAxis||firstAxis===secondAxis||tray&&firstAxis!=="width"&&secondAxis!=="width"))return;
 return {declarationConcept,declaredValues:[first,second] as const,
   declaredAxes:firstAxis&&secondAxis?[firstAxis,secondAxis] as const:null};
}

function sourceTermPattern(terms:readonly string[]){
 return [...terms].sort((a,b)=>b.length-a.length)
   .map(term=>term.replace(/[.*+?^${}()|[\]\\]/gu,'\\$&').replaceAll(' ','[ \\t]+')).join('|');
}

const markedDimensionFamilies=Object.keys(cadDimensionMarkFamilies);
const markedDimensionFamilyIndex=new Map(Object.entries(cadDimensionMarkFamilies));
const latinDimensionFamilies=sourceTermPattern(markedDimensionFamilies.filter(term=>/^[A-Z]/u.test(term)));
const hanDimensionFamilies=sourceTermPattern(markedDimensionFamilies.filter(term=>/^\p{Script=Han}/u.test(term)));
const markedDimensionTail=String.raw`(?:#[ \t]*)?([A-Z]{1,6}-?[0-9]{1,6}[A-Z]?)`;
const latinMarkedDimension=new RegExp(`^(${latinDimensionFamilies})[ \\t]+${markedDimensionTail}[ \\t]+(.+)$`,'iu');
const hanMarkedDimension=new RegExp(`^(${hanDimensionFamilies})[ \\t]*${markedDimensionTail}(?:[ \\t]+(.+)|([^A-Za-z0-9_/-].*))$`,'iu');
const bilingualMarkedDimension=new RegExp(`^(.+?)[ \\t]+${markedDimensionTail}[ \\t]+(.+)$`,'iu');
const repeatedDimensionFamily=new RegExp(`^(?:(${latinDimensionFamilies})[ \\t]+|(${hanDimensionFamilies})[ \\t]*)`,'iu');

function readMarkedDimensionLabel(label:string){
 const english=latinMarkedDimension.exec(label);
 const chinese=english?null:hanMarkedDimension.exec(label);
 const matched=english??chinese??bilingualMarkedDimension.exec(label);
 if(!matched)return;
 const [,family,rawMark,separated,attached]=matched;
 const suffix=(separated??attached)!.trim();
 const familyKey=foldCadSourceTerm(family!);
 const componentFamily=readCadSourceIdentifierConcept(markedDimensionFamilyIndex,familyKey);
 if(!componentFamily)return;
 const declaredComponentMark={family:componentFamily,mark:rawMark!.toUpperCase(),rawMark:rawMark!};
 const repeated=repeatedDimensionFamily.exec(suffix);
 if(repeated){
  const repeatedName=(repeated[1]??repeated[2])!;
  if(cadDimensionMarkFamilies[foldCadSourceTerm(repeatedName)]===componentFamily){
   const dimension=suffix.slice(repeated[0].length);
   return {label:repeatedName+(repeated[1]?' ':'')+dimension,suffix:dimension,declaredComponentMark};
  }
 }
 const isHan=(name:string)=>/^\p{Script=Han}/u.test(name);
 const names=bilingualCadSourceIdentifierParts(familyKey);
 const dimensionFamily=names.find(name=>isHan(name)===isHan(suffix))??family!;
 return {label:dimensionFamily+(isHan(dimensionFamily)?'':' ')+suffix,suffix,declaredComponentMark};
}

const cableLabels=indexCadSourceTerms({cable:cadCableSpecificationTerms});
const bilingualMarkedSpecification=/^(.+?)[ \t]+(?:#[ \t]*)?([A-Z]{1,6}-?[0-9]{1,6}[A-Z]?)$/iu;
function readBilingualSpecificationMark(label:string){
 const match=bilingualMarkedSpecification.exec(label);
 if(!match)return;
 const key=foldCadSourceTerm(match[1]!);
 if(bilingualCadSourceIdentifierParts(key).length===2)return {key,rawMark:match[2]!};
}
const cableDeclaration=/^([^:\uff1a\r\n]{1,100})[:\uff1a][^\S\r\n]*([1-9][0-9]{0,3})[^\S\r\n]*(cores?|c|芯)(?:[^\S\r\n]*[x×][^\S\r\n]*|[^\S\r\n]+(?:of[^\S\r\n]+)?)([^\r\n]+)$/iu;
const conductorArea=new RegExp(`^${linearNumber}${gap}(mm²|mm2|mm\\^2|平方毫米)$`,'iu');
const wireGauge=/^(0|[1-9][0-9]?|[1-4]\/0)[^\S\r\n]+(AWG)$/iu;

export function reviewSourceCableAnnotations(records:readonly Record<string,string>[],sourceSha256:string,snapshotId:string){
 const items=records.flatMap(row=>{
  if(typeof row.plainText!=='string'||typeof row.text!=='string')return [];
  const match=cableDeclaration.exec(row.plainText.trim());
  if(!match)return [];
  const declarationLabel=match[1]!.trim();
  const marked=/^(CABLE|电缆)[ \t]*(?:#[ \t]*)?([A-Z]{1,6}-?[0-9]{1,6}[A-Z]?)$/iu.exec(declarationLabel);
   const bilingualMark=marked?undefined:readBilingualSpecificationMark(declarationLabel);
   if(!marked&&!readCadSourceIdentifierConcept(cableLabels,bilingualMark?.key??foldCadSourceTerm(declarationLabel)))return [];
  const area=conductorArea.exec(match[4]!),gauge=wireGauge.exec(match[4]!);
  const conductorSize=area&&Number(area[1])>0?{kind:'cross_section_area' as const,declaredValue:area[1]!,
    explicitTextUnit:area[2]!,canonicalUnit:'mm2' as const}:gauge?{kind:'wire_gauge' as const,declaredValue:gauge[1]!,
    explicitTextUnit:gauge[2]!,canonicalUnit:'AWG' as const}:undefined;
  if(!conductorSize)return [];
   const rawMark=marked?.[2]??bilingualMark?.rawMark;
  return [{...sourceAnnotationEvidence(row,sourceSha256,snapshotId,'cable'),declarationLabel,
    ...(rawMark?{declaredCableMark:{mark:rawMark.toUpperCase(),rawMark}}:{}),declaredCoreCount:match[2]!,
    coreCountLabel:match[3]!,conductorSize}];
 });
 return {schemaVersion:'cad-source-cable-annotation-review.v1' as const,sourceSha256,sourceSnapshotId:snapshotId,
  scope:'selected_native_text_page' as const,inspectedRows:records.length,recognizedRows:items.length,items,
  drawingAnnotationInventoryComplete:false as const,routeAssociationConfirmed:false as const};
}

const pipeLabels=indexCadSourceTerms({pipe:cadPipeSpecificationTerms});
const qualifiedPipeLabels=indexCadSourceTerms({...cadQualifiedPipeTerms,...cadHvacRefrigerantAndDrainTerms,...cadHydronicPipeSpecificationTerms});
const qualifiedPipeMark=new RegExp('^('+sourceTermPattern([...qualifiedPipeLabels.keys()])+')'+String.raw`[ \t]*(?:#[ \t]*)?([A-Z]{1,6}-?[0-9]{1,6}[A-Z]?)(?:[ \t]+(?:SIZE|SPECIFICATION)|[ \t]*规格)?$`,'iu');
const pipeDeclaration=/^([^:\uff1a\r\n]{1,100})[:\uff1a][^\S\r\n]*([^\r\n]+)$/u;
const nominalDn=/^DN[^\S\r\n]*([1-9][0-9]{0,4})$/iu;
const nominalNps=/^NPS[^\S\r\n]+((?:(?:[1-9][0-9]?[ -])?[1-9][0-9]?\/[1-9][0-9]?)|(?:(?:0|[1-9][0-9]?)(?:\.[0-9]{1,6})?))$/iu;
const explicitOutside=/^(?:OD|DE|(?:OUTSIDE|OUTER)[ \t]+DIAMETER|外径)[^\S\r\n]*([^\r\n]+)$/iu;
const outsideLabelSuffix=/(?:[ \t]+(?:OD|DE|(?:OUTSIDE|OUTER)[ \t]+DIAMETER)|[ \t]*外径)$/iu;
const insulationLabelSuffix=/(?:[ \t]+INSULATION[ \t]+(?:THICKNESS|THK\.?)|[ \t]*保温(?:层)?厚度)$/iu;
const materialLabelSuffix=/(?:[ \t]+(?:MATERIAL|MATL\.?)|[ \t]*(?:材质|材料))$/iu;

function readPipeReference(label:string){
 const marked=/^(?:PIPE[ \t]+|管道[ \t]*)(?:#[ \t]*)?([A-Z]{1,6}-?[0-9]{1,6}[A-Z]?)(?:[ \t]+(?:SIZE|SPECIFICATION)|[ \t]*规格)?$/iu.exec(label);
 const qualifiedMark=qualifiedPipeMark.exec(label);
 const bilingualMark=marked||qualifiedMark?undefined:readBilingualSpecificationMark(label);
 const key=bilingualMark?.key??foldCadSourceTerm(qualifiedMark?.[1]??label);
 const declaredPipeFamily=readCadSourceIdentifierConcept(qualifiedPipeLabels,key);
 if(!marked&&!declaredPipeFamily&&!readCadSourceIdentifierConcept(pipeLabels,key))return;
 const rawMark=marked?.[1]??qualifiedMark?.[2]??bilingualMark?.rawMark;
 return {...(declaredPipeFamily?{declaredPipeFamily}:{}),
   ...(rawMark?{declaredPipeMark:{mark:rawMark.toUpperCase(),rawMark}}:{})};
}

function readPipeSize(text:string,outsideDeclared:boolean){
 const outside=explicitOutside.exec(text);
 if(outsideDeclared||outside){
  const measure=readCadSourceDiameterValue(outside?.[1]??text);
  return measure?{kind:'outside_diameter' as const,...measure}:undefined;
 }
 const dn=nominalDn.exec(text);
 if(dn)return {kind:'nominal_diameter' as const,declaredValue:dn[1]!,notation:'DN' as const};
 const nps=nominalNps.exec(text);
 if(nps){
  const declaredValue=nps[1]!;
  const fraction=/(?:^|[ -])([1-9][0-9]?)\/([1-9][0-9]?)$/u.exec(declaredValue);
  if(fraction?Number(fraction[1])>=Number(fraction[2]):Number(declaredValue)<=0)return;
  return {kind:'nominal_pipe_size' as const,declaredValue,notation:'NPS' as const};
 }
}

export function reviewSourcePipeAnnotations(records:readonly Record<string,string>[],sourceSha256:string,snapshotId:string){
 const items=records.flatMap(row=>{
  if(typeof row.plainText!=='string'||typeof row.text!=='string')return [];
  const match=pipeDeclaration.exec(linearAnnotationText(row,row.plainText,row.text).trim());
  if(!match)return [];
  const declarationLabel=match[1]!.trim();
  const outside=outsideLabelSuffix.exec(declarationLabel);
  const pipeLabel=outside?declarationLabel.slice(0,outside.index):declarationLabel;
  const reference=readPipeReference(pipeLabel);
  if(!reference)return [];
  const pipeSize=readPipeSize(match[2]!,Boolean(outside));
  if(!pipeSize)return [];
  return [{...sourceAnnotationEvidence(row,sourceSha256,snapshotId,'pipe'),declarationLabel,...reference,pipeSize}];
 });
 return {schemaVersion:'cad-source-pipe-annotation-review.v1' as const,sourceSha256,sourceSnapshotId:snapshotId,
  scope:'selected_native_text_page' as const,inspectedRows:records.length,recognizedRows:items.length,items,
  drawingAnnotationInventoryComplete:false as const,routeAssociationConfirmed:false as const};
}

export function readSourcePipeInsulationAnnotations(records:readonly Record<string,string>[],sourceSha256:string,snapshotId:string){
 return records.flatMap(row=>{
  if(typeof row.plainText!=='string'||typeof row.text!=='string')return [];
  const match=dimensionLabelAndValue.exec(linearAnnotationText(row,row.plainText,row.text).trim());
  if(!match)return [];
  const declarationLabel=match[1]!.trim(),suffix=insulationLabelSuffix.exec(declarationLabel);
  if(!suffix)return [];
  const reference=readPipeReference(declarationLabel.slice(0,suffix.index));
  if(!reference?.declaredPipeMark)return [];
  const insulationThickness=readCadSourceLinearValue(match[2]!);
  if(!insulationThickness)return [];
  return [{...sourceAnnotationEvidence(row,sourceSha256,snapshotId,'pipe'),declarationLabel,...reference,
    declaredPipeMark:reference.declaredPipeMark,declarationConcept:"pipe_insulation_thickness" as const,insulationThickness}];
 });
}

export function readSourcePipeMaterialAnnotations(records:readonly Record<string,string>[],sourceSha256:string,snapshotId:string){
 return records.flatMap(row=>{
  if(typeof row.plainText!=='string'||typeof row.text!=='string')return [];
  const match=pipeDeclaration.exec(linearAnnotationText(row,row.plainText,row.text).trim());
  if(!match)return [];
  const declarationLabel=match[1]!.trim(),suffix=materialLabelSuffix.exec(declarationLabel);
  if(!suffix)return [];
  const reference=readPipeReference(declarationLabel.slice(0,suffix.index));
  if(!reference?.declaredPipeMark)return [];
  const declaredMaterial=match[2]!.trim();
  if(!declaredMaterial||declaredMaterial.length>120||/[\p{Cc}]/u.test(declaredMaterial)||
     /^(?:TBD|TBC|N\/?A|[-–—]+|待定|待核|不详)$/iu.test(declaredMaterial))return [];
  return [{...sourceAnnotationEvidence(row,sourceSha256,snapshotId,'pipe'),declarationLabel,...reference,
    declaredPipeMark:reference.declaredPipeMark,declaredMaterial}];
 });
}

export function reviewSourceDimensionAnnotations(records:readonly Record<string,string>[],sourceSha256:string,snapshotId:string){
 let recognizedRows=0;
 const items=records.flatMap(row=>{
  if(typeof row.plainText!=='string'||typeof row.text!=='string')return [];
  const original=row.plainText.trim();
  const text=linearAnnotationText(row,original,row.text).trim();
  const single=readAxisTaggedDimension(text)??readSingleDimension(text,original);
  const declarations=single?[single]:readCombinedDimensions(text);
  if(!declarations.length)return [];
  const source=sourceAnnotationEvidence(row,sourceSha256,snapshotId,'dimension');
  recognizedRows++;
  return declarations.map(declaration=>({...source,...declaration}));
 });
 const groups=new Map<string,{containerName:string;family:string;mark:string;declarations:{entityId:string;handle:string;concept:string;sourceDimensionIndex?:number}[]}>();
 for(const item of items){
  const mark=item.declaredComponentMark;
  if(!mark)continue;
  const containerName=item.containerName!,{family,mark:identifier}=mark;
  const key=JSON.stringify([containerName,family,identifier]);
  const group=groups.get(key)??{containerName,family,mark:identifier,declarations:[]};
  group.declarations.push({entityId:item.entityId,handle:item.handle,concept:item.declarationConcept,
    ...("sourceDimensionIndex" in item&&typeof item.sourceDimensionIndex==="number"?{sourceDimensionIndex:item.sourceDimensionIndex}:{})});
  groups.set(key,group);
 }
 return {schemaVersion:'cad-source-dimension-annotation-review.v1' as const,
  sourceSha256,sourceSnapshotId:snapshotId,scope:'selected_native_text_page' as const,inspectedRows:records.length,
  recognizedRows,items,markedComponents:[...groups.values()].map(group=>({...group,associationStatus:'declared_text_mark_only' as const})),
  drawingAnnotationInventoryComplete:false as const,geometryScaleInferred:false as const};
}

function readSingleDimension(text:string,original:string){
 const decimal=dimensionDeclaration.exec(text);
 const match=decimal??dimensionLabelAndValue.exec(text);
 if(!match)return;
 const declarationLabel=match[1]!.trim();
 const marked=readMarkedDimensionLabel(declarationLabel),label=marked?.label??declarationLabel;
 const concept=readCadSourceIdentifierConcept(dimensionConcepts,foldCadSourceTerm(label))??
   (marked?readMarkedDimensionConcept(marked.declaredComponentMark.family,marked.suffix):undefined);
 const originalValue=text!==original?dimensionLabelAndValue.exec(original)?.[2]:undefined;
 const measure=decimal?readDecimalDimension(decimal,concept,label):readDimensionWithExplicitUnits(match[2]!,concept,label,originalValue);
 if(!measure?.declaration)return;
 const {declaration,...units}=measure;
 return {declarationLabel,...declaration,...(marked?{declaredComponentMark:marked.declaredComponentMark}:{}),...units};
}

function readMarkedDimensionConcept(family:string,label:string){
 const terms=markedDimensionConcepts.get(family);
 return terms&&readCadSourceIdentifierConcept(terms,foldCadSourceTerm(label));
}

const axisTaggedConcepts:Readonly<Record<string,string>>={
 door:"door_opening_size",window:"window_opening_size",beam:"beam_section_size",
 column:"column_section_size",cable_tray:"cable_tray_size",
};

function readAxisTaggedDimension(text:string){
 const fragments=text.split(/[x×;；\r\n]+/iu).map(fragment=>fragment.trim());
 if(fragments.length!==2)return;
 const first=dimensionLabelAndValue.exec(fragments[0]!),second=dimensionLabelAndValue.exec(fragments[1]!);
 if(!first||!second)return;
 const marked=readMarkedDimensionLabel(first[1]!.trim());
 if(!marked)return;
 const family=marked.declaredComponentMark.family,declarationConcept=axisTaggedConcepts[family];
 const opening=family==="door"||family==="window";
 if(!declarationConcept||!opening&&/[;；\r\n]/u.test(text))return;
 const secondLabel=second[1]!.trim();
 const secondMarked=opening?readMarkedDimensionLabel(secondLabel):undefined;
 if(secondMarked&&(secondMarked.declaredComponentMark.family!==family||
   secondMarked.declaredComponentMark.mark!==marked.declaredComponentMark.mark))return;
 const axis=(label:string)=>readDimensionAxis(label,family==="cable_tray")??
   (opening?readCadSourceIdentifierConcept(openingAxes,foldCadSourceTerm(label)):undefined);
 const firstAxis=axis(marked.suffix);
 const secondAxis=axis(secondMarked?.suffix??secondLabel);
 if(!firstAxis||!secondAxis||firstAxis===secondAxis||![firstAxis,secondAxis].includes("width")||
   (opening?![firstAxis,secondAxis].includes("height"):
     ![firstAxis,secondAxis].some(axis=>axis==="depth"||axis==="height")))return;
 const secondDimension=readCadSourceLinearValue(second[2]!);
 if(!secondDimension)return;
 const explicitFirst=readCadSourceLinearValue(first[2]!);
 const firstDimension=explicitFirst??(secondDimension.sourceNotation!=="architectural_feet_inches"?
   readCadSourceLinearValue(first[2]!.trim()+" "+secondDimension.explicitTextUnit):undefined);
 if(!firstDimension)return;
 const sameUnit=firstDimension.canonicalUnit===secondDimension.canonicalUnit;
 return {declarationLabel:first[1]!.trim(),declarationConcept,declaredComponentMark:marked.declaredComponentMark,
   declaredAxes:[firstAxis,secondAxis] as const,
   declaredValues:[firstDimension.declaredValue,secondDimension.declaredValue] as const,
   canonicalUnit:sameUnit?secondDimension.canonicalUnit:null,explicitTextUnit:sameUnit?secondDimension.explicitTextUnit:null,
   sourceDimensions:[
     {...firstDimension,axis:firstAxis,unitSharedFromSecond:!explicitFirst},
     {...secondDimension,axis:secondAxis,unitSharedFromSecond:false},
   ] as const,sourceDimensionTexts:[first[2]!.trim(),second[2]!.trim()]};
}

function readCombinedDimensions(text:string){
 const fragments=text.split(/[;；\r\n]+/u).map(fragment=>fragment.trim());
 if(fragments.length<2||fragments.length>4)return [];
 const head=dimensionLabelAndValue.exec(fragments[0]!);
 const mark=head&&readMarkedDimensionLabel(head[1]!.trim())?.declaredComponentMark;
 if(!mark)return [];
 const terms=cadMarkedDimensionShortTerms[mark.family];
 if(!terms)return [];
 const familyConcepts=new Set(Object.values(terms));
 const items=fragments.map((sourceDimensionFragment,sourceDimensionIndex)=>{
  const match=dimensionLabelAndValue.exec(sourceDimensionFragment);
  if(!match)return;
  const declarationLabel=match[1]!.trim(),marked=readMarkedDimensionLabel(declarationLabel);
  if(sourceDimensionIndex===0&&!marked||
     marked&&(marked.declaredComponentMark.family!==mark.family||marked.declaredComponentMark.mark!==mark.mark))return;
   const declarationConcept=readCadSourceIdentifierConcept(dimensionConcepts,foldCadSourceTerm(marked?.label??declarationLabel))??
     readMarkedDimensionConcept(mark.family,marked?.suffix??declarationLabel);
  if(!declarationConcept||!familyConcepts.has(declarationConcept))return;
  const measure=readCadSourceLinearValue(match[2]!);
  if(!measure)return;
  return {declarationLabel,declarationConcept,...measure,declaredComponentMark:marked?.declaredComponentMark??mark,
    sourceDimensionFragment,sourceDimensionIndex};
 });
 return items.every(item=>item!==undefined)&&new Set(items.map(item=>item.declarationConcept)).size>1?items:[];
}

function readDecimalDimension(match:RegExpExecArray,concept:string|undefined,label:string){
 const [, ,first,second,explicitTextUnit]=match;
 if(Number(first)<=0)return;
 const declaration=second===undefined?(concept&&{declarationConcept:concept,declaredValue:first!}):
   (Number(second)>0&&readPairedDimension(label,first!,second));
 return {declaration,explicitTextUnit:explicitTextUnit!,canonicalUnit:linearUnits[explicitTextUnit!.toLowerCase()]!};
}

function readDimensionWithExplicitUnits(value:string,concept:string|undefined,label:string,originalValue=value){
 if(concept){
  const measure=readCadSourceLinearValue(value);
  if(!measure)return;
  const {declaredValue,...units}=measure;
  return {declaration:{declarationConcept:concept,declaredValue},...units};
 }
 const values=value.split(/[x×]/iu);
 if(values.length!==2)return;
 const right=readCadSourceLinearValue(values[1]!);
 if(!right)return;
 const left=readCadSourceLinearValue(values[0]!)??(right.canonicalUnit==='in'&&right.sourceNotation!=='architectural_feet_inches'?
   readCadSourceLinearValue(`${values[0]!.trim()}"`):undefined);
 if(!left)return;
 const declaration=readPairedDimension(label,left.declaredValue,right.declaredValue);
 if(!declaration)return;
 const sourceDimensionTexts=originalValue.split(/[x×]/iu).map(part=>part.trim());
 if(left.canonicalUnit==='in'&&right.canonicalUnit==='in'){
  return {declaration,canonicalUnit:'in',explicitTextUnit:right.explicitTextUnit,sourceDimensionTexts};
 }
 const sameUnit=left.canonicalUnit===right.canonicalUnit;
 return {declaration,canonicalUnit:sameUnit?right.canonicalUnit:null,explicitTextUnit:sameUnit?right.explicitTextUnit:null,
   sourceDimensions:[{...left,axis:declaration.declaredAxes?.[0]??null,unitSharedFromSecond:false},
     {...right,axis:declaration.declaredAxes?.[1]??null,unitSharedFromSecond:false}] as const,sourceDimensionTexts};
}
