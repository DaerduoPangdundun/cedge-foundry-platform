import {csvCell} from './exports';
export type ComponentReviewItem={id:string;displayId:string;kind:string;ownerRegionId:string;ownerPacketId:string;sourceHandles:string[];
 category:string;proposedCategory:string|null;label:string;note:string;status:string;holdReason:string|null;symbolCandidateCount:1;engineeringQuantity:null;quantityEligible:false};
export type ComponentReviewSummary={sourceSha256:string;planDigest:string;totalRegions:number;completedRegions:number;pendingRegions:number;unresolvedRegions:number;items:ComponentReviewItem[]};
const categories=new Set(['workstation','door_swing','examination_table','seating','sanitary_fixture','structural_outline','other','uncertain']);
export function cadComponentReview(value:unknown,sha:string):ComponentReviewSummary|null{
 const row=value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
 if(row.version!=='cad-component-review.v1'||row.sourceSha256!==sha||!/^[a-f0-9]{64}$/u.test(sha)||typeof row.planDigest!=='string'||!/^[a-f0-9]{64}$/u.test(row.planDigest)
  ||!Array.isArray(row.items)||row.items.length>256||row.engineeringQuantityEligible!==false||row.wholeDrawingMaterialInventoryEstablished!==false)return null;
 if(!['totalRegions','completedRegions','pendingRegions','unresolvedRegions'].every(k=>Number.isSafeInteger(row[k])&&Number(row[k])>=0&&Number(row[k])<=64)
  ||Number(row.completedRegions)+Number(row.pendingRegions)+Number(row.unresolvedRegions)!==row.totalRegions)return null;
 const seen=new Set<string>(),items:ComponentReviewItem[]=[];
 for(const value of row.items){const c=value as ComponentReviewItem;
  if(!c||typeof c.id!=='string'||!/^C-[a-f0-9]{16}$/u.test(c.id)||seen.has(c.id)||!/^C\d{3}$/u.test(c.displayId)
   ||!['closed_furniture_outline','opening_arc_candidate','closed_structural_outline','compound_geometry_candidate'].includes(c.kind)||!/^R\d{2}(?:P\d+)?$/u.test(c.ownerPacketId)
   ||!Array.isArray(c.sourceHandles)||!c.sourceHandles.length||c.sourceHandles.length>256||c.sourceHandles.some(h=>typeof h!=='string'||!/^[a-fA-F0-9]{1,64}$/u.test(h))
   ||!categories.has(c.category)||!['not_reviewed','held_for_review','unresolved','model_proposal'].includes(c.status)
   ||typeof c.label!=='string'||c.label.length>120||typeof c.note!=='string'||c.note.length>500||c.symbolCandidateCount!==1||c.engineeringQuantity!==null||c.quantityEligible!==false)return null;
  seen.add(c.id);items.push(c);
 }
 return {sourceSha256:sha,planDigest:row.planDigest,totalRegions:Number(row.totalRegions),completedRegions:Number(row.completedRegions),pendingRegions:Number(row.pendingRegions),unresolvedRegions:Number(row.unresolvedRegions),items};
}
const zhLabels:Record<string,string>={workstation:'工作位图形',door_swing:'门开启图形',examination_table:'诊疗台图形',seating:'座椅图形',sanitary_fixture:'洁具图形',structural_outline:'闭合结构轮廓',other:'其他图形',uncertain:'用途待核',closed_furniture_outline:'家具轮廓',opening_arc_candidate:'开启弧',closed_structural_outline:'结构轮廓'};
const enLabels:Record<string,string>={workstation:'Workstation symbol',door_swing:'Door swing symbol',examination_table:'Examination table symbol',seating:'Seating symbol',sanitary_fixture:'Sanitary symbol',structural_outline:'Structural outline',other:'Other symbol',uncertain:'Use unresolved',closed_furniture_outline:'Furniture outline',opening_arc_candidate:'Swing arc',closed_structural_outline:'Structural outline'};
export function componentReviewLabel(value:string,locale:string){if(value==='compound_geometry_candidate')return locale.startsWith('zh')?'复合图形候选':'Compound geometry candidate';return (locale.startsWith('zh')?zhLabels:enLabels)[value]??value;}
export function componentReviewStatus(item:ComponentReviewItem,locale:string){
 const zh=locale.startsWith('zh');
 if(item.kind==='compound_geometry_candidate')return zh?'复合图形，待拆分核实':'Compound group, instance boundary unresolved';
 return item.status==='model_proposal'?(zh?'识别建议，待核对':'Model proposal, needs review'):item.status==='held_for_review'?(zh?'证据不足，待核对':'Insufficient evidence'):item.status==='not_reviewed'?(zh?'尚未复核':'Not reviewed'):(zh?'用途未确认':'Use unconfirmed');
}
export function componentReviewCsv(value:unknown,sha:string,locale:string){
 const summary=cadComponentReview(value,sha);if(!summary)return null;const zh=locale.startsWith('zh');
 const headers=zh?['图纸 SHA256','分区版本','构件编号','区域','原生图形类型','识别建议','复核状态','候选组数（非构件数量）','正式工程量','原生编号','待核说明']:
 ['Source SHA256','Partition digest','Component ID','Region','Native shape','Proposed class','Review status','Candidate groups (not physical quantity)','Engineering quantity','Native handles','Review note'];
 return '\uFEFF'+[headers,...summary.items.map(c=>[sha,summary.planDigest,c.displayId,c.ownerPacketId,componentReviewLabel(c.kind,locale),componentReviewLabel(c.category,locale),
  componentReviewStatus(c,locale),1,'',c.sourceHandles.join(' '),c.status==='held_for_review'?(zh?'模型分类缺少对应原生证据。 ':'Native class evidence is missing. ')+c.note:c.note])].map(row=>row.map(csvCell).join(',')).join('\r\n');
}
