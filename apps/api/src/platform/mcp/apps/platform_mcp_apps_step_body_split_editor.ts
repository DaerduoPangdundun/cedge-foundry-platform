import {CAD_IMPORTED_STEP_BODY_ID} from "../../cad/modeling/cad_modeling_contract.js";
import {CAD_STEP_BODY_SPLIT_CAP_FACE_LIMIT,CAD_STEP_BODY_SPLIT_PIECE_LIMIT} from "#shared/cad-profile";

export const stepBodySplitEditorScript=String.raw`
  var stepBodySplitPositionTolerance=1e-8;
  function validStepBodySplitPlane(edit){
    return stepPlaneVector(edit?.pointMetres)&&stepPlaneVector(edit.normal)
      &&[...edit.pointMetres,...edit.normal].every(value=>Math.abs(value)<=100000)&&Math.hypot(...edit.normal)>=1e-9;
  }
  function stepBodySplitVolumeTolerance(volume){return Math.max(1e-12,Math.abs(volume)*1e-9);}
  function stepBodySplitAreaTolerance(area){return Math.max(1e-14,Math.abs(area)*1e-6);}
  function stepBodySplitPieceTouchesPlane(bounds,plane,side){
    var low=0,high=0;
    plane.normal.forEach((direction,axis)=>{
      var near=(bounds[axis]-plane.pointMetres[axis])*direction,far=(bounds[axis+3]-plane.pointMetres[axis])*direction;
      low+=Math.min(near,far);high+=Math.max(near,far);
    });
    return side==='negative'?low<0&&high>=-stepBodySplitPositionTolerance:high>0&&low<=stepBodySplitPositionTolerance;
  }
  function readStepBodySplit(value,bodies){
    if(!validStepBodySplitPlane(value)||!stepUnitDirection(value.normal)||!Array.isArray(value.pieces)
      ||value.pieces.length<2||value.pieces.length>${CAD_STEP_BODY_SPLIT_PIECE_LIMIT}||!Array.isArray(bodies))return null;
    var byId=new Map(bodies.map(body=>[body?.id,body?.geometry])),negativeArea=0,positiveArea=0,volume=0;
    if(byId.size!==bodies.length)return null;
    var unique=new Set(),lastSide='negative',lastOrdinal=0,bounds=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
    for(var piece of value.pieces){
      if(typeof piece?.bodyId!=='string'||!${CAD_IMPORTED_STEP_BODY_ID}.test(piece.bodyId)||unique.has(piece.bodyId)
        ||!['negative','positive'].includes(piece.side)||!Number.isFinite(piece.volumeM3)||piece.volumeM3<=0
        ||!Number.isFinite(piece.cutAreaM2)||piece.cutAreaM2<=0||!Array.isArray(piece.cutFaceIds)
        ||piece.cutFaceIds.length<1||piece.cutFaceIds.length>${CAD_STEP_BODY_SPLIT_CAP_FACE_LIMIT}
        ||!piece.cutFaceIds.every((id,index)=>isStepFaceId(id)&&(index===0||Number(id.slice(5))>Number(piece.cutFaceIds[index-1].slice(5)))))return null;
      if(piece.side!==lastSide){if(lastSide==='positive')return null;lastSide=piece.side;lastOrdinal=0;}
      var ordinal=Number(piece.bodyId.slice(5)),geometry=byId.get(piece.bodyId);
      if(ordinal<=lastOrdinal||!validStepMeasuredGeometry(geometry,1)
        ||Math.abs(geometry.volumeM3-piece.volumeM3)>stepBodySplitVolumeTolerance(Math.max(piece.volumeM3,geometry.volumeM3))
        ||!stepBodySplitPieceTouchesPlane(geometry.boundsMetres,value,piece.side))return null;
      unique.add(piece.bodyId);lastOrdinal=ordinal;volume+=piece.volumeM3;
      if(piece.side==='negative')negativeArea+=piece.cutAreaM2;else positiveArea+=piece.cutAreaM2;
      geometry.boundsMetres.forEach((bound,axis)=>{bounds[axis]=axis<3?Math.min(bounds[axis],bound):Math.max(bounds[axis],bound);});
    }
    if(![negativeArea,positiveArea,volume].every(value=>Number.isFinite(value)&&value>0)
      ||Math.abs(negativeArea-positiveArea)>stepBodySplitAreaTolerance(Math.max(negativeArea,positiveArea)))return null;
    return {...value,volumeM3:volume,boundsMetres:bounds};
  }
  function sameStepBodySplitBounds(first,second){
    return first.every((bound,index)=>Math.abs(bound-second[index])<=stepBodySplitPositionTolerance);
  }
  function matchesStepBodySplitReadback(edit,revision,bodies,source){
    var split=readStepBodySplit(revision.bodySplit,bodies),{before,after}=revision;
    if(!split||!validStepMeasuredGeometry(before,1)||!validStepMeasuredGeometry(after,split.pieces.length))return false;
    var length=Math.hypot(...edit.normal),normal=edit.normal.map(value=>value/length);
    if(Math.hypot(...splitVector(split.pointMetres,edit.pointMetres))>stepBodySplitPositionTolerance
      ||Math.hypot(...splitVector(split.normal,normal))>1e-8)return false;
    var tolerance=stepBodySplitVolumeTolerance(before.volumeM3);
    return Math.abs(after.volumeM3-before.volumeM3)<=tolerance&&Math.abs(split.volumeM3-before.volumeM3)<=tolerance
      &&sameStepBodySplitBounds(before.boundsMetres,after.boundsMetres)&&sameStepBodySplitBounds(before.boundsMetres,split.boundsMetres)
      &&(!source||validStepMeasuredGeometry(source,1)&&Math.abs(source.volumeM3-before.volumeM3)<=tolerance
        &&sameStepBodySplitBounds(source.boundsMetres,before.boundsMetres));
  }
  function matchesStepBodySplitCutFace(face,split,piece){
    if(!face||!stepUnitDirection(face.outwardNormal))return false;
    var outwardSign=piece.side==='negative'?1:-1;
    return Math.abs(stepPlaneDot(splitVector(face.centerMetres,split.pointMetres),split.normal))<=stepBodySplitPositionTolerance
      &&Math.hypot(...splitVector(face.outwardNormal,split.normal.map(value=>outwardSign*value)))<=1e-7
      &&(piece.cutFaceIds.length===1?Math.abs(face.areaM2-piece.cutAreaM2):face.areaM2-piece.cutAreaM2)<=stepBodySplitAreaTolerance(piece.cutAreaM2);
  }
  function renderStepBodySplit(split,canSelect,canEdit,onSelect,onEdit){
    var section=document.createElement('section'),summary=document.createElement('p'),list=document.createElement('ul');
    section.id='step-body-split-measurements';section.className='step-preview-notice';
    summary.className='subtle';summary.setAttribute('role','status');summary.textContent='已分成 '+split.pieces.length+' 块实体';
    for(var piece of split.pieces){
      const member=piece,row=document.createElement('li'),label=document.createElement('span');
      row.dataset.stepBodySplitPiece=member.bodyId;
      label.textContent=(member.side==='negative'?'反法向侧':'正法向侧')+' · 实体 '+member.bodyId.slice(5)
        +' · 切口面积 '+formatStepNumber(member.cutAreaM2*1e6)+' mm² · 体积 '+formatStepNumber(member.volumeM3*1e9)+' mm³';
      row.append(label);
      if(canSelect){
        var select=document.createElement('button');select.type='button';select.className='file-preview-button';
        select.textContent='选中实体';select.setAttribute('data-step-select-split-piece','');
        select.addEventListener('click',()=>onSelect(member));row.append(select);
      }
      if(canEdit){
        const edit=document.createElement('button');edit.type='button';edit.className='file-preview-button';edit.textContent='编辑切口';
        edit.dataset.stepEditSplitFace=member.cutFaceIds[0];
        if(member.cutFaceIds.length>1){
          var caps=document.createElement('select');caps.setAttribute('aria-label','实体 '+member.bodyId.slice(5)+' 的切口面');
          for(var id of member.cutFaceIds)caps.add(new Option('面 '+id.slice(5),id));
          caps.addEventListener('change',event=>{edit.dataset.stepEditSplitFace=event.target.value;});row.append(caps);
        }
        edit.addEventListener('click',()=>onEdit(member,edit.dataset.stepEditSplitFace));row.append(edit);
      }
      list.append(row);
    }
    section.append(summary,list);return section;
  }
`;
