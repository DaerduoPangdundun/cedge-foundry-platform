function record(value:unknown):Record<string,unknown>|undefined{return value!==null&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:undefined;}
const missing:Record<string,string>={
  centerlineLength:'缺少可确认的墙体量测长度，请检查所选图元与原图单位。',
  rise:'请补充墙高及其尺寸来源。',
  thickness:'体积计算需要墙厚及其尺寸来源。',
  openingAreas:'请明确洞口扣减；无扣减也需要声明。'
};
const issues:Record<string,string>={
  opening_width_exceeds_wall_length:'洞口宽度超过采用的墙面长度，请核对墙面两端、洞口归属和单位。',
  opening_height_exceeds_wall_rise:'洞口高度超过申报墙高，请核对洞口高度、墙高及其依据。',
  source_opening_area_unavailable:'该句柄未返回可用的原图洞口面积，请核对图块、布局和尺寸。',
  source_unit_conflict:'原图单位证据存在冲突，请先核对图纸与项目单位，再重新读取。',
  source_units_or_length_unavailable:'原图单位或长度依据尚未确认，当前不能形成候选量。',
  source_coverage_unavailable_or_budget_exhausted:'尚未取得所需的解析覆盖依据，请检查覆盖情况与解析服务后重新读取。',
  deductions_exceed_gross_quantity:'洞口扣减超过墙面总面积，请核对扣减范围、面积和单位。',
  nonzero_result_below_reporting_precision:'非零结果小于当前报告精度，不能将其当作零工程量。',
  unit_missing_or_dimension_mismatch:'尺寸单位缺失或量纲不一致，请核对各项尺寸与单位。',
  invalid_source_witness:'量测来源依据未通过校验，请重新读取原图量测。',
  invalid_numeric_value:'尺寸数值不符合算量要求，请核对输入精度与范围。',
  positive_dimension_required:'墙高、墙厚等尺寸必须大于零。'
};
/** Read explicit calculator blockers; never infer a quantity or display raw provider diagnostics. */
export function cadDeclaredWallReviewMessages(value:unknown):string[]{
  const result=record(value),calculation=record(result?.calculation);
  if(result?.schema!=='cad-declared-wall-calculation.v1'||!calculation||calculation.candidateQuantity!==null)return [];
  const messages=new Set<string>();let unknown=false;
  const deductions=record(record(result.declarations)?.deductions);
  const openingReferences=new Map<string,string>();
  if(Array.isArray(deductions?.items))for(const item of deductions.items.slice(0,100)){
    const opening=record(item);
    if(typeof opening?.id==='string'&&typeof opening.reference==='string')openingReferences.set(opening.id,opening.reference);
  }
  const calculationIssues=(Array.isArray(calculation.issues)?calculation.issues:[]).slice(0,64);
  for(const item of calculationIssues){
    const issue=record(item),code=issue?.code;
    if(typeof code==='string'&&Object.hasOwn(issues,code)){
      const reference=typeof issue?.openingId==='string'?openingReferences.get(issue.openingId):undefined;
      messages.add(reference?`${reference} · ${issues[code]}`:issues[code]!);
    }else unknown=true;
  }
  for(const field of (Array.isArray(calculation.missingFields)?calculation.missingFields:[]).slice(0,32)){
    if(field==='openingAreas'&&calculationIssues.some(issue=>record(issue)?.code==='source_opening_area_unavailable'))continue;
    if(typeof field==='string'&&Object.hasOwn(missing,field))messages.add(missing[field]!);else unknown=true;
  }
  if(unknown||!messages.size)messages.add('还有待补充或复核的条件，请查看完整结果依据。');
  return [...messages];
}
