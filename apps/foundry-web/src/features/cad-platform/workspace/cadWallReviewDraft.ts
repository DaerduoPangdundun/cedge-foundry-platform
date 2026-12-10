import type {CadQuantityPage, CadQuantityTable} from '../native/cadMcpQuantities';
import {assessWallOpenings,emptyWallOpeningDraft,type WallOpeningDraft} from './cadWallOpeningDraft';

export type WallReviewDraft = {
  rule: 'wall.net_face_area'|'wall.volume';
  height: string;
  heightEvidence: string;
  thickness: string;
  reason: string;
  grossLength: string;
  wallFace: string;
  openings: WallOpeningDraft;
};

export const emptyWallReviewDraft: WallReviewDraft = {
  rule:'wall.net_face_area',height:'',heightEvidence:'',thickness:'',reason:'',grossLength:'',wallFace:'',openings:emptyWallOpeningDraft,
};

const positiveDecimal=(value:string)=>/^(?:\d{1,32}(?:\.\d{0,32})?|\.\d{1,32})$/u.test(value.trim())&&Number(value)>0;
const dimension=(value:string,reason:string)=>({value:value.trim().replace(/^\./u,'0.').replace(/\.$/u,''),unit:'m',reason:reason.trim()});

export function assessWallReview(draft:WallReviewDraft,table?:CadQuantityTable){
  const {rule,height,heightEvidence,thickness,reason,grossLength,wallFace,openings}=draft;
  const faceArea=rule==='wall.net_face_area',faceReference=faceArea?wallFace.trim():'';
  const openingAssessment=assessWallOpenings(openings),deductions=openingAssessment.deductions,hasHeight=positiveDecimal(height);
  const pending=[
    !reason.trim()?{label:'墙体归属与采用长度',field:'reason'}:null,
    faceArea&&grossLength.trim()&&!positiveDecimal(grossLength)?{label:'含洞口的墙面总长',field:'gross-length'}:null,
    !hasHeight||!heightEvidence.trim()?{label:'墙高及其来源',field:hasHeight?'height-evidence':'height'}:null,
    !deductions?{label:'洞口归属与扣减依据',field:openingAssessment.field??'openings'}:null,
    !faceArea&&!positiveDecimal(thickness)?{label:'墙厚',field:'thickness'}:null,
  ].filter(item=>item!==null);
  const declaredLength=faceArea&&grossLength.trim()?dimension(grossLength,reason):undefined;
  const sourceLengthBasis=table==='quantity_primitives'?'selected_source_line_as_wall_measurement_length':'selected_overlap_as_wall_measurement_length';
  const declarations=table&&pending.length===0&&deductions?{
    interpretation:{kind:'requester_declared',role:'wall',lengthBasis:declaredLength?'declared_gross_wall_face_length':sourceLengthBasis,
      reason:reason.trim(),...(faceReference?{reference:faceReference}:{})},
    ...(declaredLength?{grossLength:declaredLength}:{}),rise:dimension(height,heightEvidence),
    ...(!faceArea?{thickness:dimension(thickness,reason)}:{}),deductions,
  }:undefined;
  return {pending,deductions,faceReference,declarations};
}

export function exportWallReviewDraft(draft:WallReviewDraft,page:CadQuantityPage,selectedIndex:number,
  review:ReturnType<typeof assessWallReview>,resultStatus?:'candidate_calculated'|'requires_review'){
  const {rule,reason,grossLength,thickness,height,heightEvidence,openings}=draft;
  const {faceReference,pending}=review;
  return {
    schema:'cad-wall-review-draft.v1',
    source:{table:page.table,snapshotId:page.page.snapshotId,rowOffset:page.page.offset+selectedIndex},
    ruleId:rule,
    status:resultStatus??(pending.length?'awaiting_input':'ready_to_calculate'),
    inputs:{
      wallEvidence:reason.trim(),
      ...(rule==='wall.net_face_area'?{grossLengthM:grossLength.trim(),...(faceReference?{wallFaceReference:faceReference}:{})}:{thicknessM:thickness.trim()}),
      heightM:height.trim(),heightEvidence:heightEvidence.trim(),
      openings:openings.mode==='none'?{mode:'none',reason:openings.noneReason.trim()}
        :openings.mode==='items'?{mode:'items',items:openings.items.map(item=>({
          id:`opening-${item.id}`,reference:item.reference.trim(),sourceHandle:item.sourceHandle?.trim().toUpperCase()||undefined,
          ...(item.method==='rectangle'
            ?{method:'rectangle',widthMm:item.widthMm?.trim()??'',heightMm:item.heightMm?.trim()??'',heightEvidence:item.heightEvidence?.trim()??''}
            :item.method==='source_opening_area'?{method:'source_opening_area'}:{method:'area',areaM2:item.area.trim()}),
        }))}:{mode:''},
    },
    pending:pending.map(item=>item.label),professionalQuantityApproved:false,
  };
}
