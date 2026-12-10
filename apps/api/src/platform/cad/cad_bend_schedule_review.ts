import {readCadBendNote} from "./cad_sheet_metal_bend_review.js";
import {holeNoteDecimal,holeNoteUnitPattern,readHoleNoteUnit} from "./cad_hole_note_terms.js";
import {foldCadSourceTerm,indexCadSourceTerms,readCadSourceIdentifierConcept} from "./cad_source_terms.js";

const titles=indexCadSourceTerms({
  bend:["Bend Table","Bend Schedule","Sheet Metal Bend Table","Sheet Metal Bend Schedule","折弯表","折彎表","钣金折弯表","鈑金折彎表"],
});
const headings=indexCadSourceTerms({
  mark:["Tag","Mark","Bend Tag","Bend ID","Bend No.","Bend Number","折弯编号","折彎編號","编号","編號"],
  direction:["Direction","Bend Direction","折弯方向","折彎方向","方向"],
  angle:["Angle","角度"],
  bendAngle:["Bend Angle","Bending Angle","折弯角","折彎角","折弯角度","折彎角度"],
  includedAngle:["Included Angle","Inside Included Angle","Open Angle","Opening Angle","内夹角","內夾角","开口角","開口角"],
  insideRadius:["Inner Radius","Inside Radius","Inside Bend Radius","内半径","內半徑","折弯内半径","折彎內半徑"],
  thickness:["Thickness","Sheet Thickness","Material Thickness","板厚","厚度","材料厚度"],
  kFactor:["K-Factor","K Factor","K系数","K係數"],
  allowance:["Bend Allowance","BA","折弯补偿","折彎補償","折弯展开量","折彎展開量"],
  deduction:["Bend Deduction","BD","折弯扣除","折彎扣除","折弯扣除量","折彎扣除量"],
});
const clauseLabels={
  angle:"Angle",bendAngle:"Bend Angle",includedAngle:"Included Angle",insideRadius:"Inside Radius",
  thickness:"Thickness",kFactor:"K-Factor",allowance:"Bend Allowance",deduction:"Bend Deduction",
};
const angleUnitPattern="(°|%%D|DEG(?:REES?)?|度|RAD(?:IANS?)?)";
const lengths=new RegExp("^("+holeNoteDecimal+")(?:\\s*"+holeNoteUnitPattern+")?$","iu");
const angles=new RegExp("^("+holeNoteDecimal+")(?:\\s*"+angleUnitPattern+")?$","iu");
const lengthUnit=new RegExp("^"+holeNoteUnitPattern+"$","iu");
const angleUnit=new RegExp("^"+angleUnitPattern+"$","iu");
const scalar=new RegExp("^"+holeNoteDecimal+"$","u");
const qualifier=/\s*(?:\(([^()]+)\)|\[([^\[\]]+)\])\s*$/u;
const bendTag=/^[A-Z0-9][A-Z0-9_-]{0,23}$/iu;
const bendDirection=/^(?:BEND\s+)?(?:UP|DOWN|向[上下](?:折弯|折彎)?)$/iu;
const angleFields=new Set(["angle","bendAngle","includedAngle"]);

function measurementClause(field:keyof typeof clauseLabels,text:string,headerUnit:string|null){
  if(field==="kFactor")return !headerUnit&&scalar.test(text)?"K-Factor "+text:undefined;
  const isAngle=angleFields.has(field);
  const value=(isAngle?angles:lengths).exec(text);
  if(!value)return;
  const canonical=(unit:string)=>isAngle
    ?angleUnit.test(unit)?/^RAD/iu.test(unit)?"rad":"deg":null
    :lengthUnit.test(unit)?readHoleNoteUnit(unit):null;
  const fromCell=value[2]?canonical(value[2]):null;
  const fromHeader=headerUnit?canonical(headerUnit):null;
  if(headerUnit&&(!fromHeader||fromCell&&fromCell!==fromHeader))return;
  return [clauseLabels[field],value[1],fromCell??fromHeader].filter(Boolean).join(" ");
}

export function readCadBendSchedule({cells,rowCount,columnCount}:{
  cells:readonly (string|null)[];rowCount:number;columnCount:number;
}){
  const title=cells[0];
  if(!title||!readCadSourceIdentifierConcept(titles,foldCadSourceTerm(title))||
    rowCount<3||cells.slice(1,columnCount).some(Boolean))return;
  const columns=cells.slice(columnCount,2*columnCount).flatMap((rawHeading,index)=>{
    if(!rawHeading)return [];
    const heading=rawHeading.normalize("NFKC");
    const unqualifiedField=readCadSourceIdentifierConcept(headings,foldCadSourceTerm(heading));
    const unit=unqualifiedField?null:qualifier.exec(heading);
    const field=unqualifiedField??(unit?readCadSourceIdentifierConcept(headings,foldCadSourceTerm(heading.slice(0,unit.index))):undefined);
    return field?[{field,column:index+1,rawHeading,unit:(unit?.[1]??unit?.[2])?.trim()??null}]:[];
  });
  const mark=columns.find(column=>column.field==="mark"&&!column.unit);
  if(!mark||columns.length<2||new Set(columns.map(column=>column.field)).size!==columns.length)return;
  const rows=[];
  for(let index=2;index<rowCount;index++){
    const start=index*columnCount;
    const markText=cells[start+mark.column-1]?.trim();
    if(!markText||!bendTag.test(markText))continue;
    const clauses:string[]=[];
    const unresolvedColumns:number[]=[];
    for(const {field,column,unit} of columns){
      if(field==="mark")continue;
      const value=cells[start+column-1]?.normalize("NFKC").trim();
      if(!value)continue;
      const clause=field==="direction"
        ?!unit&&bendDirection.test(value)?value:undefined
        :measurementClause(field,value,unit);
      const parsed=clause?readCadBendNote("BEND; "+clause):undefined;
      if(parsed&&clause)clauses.push(clause);
      if(!parsed||field==="angle"||parsed.angleDeclarations.some(angle=>angle.unit===null)||
        parsed.lengthDeclarations.some(length=>length.unit===null))unresolvedColumns.push(column);
    }
    const values=readCadBendNote(["BEND",...clauses].join("; "));
    rows.push({row:index+1,mark:markText,unresolvedColumns,values:values?{
      direction:values.direction,bendAngleDegrees:values.bendAngleDegrees,insideRadiusMm:values.insideRadiusMm,
      thicknessMm:values.thicknessMm,kFactor:values.kFactor,bendAllowanceWrittenMm:values.bendAllowanceWrittenMm,
      bendDeductionWrittenMm:values.bendDeductionWrittenMm,bendAllowanceFromKFactorMm:values.bendAllowanceFromKFactorMm,
      allowanceAgreesAtWrittenPrecision:values.allowanceAgreesAtWrittenPrecision,
    }:null});
  }
  return {title,titleCell:{row:1,column:1},headerRow:2,columns,rows,quantityEligible:false as const};
}
