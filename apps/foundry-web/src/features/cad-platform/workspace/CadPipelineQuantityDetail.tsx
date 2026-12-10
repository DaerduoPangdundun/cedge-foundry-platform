import type {BuildingItem} from '../workflow/domain/buildingQuantities';
import {record} from '../workflow/domain/value';
import {cadQuantityNumberDisplay} from './cadQuantityNumberDisplay';

const fields:Record<string,string>={pathLength:'按来源单位换算的路径长度',width:'截面宽度',height:'截面高度',outerDiameter:'标注外径'};
const unit=(value:string)=>value==='m2'?'m²':value==='m3'?'m³':value;
export function CadPipelineQuantityDetail({item}:{item:BuildingItem}){
  const review=item.intervalReview,blocked=review?.status==='blocked_target'||item.nativeInterval?.rowKind==='blocked_target';
  const conflict=Boolean(review?.conflictingSpecifications||review?.repeatedSameSpecification||review?.duplicateSourceRow);
  return <section className="cad-pipeline-calculations" data-cad-pipeline-calculations>
    <strong>当前分段几何候选量</strong>
    <p>仅对应当前来源分段，不作为安装合计。跨分段汇总前需核对目标区间、重复记录与构件身份。</p>
    {!item.unitUnknown?<p>按原图单位声明或本图确认记录换算，工程比例和专业口径仍需复核。</p>:null}
    {blocked?<p role="status">原生目标受阻，请先核对关联标注，暂不交付候选数量。</p>:null}
    {conflict?<p role="status">来源区间存在重复或规格冲突，计算值须复核后使用。</p>:null}
    {item.specification?.kind==='diameter_nominal'?<p>DN 是公称规格，本项不据此计算实测外径或管壁面积。</p>:null}
    {!item.calculations.length?<p>当前记录没有可交付的计算结果。</p>:null}
    {item.calculations.map(calculation=>{
      const available=!blocked&&!conflict&&!item.unitUnknown&&calculation.status==='calculated'&&calculation.candidateQuantity!==null;
      const diagnostic=!blocked&&!item.unitUnknown&&!available&&calculation.candidateQuantity!==null;
      return <article key={calculation.ruleId} className="cad-pipeline-calculation" data-cad-pipeline-calculation={calculation.ruleId}>
        <div className="cad-pipeline-calculation-heading"><strong>{calculation.label}</strong>
          <span data-cad-pipeline-candidate={available?'available':'withheld'} title={available?calculation.candidateQuantity??undefined:undefined}>
            {available?`${cadQuantityNumberDisplay('normalizedValue',calculation.candidateQuantity??undefined)} ${unit(calculation.unit)}`:blocked||conflict||calculation.status==='needs_review'?'待核查':'缺少条件'}
          </span>
        </div>
        <small>{calculation.formula}</small>
        {calculation.missingFields.length?<p>缺少：{calculation.missingFields.map(field=>fields[field]??field).join('、')}</p>:null}
        {item.unitUnknown?<p>原图坐标单位未确认，不展示米制候选值。</p>:null}
        {calculation.issues.length?<p>计算依据或数值精度需要复核。</p>:null}
        <details><summary>查看计算依据</summary>
          {diagnostic?<p data-cad-pipeline-diagnostic>保留的几何计算值：{calculation.candidateQuantity} {unit(calculation.unit)}；区间复核尚未通过。</p>:null}
          <dl>{Object.entries(calculation.inputs).map(([field,value])=>{const fact=record(value);return <div key={field}><dt>{fields[field]??field}</dt><dd>{item.unitUnknown&&field==='pathLength'?'原图坐标单位未确认':`${String(fact.value??'未提供')} ${String(fact.unit??'')}`}</dd></div>;})}</dl>
          <p style={{overflowWrap:'anywhere'}}>来源记录：{item.sourceRowId}</p>
        </details>
      </article>;
    })}
  </section>;
}
