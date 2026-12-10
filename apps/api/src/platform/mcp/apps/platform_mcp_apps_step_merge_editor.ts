import {CAD_STEP_FACE_MERGE_LIMIT} from "#shared/cad-profile";

export const stepMergeEditorScript=String.raw`
  var stepMergeLimit=${CAD_STEP_FACE_MERGE_LIMIT},stepMergeSurfaces=['plane','cylinder','cone','sphere','torus'];
  function stepMergeFaceIds(ids){
    return Array.isArray(ids)&&ids.length>=2&&ids.length<=stepMergeLimit&&ids.every(isStepFaceId)&&new Set(ids).size===ids.length;
  }
  function eligibleStepMergeFace(face){
    if(!face||!stepMergeSurfaces.includes(face.surface)||!stepPlaneVector(face.centerMetres)||!Number.isFinite(face.areaM2)||face.areaM2<=0)return false;
    if(face.surface==='plane')return stepUnitDirection(face.outwardNormal);
    if(face.surface==='cone')return Number.isFinite(face.semiAngleDegrees)&&face.semiAngleDegrees>0&&face.semiAngleDegrees<90;
    var radii=face.surface==='torus'?[face.majorRadiusMetres,face.minorRadiusMetres]:[face.radiusMetres];
    return radii.every(radius=>Number.isFinite(radius)&&radius>0);
  }
  function sameStepMergeSupport(a,b){
    if(!a||!b||a.surface!==b.surface)return false;
    // Reject clear support mismatches before submitting. The B-rep checks exact support and adjacency.
    var tolerance=1e-6;
    if(a.surface==='plane')return stepPlaneCrossLength(a.outwardNormal,b.outwardNormal)<=tolerance
      &&Math.abs(stepPlaneDot(splitVector(b.centerMetres,a.centerMetres),a.outwardNormal))<=tolerance;
    if(a.surface==='cone')return Math.abs(a.semiAngleDegrees-b.semiAngleDegrees)<=.0001;
    if(a.surface==='torus')return ['majorRadiusMetres','minorRadiusMetres'].every(key=>Math.abs(a[key]-b[key])<=tolerance);
    if(Math.abs(a.radiusMetres-b.radiusMetres)>tolerance)return false;
    if(a.surface==='sphere')return true;
    var axis=stepCylinderAxis(a.axisStartMetres,a.axisEndMetres),other=stepCylinderAxis(b.axisStartMetres,b.axisEndMetres);
    return !axis||!other||(stepPlaneCrossLength(axis.direction,other.direction)<=tolerance
      &&stepPlaneCrossLength(splitVector(other.startMetres,axis.startMetres),axis.direction)<=tolerance);
  }
  function matchingStepMergeArea(a,b){return Math.abs(a-b)<=Math.max(1e-14,a*1e-6);}
  function validStepFaceMergeReadback(value){
    return stepMergeFaceIds(value?.sourceFaceIds)&&Array.isArray(value.sourceAreasM2)&&value.sourceAreasM2.length===value.sourceFaceIds.length
      &&value.sourceAreasM2.every(area=>Number.isFinite(area)&&area>0)&&isStepFaceId(value.resultFaceId)&&stepMergeSurfaces.includes(value.surface)
      &&Number.isFinite(value.areaM2)&&value.areaM2>0&&Number.isSafeInteger(value.removedEdgeCount)&&value.removedEdgeCount>0
      &&Number.isFinite(value.removedLengthMetres)&&value.removedLengthMetres>0
      &&matchingStepMergeArea(value.sourceAreasM2.reduce((total,area)=>total+area,0),value.areaM2);
  }
  function matchesStepFaceMergeReadback(edit,revision,sources){
    var merge=revision.faceMerge,before=revision.before,after=revision.after;
    if(!validStepFaceMergeReadback(merge)||merge.sourceFaceIds.length!==edit.faceIds.length
      ||!merge.sourceFaceIds.every((id,index)=>id===edit.faceIds[index]))return false;
    if(![before,after].every(value=>value?.valid===true&&value.solidCount===1&&Number.isFinite(value.volumeM3)&&value.volumeM3>0
      &&Array.isArray(value.boundsMetres)&&value.boundsMetres.length===6&&value.boundsMetres.every(Number.isFinite))
      ||Math.abs(before.volumeM3-after.volumeM3)>Math.max(1e-12,before.volumeM3*1e-9)
      ||before.boundsMetres.some((bound,index)=>Math.abs(bound-after.boundsMetres[index])>1e-8))return false;
    return !sources||sources.length===merge.sourceFaceIds.length&&sources.every((face,index)=>eligibleStepMergeFace(face)
      &&face.id===merge.sourceFaceIds[index]&&face.surface===merge.surface&&matchingStepMergeArea(face.areaM2,merge.sourceAreasM2[index]));
  }
`;
