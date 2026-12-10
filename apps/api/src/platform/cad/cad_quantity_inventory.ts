import {z} from "zod";
import {nativePrimitiveVisibility} from "./quantities/native_quantity_visibility.js";
import {quantityAdd,quantityDecimal,quantityFormat,type QuantityDecimal} from "./quantities/quantity_decimal.js";

const rowCount=z.number().int().nonnegative().max(1_000_000);
export const cadQuantityLedgerInventorySchema=z.object({
  sourceRows:rowCount,modelMeasurementRows:rowCount,sourceHiddenRows:rowCount,
  quantifiedRows:rowCount,unresolvedRows:rowCount,summaryOmittedRows:rowCount,
}).strict().refine(value=>value.modelMeasurementRows<=value.sourceRows&&
  value.modelMeasurementRows===value.sourceHiddenRows+value.quantifiedRows+value.unresolvedRows&&
  value.summaryOmittedRows<=value.quantifiedRows+value.unresolvedRows);
export type CadQuantityLedgerInventory=z.infer<typeof cadQuantityLedgerInventorySchema>;

type Row={name:string;specification:string;unit:string;quantity:string|null;detail:string};
type QuantityTally={quantity:QuantityDecimal|null;known:number;unresolved:number};
type BlockCount={name:string;quantity:string|null;known:number;unresolved:number};
export type CadDrawingMeasurementReport={
  rows:Row[];
  notes:string[];
  blocks:{rows:BlockCount[];omittedRows:number};
};
const kinds=new Map([["area","面积"],["length","长度"],["count","个数"]]);
const maxGroups=2000;

function addQuantity(group:QuantityTally,amount:QuantityDecimal|undefined){
  if(amount){
    group.quantity=group.quantity?quantityAdd(group.quantity,amount):amount;
    group.known++;
  }else group.unresolved++;
}

/** Called once per native ledger row. Its projection is usable only after the ledger is verified at EOF. */
export function createCadMeasurementReport(sourceSha256:string){
  const drawing=`cad-drawing:${sourceSha256.slice(0,32)}`;
  const groups=new Map<string,QuantityTally & {name:string;unit:string;kind:string}>();
  const blocks=new Map<string,QuantityTally>();
  let omittedBlockRows=0;
  const inventory:CadQuantityLedgerInventory={sourceRows:0,modelMeasurementRows:0,sourceHiddenRows:0,quantifiedRows:0,unresolvedRows:0,summaryOmittedRows:0};
  return {
    observe(row:readonly string[]){
      inventory.sourceRows++;
      const handleRow=row[1]===drawing&&row[5]==="layout"&&row[6]==="Model"&&row[10]==="placed_entity";
      const kind=row[11]!;
      if(!handleRow||!kinds.has(kind))return;
      inventory.modelMeasurementRows++;
      const [, , , , , , , layer,entityType,definitionName, , ,sourceValue, ,normalizedValue,unit, , , ,evidenceJson]=row;
      const evidence=evidenceJson?nativePrimitiveVisibility({sourceValue,normalizedValue,evidenceJson},sourceSha256):undefined;
      if(evidence?.status==="source_hidden"){inventory.sourceHiddenRows++;return;}
      const visible=unit?evidence?.sourceVisible?.normalizedValue:undefined;
      let amount:QuantityDecimal|undefined;
      if(visible)try{amount=quantityDecimal(visible);}catch{/* Keep unsupported report precision pending. */}
      if(amount)inventory.quantifiedRows++;
      else inventory.unresolvedRows++;

      if(kind==="count"&&entityType==="INSERT"&&definitionName?.trim()){
        let block=blocks.get(definitionName);
        if(!block&&blocks.size<maxGroups){
          block={quantity:null,known:0,unresolved:0};
          blocks.set(definitionName,block);
        }
        // The visible native count already includes an INSERT array's multiplicity.
        if(block)addQuantity(block,unit==="count"&&amount&&amount.n%amount.d===0n?amount:undefined);
        else omittedBlockRows++;
      }

      const unitName=unit||"单位未知",key=JSON.stringify([layer,kind,unitName]);
      let group=groups.get(key);
      if(!group){
        if(groups.size>=maxGroups){inventory.summaryOmittedRows++;return;}
        group={name:layer||"0",unit:unitName,kind,quantity:null,known:0,unresolved:0};
        groups.set(key,group);
      }
      addQuantity(group,amount);
    },
    report():CadDrawingMeasurementReport{
      const rows=[...groups.values()].sort((a,b)=>a.name.localeCompare(b.name)||a.kind.localeCompare(b.kind))
        .map(group=>({name:group.name,specification:kinds.get(group.kind)!,unit:group.unit,quantity:group.quantity?quantityFormat(group.quantity,9):null,
          detail:`${group.known} 项有可核对的图面量${group.unresolved?`，${group.unresolved} 项待复核`:""}`}));
      const blockRows=[...blocks.entries()].sort(([a],[b])=>a.localeCompare(b))
        .map(([name,{quantity,known,unresolved}])=>({name,quantity:quantity?quantityFormat(quantity,0):null,known,unresolved}));
      return {
        rows,notes:["原图 Model 空间的直接放置几何，按图层、几何类型和单位汇总。仅供材料及安装量复核。",
          ...(inventory.summaryOmittedRows?["图层与单位组合超过报表上限，当前为部分汇总。"]:[]),
          ...(rows.length?[]:["当前图纸未生成可汇总的模型空间几何分组。"])],
        blocks:{rows:blockRows,omittedRows:omittedBlockRows},
      };
    },
    inventory:()=>cadQuantityLedgerInventorySchema.parse(inventory),
  };
}
