import {Button,Tag} from '@blueprintjs/core';
import type {BuildingItem} from '../workflow/domain/buildingQuantities';
import {record} from '../workflow/domain/value';
import {cadQuantityNumberDisplay} from './cadQuantityNumberDisplay';
import {cadSourceFocusHandle} from './cadSourceFocus';

export function CadAreaQuantityDetail({item,onLocate,onLocateText}:{item:BuildingItem;onLocate?:()=>void;onLocateText?:(handle:string)=>void}){
  const area=record(item.areaReview);
  if(item.sourceTable!=='spaces'||area.schemaVersion!=='cad-building-area-review.v1'||area.sourceRowId!==item.sourceRowId||area.sourceSnapshotId!==item.sourceSnapshotId)return null;
  const calculation=item.calculations.find(value=>value.ruleId==='surface.native_net_area');
  const quantity=calculation?.candidateQuantity??undefined;
  const available=!item.unitUnknown&&area.requiresBoundaryReview===false&&calculation?.status==='calculated'&&calculation.candidateQuantity!==null;
  const scope=record(area.nativeScope);
  const sourceKind=area.status==='source_boundary'?'原图闭合边界':area.status==='line_face_review'?'线段拼接面域':
    area.status==='inferred_closure_review'?'推断闭合边界':undefined;
  const handle=typeof area.sourceHandle==='string'&&cadSourceFocusHandle.test(area.sourceHandle)?area.sourceHandle:undefined;
  const sourceText=item.label&&item.label!=='闭合区域候选'?item.label:undefined;
  const textEvidence=record(area.interiorTextEvidence);
  const textCount=typeof textEvidence.sourceCount==='number'?textEvidence.sourceCount:undefined;
  const displayText=typeof textEvidence.primaryDisplayText==='string'?textEvidence.primaryDisplayText:sourceText;
  const primaryTextSource=record(textEvidence.primarySource);
  const textHandle=typeof primaryTextSource.handle==='string'&&cadSourceFocusHandle.test(primaryTextSource.handle)?primaryTextSource.handle:undefined;
  const textOrdinals=Array.isArray(textEvidence.sourceOrdinalSample)?textEvidence.sourceOrdinalSample:[];
  const rawArea=typeof area.nativeAreaRaw==='string'?area.nativeAreaRaw:undefined;
  return <section data-cad-area-detail className="cad-pipeline-calculations">
    <strong>几何面积候选</strong>
    <div className="cad-pipeline-calculation">
      <strong data-cad-area-candidate={available?'available':'withheld'} title={available?quantity:undefined}>
        {available?`${cadQuantityNumberDisplay('normalizedValue',quantity)} m²`:item.unitUnknown?'单位待确认':'边界待核查'}
      </strong>
      <div className="cad-area-source-status">
        {sourceKind?<Tag minimal>{sourceKind}</Tag>:null}
        <Tag minimal intent="warning">用途待确认</Tag>
        {handle&&onLocate?<Button small minimal icon="locate" text="定位原图边界" onClick={onLocate}/>:null}
      </div>
      <p>图层和附近文字只用于复核。请核对原图用途，不同区域不能直接相加。</p>
      {item.unitUnknown?<p>保留原始面积，暂不换算平方米。</p>:<p>按原图单位声明或本图确认记录换算，工程比例仍需复核。</p>}
      {area.requiresBoundaryReview===true?<p role="status">线段组装、推定闭合或覆盖范围需要复核，暂不交付可采用的面积候选。</p>:null}
      {calculation?.issues.length?<p role="status">计算依据或面积报告精度需要复核。</p>:null}
      {area.sourceHolesAlreadyDeducted===true?<p data-cad-area-holes-deducted>原生孔洞已在净面积中扣除：{String(area.holeCount)} 个；不能重复扣减。</p>:null}
      <dl>
        {handle?<div><dt>原图句柄</dt><dd><code>{handle}</code></dd></div>:null}
        {item.layer?<div><dt>原图图层</dt><dd>{item.layer}</dd></div>:null}
        <div><dt>原始面积（原图单位²）</dt><dd title={rawArea}>{rawArea?cadQuantityNumberDisplay('sourceValue',rawArea):'未提供'}</dd></div>
        <div><dt>孔洞数量</dt><dd>{String(area.holeCount??'未提供')}</dd></div>
        <div><dt>推定闭合数量</dt><dd>{String(area.syntheticClosureCount??'未提供')}</dd></div>
        <div><dt>来源布局</dt><dd>{String(scope.containerName??'未提供')}</dd></div>
        <div><dt>来源平面 Z</dt><dd>{String(area.planeElevationRaw??'未提供')}</dd></div>
      </dl>
      {textCount===0?<p>边界内未检出原图文字</p>:textCount!==undefined?<>
        <p>边界内原图文字 {textCount} 条</p>
        {displayText?<p>解析器选取的文字：{displayText}</p>:null}
        {displayText&&textHandle&&onLocateText?<Button small minimal icon="locate" text="定位原图文字" onClick={()=>onLocateText(textHandle)}/>:null}
      </>:sourceText?<p>附近文字：{sourceText}</p>:null}
      <details><summary>查看面积来源依据</summary>
        {typeof primaryTextSource.ordinal==='number'?<p>所选文字来源序号：{primaryTextSource.ordinal}{textHandle?` · 句柄 ${textHandle}`:''}</p>:null}
        {textOrdinals.length>0&&!(textOrdinals.length===1&&textOrdinals[0]===primaryTextSource.ordinal)?<p>原图文字来源序号{textEvidence.sourceOrdinalSampleComplete===true?'':'（样本）'}：{textOrdinals.join('、')}。</p>:null}
        {!available&&!item.unitUnknown&&calculation?.candidateQuantity!==null&&calculation?.candidateQuantity!==undefined?<p data-cad-area-diagnostic>保留的几何计算值：{calculation.candidateQuantity} m²；边界复核尚未通过。</p>:null}
        <p>计算公式：{calculation?.formula??'未提供'}</p>
        <p>边界状态：{String(area.boundaryStatus??'未提供')}</p>
        <p>包含的其他候选：{String(area.containedCandidateCount??'未提供')}；包含本区域的候选：{String(area.containingCandidateCount??'未提供')}。包含关系不等于孔洞或扣减授权。</p>
        <p style={{overflowWrap:'anywhere'}}>来源记录：{item.sourceRowId}</p><p style={{overflowWrap:'anywhere'}}>来源快照：{item.sourceSnapshotId}</p>
      </details>
    </div>
  </section>;
}
