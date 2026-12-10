import {createHash} from "node:crypto";
import {buildingQuantityPolicy,buildingQuantityField,buildingQuantityObjectType,buildingQuantityRequiredFields,buildingQuantityRule,type QuantityExpression} from "./building_quantity_catalog.js";
import {quantityAdd,quantityDecimal,quantityFormat,quantityMultiply,quantitySubtract,type QuantityDecimal} from "./quantity_decimal.js";

export type QuantityWitness = {sourceSha256:string;snapshotId:string;table:string;rowId:string;field:string;kind:"native_geometry"|"source_annotation"|"manual_review"|"requester_declared"};
export type QuantityFact = {value:string;unit:string;basis:string;witness:QuantityWitness};
export type BuildingQuantityObject = {objectId:string;objectType:string;sourceSha256:string;
  scope:{containerType:string;containerName:string;quantityScope:string};fields:Record<string,QuantityFact|QuantityFact[]>};
const units:Record<string,{dimension:number;factor:string}>={
  m:{dimension:1,factor:"1"},mm:{dimension:1,factor:"0.001"},cm:{dimension:1,factor:"0.01"},ft:{dimension:1,factor:"0.3048"},in:{dimension:1,factor:"0.0254"},
  m2:{dimension:2,factor:"1"},mm2:{dimension:2,factor:"0.000001"},cm2:{dimension:2,factor:"0.0001"},ft2:{dimension:2,factor:"0.09290304"},in2:{dimension:2,factor:"0.00064516"},
  count:{dimension:0,factor:"1"}
};
export function normalizedBuildingLength(value:string,unit:string){
  const scale=units[unit];
  if(scale?.dimension!==1)throw Error("Unsupported building length unit");
  return quantityMultiply(quantityDecimal(value),quantityDecimal(scale.factor));
}
const sha=(value:unknown):value is string=>typeof value==="string"&&/^[a-f0-9]{64}$/u.test(value);
const label=(value:unknown):value is string=>typeof value==="string"&&value.length>0&&value.length<=512;
function canonical(value:unknown):unknown{return Array.isArray(value)?value.map(canonical):value&&typeof value==="object"
  ?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>[key,canonical(item)])):value;}
const digest=(value:unknown)=>createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");

