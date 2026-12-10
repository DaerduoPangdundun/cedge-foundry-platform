import {Button,HTMLTable} from '@blueprintjs/core';
import {useLayoutEffect,useState} from 'react';
import {CAD_DRAWING_SOURCE_SKIP_EXAMPLE_LIMIT,CAD_DRAWING_SOURCE_SKIP_MESSAGE_LIMIT,type CadDrawingSourceCopySkippedDiagnostics,type CadDrawingSourceSkipReason} from './cadDrawingSourceCopyDiagnostics';
export type CadDrawingSourceCopyDiagnosticsPanelProps={diagnostics:CadDrawingSourceCopySkippedDiagnostics;locale?:string};
const reasons:Record<CadDrawingSourceSkipReason,[string,string]>={numeric_range:['坐标或数值域超限','Coordinate or numeric range exceeded'],topology_budget:['拓扑计算超限','Topology processing limit'],hidden:['隐藏或空几何','Hidden or empty geometry'],unsupported:['不支持的几何','Unsupported geometry'],annotation:['注释或标注辅助几何','Annotation or dimension auxiliary geometry'],non_coplanar:['不在所选平面','Outside the selected plane'],non_uniform_curve:['曲线经过非等比变换','Non-uniform curve transform'],degenerate:['退化或无效几何','Degenerate or invalid geometry'],missing_curve_evidence:['缺少精确曲线证据','Missing exact curve evidence'],unsupported_curve_evidence:['曲线证据不匹配或不受支持','Unsupported or mismatched curve evidence']};
/** Bounded, read-only explanatory metadata. No placement or native certificate is inferred. */
export function CadDrawingSourceCopyDiagnosticsPanel({diagnostics,locale='zh-CN'}:CadDrawingSourceCopyDiagnosticsPanelProps){
 const zh=locale.startsWith('zh'),t=(cn:string,en:string)=>zh?cn:en;
 const [navigation,setNavigation]=useState(()=>({owner:diagnostics,page:0}));
 const count=Math.min(diagnostics.examples.length,diagnostics.exampleLimit,CAD_DRAWING_SOURCE_SKIP_EXAMPLE_LIMIT),pageCount=Math.max(1,Math.ceil(count/10));
 const page=navigation.owner===diagnostics?Math.min(navigation.page,pageCount-1):0;
 useLayoutEffect(()=>{setNavigation(current=>current.owner===diagnostics&&current.page<pageCount?current:{owner:diagnostics,page:0});},[diagnostics,pageCount]);
 const omitted=diagnostics.omittedCount+Math.max(0,diagnostics.examples.length-count),rows=diagnostics.examples.slice(page*10,Math.min(count,(page+1)*10));
 return <section aria-label={t('跳过源图元样本','Skipped source examples')} style={{color:'#344251',background:'#f4f6f8',padding:12,overflowWrap:'anywhere',userSelect:'text'}}>
  <p role="note" style={{marginTop:0}}>{t(`仅展示有界样本，另有 ${omitted} 项未列出；这些不是完整源证据。`,`Showing bounded examples; ${omitted} omitted. These are not complete source evidence.`)}</p>
  <p>{t('样本上限','Example limit')}: {Math.min(diagnostics.exampleLimit,CAD_DRAWING_SOURCE_SKIP_EXAMPLE_LIMIT)}</p>
  {count===0?<p>{t('没有可展示的跳过样本。','No skipped examples are available.')}</p>:<>
   <div style={{overflowX:'auto'}}><HTMLTable compact striped style={{width:'100%',color:'inherit'}} aria-label={t('跳过源图元样本表','Skipped source examples table')}>
    <thead><tr>{[t('原因','Reason'),t('源图元标识','Source handle'),t('图元类型','Entity type'),t('来源详情','Source details')].map(label=><th key={label} style={{color:'inherit'}}>{label}</th>)}</tr></thead>
    <tbody>{rows.map((example,index)=><tr key={`${page*10+index}-${example.sourceInstanceKey}`} data-source-skip-example><td>{reasons[example.reason][zh?0:1]}</td><td>{example.handle}</td><td>{example.entityType}</td><td><details><summary>{t('查看来源链','Show source chain')}</summary>
     {example.message&&<p data-source-skip-message style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{example.message.slice(0,CAD_DRAWING_SOURCE_SKIP_MESSAGE_LIMIT)}</p>}
     <dl><dt>{t('来源实例键','Source instance key')}</dt><dd style={{marginLeft:0,whiteSpace:'pre-wrap'}}>{example.sourceInstanceKey}</dd><dt>{t('基元路径','Primitive path')}</dt><dd style={{marginLeft:0}}>{JSON.stringify(example.primitivePath)}</dd></dl>
     {example.ancestors.length?<ol aria-label={t('原生来源链','Native source chain')}>{example.ancestors.map((ancestor,ordinal)=><li key={ordinal}><span>{ancestor.entityType} · {ancestor.handle}</span><div>{t('块定义','Block definition')}: {ancestor.definitionName??t('未提供定义名','Definition name unavailable')} ({t('标识','ID')}: {ancestor.blockId})</div>{ancestor.entityType.toUpperCase()==='MINSERT'&&<div>{t('阵列行/列（从1开始）','Array row/column (1-based)')}: {Math.floor(ancestor.arrayOrdinal/ancestor.columns)+1} / {ancestor.arrayOrdinal%ancestor.columns+1} · {t('总行/列','Rows/columns')}: {ancestor.rows} / {ancestor.columns}</div>}</li>)}</ol>:<p>{t('模型空间直接图元（无块实例祖先）。','Direct model-space entity (no block-instance ancestors).')}</p>}
    </details></td></tr>)}</tbody>
   </HTMLTable></div>
   <nav aria-label={t('样本分页','Example pages')} style={{display:'flex',alignItems:'center',gap:8,marginTop:8}}><Button small minimal icon="chevron-left" aria-label={t('上一页样本','Previous examples')} disabled={page===0} onClick={()=>setNavigation({owner:diagnostics,page:page-1})}/><span aria-live="polite">{page*10+1}–{Math.min(count,(page+1)*10)} / {count}</span><Button small minimal icon="chevron-right" aria-label={t('下一页样本','Next examples')} disabled={page+1>=pageCount} onClick={()=>setNavigation({owner:diagnostics,page:page+1})}/></nav>
  </>}
 </section>;
}
