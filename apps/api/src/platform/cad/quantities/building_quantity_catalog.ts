import source from "./building_quantity_rules.json" with {type:"json"};
import {createHash} from "node:crypto";
import {quantityDecimal} from "./quantity_decimal.js";
export type QuantityExpression = {field:string}|{sumField:string}|{constant:string}|{pi:true}|{op:"add"|"subtract"|"multiply";args:QuantityExpression[]};
export type QuantityField = {id:string;dimension:number;basis:string;label:string;many?:boolean};
export type QuantityRule = {id:string;label:string;unit:string;dimension:number;formula:string;expression:QuantityExpression;limitations:string[]};
export type QuantityCatalog = {schema:string;version:string;rounding:{decimalPlaces:number;method:string;pi:string};objectFields:QuantityField[];
  objectTypes:Array<{id:string;label:string;disciplines:string[];rules:string[]}>;rules:QuantityRule[]};
/** Versioned built-in data, never a caller-authored executable script. */
const catalog=source as QuantityCatalog;
const fields=new Map(catalog.objectFields.map(field=>[field.id,field]));
const rules=new Map(catalog.rules.map(rule=>[rule.id,rule]));
function dimension(expression:QuantityExpression):number {
  if("field" in expression||"sumField" in expression){const id="field" in expression?expression.field:expression.sumField,field=fields.get(id);
    if(!field||Boolean(field.many)!==("sumField" in expression))throw Error("Invalid built-in quantity field");return field.dimension;}
  if("constant" in expression){if(quantityDecimal(expression.constant).n<0n)throw Error("Invalid quantity constant");return 0;}
  if("pi" in expression){if(expression.pi!==true)throw Error("Invalid quantity pi expression");return 0;}
  if(!["add","subtract","multiply"].includes(expression.op)||expression.args.length<2||expression.args.length>8
    ||expression.op==="subtract"&&expression.args.length!==2)throw Error("Invalid built-in quantity expression");
  const dimensions=expression.args.map(dimension);
  if(expression.op==="multiply")return dimensions.reduce((a,b)=>a+b,0);
  if(dimensions.some(value=>value!==dimensions[0]))throw Error("Inconsistent built-in quantity dimensions");return dimensions[0]!;
}
if(catalog.schema!=="cad-building-quantity-catalog-v1"||!/^\d+\.\d+\.\d+$/u.test(catalog.version)
  ||catalog.rounding.method!=="half_up_at_result"||!Number.isSafeInteger(catalog.rounding.decimalPlaces)||catalog.rounding.decimalPlaces<0||catalog.rounding.decimalPlaces>9
  ||quantityDecimal(catalog.rounding.pi).n<=3n*quantityDecimal(catalog.rounding.pi).d||quantityDecimal(catalog.rounding.pi).n>=4n*quantityDecimal(catalog.rounding.pi).d
  ||fields.size!==catalog.objectFields.length||rules.size!==catalog.rules.length||new Set(catalog.objectTypes.map(type=>type.id)).size!==catalog.objectTypes.length
  ||catalog.objectFields.some(field=>!field.id||![0,1,2].includes(field.dimension)||!field.basis||typeof field.label!=="string"||field.many!==undefined&&typeof field.many!=="boolean")
  ||catalog.rules.some(rule=>dimension(rule.expression)!==rule.dimension||({m:1,m2:2,m3:3,count:0} as Record<string,number>)[rule.unit]!==rule.dimension)
  ||catalog.objectTypes.some(type=>type.rules.some(id=>!rules.has(id))))throw Error("Invalid built-in quantity catalog");
const digest=createHash("sha256").update(JSON.stringify(catalog)).digest("hex");
export function buildingQuantityCatalog():QuantityCatalog&{sha256:string}{return {...structuredClone(catalog),sha256:digest};}
export function buildingQuantityPolicy(){return {version:catalog.version,sha256:digest,rounding:{...catalog.rounding}};}
export function buildingQuantityField(id:string){const value=fields.get(id);if(!value)throw Error("Unknown building quantity field");return {...value};}
export function buildingQuantityRule(id:string){const value=rules.get(id);if(!value)throw Error("Unknown building quantity rule");return structuredClone(value);}
export function buildingQuantityObjectType(id:string){const value=catalog.objectTypes.find(type=>type.id===id);if(!value)throw Error("Unknown building object type");return structuredClone(value);}
export function buildingQuantityRequiredFields(expression:QuantityExpression):string[]{
  if("field" in expression)return[expression.field];if("sumField" in expression)return[expression.sumField];
  return "args" in expression?[...new Set(expression.args.flatMap(buildingQuantityRequiredFields))]:[];
}
