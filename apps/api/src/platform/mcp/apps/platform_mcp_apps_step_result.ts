import {CAD_IMPORTED_STEP_BODY_ID,CAD_IMPORTED_STEP_EDIT_OPERATIONS} from "../../cad/modeling/cad_modeling_contract.js";
import {CAD_IMPORTED_STEP_FACE_ID,CAD_STEP_CONTROL_TRIM_LOOP_LIMIT,CAD_STEP_CONTROL_TRIM_EDGE_LIMIT} from "#shared/cad-model-preview";
import {CAD_STEP_FACE_SPLIT_RESULT_LIMIT,CAD_STEP_MULTI_FACE_OFFSET_LIMIT,CAD_STEP_NORMAL_PULL_DEFAULT_SNAP_METRES} from "#shared/cad-profile";
import {CAD_IMPORTED_STEP_BODY_SPLIT_TOOL,CAD_IMPORTED_STEP_DIRECTIONAL_EXTRUSION_TOOL,CAD_IMPORTED_STEP_DRAFT_TOOL,CAD_IMPORTED_STEP_EDGE_FINISH_REMOVAL_TOOL,CAD_IMPORTED_STEP_EDGE_FINISH_RESIZE_TOOL,CAD_IMPORTED_STEP_FACE_ALIGNMENT_TOOL,
  CAD_IMPORTED_STEP_FACE_MERGE_TOOL,CAD_IMPORTED_STEP_FACE_OFFSET_TOOL,CAD_IMPORTED_STEP_FACE_REPLACE_TOOL,CAD_IMPORTED_STEP_FACE_SPLIT_TOOL,
  CAD_IMPORTED_STEP_HOLE_HEAL_TOOL,CAD_IMPORTED_STEP_HOLE_TOOL} from "../platform_mcp_cad_imported_step.js";

