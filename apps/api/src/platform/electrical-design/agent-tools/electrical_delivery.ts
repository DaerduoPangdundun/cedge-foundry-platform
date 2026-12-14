import { recordValue as row } from "../../agents/runtime/platform_agent_runtime_values.js";
import { electricalSourceCellText } from "../review/electrical_text_bom.js";

type Row = Record<string, unknown>;

/** Check the source-specific prerequisites before the caller validates sealed page coverage. */
export function verifyElectricalDeliverySource(first: Row) {
  const terminalTable = first.schema === "cad-electrical-terminal-fields-review-v1";
  if (terminalTable && !(row(first.sourceTerminalFieldContext).exportProfileObserved === true && row(first.blockedPage).totalRows === 0))
    throw Error("Terminal source fields are unavailable or unqualified; physical counts remain unknown");
  return terminalTable;
}

/** Format only verified rows, preserving the source field witnesses and caller-supplied escaping. */
export function renderElectricalDelivery(
  schema: unknown, rows: Row[], candidate: boolean, chinese: boolean, cell: (value: unknown) => string
) {
  const total = rows.length, terminalTable = schema === "cad-electrical-terminal-fields-review-v1";
  const columns = schema==="cad-electrical-schematic-review-v1"
    ?["lineId","sourceDisplayedTag","sourceFullDeviceTag","nativeReferenceCount","candidateQuantity","quantityStatus"]
    :schema==="cad-electrical-symbol-properties-review-v1"
    ?["lineId","sourceSymbolLabel","sourceCoilLabel","sourceBlock","candidateQuantity","quantityStatus","sourceHandle"]
    :schema==="cad-electrical-unit-text-review-v1"
    ?["lineId","sourceUnitNumber","sourceUnitType","sourceDescription","candidateQuantity","quantityStatus","sourceHandle"]
    : undefined;
  let table: string | undefined;
  if (candidate && columns) {
    table=["| "+columns.join(" | ")+" |","| "+columns.map(()=>"---").join(" | ")+" |",
      ...rows.map(value=>"| "+columns.map(key=>cell(value[key])).join(" | ")+" |")].join("\n");
  }
  if(schema==="cad-text-source-parts-list-draft-v1"||schema==="eplan-source-parts-list-draft-v1"){
    const textParts=schema==="cad-text-source-parts-list-draft-v1";
    const headings=chinese?[textParts?"BOM 参考号":"设备标签原文","数量原文","说明","厂商","料号原文"]
      :[textParts?"BOM reference":"Source device tag","Source quantity","Description","Manufacturer","Source part number"];
    const source=(value:Row,role:string,fallback:unknown)=>{
      const field=row(row(value.fieldEvidence)[role]);
      return Object.hasOwn(field,"rawValue")?field.rawValue:fallback;
    };
    const literalCell=(value:unknown)=>cell(textParts&&typeof value==="string"?electricalSourceCellText(value):value??(chinese?"未提供":"not provided"))
      .replace(/([\\*_~\[\]])/gu,"\\$1");
    table=["| "+headings.join(" | ")+" |","| "+headings.map(()=>"---").join(" | ")+" |",...rows.map(value=>{
      const cells=[textParts?value.sourceItemReference:source(value,"deviceTag",value.deviceTag),
        textParts?value.sourceQuantityText:source(value,"quantity",value.sourceQuantity),source(value,"description",value.description),
        source(value,"manufacturer",value.manufacturer),source(value,"catalogNumber",null)];
      return "| "+cells.map(literalCell).join(" | ")+" |";
    })].join("\n");
  }
  if(terminalTable){
    const fields=[["sourceDisplayedTag",chinese?"图中设备显示标识":"Source displayed tag"],["pinOrTerminal",chinese?"端子/插针代号":"Terminal / pin"],
      ["level",chinese?"层号":"Level"],["pointWithDisplayedDt",chinese?"接点标注":"Connection point label"],
      ["allPointDesignations",chinese?"全部接点代号原文":"All designations (source)"],["allPointDescriptions",chinese?"全部接点说明原文":"All descriptions (source)"]];
    table=["| "+fields.map(([,label])=>label).join(" | ")+" |","| "+fields.map(()=>"---").join(" | ")+" |",
      ...rows.map(value=>{const fieldsValue: Record<string, unknown>={...row(value.sourceTerminalProperties),sourceDisplayedTag:value.sourceDisplayedTag};
        return "| "+fields.map(([key])=>cell(fieldsValue[key!]??(key==="sourceDisplayedTag"?(chinese?"未确认":"not established"):(chinese?"未提供":"not provided")))).join(" | ")+" |";})].join("\n");
  }
  const electricalBoundary=["cad-electrical-schematic-review-v1","cad-electrical-symbol-properties-review-v1","cad-electrical-unit-text-review-v1"].includes(String(schema))
    ? (chinese?"原理图中的出现次数不是实物数量；端子、交叉引用和选配条件仍须核对，此表不能直接用于采购。":"Schematic appearances are not physical device quantities. Terminals, cross references and optional configurations require review; this table is not a procurement BOM."):null;
  const heading = terminalTable?(chinese?`已核对当前源格式中的全部 ${total} 条端子属性记录；记录数不是物理端子或设备数量。`:
    `All ${total} qualified source terminal-property records are delivered; this is not a physical terminal or device count.`) : undefined;
  return {table, heading, boundary: electricalBoundary};
}