/** A pure, deterministic calculator; authority and native reads belong to the CAD service. */
export function calculateBuildingQuantity(object:BuildingQuantityObject,ruleId:string){
  if(!object||!label(object.objectId)||!sha(object.sourceSha256)||!object.scope||!["containerType","containerName","quantityScope"].every(key=>label(object.scope[key as keyof typeof object.scope]))
    ||!object.fields||typeof object.fields!=="object"||Array.isArray(object.fields)||Object.keys(object.fields).length>32)throw Error("Invalid building quantity object");
  const objectType=buildingQuantityObjectType(object.objectType),rule=buildingQuantityRule(ruleId),catalog=buildingQuantityPolicy();
  if(!objectType.rules.includes(rule.id))throw Error("Quantity rule does not apply to this object type");
  const requiredFields=buildingQuantityRequiredFields(rule.expression),missingFields:string[]=[],issues:Array<{field:string;code:string}>=[];
  const normalized=new Map<string,QuantityDecimal>(),inputs:Record<string,QuantityFact|QuantityFact[]>={};
  for(const id of requiredFields){
    const definition=buildingQuantityField(id),input=object.fields[id];
    if(input===undefined||input===null||Array.isArray(input)&&input.length===0){missingFields.push(id);continue;}
    if(Boolean(definition.many)!==Array.isArray(input)||Array.isArray(input)&&input.length>10000){issues.push({field:id,code:"invalid_field_cardinality"});continue;}
    const facts=Array.isArray(input)?input:[input];let total=quantityDecimal("0"),invalid=false;
    const witnesses=new Set<string>();
    for(const fact of facts){
      const witness=fact?.witness,unit=units[fact?.unit];
      if(!witness||witness.sourceSha256!==object.sourceSha256||!["snapshotId","table","rowId","field"].every(key=>label(witness[key as keyof QuantityWitness]))
        ||!["native_geometry","source_annotation","manual_review","requester_declared"].includes(witness.kind)){issues.push({field:id,code:"invalid_source_witness"});invalid=true;continue;}
      // A snapshot identifies the read, not another physical source row. Replays
      // of the same field must not become additional deductions after rereading.
      const key=JSON.stringify([witness.sourceSha256,witness.table,witness.rowId,witness.field]);
      if(witnesses.has(key)){issues.push({field:id,code:"duplicate_source_witness"});invalid=true;continue;}witnesses.add(key);
      if(fact.basis!==definition.basis){issues.push({field:id,code:"measurement_basis_mismatch"});invalid=true;continue;}
      if(!unit||unit.dimension!==definition.dimension){issues.push({field:id,code:"unit_missing_or_dimension_mismatch"});invalid=true;continue;}
      try{const value=quantityDecimal(fact.value);
        if(value.n<0n||definition.dimension===0&&value.n%value.d!==0n){issues.push({field:id,code:"negative_or_fractional_count"});invalid=true;continue;}
        if(value.n===0n&&(["width","sectionDepth","planLength","planWidth","height","openingWidth","openingHeight","outerDiameter","innerDiameter","thickness","rise","crossSectionArea"].includes(id)||
          object.objectType==="pile"&&id==="centerlineLength")){issues.push({field:id,code:"positive_dimension_required"});invalid=true;continue;}
        total=quantityAdd(total,quantityMultiply(value,quantityDecimal(unit.factor)));
      }catch{issues.push({field:id,code:"invalid_numeric_value"});invalid=true;}
    }
    inputs[id]=structuredClone(input);if(!invalid)normalized.set(id,total);
  }
  const evaluate=(expression:QuantityExpression):QuantityDecimal=>{
    if("field" in expression)return normalized.get(expression.field)!;
    if("sumField" in expression)return normalized.get(expression.sumField)!;
    if("constant" in expression)return quantityDecimal(expression.constant);
    if("pi" in expression)return quantityDecimal(catalog.rounding.pi);
    const values=expression.args.map(evaluate);
    if(expression.op==="multiply")return values.reduce(quantityMultiply,quantityDecimal("1"));
    if(expression.op==="add")return values.reduce(quantityAdd,quantityDecimal("0"));
    const difference=quantitySubtract(values[0]!,values[1]!);if(difference.n<0n)throw Error("deductions_exceed_gross_quantity");return difference;
  };
  if(rule.id==="column.circular_hollow_volume"||rule.id==="pile.circular_hollow_volume"){
    const inner=normalized.get("innerDiameter"),outer=normalized.get("outerDiameter");
    if(inner&&outer&&inner.n*outer.d>=outer.n*inner.d)issues.push({field:"innerDiameter",code:"inner_diameter_must_be_smaller"});
  }
  let value:string|null=null;
  if(!missingFields.length&&!issues.length){try{const exact=evaluate(rule.expression),rounded=quantityFormat(exact,catalog.rounding.decimalPlaces);
    if(exact.n!==0n&&rounded==="0")issues.push({field:"result",code:"nonzero_result_below_reporting_precision"});else value=rounded;
  }catch{issues.push({field:"result",code:"deductions_exceed_gross_quantity"});}}
  const status=issues.length?"needs_review" as const:missingFields.length?"needs_input" as const:"calculated" as const;
  const calculationMethodVersion="source-bound-rational-v2";
  const inputFingerprint=digest({object,ruleId,ruleCatalogSha256:catalog.sha256,calculationMethodVersion});
  return {schema:"cad-building-quantity-v1",quantityId:"cad-building-quantity:"+inputFingerprint,objectId:object.objectId,objectType:object.objectType,
    sourceSha256:object.sourceSha256,scope:{...object.scope},ruleId:rule.id,ruleVersion:catalog.version,ruleCatalogSha256:catalog.sha256,
    label:rule.label,formula:rule.formula,unit:rule.unit,candidateQuantity:value,status,requiredFields,missingFields,issues,inputs,
    inputFingerprint,approvedQuantity:null,installationQuantity:null,automaticPromotionAllowed:false,
    calculationBasis:"source_bound_geometric_calculation",calculationMethodVersion,rounding:catalog.rounding,limitations:[...rule.limitations],
    projectMeasurementStandardApplied:false};
}
export type BuildingQuantityResult=ReturnType<typeof calculateBuildingQuantity>;