// Resolve edit tools, validate geometry receipts and recover the exact preview or pending job.
export const stepResultScript=String.raw`  var stepEditSpecialists={
    'drill-holes':{name:'${CAD_IMPORTED_STEP_HOLE_TOOL}',flag:'stepHoleOnDemand'},
    'heal-hole':{name:'${CAD_IMPORTED_STEP_HOLE_HEAL_TOOL}',flag:'stepHoleHealOnDemand'},
    'draft-faces':{name:'${CAD_IMPORTED_STEP_DRAFT_TOOL}',flag:'stepDraftOnDemand'},
    'replace-face':{name:'${CAD_IMPORTED_STEP_FACE_REPLACE_TOOL}',flag:'stepFaceReplaceOnDemand'},
    'split-face':{name:'${CAD_IMPORTED_STEP_FACE_SPLIT_TOOL}',flag:'stepFaceSplitOnDemand'},
    'split-body-plane':{name:'${CAD_IMPORTED_STEP_BODY_SPLIT_TOOL}',flag:'stepBodySplitOnDemand'},
    'extrude-directional':{name:'${CAD_IMPORTED_STEP_DIRECTIONAL_EXTRUSION_TOOL}',flag:'stepDirectionalExtrusionOnDemand'},
    'align-body-to-face':{name:'${CAD_IMPORTED_STEP_FACE_ALIGNMENT_TOOL}',flag:'stepFaceAlignmentOnDemand'},
    'merge-faces':{name:'${CAD_IMPORTED_STEP_FACE_MERGE_TOOL}',flag:'stepFaceMergeOnDemand'},
    'remove-edge-finish':{name:'${CAD_IMPORTED_STEP_EDGE_FINISH_REMOVAL_TOOL}',flag:'stepEdgeFinishRemovalOnDemand'},
    'resize-edge-finish':{name:'${CAD_IMPORTED_STEP_EDGE_FINISH_RESIZE_TOOL}',flag:'stepEdgeFinishResizeOnDemand'},
    'offset-face':{name:'${CAD_IMPORTED_STEP_FACE_OFFSET_TOOL}',flag:'stepFaceOffsetOnDemand'},
    'offset-faces':{name:'${CAD_IMPORTED_STEP_FACE_OFFSET_TOOL}',flag:'stepFaceOffsetOnDemand'}
  };
  function stepEditRoute(operation,data){
    var route=stepEditSpecialists[operation];
    return {name:route?.name || 'cedge_edit_step',onDemand:!!route&&data?.[route.flag]===true};
  }
  function importedStepEditor(value,link) {
    return link?.mimeType==='model/step' && value?.operation==='cedge_edit_step' && value.arguments?.uri===link.uri ? value:null;
  }
  function stepResult(result) {
    var response=drawingPreviewResult(result);
    return response?.structuredContent || response;
  }
  function isStepResult(result) {
    return ['foundry_cad_step_preview','foundry_cad_step_failed'].includes(stepResult(result)?.kind);
  }
  function validStepToroidalTrim(trim){
    return ['fixed-planes','preserve-tangency'].includes(trim?.mode)&&[trim.beforeMinorRadiusMetres,trim.minorRadiusMetres,trim.majorRadiusMetres]
      .every(value=>Number.isFinite(value)&&value>0)&&Array.isArray(trim.joins)&&trim.joins.length===2&&trim.joins.every(join=>
        typeof join?.beforeTangent==='boolean'&&stepPushPullVector(join.beforeCenterMetres)&&stepPushPullVector(join.centerMetres)
        &&Number.isFinite(join.angleDegrees)&&join.angleDegrees>=0&&join.angleDegrees<=90);
  }
  function validStepControlTrim(trim){
    return Number.isSafeInteger(trim?.loopCount)&&trim.loopCount>=1&&trim.loopCount<=${CAD_STEP_CONTROL_TRIM_LOOP_LIMIT}
      &&Number.isSafeInteger(trim.edgeCount)&&trim.edgeCount>=trim.loopCount&&trim.edgeCount<=${CAD_STEP_CONTROL_TRIM_EDGE_LIMIT}
      &&(trim.seamCount===undefined||Number.isSafeInteger(trim.seamCount)&&trim.seamCount>=1&&trim.seamCount<=trim.edgeCount);
  }
  function validStepControlRefinement(refinement,resultCounts,trimmed=false){
    var source=refinement?.sourceCounts;
    return Array.isArray(source)&&source.length===2&&Array.isArray(resultCounts)&&resultCounts.length===2
      &&resultCounts.every(count=>Number.isInteger(count)&&count>=5)&&resultCounts[0]*resultCounts[1]<=256
      &&source.every((count,axis)=>Number.isInteger(count)&&count>=2&&count<=resultCounts[axis])
      &&source.some((count,axis)=>trimmed?count<resultCounts[axis]:count<5)
      &&Number.isFinite(refinement.maxDeviationMetres)&&refinement.maxDeviationMetres>=0&&refinement.maxDeviationMetres<=1e-8;
  }
  function validStepControlBoundaryReadback(proof){
    return Number.isFinite(proof?.maxBoundaryDeviationMetres)&&proof.maxBoundaryDeviationMetres>=0&&proof.maxBoundaryDeviationMetres<=1e-8
      &&Number.isFinite(proof.maxBoundaryNormalAngleDegrees)&&proof.maxBoundaryNormalAngleDegrees>=0&&proof.maxBoundaryNormalAngleDegrees<=1e-5;
  }
  function validStepControlRefinementReadback(refinement,trimmed=false){
    return validStepControlRefinement(refinement,refinement?.resultCounts,trimmed)&&validStepControlBoundaryReadback(refinement);
  }
  function validStepNormalPull(proof){
    return validStepControlBoundaryReadback(proof)&&stepPushPullVector(proof.beforeMetres)&&stepPushPullVector(proof.afterMetres)
      &&stepPushPullVector(proof.outwardNormal)&&Math.abs(Math.hypot(...proof.outwardNormal)-1)<=1e-8
      &&Number.isFinite(proof.snapDistanceMetres)&&proof.snapDistanceMetres>=0
      &&Number.isFinite(proof.distanceMetres)&&Math.abs(proof.distanceMetres)>=.000001
      &&proof.afterMetres.every((value,axis)=>Math.abs(value-proof.beforeMetres[axis]-proof.outwardNormal[axis]*proof.distanceMetres)<=1e-8);
  }
  function matchesStepSurfaceReadback(edit,receipt){
    if(receipt?.sourceFaceId!==edit.faceId||!isStepFaceId(receipt.resultFaceId)
      ||!Number.isSafeInteger(receipt.verifiedNeighbors)||receipt.verifiedNeighbors<0)return false;
    if(edit.distanceMetres!==undefined){
      var trim=receipt.toroidalTrim;
      return receipt.verifiedNeighbors>0&&receipt.trimBoundary===undefined&&receipt.normalPull===undefined&&receipt.distanceMetres===edit.distanceMetres&&(trim
        ?receipt.surface==='torus'&&validStepToroidalTrim(trim)&&(trim.mode==='preserve-tangency')===(edit.preserveTangency===true)
        :!edit.preserveTangency);
    }
    var boundary=receipt.trimBoundary,refinement=receipt.controlRefinement;
    if(!receipt.verifiedNeighbors&&(!boundary||boundary.edgeCount<2||boundary.edgeCount!==boundary.seamCount))return false;
    var compatible=(boundary===undefined||validStepControlTrim(boundary)&&validStepControlBoundaryReadback(boundary)
        &&receipt.verifiedNeighbors<=boundary.edgeCount-(boundary.seamCount??0))
      &&(refinement===undefined||validStepControlRefinementReadback(refinement,boundary!==undefined)
        &&(!boundary||boundary.maxBoundaryDeviationMetres===refinement.maxBoundaryDeviationMetres
          &&boundary.maxBoundaryNormalAngleDegrees===refinement.maxBoundaryNormalAngleDegrees));
    if(!compatible||!Array.isArray(receipt.controlMoves)||receipt.controlMoves.length<1||receipt.controlMoves.length>32)return false;
    var pull=receipt.normalPull;
    if(edit.normalPull){
      if(!validStepNormalPull(pull)||pull.distanceMetres!==edit.normalPull.distanceMetres)return false;
      var snap=Math.hypot(...pull.beforeMetres.map((value,axis)=>value-edit.normalPull.pointMetres[axis]));
      return snap<=(edit.normalPull.snapToleranceMetres??${CAD_STEP_NORMAL_PULL_DEFAULT_SNAP_METRES})+1e-8
        &&Math.abs(snap-pull.snapDistanceMetres)<=1e-8
        &&[boundary,refinement].every(proof=>!proof||proof.maxBoundaryDeviationMetres===pull.maxBoundaryDeviationMetres
          &&proof.maxBoundaryNormalAngleDegrees===pull.maxBoundaryNormalAngleDegrees);
    }
    return pull===undefined&&receipt.controlMoves.length===edit.controlMoves?.length
      &&receipt.controlMoves.every((point,index)=>{
        var requested=edit.controlMoves[index];
        return point.u===requested.u&&point.v===requested.v&&stepPushPullVector(point.beforeMetres)&&stepPushPullVector(point.afterMetres)
          &&point.afterMetres.every((coordinate,axis)=>Math.abs(coordinate-point.beforeMetres[axis]-requested.deltaMetres[axis])<=1e-8);
      });
  }
  function validStepOffsetFaces(items,idField){
    return Array.isArray(items)&&items.length>=2&&items.length<=${CAD_STEP_MULTI_FACE_OFFSET_LIMIT}
      &&items.every(item=>typeof item?.[idField]==='string'&&${CAD_IMPORTED_STEP_FACE_ID}.test(item[idField])
        &&Number.isFinite(item.distanceMetres)&&item.distanceMetres!==0)
      &&new Set(items.map(item=>item[idField])).size===items.length;
  }
  function validStepMultiFaceOffsetReadback(items){
    return validStepOffsetFaces(items,'sourceFaceId')&&items.every(item=>typeof item.resultFaceId==='string'&&${CAD_IMPORTED_STEP_FACE_ID}.test(item.resultFaceId))
      &&new Set(items.map(item=>item.resultFaceId)).size===items.length;
  }
  function matchesStepMultiFaceOffsetReadback(faces,items){
    return validStepMultiFaceOffsetReadback(items)&&faces.length===items.length
      &&faces.every(face=>items.some(item=>item.sourceFaceId===face.faceId&&Math.abs(item.distanceMetres-face.distanceMetres)<=1e-8));
  }
  function isStepFaceId(value){return typeof value==='string'&&${CAD_IMPORTED_STEP_FACE_ID}.test(value);}
  function validStepHoleHealReadback(value,curvedOpenings){
    if(!isStepFaceId(value?.sourceFaceId)||!Array.isArray(value.removedFaceIds)||!value.removedFaceIds.includes(value.sourceFaceId)
      ||value.removedFaceIds.length>64||!value.removedFaceIds.every(isStepFaceId)||!Array.isArray(value.openings)
      ||value.openings.length<1||value.openings.length>2||!Number.isFinite(value.addedVolumeM3)||value.addedVolumeM3<=0)return false;
    var removed=new Set(value.removedFaceIds);
    return removed.size===value.removedFaceIds.length&&value.openings.every(item=>isStepFaceId(item?.sourceFaceId)&&!removed.has(item.sourceFaceId)
      &&isStepFaceId(item.resultFaceId)&&Array.isArray(item.centerMetres)&&item.centerMetres.length===3&&item.centerMetres.every(Number.isFinite)
      &&Number.isFinite(item.radiusMetres)&&item.radiusMetres>0
      &&(item.surface===undefined?item.areaAddedM2===undefined:curvedOpenings===true&&value.openings.length===1
        &&item.surface==='cylinder'&&Number.isFinite(item.areaAddedM2)&&item.areaAddedM2>0))
      &&new Set(value.openings.map(item=>item.sourceFaceId)).size===value.openings.length
      &&new Set(value.openings.map(item=>item.resultFaceId)).size===value.openings.length;
  }
  function matchesStepHoleHealReadback(faceId,revision,curvedOpenings){
    var measured=revision.holeHeal,change=revision.after?.volumeM3-revision.before?.volumeM3;
    return validStepHoleHealReadback(measured,curvedOpenings)&&measured.sourceFaceId===faceId&&Number.isFinite(change)&&change>0
      &&Math.abs(change-measured.addedVolumeM3)<=Math.max(1e-14,measured.addedVolumeM3*1e-5);
  }
  function stepPlaneVector(value){return Array.isArray(value)&&value.length===3&&value.every(Number.isFinite);}
  function stepUnitDirection(value){return stepPlaneVector(value)&&Math.abs(Math.hypot(...value)-1)<=1e-8;}
  function validStepMeasuredGeometry(value,solidCount){
    return value?.valid===true&&value.solidCount===solidCount&&Number.isFinite(value.volumeM3)&&value.volumeM3>0
      &&Array.isArray(value.boundsMetres)&&value.boundsMetres.length===6&&value.boundsMetres.every(Number.isFinite)
      &&value.boundsMetres.slice(0,3).every((low,axis)=>low<=value.boundsMetres[axis+3]);
  }
  function stepPlaneDot([ax,ay,az],[bx,by,bz]){return ax*bx+ay*by+az*bz;}
  function stepPlaneCrossLength([ax,ay,az],[bx,by,bz]){return Math.hypot(ay*bz-az*by,az*bx-ax*bz,ax*by-ay*bx);}
  function validStepFaceReplaceReference(value){
    return typeof value?.bodyId==='string'&&${CAD_IMPORTED_STEP_BODY_ID}.test(value.bodyId)&&isStepFaceId(value.faceId)
      &&(value.offsetMetres===undefined||Number.isFinite(value.offsetMetres)&&Math.abs(value.offsetMetres)<=100000);
  }
  function validStepTargetPlane(plane){
    if(plane?.reference!==undefined)return validStepFaceReplaceReference(plane.reference)&&plane.pointMetres===undefined&&plane.normal===undefined;
    return stepPlaneVector(plane?.pointMetres)&&stepPlaneVector(plane.normal)
      &&[...plane.pointMetres,...plane.normal].every(value=>Math.abs(value)<=100000)&&Math.hypot(...plane.normal)>=1e-9;
  }
  function sameStepPlane(first,second){
    var a=first.normal,b=second.normal,aLength=Math.hypot(...a),bLength=Math.hypot(...b);
    if(stepPlaneCrossLength(a,b)>1e-7*aLength*bLength)return false;
    var offset=second.pointMetres.map((value,axis)=>value-first.pointMetres[axis]);
    return Math.abs(stepPlaneDot(a,offset))<=1e-8*aLength;
  }
  function sameStepFaceReplaceReference(first,second,tolerance=0){
    return first.bodyId===second.bodyId&&first.faceId===second.faceId&&Math.abs((first.offsetMetres??0)-(second.offsetMetres??0))<=tolerance;
  }
  function sameStepFaceReplaceTarget(first,second){
    return first.reference||second.reference?!!first.reference&&!!second.reference&&sameStepFaceReplaceReference(first.reference,second.reference)
      :sameStepPlane(first,second);
  }
  function stepReferencePlane(reference,offset){
    var normal=reference.outwardNormal;
    return {pointMetres:reference.centerMetres.map((value,axis)=>value+normal[axis]*offset),normal};
  }
  function validStepFaceReplaceReferenceReadback(value){
    return validStepFaceReplaceReference(value)&&isStepFaceId(value.resultFaceId)&&Number.isFinite(value.offsetMetres)
      &&stepPlaneVector(value.centerMetres)&&stepUnitDirection(value.outwardNormal);
  }
  function validStepFaceReplaceReadback(value){
    return isStepFaceId(value?.sourceFaceId)&&isStepFaceId(value.resultFaceId)
      &&stepPlaneVector(value.beforeCenterMetres)&&stepPlaneVector(value.centerMetres)
      &&[value.beforeOutwardNormal,value.outwardNormal].every(stepUnitDirection)
      &&Number.isFinite(value.angleDegrees)&&value.angleDegrees>=0&&value.angleDegrees<=180
      &&[value.areaBeforeM2,value.areaM2].every(area=>Number.isFinite(area)&&area>0)
      &&Number.isSafeInteger(value.rejoinedFaceCount)&&value.rejoinedFaceCount>0
      &&[value.addedVolumeM3,value.removedVolumeM3].every(volume=>Number.isFinite(volume)&&volume>=0)
      &&Number.isFinite(value.addedVolumeM3+value.removedVolumeM3)&&value.addedVolumeM3+value.removedVolumeM3>0
      &&(value.reference===undefined||validStepFaceReplaceReferenceReadback(value.reference));
  }
  function matchesStepFaceReplaceReadback(edit,revision,source,reference){
    var readback=revision.faceReplace;
    if(!validStepFaceReplaceReadback(readback)||readback.sourceFaceId!==edit.faceId)return false;
    var target=edit.targetPlane,requestedReference=target.reference,measuredReference=readback.reference;
    if(requestedReference){
      if(!measuredReference||!sameStepFaceReplaceReference(requestedReference,measuredReference,1e-8)
        ||(measuredReference.bodyId===edit.bodyId&&measuredReference.resultFaceId===readback.resultFaceId))return false;
      if(reference&&(!sameStepPlane(stepReferencePlane(reference,0),stepReferencePlane(measuredReference,0))
        ||stepPlaneDot(reference.outwardNormal,measuredReference.outwardNormal)<=0))return false;
      var clearance=stepPlaneDot(readback.centerMetres.map((value,axis)=>value-measuredReference.centerMetres[axis]),measuredReference.outwardNormal);
      if(Math.abs(clearance-measuredReference.offsetMetres)>1e-8)return false;
      target=stepReferencePlane(measuredReference,requestedReference.offsetMetres??0);
    }else if(measuredReference!==undefined)return false;
    if(!sameStepPlane(target,{pointMetres:readback.centerMetres,normal:readback.outwardNormal}))return false;
    var alignment=stepPlaneDot(readback.beforeOutwardNormal,readback.outwardNormal);
    var angle=Math.atan2(stepPlaneCrossLength(readback.beforeOutwardNormal,readback.outwardNormal),alignment)*180/Math.PI;
    if(alignment<-1e-7||Math.abs(angle-readback.angleDegrees)>1e-5)return false;
    if(source&&(Math.hypot(...readback.beforeCenterMetres.map((value,axis)=>value-source.centerMetres[axis]))>1e-8
      ||stepPlaneDot(readback.beforeOutwardNormal,source.outwardNormal)<=0
      ||stepPlaneCrossLength(readback.beforeOutwardNormal,source.outwardNormal)>1e-7))return false;
    var before=revision.before?.volumeM3,after=revision.after?.volumeM3;
    var added=readback.addedVolumeM3,removed=readback.removedVolumeM3,tolerance=Math.max(1e-14,Math.max(added,removed)*1e-5);
    return Number.isFinite(before)&&before>0&&Number.isFinite(after)&&after>0&&removed<=before+tolerance&&added<=after+tolerance
      &&Math.abs(after-before-(added-removed))<=tolerance;
  }
  function validStepSplitFaceIds(ids){
    return Array.isArray(ids)&&ids.length>=2&&ids.length<=${CAD_STEP_FACE_SPLIT_RESULT_LIMIT}
      &&ids.every(isStepFaceId)&&new Set(ids).size===ids.length;
  }
  function validStepFaceSplitReadback(value){
    return isStepFaceId(value?.sourceFaceId)&&Number.isFinite(value.areaBeforeM2)&&value.areaBeforeM2>0
      &&Number.isFinite(value.splitLengthMetres)&&value.splitLengthMetres>0&&Array.isArray(value.faces)
      &&validStepSplitFaceIds(value.faces.map(item=>item?.resultFaceId))
      &&value.faces.every(item=>stepPlaneVector(item.centerMetres)&&stepUnitDirection(item.outwardNormal)&&Number.isFinite(item.areaM2)&&item.areaM2>0)
      &&(value.regionFaceId===undefined||value.faces.length===2&&value.faces.some(item=>item.resultFaceId===value.regionFaceId))
      &&Math.abs(value.faces.reduce((total,item)=>total+item.areaM2,0)-value.areaBeforeM2)<=Math.max(1e-14,value.areaBeforeM2*1e-6);
  }
  function matchesStepFaceSplitReadback(edit,revision,source){
    var split=revision.faceSplit,before=revision.before,after=revision.after;
    if(!validStepFaceSplitReadback(split)||split.sourceFaceId!==edit.faceId||!validStepSplitEdit(edit))return false;
    if(![before,after].every(value=>value?.valid===true&&value.solidCount===1&&Number.isFinite(value.volumeM3)&&value.volumeM3>0
      &&Array.isArray(value.boundsMetres)&&value.boundsMetres.length===6&&value.boundsMetres.every(Number.isFinite))
      ||Math.abs(before.volumeM3-after.volumeM3)>Math.max(1e-12,before.volumeM3*1e-9)
      ||before.boundsMetres.some((bound,axis)=>Math.abs(bound-after.boundsMetres[axis])>stepSplitPlaneTolerance))return false;
    var plane=source||split.faces[0],points=edit.profile?stepSplitProfilePoints(edit.profile):[edit.line.startMetres,edit.line.endMetres];
    if(source&&(Math.abs(source.areaM2-split.areaBeforeM2)>Math.max(1e-14,source.areaM2*1e-6)
      ||!points.every(point=>onStepSplitPlane(point,source))))return false;
    if(!split.faces.every(item=>Math.hypot(...splitVector(item.outwardNormal,plane.outwardNormal))<=1e-7
      &&points.every(point=>onStepSplitPlane(point,item))))return false;
    if(edit.profile){
      var region=split.faces.find(item=>item.resultFaceId===split.regionFaceId),profile=measureStepSplitProfile(edit.profile,plane);
      return !!(region&&profile&&Math.abs(profile.perimeter-split.splitLengthMetres)<=Math.max(1e-8,profile.perimeter*1e-7)
        &&region.areaM2<=profile.area+Math.max(1e-14,profile.area*1e-6));
    }
    if(split.regionFaceId!==undefined)return false;
    var diagonal=Math.hypot(...before.boundsMetres.slice(0,3).map((bound,axis)=>before.boundsMetres[axis+3]-bound));
    if(split.splitLengthMetres>diagonal+stepSplitPlaneTolerance)return false;
    var {startMetres,endMetres}=edit.line;
    var [nx,ny,nz]=plane.outwardNormal,[dx,dy,dz]=splitVector(endMetres,startMetres);
    var sideAxis=[ny*dz-nz*dy,nz*dx-nx*dz,nx*dy-ny*dx],axisLength=Math.hypot(...sideAxis);
    if(axisLength<=1e-9)return false;
    var sides=split.faces.map(item=>stepPlaneDot(sideAxis,splitVector(item.centerMetres,startMetres))/axisLength);
    return Math.min(...sides)<-1e-9&&Math.max(...sides)>1e-9;
  }
  function stepJob(result) {
    var job=stepResult(result),edit=job?.edit;
    if(job?.ok!==true||!/^foundry:\/\/cad-downloads\/v1\//u.test(job.uri || '')
      ||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u.test(job.jobId || ''))return null;
    if(job.kind==='foundry_cad_step_open_pending'&&edit===undefined&&(job.reopen===undefined||job.reopen===true))return job;
    if(edit?.operation==='extrude-profile'&&(!${CAD_IMPORTED_STEP_FACE_ID}.test(edit.faceId || '')
      ||!(/^[a-f0-9]{64}$/u.test(edit.profileSha256 || ''))))return null;
    if(edit?.operation==='extrude-directional'&&!validDirectionalStepPending(edit))return null;
    if(edit?.operation==='align-body-to-face'&&!validStepAlignmentDraft(edit))return null;
    if(edit?.operation==='offset-faces'&&(!validStepOffsetFaces(edit.faces,'faceId')
      ||edit.faces.some(face=>Math.abs(face.distanceMetres)<1e-6||Math.abs(face.distanceMetres)>100000)))return null;
    if(edit?.operation==='heal-hole'&&!isStepFaceId(edit.faceId))return null;
    if(edit?.operation==='merge-faces'&&!stepMergeFaceIds(edit.faceIds))return null;
    if(edit?.operation==='split-body-plane'&&!validStepBodySplitPlane(edit))return null;
    if(edit?.operation==='remove-edge-finish'&&!validStepEdgeFinishRemovalEdit(edit))return null;
    if(edit?.operation==='resize-edge-finish'&&!validStepEdgeFinishResizeEdit(edit))return null;
    if(edit?.operation==='resize-cylinder'&&edit.axisRange!==undefined&&(!isStepFaceId(edit.faceId)||!validStepCylinderAxisRange(edit.axisRange)))return null;
    if(edit?.operation==='split-face'&&(edit.cylinder===undefined?!validStepSplitEdit(edit)
      :!isStepFaceId(edit.faceId)||edit.line!==undefined||edit.profile!==undefined||!validStepCylinderSplitDraft(edit.cylinder)))return null;
    if(edit?.operation==='replace-face'){
      if(!isStepFaceId(edit.faceId)||!validStepTargetPlane(edit.targetPlane))return null;
      var reference=edit.targetPlane.reference;
      if(reference?.bodyId===edit.bodyId&&reference.faceId===edit.faceId)return null;
    }
    return job.kind==='foundry_cad_step_edit_pending'&&job.reopen===undefined
      &&${CAD_IMPORTED_STEP_BODY_ID}.test(edit?.bodyId || '')&&${JSON.stringify(CAD_IMPORTED_STEP_EDIT_OPERATIONS)}.includes(edit.operation)
      &&[edit.stepSha256,edit.runtimeSha256].every(hash=>/^[a-f0-9]{64}$/u.test(hash || ''))?job:null;
  }
  function stepImage(result,meta) {
    var image=inlinePng(result) || meta['cedge/stepImage'];
    return image?.type==='image' && image.mimeType==='image/png' && typeof image.data==='string'
      && image.data.length<=524288 && /^iVBORw0KGgo[A-Za-z0-9+/=]+$/u.test(image.data) ? image:null;
  }
  function stepImagePin(data){
    var target=data.previewImage;
    return target&&target.runtimeSha256===data.nativeRuntimeSha256&&/^[a-f0-9]{64}$/u.test(target.sha256 || '')
      ?{sha256:target.sha256,runtimeSha256:target.runtimeSha256}:null;
  }
  function stepImageVisibility(img,data,image){
    function loadImage(picture){img.src='data:image/png;base64,'+picture.data;}
    if(image){loadImage(image);return visible=>{img.hidden=!visible;};}
    var status=document.createElement('div');status.className='step-viewport-status';status.setAttribute('role','status');status.hidden=true;
    img.after(status);
    var target=stepImagePin(data),sourceUri=data.uri,pending=false,loaded=false,visible=false;
    function active(){return !disposed&&img.isConnected&&state.importedStep===data;}
    async function load(){
      if(!active()||pending)return;
      if(!canCall()||!target){status.textContent='当前客户端无法读取模型预览。';notifySize();return;}
      pending=true;status.textContent='正在加载静态预览…';notifySize();
      var expired=false;
      try{
        var reply=drawingPreviewResult(await callPanelTool('cedge_edit_step',{uri:sourceUri,previewImage:target},30000));
        if(!active())return;
        var result=reply?.structuredContent || reply,picture=stepImage(reply,reply?._meta || {});
        expired=result?.expired===true;
        if(reply?.isError||result?.kind!=='foundry_step_image'||result.stepSha256!==data.stepSha256
            ||result.runtimeSha256!==target.runtimeSha256||result.viewportSha256!==target.sha256||!picture)
          throw new Error('STEP image unavailable');
        loadImage(picture);loaded=true;img.hidden=!visible;status.hidden=true;
      }catch{
        if(!active())return;
        status.textContent=expired?'静态预览已过期。':'静态预览暂不可用。';
        var retry=document.createElement('button');retry.type='button';retry.className='file-preview-button';
        retry.textContent=expired?'重新打开模型':'重试静态预览';
        retry.addEventListener('click',function(){if(expired)openImportedStep(retry,{uri:data.uri},false);else void load();});
        status.append(' ',retry);
      }finally{pending=false;if(active())notifySize();}
    }
    return function(show){
      visible=show;img.hidden=!show||!loaded;status.hidden=!show||loaded;
      if(show&&!loaded&&!status.textContent)void load();
    };
  }
  function stepIntent(form,data,select,currentEdit,selectionContext){
    if(!canSendToConversation())return null;
    var show=document.createElement('button');show.type='button';show.className='file-preview-button step-description-action';show.textContent='描述修改';
    show.setAttribute('aria-expanded','false');
    var feedback=document.createElement('span');feedback.className='file-download-status';feedback.setAttribute('role','status');
    form.querySelector('.step-actions').prepend(feedback,show);
    show.addEventListener('click',function(){
      feedback.textContent='';
      var editor=form.querySelector('#step-intent');
      if(editor){editor.hidden=!editor.hidden;show.setAttribute('aria-expanded',String(!editor.hidden));if(!editor.hidden)editor.querySelector('textarea').focus();notifySize();return;}
      editor=document.createElement('div');editor.id='step-intent';editor.className='step-intent';
      editor.innerHTML='<label for="step-intent-text">这个实体要怎么改？</label><textarea id="step-intent-text" rows="2" maxlength="2000"></textarea>'
        +'<button type="button" class="file-preview-button">发送修改要求</button>';
      form.append(editor);show.setAttribute('aria-controls',editor.id);show.setAttribute('aria-expanded','true');
      var text=editor.querySelector('textarea'),send=editor.querySelector('button');
      send.addEventListener('click',async function(){
        if(state.importedStep!==data || !select.value || send.disabled)return;
        var intent=text.value.trim();if(!intent){text.focus();error('请填写修改要求。');return;}
        var pins={bodyId:select.value,stepSha256:data.stepSha256,runtimeSha256:data.nativeRuntimeSha256};
        var proposed=currentEdit(),context=selectionContext(),route=stepEditRoute(proposed?.operation || context.operation,data);
        var request={operation:route.name,arguments:{uri:data.uri,defer:true},selection:context.faceIds?{...pins,faceIds:context.faceIds}:pins};
        if(route.onDemand)request.onDemand=true;
        if(proposed)request.proposedEdit={...pins,...proposed};
        send.disabled=true;clearError();
        try{
          await sendToConversation('请按以下要求为选中的 STEP 实体生成修订预览。\n'+JSON.stringify(request)+'\n'+intent);
          if(editor.isConnected && text.value.trim()===intent){text.value='';editor.hidden=true;show.setAttribute('aria-expanded','false');feedback.textContent='已发送';}
        }catch(problem){if(editor.isConnected)error(problem.message || '修改要求暂未发送，请重试。');}
        finally{if(editor.isConnected){send.disabled=false;notifySize();}}
      });
      text.focus();notifySize();
    });
    return show;
  }`;
