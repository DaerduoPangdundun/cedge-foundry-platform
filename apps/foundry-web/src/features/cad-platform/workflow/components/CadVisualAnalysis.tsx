import {CadButton} from "../../native/NativeCadControls";
import * as React from 'react';
import {cadComponentReview,componentReviewLabel,componentReviewStatus} from '../domain/componentReview';
export type CadVisualSummary={mode:'native'|'trimodal';status:string;findings:Array<{kind:string;handles:string[];label:string;note:string}>};
export function cadVisualSummary(value:unknown,sourceSha256:string):CadVisualSummary{
 const row=value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
 const fallback=(status:string):CadVisualSummary=>({mode:'native',status,findings:[]});
 if(!Object.keys(row).length)return fallback('not_requested');
 if(!/^[a-f0-9]{64}$/u.test(sourceSha256)||row.sourceSha256!==sourceSha256)return fallback('source_changed');
 if(row.mode==='native')return fallback(typeof row.status==='string'?row.status:'enhancement_unavailable');
 if(row.mode!=='trimodal'||!['completed','partial'].includes(String(row.status))||row.quantityEligible!==false||!Array.isArray(row.findings)||row.findings.length>16)return fallback('invalid_result');
 const findings:CadVisualSummary['findings']=[];
 for(const item of row.findings){const r=item as Record<string,unknown>;
  if(!r||typeof r!=='object'||!['classification','association','issue'].includes(String(r.kind))||!Array.isArray(r.handles)||!r.handles.length||r.handles.length>12||r.handles.some(h=>typeof h!=='string'||!/^[A-Fa-f0-9]{1,64}$/u.test(h))||new Set(r.handles).size!==r.handles.length||typeof r.label!=='string'||!r.label.trim()||r.label.length>160||typeof r.note!=='string'||r.note.length>1000)return fallback('invalid_result');
  findings.push({kind:String(r.kind),handles:r.handles as string[],label:r.label,note:r.note});
 }
 return {mode:'trimodal',status:String(row.status),findings};
}

export function CadVisualAnalysis({value,sourceSha256,locale,onLocate}:{value:unknown;sourceSha256:string;locale:string;onLocate?:(handle:string)=>void}){
 const summary=cadVisualSummary(value,sourceSha256),zh=locale.startsWith('zh'),hk=locale==='zh-HK';
 const raw=value&&typeof value==='object'?value as Record<string,unknown>:{},components=cadComponentReview(raw.componentReview,sourceSha256);
 const native=zh?(hk?'原生解析':'原生解析'):'Native parsing',enhanced=zh?'三合一解析':'Geometry + text + vision';
 const caption=summary.mode==='trimodal'?(zh?(hk?'AI 局部理解已完成，數量仍以原生證據及覆核為準。':'AI 局部理解已完成，数量仍以原生证据及核对为准。'):'AI reviewed a partial source view. Quantities remain native evidence for review.'):
  summary.status==='no_vision_model'?(zh?(hk?'未連接可用的視覺模型，繼續使用原生解析。':'未连接可用的视觉模型，继续使用原生解析。'):'No available vision model. Native parsing remains available.'):
  summary.status==='not_requested'?(zh?(hk?'本次結果來自原生解析。':'本次结果来自原生解析。'):'This result contains native parsing.'):
  (zh?(hk?'AI 輔助暫不可用，原生解析結果可繼續使用。':'AI 辅助暂不可用，原生解析结果可继续使用。'):'AI enhancement is unavailable. Native results remain available.');
 return <section aria-label={summary.mode==='trimodal'?enhanced:native} style={{flex:'0 0 auto',padding:'6px 18px',borderBottom:'1px solid #d9e0e9',background:'#f8fafc',fontSize:12}}>
  <strong>{summary.mode==='trimodal'?enhanced:native}</strong><span style={{marginLeft:12,color:'#53647a'}}>{components?(zh?`区域复核 ${components.completedRegions}/${components.totalRegions}，候选组 ${components.items.length}，正式工程量未确认。`:`Regions reviewed ${components.completedRegions}/${components.totalRegions}; ${components.items.length} candidate groups. Engineering quantities unconfirmed.`):caption}</span>
  {components?<details><summary style={{cursor:'pointer',paddingTop:5}}>{zh?'分区构件复核':'Regional component review'} ({components.items.length})</summary>
   <p style={{margin:'5px 0',color:'#53647a'}}>{zh?'每组保留原始编号，跨区按源图元合并。复合图形组可能包含多个构件，不能直接作为构件数量；用途、材质和规格仍需核实。':'Source identities are retained across regions. A compound group may contain multiple components and cannot be counted as one physical item. Use, material and specifications need review.'}</p>
   {(raw.componentReview as Record<string,unknown>)?.contextPartial===true?<p style={{color:'#886020'}}>{zh?'部分背景图块、填充或标注须在原图查看；这里只复核完整显示的候选，不代表全图清单。':'Some background blocks, hatches or annotations require the native viewer. Only fully displayed candidates are reviewed; this is not a full drawing inventory.'}</p>:null}
   <div style={{maxHeight:250,overflow:'auto'}}><table style={{width:'100%',borderCollapse:'collapse'}}><thead><tr>{(zh?['编号','区域','候选类型','识别建议','状态','来源']:['ID','Region','Shape','Proposed class','Status','Source']).map(h=><th key={h} style={{textAlign:'left',padding:5}}>{h}</th>)}</tr></thead>
   <tbody>{components.items.map(c=><tr key={c.id} style={{borderTop:'1px solid #e1e6ed'}}><td style={{padding:5}}>{c.displayId}</td><td>{c.ownerPacketId}</td><td>{componentReviewLabel(c.kind,locale)}</td><td>{componentReviewLabel(c.category,locale)}</td><td title={c.note}>{componentReviewStatus(c,locale)}</td><td><CadButton type="button" className="cad-button secondary small" onClick={()=>onLocate?.(c.sourceHandles[0]!)}>{c.sourceHandles[0]}</CadButton></td></tr>)}</tbody></table></div>
  </details>:null}
  {summary.mode==='trimodal'&&summary.findings.length>0?<details><summary style={{cursor:'pointer',paddingTop:5}}>{zh?(hk?'查看 AI 來源復核':'查看 AI 来源复核'):'View AI source review'} ({summary.findings.length})</summary>
   <div style={{maxHeight:230,overflow:'auto'}}>{summary.findings.map((f,i)=><article key={i} style={{padding:'8px 0',borderTop:'1px solid #e5eaf0'}}><strong>{f.label}</strong><p style={{margin:'4px 0',whiteSpace:'pre-wrap'}}>{f.note}</p><div>{f.handles.map(handle=><CadButton type="button" className="cad-button secondary small" style={{marginRight:5}} key={handle} onClick={()=>onLocate?.(handle)}>{handle}</CadButton>)}</div></article>)}</div>
  </details>:null}
 </section>;
}
