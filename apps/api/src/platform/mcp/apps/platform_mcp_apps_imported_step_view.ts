import {CAD_IMPORTED_STEP_BODY_ID,CAD_IMPORTED_STEP_EDIT_OPERATIONS} from "../../cad/modeling/cad_modeling_contract.js";
import {CAD_IMPORTED_STEP_FACE_ID,CAD_IMPORTED_STEP_FACE_MAX_OFFSET,CAD_IMPORTED_STEP_FACE_PAGE_SIZE,CAD_IMPORTED_STEP_SHELL_FACE_LIMIT,CAD_IMPORTED_STEP_SHELL_MIN_METRES,
  CAD_IMPORTED_STEP_DIAMETER_MIN_METRES,CAD_STEP_CONTROL_TRIM_LOOP_LIMIT,CAD_STEP_CONTROL_TRIM_EDGE_LIMIT} from "#shared/cad-model-preview";
import {CAD_STEP_DRAFT_FACE_LIMIT,CAD_STEP_FACE_SPLIT_RESULT_LIMIT,CAD_STEP_MULTI_FACE_OFFSET_LIMIT,
  CAD_STEP_NORMAL_PULL_DEFAULT_SNAP_METRES} from "#shared/cad-profile";
import {STEP_VIEWPORT_DELTA_ENCODING} from "../platform_mcp_step_viewport.js";
import {stepEdgeEditorScript} from "./platform_mcp_apps_step_edge_editor.js";
import {stepProfileEditorScript} from "./platform_mcp_apps_step_profile_editor.js";
import {stepHoleEditorScript} from "./platform_mcp_apps_step_hole_editor.js";
import {stepDraftEditorScript} from "./platform_mcp_apps_step_draft_editor.js";
import {stepSplitEditorScript} from "./platform_mcp_apps_step_split_editor.js";
import {stepCylinderRangeEditorScript} from "./platform_mcp_apps_step_cylinder_range_editor.js";
import {stepCylinderSplitEditorScript} from "./platform_mcp_apps_step_cylinder_split_editor.js";
import {stepBodySplitEditorScript} from "./platform_mcp_apps_step_body_split_editor.js";
import {stepDirectionalExtrusionEditorScript} from "./platform_mcp_apps_step_directional_extrusion_editor.js";
import {stepPointFinderScript} from "./platform_mcp_apps_step_point_finder.js";
import {stepFaceDistanceScript} from "./platform_mcp_apps_step_face_distance.js";
import {stepFaceAlignmentEditorScript} from "./platform_mcp_apps_step_face_alignment_editor.js";
import {stepMergeEditorScript} from "./platform_mcp_apps_step_merge_editor.js";
import {stepEdgeFinishEditorScript} from "./platform_mcp_apps_step_edge_finish_editor.js";
import {CAD_IMPORTED_STEP_BODY_SPLIT_TOOL,CAD_IMPORTED_STEP_DIRECTIONAL_EXTRUSION_TOOL,CAD_IMPORTED_STEP_DRAFT_TOOL,CAD_IMPORTED_STEP_EDGE_FINISH_REMOVAL_TOOL,CAD_IMPORTED_STEP_EDGE_FINISH_RESIZE_TOOL,CAD_IMPORTED_STEP_FACE_ALIGNMENT_TOOL,
  CAD_IMPORTED_STEP_FACE_MERGE_TOOL,CAD_IMPORTED_STEP_FACE_OFFSET_TOOL,CAD_IMPORTED_STEP_FACE_REPLACE_TOOL,CAD_IMPORTED_STEP_FACE_SPLIT_TOOL,
  CAD_IMPORTED_STEP_HOLE_HEAL_TOOL,CAD_IMPORTED_STEP_HOLE_TOOL} from "../platform_mcp_cad_imported_step.js";
import {PLATFORM_MCP_EXECUTE_TOOL} from "../platform_mcp_discovery_contract.js";

export const importedStepViewScript=String.raw`
  ${stepEdgeEditorScript}
  ${stepProfileEditorScript}
  ${stepHoleEditorScript}
  ${stepDraftEditorScript}
  ${stepSplitEditorScript}
  ${stepCylinderRangeEditorScript}
  ${stepCylinderSplitEditorScript}
  ${stepBodySplitEditorScript}
  ${stepDirectionalExtrusionEditorScript}
  ${stepPointFinderScript}
  ${stepFaceDistanceScript}
  ${stepFaceAlignmentEditorScript}
  ${stepMergeEditorScript}
  ${stepEdgeFinishEditorScript}
  var stepEditSpecialists={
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
  }
  function drawStep(data,image,mesh) {
    state.importedStep=data;
    var img=document.createElement('img');img.id='cad-preview-image';img.className='imported-step-image';img.alt='STEP 三维模型预览';
    img.hidden=!image;img.addEventListener('load',notifySize,{once:true});
    node('content').append(img);
    var holeSummary=stepHoleMeasuredText(data.revision);
    if(holeSummary){
      var readings=document.createElement('p');readings.id='step-hole-measurements';readings.className='subtle step-preview-notice';
      readings.textContent=holeSummary;node('content').append(readings);
    }
    var holeHeal=data.revision?.holeHeal;
    if(data.revision?.operation==='heal-hole'&&validStepHoleHealReadback(holeHeal,data.stepHoleHealCurvedOpenings)){
      var healedReadings=document.createElement('p');healedReadings.id='step-hole-heal-measurements';
      healedReadings.className='subtle step-preview-notice';healedReadings.setAttribute('role','status');
      healedReadings.textContent='已回读 '+holeHeal.openings.length+' 处封闭开口 · 补回材料 '+formatStepNumber(holeHeal.addedVolumeM3*1e9)+' mm³';
      var opening=holeHeal.openings[0];
      if(opening.surface==='cylinder')healedReadings.textContent+=' · 圆柱外壁补回 '+formatStepNumber(opening.areaAddedM2*1e6)+' mm²';
      node('content').append(healedReadings);
    }
    var draftSummary=stepDraftMeasuredText(data.revision);
    if(draftSummary){
      var draftReadings=document.createElement('p');draftReadings.id='step-draft-measurements';draftReadings.className='subtle step-preview-notice';
      draftReadings.textContent=draftSummary;node('content').append(draftReadings);
    }
    var faceReplace=data.revision?.faceReplace;
    if(data.revision?.operation==='replace-face'&&validStepFaceReplaceReadback(faceReplace)){
      var replacedReading=document.createElement('p');replacedReading.id='step-face-replace-measurements';
      replacedReading.className='subtle step-preview-notice';replacedReading.setAttribute('role','status');
      var faceReplaceReadings=['已回读换面 '+formatStepNumber(faceReplace.angleDegrees)+'°','接合 '+faceReplace.rejoinedFaceCount+' 个邻面'];
      if(faceReplace.reference){
        var reference=faceReplace.reference,offset=Math.abs(reference.offsetMetres)<1e-8?0:reference.offsetMetres*1000;
        faceReplaceReadings.push('参考实体 '+reference.bodyId.slice(5)+' 的面 '+reference.faceId.slice(5)+'，间隙 '+(offset>0?'+':'')+formatStepNumber(offset)+' mm');
      }
      if(faceReplace.addedVolumeM3>0)faceReplaceReadings.push('增加材料 '+formatStepNumber(faceReplace.addedVolumeM3*1e9)+' mm³');
      if(faceReplace.removedVolumeM3>0)faceReplaceReadings.push('切除材料 '+formatStepNumber(faceReplace.removedVolumeM3*1e9)+' mm³');
      replacedReading.textContent=faceReplaceReadings.join(' · ');node('content').append(replacedReading);
    }
    var directionalCap;
    if(data.stepDirectionalExtrusionEdits===true){
      var directional=data.revision?.directionalExtrusion,savedDirectional=data.continuation;
      if(data.revision?.operation==='extrude-directional'&&(!directional?.target||data.stepExtrusionToPlaneEdits===true)
        &&(directional?.endOutwardNormal===undefined||data.stepExtrusionToInclinedPlaneEdits===true)
        &&validStepDirectionalReadback(directional,data.revision)){
        var directionReading=document.createElement('p');directionReading.id='step-directional-extrusion-measurements';
        directionReading.className='subtle step-preview-notice';directionReading.setAttribute('role','status');
        directionReading.textContent='结果面 '+directional.resultFaceId.slice(5)+' · 位移 ('+directional.deltaMetres.map(value=>formatStepNumber(value*1000)).join(', ')
          +') mm · 法向深度 '+formatStepNumber(directional.signedDepthMetres*1000)+' mm · '
          +(directional.signedDepthMetres>0?'增加材料 ':'切除材料 ')+formatStepNumber((directional.addedVolumeM3+directional.removedVolumeM3)*1e9)+' mm³';
        if(directional.target)directionReading.textContent+=' · 目标实体 '+directional.target.bodyId.slice(5)+'／面 '+directional.target.faceId.slice(5);
        if(directional.endOutwardNormal){
          var tilt=Math.atan2(stepPlaneCrossLength(directional.outwardNormal,directional.endOutwardNormal),
            stepPlaneDot(directional.outwardNormal,directional.endOutwardNormal))*180/Math.PI;
          directionReading.textContent+=' · 端面倾角 '+formatStepNumber(tilt)+'° · 端面面积 '+formatStepNumber(directional.endAreaM2*1e6)+' mm²';
        }
        node('content').append(directionReading);
        if(!data.revision.selectionRequired&&${CAD_IMPORTED_STEP_BODY_ID}.test(data.revision.resultBodyId||'')){
          directionalCap={bodyId:data.revision.resultBodyId,ids:[directional.resultFaceId],directional};
        }
      }else if(savedDirectional?.operation==='extrude-directional'&&!savedDirectional.selectionRequired
        &&${CAD_IMPORTED_STEP_BODY_ID}.test(savedDirectional.bodyId||'')&&Array.isArray(savedDirectional.faceIds)&&savedDirectional.faceIds.length===1
        &&isStepFaceId(savedDirectional.faceIds[0])){
        directionalCap={bodyId:savedDirectional.bodyId,ids:savedDirectional.faceIds};
      }
    }
    var alignmentResume;
    if(data.stepFaceAlignmentEdits===true){
      var aligned=data.revision?.faceAlignment,savedAlignment=data.continuation;
      if(data.revision?.operation==='align-body-to-face'&&(aligned?.clocking===undefined||data.stepFaceAlignmentClockingEdits===true)
        &&validStepAlignmentReadback(aligned)){
        node('content').append(renderStepAlignmentReadback(aligned));
        var alignedBody=data.revision.resultBodyId;
        if(!data.revision.selectionRequired&&${CAD_IMPORTED_STEP_BODY_ID}.test(alignedBody||'')){
          alignmentResume={bodyId:alignedBody,ids:[aligned.resultFaceId],alignment:aligned,
            alignmentTarget:alignedBody!==aligned.target.bodyId?aligned.target:undefined};
        }
      }else if(savedAlignment?.operation==='align-body-to-face'&&!savedAlignment.selectionRequired
        &&${CAD_IMPORTED_STEP_BODY_ID}.test(savedAlignment.bodyId||'')&&Array.isArray(savedAlignment.faceIds)&&savedAlignment.faceIds.length===1
        &&isStepFaceId(savedAlignment.faceIds[0])){
        var target=savedAlignment.alignmentTarget;
        alignmentResume={bodyId:savedAlignment.bodyId,ids:savedAlignment.faceIds,
          alignmentTarget:stepAlignmentTarget(target)&&target.bodyId!==savedAlignment.bodyId?target:undefined};
      }
    }
    var faceSplit=data.revision?.faceSplit,splitFaceIds=[],splitInsideId;
    if(data.revision?.operation==='split-face'&&validStepFaceSplitReadback(faceSplit)){
      var splitReading=document.createElement('p');splitReading.id='step-face-split-measurements';
      splitReading.className='subtle step-preview-notice';splitReading.setAttribute('role','status');
      var inside=data.stepFaceSplitProfileEdits===true&&faceSplit.faces.find(item=>item.resultFaceId===faceSplit.regionFaceId);
      splitReading.textContent='已回读 '+faceSplit.faces.length+' 个分区 · '+(inside?'内区面积 ':'原面积 ')
        +formatStepNumber((inside?inside.areaM2:faceSplit.areaBeforeM2)*1e6)+' mm² · '+(inside?'轮廓周长 ':'分割线长 ')
        +formatStepNumber(faceSplit.splitLengthMetres*1000)+' mm';
      node('content').append(splitReading);
      splitFaceIds=faceSplit.faces.map(item=>item.resultFaceId);
      splitInsideId=inside?inside.resultFaceId:undefined;
    }else if(data.continuation?.operation==='split-face'&&validStepSplitFaceIds(data.continuation.faceIds)){
      splitFaceIds=data.continuation.faceIds;
      if(data.stepFaceSplitProfileEdits===true&&splitFaceIds.length===2&&splitFaceIds.includes(data.continuation.regionFaceId))splitInsideId=data.continuation.regionFaceId;
    }
    var faceMerge=data.revision?.operation==='merge-faces'&&data.stepFaceMergeEdits===true?data.revision.faceMerge:null;
    var savedMerge=data.continuation?.operation==='merge-faces'&&data.stepFaceMergeEdits===true?data.continuation.faceIds:null;
    var mergedFaceId;
    if(validStepFaceMergeReadback(faceMerge)){
      mergedFaceId=faceMerge.resultFaceId;
      var mergeReading=document.createElement('p');mergeReading.id='step-face-merge-measurements';
      mergeReading.className='subtle step-preview-notice';mergeReading.setAttribute('role','status');
      mergeReading.textContent='已合并 '+faceMerge.sourceFaceIds.length+' 个面 · 面积 '+formatStepNumber(faceMerge.areaM2*1e6)
        +' mm² · 移除 '+faceMerge.removedEdgeCount+' 条接缝，共 '+formatStepNumber(faceMerge.removedLengthMetres*1000)+' mm';
      node('content').append(mergeReading);
    }else if(Array.isArray(savedMerge)&&savedMerge.length===1&&isStepFaceId(savedMerge[0]))mergedFaceId=savedMerge[0];
    var restoredEdges,edgeFinishRemoval;
    if(data.stepEdgeFinishRemovalEdits===true){
      var currentRemoval=data.revision?.edgeFinishRemoval;
      if(data.revision?.operation==='remove-edge-finish'&&validStepEdgeFinishRemovalReadback(currentRemoval,data.revision)){
        edgeFinishRemoval=currentRemoval;
        var removalReading=document.createElement('p');removalReading.id='step-edge-finish-removal-measurements';
        removalReading.className='subtle step-preview-notice';removalReading.setAttribute('role','status');
        var changes=['已恢复 '+currentRemoval.restoredEdges.length+' 条锐边'];
        if(currentRemoval.addedVolumeM3>0)changes.push('增加材料 '+formatStepNumber(currentRemoval.addedVolumeM3*1e9)+' mm³');
        if(currentRemoval.removedVolumeM3>0)changes.push('切除材料 '+formatStepNumber(currentRemoval.removedVolumeM3*1e9)+' mm³');
        removalReading.textContent=changes.join(' · ');node('content').append(removalReading);
        if(${CAD_IMPORTED_STEP_BODY_ID}.test(data.revision.resultBodyId||''))restoredEdges={bodyId:data.revision.resultBodyId,
          ids:currentRemoval.restoredEdges.map(edge=>edge.edgeId),measurements:currentRemoval.restoredEdges};
      }else if(data.continuation?.operation==='remove-edge-finish'&&${CAD_IMPORTED_STEP_BODY_ID}.test(data.continuation.bodyId||'')
        &&validRestoredStepEdgeIds(data.continuation.edgeIds)){
        restoredEdges={bodyId:data.continuation.bodyId,ids:data.continuation.edgeIds};
      }
    }
    var allowsChamferSetbacks=data.stepEdgeFinishResizeEdits===true&&data.stepChamferSetbackEdits===true,finishResize;
    if(data.stepEdgeFinishResizeEdits===true){
      var finishResult=data.revision?.edgeFinishResize,savedFinish=data.continuation;
      if(data.revision?.operation==='resize-edge-finish'&&(!finishResult?.sourceSetbacks||allowsChamferSetbacks)
        &&validStepEdgeFinishResizeReadback(finishResult,data.revision)){
        var resizeReading=document.createElement('p');resizeReading.id='step-edge-finish-resize-measurements';
        resizeReading.className='subtle step-preview-notice';resizeReading.setAttribute('role','status');
        var paired=!!finishResult.sourceSetbacks,readings;
        if(paired){
          readings=['双侧倒角退距',...finishResult.sourceSetbacks.map((side,index)=>stepChamferSupportLabel(side)+' '
            +formatStepNumber(side.distanceMetres*1000)+' → '+formatStepNumber(finishResult.resultSetbacks[index].distanceMetres*1000)+' mm')];
        }else{
          readings=[finishResult.finish==='fillet'?'圆角半径':'等距倒角尺寸',...finishResult.sourceFaceIds.map((id,index)=>
            '面 '+id.slice(5)+' '+formatStepNumber(finishResult.sourceSizesMetres[index]*1000)+' → '
            +formatStepNumber(finishResult.resultSizesMetres[index]*1000)+' mm')];
        }
        resizeReading.textContent=readings.join(' · ');
        node('content').append(resizeReading);
        if(!data.revision.selectionRequired&&${CAD_IMPORTED_STEP_BODY_ID}.test(data.revision.resultBodyId||''))finishResize={bodyId:data.revision.resultBodyId,
          ids:finishResult.resultFaceIds,finish:finishResult.finish,sizes:finishResult.resultSizesMetres,
          paired,expectedSetbacks:finishResult.resultSetbacks};
      }else if(savedFinish?.operation==='resize-edge-finish'&&!savedFinish.selectionRequired&&${CAD_IMPORTED_STEP_BODY_ID}.test(savedFinish.bodyId||'')
        &&isStepEdgeFinish(savedFinish.edgeFinishKind)&&validStepEdgeFinishFaceIds(savedFinish.faceIds)
        &&(savedFinish.edgeFinishSetbacks===undefined||allowsChamferSetbacks&&savedFinish.edgeFinishSetbacks===true
          &&savedFinish.edgeFinishKind==='chamfer'&&savedFinish.faceIds.length===1)){
        finishResize={bodyId:savedFinish.bodyId,ids:savedFinish.faceIds,finish:savedFinish.edgeFinishKind,paired:savedFinish.edgeFinishSetbacks===true};
      }
    }
    var offset=data.revision?.faceOffset;
    if(data.revision?.operation==='offset-face'&&Number.isFinite(offset?.distanceMetres)&&Number.isSafeInteger(offset.rejoinedFaceCount)){
      var offsetReadings=document.createElement('p');offsetReadings.id='step-face-offset-measurements';offsetReadings.className='subtle step-preview-notice';
      offsetReadings.textContent='已回读移面 '+formatStepNumber(offset.distanceMetres*1000)+' mm · '+offset.rejoinedFaceCount+' 个相邻面重新接合';
      if(Array.isArray(offset.filletRadiiMetres)&&offset.filletRadiiMetres.length){
        var radii=[...new Set(offset.filletRadiiMetres.map(radius=>'R'+formatStepNumber(radius*1000)+' mm'))];
        offsetReadings.textContent+=' · 保留 '+offset.filletRadiiMetres.length+' 处圆角半径（'+radii.join('、')+'）';
      }
      var facets=offset.facetAdjustment;
      if(Number.isSafeInteger(facets?.count)&&Number.isFinite(facets.maxAngleChangeDegrees)){
        offsetReadings.textContent+=' · 保留端面轮廓和分面';
        if(facets.count>0)offsetReadings.textContent+='，'+facets.count+' 个过渡面调整角度（最大 '+formatStepNumber(facets.maxAngleChangeDegrees)+'°）';
      }
      node('content').append(offsetReadings);
    }
    var faceOffsets=data.revision?.faceOffsets;
    if(data.revision?.operation==='offset-faces'&&validStepMultiFaceOffsetReadback(faceOffsets)){
      var faceOffsetReadings=document.createElement('p');faceOffsetReadings.id='step-multi-face-offset-measurements';
      faceOffsetReadings.className='subtle step-preview-notice';faceOffsetReadings.setAttribute('role','status');
      faceOffsetReadings.textContent='已回读 '+faceOffsets.length+' 个平面位移 · '+faceOffsets.map(function(item){
        var from='面 '+item.sourceFaceId.slice(5),result=item.sourceFaceId===item.resultFaceId?'':' → 面 '+item.resultFaceId.slice(5);
        return from+result+' '+(item.distanceMetres>0?'+':'')+formatStepNumber(item.distanceMetres*1000)+' mm';
      }).join('、');
      node('content').append(faceOffsetReadings);
    }
    var toroidalTrim=data.revision?.surfaceEdit?.toroidalTrim;
    if(data.revision?.operation==='edit-surface'&&validStepToroidalTrim(toroidalTrim)){
      var reading=document.createElement('p');reading.id='step-toroidal-trim-review';reading.className='subtle step-preview-notice';
      reading.setAttribute('role','status');
      reading.textContent='圆环截面半径 '+formatStepNumber(toroidalTrim.beforeMinorRadiusMetres*1000)+' → '
        +formatStepNumber(toroidalTrim.minorRadiusMetres*1000)+' mm';
      var tangentJoins=toroidalTrim.joins.filter(join=>join.beforeTangent);
      if(toroidalTrim.mode==='preserve-tangency'){
        var moved=tangentJoins.map(join=>Math.hypot(...join.centerMetres.map((value,i)=>value-join.beforeCenterMetres[i]))*1000);
        reading.textContent+=' · 保留相切，端面移动 '+moved.map(formatStepNumber).join(' / ')+' mm';
      }else{
        reading.textContent+=' · 端面位置保持';
        if(tangentJoins.length)reading.textContent+='，原相切处夹角 '+tangentJoins.map(join=>formatStepNumber(join.angleDegrees)).join(' / ')+'°';
      }
      node('content').append(reading);
    }
    var refinement=data.revision?.surfaceEdit?.controlRefinement,boundary=data.revision?.surfaceEdit?.trimBoundary;
    var trimmed=validStepControlTrim(boundary)&&validStepControlBoundaryReadback(boundary);
    if(data.revision?.operation==='edit-surface'&&validStepControlRefinementReadback(refinement,trimmed)){
      var reading=document.createElement('p');reading.id='step-control-refinement-review';reading.className='subtle step-preview-notice';
      reading.setAttribute('role','status');
      reading.textContent='控制网 '+refinement.sourceCounts.join('×')+' → '+refinement.resultCounts.join('×')
        +(trimmed?'':' · 已核对接缝位置和切向');
      node('content').append(reading);
    }
    if(data.revision?.operation==='edit-surface'&&trimmed){
      var reading=document.createElement('p');reading.id='step-control-trim-review';reading.className='subtle step-preview-notice';
      reading.setAttribute('role','status');
      var remainingEdges=boundary.edgeCount-(boundary.seamCount??0);
      reading.textContent=boundary.seamCount
        ?'已核对 '+boundary.seamCount+' 条闭合接缝两侧'+(remainingEdges?'及其余 '+remainingEdges+' 条边界':'')+'的位置和切向'
        :'已核对 '+boundary.loopCount+' 个边界环上 '+boundary.edgeCount+' 条裁剪边的位置和切向';
      node('content').append(reading);
    }
    var normalPull=data.revision?.surfaceEdit?.normalPull;
    if(data.revision?.operation==='edit-surface'&&validStepNormalPull(normalPull)){
      var reading=document.createElement('p');reading.id='step-surface-normal-review';reading.className='subtle step-preview-notice';
      reading.setAttribute('role','status');
      var distance=normalPull.afterMetres.reduce((sum,value,axis)=>sum+(value-normalPull.beforeMetres[axis])*normalPull.outwardNormal[axis],0);
      reading.textContent='回读法向位移 '+formatStepNumber(distance*1000)+' mm'
        +(normalPull.snapDistanceMetres>1e-8?' · 拾取点吸附 '+formatStepNumber(normalPull.snapDistanceMetres*1000)+' mm':'');
      node('content').append(reading);
    }
    var showImage=stepImageVisibility(img,data,image);
    if(data.previewSimplified){
      var detail=document.createElement('p');detail.className='subtle step-preview-notice';
      detail.textContent='三维预览已简化，STEP 保留精确实体。';node('content').append(detail);
    }
    if(Number.isSafeInteger(data.previewMissingFaces)&&data.previewMissingFaces>0){
      var warning=document.createElement('p');warning.className='subtle step-preview-notice';warning.setAttribute('role','status');
      warning.textContent='预览有 '+data.previewMissingFaces+' 个面未显示。';node('content').append(warning);
    }
    var pickedEdges=data.revision?.sourceEdgeIds,appliedEdges=data.revision?.appliedEdgeIds;
    if(Array.isArray(pickedEdges)&&Array.isArray(appliedEdges)&&appliedEdges.length>pickedEdges.length){
      var tangent=document.createElement('p');tangent.className='subtle step-preview-notice';tangent.setAttribute('role','status');
      tangent.textContent='共处理 '+appliedEdges.length+' 条边，含 '+(appliedEdges.length-pickedEdges.length)+' 条相切边。';node('content').append(tangent);
    }
    var changed=data.revision,cylinderRangeResult=data.stepCylinderRangeEdits===true&&changed?.operation==='resize-cylinder'?readStepCylinderRangeReceipt(changed):null;
    var cylinderResultIds=cylinderRangeResult?changed.resultFaceIds:data.stepCylinderRangeEdits===true&&data.continuation?.operation==='resize-cylinder'
      &&validStepCylinderResultIds(data.continuation.faceIds)?data.continuation.faceIds:[];
    var cylinderSplitResult=data.stepFaceSplitCylinderEdits===true&&changed?.operation==='split-face'?readStepCylinderSplitReceipt(changed):null;
    var savedCylinderSplit=data.stepFaceSplitCylinderEdits===true&&data.continuation?.operation==='split-face'&&data.continuation.cylinderSplit===true;
    var cylinderSplitResultIds=cylinderSplitResult?.faceIds||(savedCylinderSplit&&validStepCylinderResultIds(data.continuation.faceIds)?data.continuation.faceIds:[]);
    var cylinderSplitBands=new Map(cylinderSplitResult?.bands.flatMap((band,index)=>band.resultFaceIds.map(id=>[id,index]))||[]);
    if(cylinderSplitResult){
      var cylinderSplitReading=document.createElement('p');cylinderSplitReading.id='step-cylinder-split-measurements';
      cylinderSplitReading.className='subtle step-preview-notice';cylinderSplitReading.setAttribute('role','status');
      cylinderSplitReading.textContent='已回读 '+cylinderSplitResult.bands.length+' 段 · 直径 '+formatStepNumber(cylinderSplitResult.diameterMetres*1000)
        +' mm · 段长 '+cylinderSplitResult.lengths.map(length=>formatStepNumber(length*1000)).join(' / ')+' mm';
      node('content').append(cylinderSplitReading);
    }
    if(changed?.operation==='resize-cylinder'&&Number.isFinite(changed.sourceDiameterMetres)&&Number.isFinite(changed.diameterMetres)){
      var measured=document.createElement('p');measured.id='step-diameter-review';measured.className='subtle step-preview-notice';
      measured.setAttribute('role','status');
      measured.textContent=(changed.cylinderKind==='bore'?'孔径':'外径')+'从 '+formatStepNumber(changed.sourceDiameterMetres*1000)
        +' mm 改为 '+formatStepNumber(changed.diameterMetres*1000)+' mm。';
      if(cylinderRangeResult){
        var localDiameterReading=document.createElement('span');localDiameterReading.id='step-cylinder-range-review';
        localDiameterReading.textContent=' 改径长度 '+formatStepNumber(cylinderRangeResult.length*1000)+' mm。';measured.append(localDiameterReading);
      }
      node('content').append(measured);
    }
    var bodies=Array.isArray(data.bodies)?data.bodies.filter(function(item){
      return ${CAD_IMPORTED_STEP_BODY_ID}.test(item?.id || '') && Number.isFinite(item.geometry?.volumeM3)
        && Array.isArray(item.geometry.boundsMetres) && item.geometry.boundsMetres.length===6 && item.geometry.boundsMetres.every(Number.isFinite);
    }):[];
    var bodySplitHistory=data.revision?.operation==='split-body-plane'||data.continuation?.operation==='split-body-plane';
    var bodySplitResult=data.stepBodySplitEdits===true&&bodySplitHistory
      ?readStepBodySplit(data.revision?.operation==='split-body-plane'?data.revision.bodySplit
        :!data.continuation?.selectionRequired?data.continuation?.bodySplit:null,bodies):null;
    var viewSplitPiece;
    var bodySplitReadings=bodySplitResult?renderStepBodySplit(bodySplitResult,canCall()||!!mesh,canCall()&&data.stepFaceOffsetEdits===true,
      selectBodySplitPiece,editBodySplitCut):null;
    if(bodySplitReadings)node('content').append(bodySplitReadings);
    var referenceCount=Array.isArray(data.referenceSurfaces)?data.referenceSurfaces.reduce((count,surface)=>
      count+(Number.isSafeInteger(surface?.faceCount)&&surface.faceCount>0?surface.faceCount:0),0):0;
    if(referenceCount){
      var references=document.createElement('p');references.className='subtle step-preview-notice';
      references.textContent=bodies.length?'含 '+referenceCount+' 片参考曲面，随 STEP 文件保存。':'此 STEP 含 '+referenceCount+' 片参考曲面，可查看和下载。';
      node('content').append(references);
    }
    if(!canCall()||!bodies.length){
      state.stepViewport=mountStepViewport(img,mesh,data,bodies,showImage,id=>state.stepViewport?.select(id));
      if(!state.stepViewport)showImage(true);
      return;
    }
    // Some MCP sandboxes do not grant browser form submission.
    var form=document.createElement('div');form.id='step-edit-form';form.className='file-preview-handoff';
    var hasReplaceReference=data.stepFaceReplaceEdits===true&&data.stepFaceReplaceReferenceEdits===true;
    var hasExtrusionTarget=data.stepDirectionalExtrusionEdits===true&&data.stepExtrusionToPlaneEdits===true;
    var hasInclinedExtrusionTarget=hasExtrusionTarget&&data.stepExtrusionToInclinedPlaneEdits===true;
    var hasFaceAlignment=data.stepFaceAlignmentEdits===true&&bodies.length>1;
    form.innerHTML='<p class="subtle" id="step-selection" role="status" hidden></p>'
      +'<div class="step-actions"><button type="button" class="file-preview-button" data-step-precise aria-expanded="false" aria-controls="step-precise-fields">精确调整</button></div>'
      +'<div id="step-precise-fields" hidden><div class="step-fields"><div><label for="step-body">实体</label><select id="step-body"></select></div>'
      +'<div><label for="step-operation">操作</label><select id="step-operation"><option value="move">移动</option><option value="rotate">旋转</option><option value="cut-box">局部切除</option>'
      +(data.stepFaceDistanceMeasurements===true?'<option value="measure-face-distance">测量面间距</option>':'')
      +(data.stepPlanarEdits===true?'<option value="trim-plane">平面裁切</option><option value="extrude-face">平面拉伸</option>':'')
      +(data.stepBodySplitEdits===true?'<option value="split-body-plane">平面分割实体</option>':'')
       +(data.stepFaceOffsetEdits===true?'<option value="offset-face">平面推拉</option>':'')
       +(data.stepSurfaceEdits===true?'<option value="edit-surface">曲面编辑</option>':'')
       +(data.stepMultiFaceOffsetEdits===true?'<option value="offset-faces">多面推拉</option>':'')
       +(data.stepFaceReplaceEdits===true?'<option value="replace-face">平面换面</option>':'')
      +(data.stepFaceSplitEdits===true?'<option value="split-face">平面分面</option>':'')
      +(data.stepFaceSplitCylinderEdits===true?'<option value="split-cylinder">圆柱分段</option>':'')
      +(data.stepFaceMergeEdits===true?'<option value="merge-faces">合并相邻面</option>':'')
      +(data.stepEdgeFinishRemovalEdits===true?'<option value="remove-edge-finish">去圆角／倒角</option>':'')
      +(data.stepEdgeFinishResizeEdits===true?'<option value="resize-edge-finish">改圆角／倒角尺寸</option>':'')
      +(data.stepProfileEdits===true?'<option value="extrude-profile">轮廓拉伸</option>':'')
      +(data.stepDirectionalExtrusionEdits===true?'<option value="extrude-directional">定向拉伸</option>':'')
      +(hasFaceAlignment?'<option value="align-body-to-face">按基准面对齐</option>':'')
      +(data.stepHoleEdits===true?'<option value="drill-holes">工程孔</option>':'')
      +(data.stepHoleHealEdits===true?'<option value="heal-hole">填孔修复</option>':'')
       +(data.stepDraftEdits===true?'<option value="draft-faces">侧壁拔模</option>':'')
      +(data.stepEdgeEdits===true?'<option value="fillet-edges">圆角</option><option value="chamfer-edges">等距倒角</option>':'')
      +(data.stepShellEdits===true?'<option value="shell-faces">抽壳</option>':'')
      +(data.stepDiameterEdits===true?'<option value="resize-cylinder">圆柱面改径</option>':'')+'</select></div></div>'
      +'<p class="subtle" id="step-bounds"></p><div id="step-rotation" hidden><div class="step-fields">'
      +'<div><label for="step-axis">旋转轴</label><select id="step-axis"><option value="x">X</option><option value="y">Y</option><option value="z" selected>Z</option></select></div>'
      +'<div><label for="step-angle">角度（°）</label><input id="step-angle" type="number" required step="any" min="-359.999999" max="359.999999"></div></div>'
      +'<div><label for="step-pivot">旋转中心</label><select id="step-pivot"><option value="body">实体包围盒中心</option><option value="custom">指定坐标</option></select></div></div>'
      +'<div id="step-trim" hidden><label for="step-keep-side">保留侧</label><select id="step-keep-side"><option value="positive">沿法向</option><option value="negative">逆法向</option></select></div>'
      +(data.stepBodySplitEdits===true?'<div id="step-body-split" hidden><div><label for="step-body-split-method">分割平面来源</label>'
        +'<select id="step-body-split-method"><option value="coordinates">坐标与法向</option><option value="face">基准面</option></select></div>'
        +'<div id="step-body-split-reference" hidden><label for="step-body-split-offset">距基准面的偏移（毫米）</label>'
        +'<input id="step-body-split-offset" type="number" required step="any" min="-100000000" max="100000000" value="0" aria-describedby="step-body-split-help">'
        +'<p class="subtle" id="step-body-split-help">点选当前实体上的基准面。沿它的外法向为正，反向为负。</p></div></div>':'')
      +'<div id="step-face-panel" hidden><div><label for="step-face">平面</label><select id="step-face" disabled></select></div>'
      +(data.stepFindFacesNearPoint===true?stepPointFinderFields('face'):'')
      +'<p id="step-face-replace-help" class="subtle" hidden>目标平面默认采用原面的中心和法向。可移动或倾斜，倾角需小于 90°。</p>'
      +(data.stepFaceSplitEdits===true?'<div id="step-face-split" hidden></div>':'')
      +'<p id="step-hole-heal-help" class="subtle" hidden>'+(data.stepHoleHealCurvedOpenings===true
        ?'选择孔内的圆柱壁。支持平面孔口，也支持孔轴与外圆轴线垂直的盲孔。':'选择具有平面孔口的圆柱内壁。可识别同轴台阶和锥形沉头。')+'</p>'
      +(data.stepDirectionalExtrusionEdits===true?'<div id="step-directional-extrusion" hidden><label for="step-directional-base">拉伸底面</label>'
        +'<select id="step-directional-base"><option value="face">整张平面</option><option value="profile">闭合轮廓</option></select>'
        +(hasExtrusionTarget?'<label for="step-directional-method">拉伸终点</label>'
          +'<select id="step-directional-method"><option value="vector">指定 XYZ 位移</option><option value="target">到目标平面</option></select>'
          +'<div id="step-directional-target-panel" hidden><div class="step-fields">'
          +'<div><label for="step-directional-target-body">目标实体</label><select id="step-directional-target-body" disabled></select></div>'
          +'<div><label for="step-directional-target-face">目标平面</label><select id="step-directional-target-face" disabled></select></div></div>'
          +'<p class="subtle">选定底面后，可在模型中点选'+(hasInclinedExtrusionTarget?'目标平面。':'平行的目标面。')+'</p>'
          +'<p id="step-directional-target-status" class="subtle" role="status" hidden></p>'
          +'<button id="step-directional-target-more" class="file-preview-button" type="button" hidden>加载目标平面下一页</button>'
          +'<label for="step-directional-direction-mode">移动方向</label>'
          +'<select id="step-directional-direction-mode"><option value="normal">沿面法向</option><option value="custom">自定方向</option></select></div>':'')
        +'<p class="subtle" id="step-directional-depth" role="status" hidden></p></div>':'')
      +'<div id="step-extrusion" hidden><label for="step-extrusion-mm">拉伸距离（毫米）</label><input id="step-extrusion-mm" type="number" required step="any" min="-100000000" max="100000000">'
      +'<p class="subtle">沿面法向拉伸。正值加料，负值切除。'
      +(Array.isArray(mesh?.groups)&&mesh.groups.some(group=>group.faceRanges?.length)?' 可以在视图中点选平面。':'')+'</p></div>'
       +'<div id="step-face-offset" hidden><label for="step-face-offset-mm">移动距离（毫米）</label>'
       +'<input id="step-face-offset-mm" type="number" required step="any" min="-100000000" max="100000000">'
       +'<p class="subtle">正值向外，负值向内。最小移动量为 0.001 毫米。</p>'
       +(data.stepFaceOffsetFilletEdits===true||data.stepFaceOffsetFacetEdits===true?'<label for="step-face-offset-mode">接合方式</label>'
         +'<select id="step-face-offset-mode"'+(data.stepFaceOffsetFacetEdits===true?' aria-describedby="step-face-offset-facet-help"':'')+'>'
         +'<option value="supports">沿原曲面接合</option>'
         +(data.stepFaceOffsetFilletEdits===true?'<option value="fillets">保持相切圆角半径</option>':'')
         +(data.stepFaceOffsetFacetEdits===true?'<option value="facets">保留端面轮廓和分面</option>':'')+'</select>':'')
       +(data.stepFaceOffsetFacetEdits===true?'<p id="step-face-offset-facet-help" class="subtle" hidden>与端面仅在顶点相接的三角过渡面会重新接合，角度可能变化。</p>':'')
       +'</div>'
      +'<div id="step-multi-face-offset" hidden><p class="subtle">选择同一实体上的两个或更多平面。各面沿自己的外法向推拉。点选已选面可切换手柄。</p>'
      +'<ul id="step-multi-face-offset-targets" aria-label="多面推拉位移"></ul></div>'
      +(data.stepFaceMergeEdits===true?'<div id="step-merge" hidden><p class="subtle" id="step-merge-help">选取同一实体上、位于同一平面或曲面上的 2 至 '
        +stepMergeLimit+' 个相邻面。可点选模型或使用面列表。</p><ul id="step-merge-targets" aria-label="待合并的面"></ul></div>':'')
      +(data.stepEdgeFinishRemovalEdits===true||data.stepEdgeFinishResizeEdits===true
        ?'<div id="step-edge-finish-panel" hidden><div><label for="step-edge-finish-kind">过渡类型</label>'
        +'<select id="step-edge-finish-kind"><option value="fillet">圆角</option><option value="chamfer">倒角</option></select></div>'
        +'<p class="subtle" id="step-edge-finish-help">点选模型上的过渡面，或从列表添加。同一实体最多选 <span></span> 个面。</p>'
        +'<ul id="step-edge-finish-targets" aria-label="已选过渡面"></ul>'
        +(allowsChamferSetbacks?'<div id="step-chamfer-mode-field" hidden><label for="step-chamfer-mode">倒角退距</label>'
          +'<select id="step-chamfer-mode"><option value="equal">两侧等距</option><option value="setbacks">分别设置两侧</option></select></div>'
          +'<div id="step-chamfer-setbacks" hidden></div>':'')
        +(data.stepEdgeFinishResizeEdits===true?'<div id="step-edge-finish-size-field" hidden><label for="step-edge-finish-size">目标圆角半径（毫米）</label>'
          +'<input id="step-edge-finish-size" type="number" required step="any" min="'+(stepEdgeFinishMinMetres*1000)+'" max="100000000"></div>':'')
        +(data.stepEdgeFinishRemovalEdits===true?'<button type="button" class="file-preview-button" data-step-select-restored-edges hidden>选择已恢复的锐边</button>':'')
        +'</div>':'')
      +'<div id="step-shell" hidden><p class="subtle">点选模型上的面，或使用上方列表添加开口。</p><ul id="step-shell-openings" aria-label="已选开口"></ul>'
      +'<div class="step-fields"><div><label for="step-shell-thickness">壁厚（毫米）</label><input id="step-shell-thickness" type="number" required step="any" min="'
      +(${CAD_IMPORTED_STEP_SHELL_MIN_METRES}*1000)+'" max="100000000"></div><div><label for="step-shell-direction">壁厚方向</label>'
      +'<select id="step-shell-direction"><option value="inward">向内</option><option value="outward">向外（扩大外廓）</option></select></div></div></div>'
      +'<div id="step-diameter" hidden><p id="step-diameter-current" class="subtle" role="status" hidden></p>'
      +'<label for="step-diameter-mm">目标直径（毫米）</label><input id="step-diameter-mm" type="number" required step="any" min="'
      +(${CAD_IMPORTED_STEP_DIAMETER_MIN_METRES}*1000)+'" max="100000000" disabled>'
      +(data.stepCylinderRangeEdits===true?'<div id="step-cylinder-range"></div>':'')+'</div>'
      +(data.stepFaceSplitCylinderEdits===true?'<div id="step-cylinder-split" hidden></div>':'')
      +'<p id="step-face-status" class="subtle" role="status"></p>'
      +'<button type="button" id="step-face-more" class="file-preview-button" hidden>加载下一页</button></div>'
      +(data.stepFaceDistanceMeasurements===true?stepFaceDistanceFields():'')
      +(data.stepSurfaceEdits===true?'<div id="step-surface" hidden><div hidden><label for="step-spline-method">曲面编辑方式</label>'
        +'<select id="step-spline-method"><option value="controls">移动控制点</option><option value="normal">局部法向推拉</option></select></div>'
        +'<div id="step-surface-pull" hidden>'
        +'<label for="step-surface-distance">沿曲面法向推拉（毫米）</label><input id="step-surface-distance" type="number" step="any" min="-100000000" max="100000000">'
        +(data.stepToroidalTangencyEdits===true?'<div hidden><label for="step-surface-rejoin">端面接合方式</label>'
          +'<select id="step-surface-rejoin"><option value="fixed">固定端面位置</option><option value="tangent">保留相切</option></select></div>':'')
        +'</div><div id="step-surface-controls" hidden><div class="step-fields"><div><label for="step-control-point">内部控制点</label><select id="step-control-point"></select></div>'
        +'<div><label for="step-control-axis">拖动约束</label><select id="step-control-axis"><option value="-1">视图平面</option>'
        +'<option value="0">X 轴</option><option value="1">Y 轴</option><option value="2">Z 轴</option></select></div></div>'
        +'<div class="step-fields">'+['X','Y','Z'].map(axis=>'<div><label for="step-control-'+axis+'">Δ'+axis+'（毫米）</label>'
          +'<input id="step-control-'+axis+'" data-step-control-delta type="number" step="any" min="-100000000" max="100000000" value="0"></div>').join('')
        +'</div></div><div id="step-surface-anchor" hidden><button type="button" data-step-normal-pick aria-pressed="false">拾取曲面点</button>'
        +'<div class="step-fields">'
        +'<div><label for="step-normal-X">点 X（毫米）</label><input id="step-normal-X" class="step-number" type="number" step="any" min="-100000000" max="100000000"></div>'
        +'<div><label for="step-normal-Y">点 Y（毫米）</label><input id="step-normal-Y" class="step-number" type="number" step="any" min="-100000000" max="100000000"></div>'
        +'<div><label for="step-normal-Z">点 Z（毫米）</label><input id="step-normal-Z" class="step-number" type="number" step="any" min="-100000000" max="100000000"></div>'
        +'</div><label for="step-normal-distance">法向位移（毫米）</label>'
        +'<input id="step-normal-distance" type="number" step="any" min="-100000000" max="100000000"></div>'
        +'<p id="step-surface-status" class="subtle" role="status"></p></div>':'')
      +(hasFaceAlignment?stepFaceAlignmentFields(data.stepFaceAlignmentClockingEdits===true):'')
      +(hasReplaceReference?'<div id="step-face-replace-method" hidden><label for="step-face-replace-mode">目标平面来源</label>'
        +'<select id="step-face-replace-mode"><option value="coordinates">输入点和法向</option><option value="reference">引用模型平面</option></select></div>'
        +'<div id="step-face-replace-reference" hidden><div class="step-fields">'
        +'<div><label for="step-face-replace-reference-body">参考实体</label><select id="step-face-replace-reference-body" disabled></select></div>'
        +'<div><label for="step-face-replace-reference-face">参考平面</label><select id="step-face-replace-reference-face" disabled></select></div></div>'
        +'<label for="step-face-replace-reference-offset">参考间隙（毫米）</label>'
        +'<input id="step-face-replace-reference-offset" type="number" step="any" min="-100000000" max="100000000" placeholder="0" aria-describedby="step-face-replace-reference-help">'
        +'<p id="step-face-replace-reference-help" class="subtle">选定原平面后，可在视图中点选参考平面。正值沿参考面的外法向，负值沿反向，留空为 0。</p>'
        +'<p class="subtle" id="step-face-replace-reference-status" role="status" hidden></p>'
        +'<button type="button" class="file-preview-button" id="step-face-replace-reference-more" hidden>加载参考平面下一页</button></div>':'')
      +'<div id="step-vectors"></div>'
      +'<button type="button" data-step-apply class="file-preview-button">预览修改</button></div>';
    var body=form.querySelector('#step-body'),bodyLabel=form.querySelector('label[for="step-body"]'),operation=form.querySelector('#step-operation');
    var precise=form.querySelector('#step-precise-fields'),toggle=form.querySelector('[data-step-precise]');
    var replaceMethod=form.querySelector('#step-face-replace-method'),replaceTargetMode=form.querySelector('#step-face-replace-mode');
    var referencePanel=form.querySelector('#step-face-replace-reference'),referenceBody=form.querySelector('#step-face-replace-reference-body');
    var referenceFace=form.querySelector('#step-face-replace-reference-face'),referenceOffset=form.querySelector('#step-face-replace-reference-offset');
    var referenceStatus=form.querySelector('#step-face-replace-reference-status'),referenceMore=form.querySelector('#step-face-replace-reference-more');
    body.replaceChildren(...bodies.map(function(item){
      var option=document.createElement('option');option.value=item.id;
      option.textContent='实体 '+item.id.slice(5)+' · '+formatStepNumber(item.geometry.volumeM3)+' m³';return option;
    }));
    if(referenceBody){
      var referencePrompt=new Option('请选择参考实体','');referencePrompt.disabled=true;
      referenceBody.replaceChildren(referencePrompt,...[...body.options].map(option=>option.cloneNode(true)));
      referenceBody.value='';
    }
    var continuedBody=bodySplitHistory?undefined:data.continuation?.bodyId||data.revision?.resultBodyId;
    var selectionRequired=bodySplitHistory||data.continuation?.selectionRequired||data.revision?.selectionRequired;
    if(!continuedBody&&!selectionRequired&&data.revision){
      // Replies from an earlier server may only include the measured output geometry.
      var after=data.revision.after;
      var matches=Number.isFinite(after?.volumeM3) && Array.isArray(after.boundsMetres) && after.boundsMetres.length===6
        ? bodies.filter(function(item){
          return Math.abs(item.geometry.volumeM3-after.volumeM3)<=Math.max(1e-10,after.volumeM3*1e-7)
            && item.geometry.boundsMetres.every(function(value,index){return Math.abs(value-after.boundsMetres[index])<=1e-6;});
        }):[];
      continuedBody=matches.length===1?matches[0].id:undefined;
      selectionRequired=!continuedBody;
    }
    if(continuedBody&&bodies.some(item=>item.id===continuedBody))body.value=continuedBody;
    else if(selectionRequired||bodies.length>1){
      var prompt=document.createElement('option');prompt.value='';prompt.disabled=true;prompt.textContent='请选择要修改的实体';
      body.prepend(prompt);body.value='';
    }
    var lastOperation=cylinderSplitResult||savedCylinderSplit?'split-cylinder':data.continuation?.operation||data.revision?.operation;
    if([...operation.options].some(option=>option.value===lastOperation))operation.value=lastOperation;
    var rotation=form.querySelector('#step-rotation'),axis=form.querySelector('#step-axis'),angle=form.querySelector('#step-angle');
    var pivotMode=form.querySelector('#step-pivot'),submit=form.querySelector('[data-step-apply]');
    var edgeEditor=data.stepEdgeEdits===true?createStepEdgeEditor(data,syncSubmit):null;
    if(edgeEditor)submit.before(edgeEditor.element);
    var trim=form.querySelector('#step-trim'),keepSide=form.querySelector('#step-keep-side');
    var bodySplitPanel=form.querySelector('#step-body-split'),bodySplitMethod=form.querySelector('#step-body-split-method');
    var bodySplitReference=form.querySelector('#step-body-split-reference'),bodySplitOffset=form.querySelector('#step-body-split-offset');
    var extrusion=form.querySelector('#step-extrusion'),face=form.querySelector('#step-face'),extrusionMm=form.querySelector('#step-extrusion-mm');
    var directionalPanel=form.querySelector('#step-directional-extrusion'),directionalBase=form.querySelector('#step-directional-base');
    var directionalDepth=form.querySelector('#step-directional-depth');
    var directionalMethod=form.querySelector('#step-directional-method'),directionalTargetPanel=form.querySelector('#step-directional-target-panel');
    var directionalDirectionMode=form.querySelector('#step-directional-direction-mode');
    var directionalTargets=directionalTargetPanel&&createStepPlanarTargetPicker(directionalTargetPanel,data,bodies,readStepFacePage,
      sketchChanged,hasInclinedExtrusionTarget);
    var alignmentPanel=form.querySelector('#step-face-alignment');
    var alignmentEditor=alignmentPanel&&createStepFaceAlignmentEditor(alignmentPanel,data,bodies,readStepFacePage,sketchChanged);
    alignmentEditor?.useReadback(alignmentResume?.alignment);
    var faceOffset=form.querySelector('#step-face-offset'),faceOffsetMm=form.querySelector('#step-face-offset-mm');
    var faceOffsetMode=form.querySelector('#step-face-offset-mode'),faceOffsetFacetHelp=form.querySelector('#step-face-offset-facet-help');
    var surfacePanel=form.querySelector('#step-surface'),surfaceDistance=form.querySelector('#step-surface-distance');
    var surfaceRejoin=form.querySelector('#step-surface-rejoin');
    var surfaceControls=form.querySelector('#step-surface-controls'),surfaceControl=form.querySelector('#step-control-point');
    var surfaceControlAxis=form.querySelector('#step-control-axis');
    var surfaceDeltas=[...form.querySelectorAll('[data-step-control-delta]')],surfaceStatus=form.querySelector('#step-surface-status');
    var surfaceMethod=form.querySelector('#step-spline-method'),surfaceAnchor=form.querySelector('#step-surface-anchor');
    var surfacePick=form.querySelector('[data-step-normal-pick]'),surfaceNormalDistance=form.querySelector('#step-normal-distance');
    var surfacePointInputs=['X','Y','Z'].map(axis=>form.querySelector('#step-normal-'+axis)).filter(Boolean);
    var surfaceTarget;
    var multiFaceOffset=form.querySelector('#step-multi-face-offset'),multiFaceTargets=form.querySelector('#step-multi-face-offset-targets');
    var mergePanel=form.querySelector('#step-merge'),mergeTargets=form.querySelector('#step-merge-targets');
    var finishPanel=form.querySelector('#step-edge-finish-panel'),finishKind=form.querySelector('#step-edge-finish-kind');
    var finishTargets=form.querySelector('#step-edge-finish-targets'),selectRestoredEdges=form.querySelector('[data-step-select-restored-edges]');
    var finishSize=form.querySelector('#step-edge-finish-size'),finishSizeField=form.querySelector('#step-edge-finish-size-field');
    var chamferMode=form.querySelector('#step-chamfer-mode'),chamferModeField=form.querySelector('#step-chamfer-mode-field');
    var chamferPanel=form.querySelector('#step-chamfer-setbacks'),chamferEditor=chamferPanel&&createStepChamferSetbackEditor(chamferPanel,data,
      ()=>{syncSubmit();notifySize();},sketchChanged);
    if(finishKind&&(finishResize||edgeFinishRemoval))finishKind.value=(finishResize||edgeFinishRemoval).finish;
    if(chamferMode&&finishResize?.paired)chamferMode.value='setbacks';
    var multiFaceHandleId,multiPushPullMode=state.stepRequest?.multiFaceView?.mode==='individual'?'individual':'together';
    var profileEditor,holeEditor,draftEditor;
    var facePanel=form.querySelector('#step-face-panel'),faceLabel=form.querySelector('label[for="step-face"]');
    var faceFinderPanel=form.querySelector('#step-find-face-by-point');
    var faceFinder=faceFinderPanel&&createStepPointFinder(faceFinderPanel,data,'face',selectFaceByPoint,()=>{syncSubmit();notifySize();});
    var faceDistancePanel=form.querySelector('#step-face-distance');
    var faceDistance=faceDistancePanel&&createStepFaceDistance(faceDistancePanel,data,bodies,readStepFacePage,()=>{syncSubmit();notifySize();});
    var holeHealHelp=form.querySelector('#step-hole-heal-help'),faceReplaceHelp=form.querySelector('#step-face-replace-help');
    var splitPanel=form.querySelector('#step-face-split'),splitEditor;
    var faceStatus=form.querySelector('#step-face-status'),faceMore=form.querySelector('#step-face-more');
    var shell=form.querySelector('#step-shell'),shellThickness=form.querySelector('#step-shell-thickness'),shellDirection=form.querySelector('#step-shell-direction');
    var shellOpenings=form.querySelector('#step-shell-openings'),openedFaces=new Map();
    var diameter=form.querySelector('#step-diameter'),diameterMm=form.querySelector('#step-diameter-mm'),diameterCurrent=form.querySelector('#step-diameter-current');
    var cylinderRangePanel=form.querySelector('#step-cylinder-range');
    var cylinderRange=cylinderRangePanel&&createStepCylinderRangeEditor(cylinderRangePanel,{onChange:sketchChanged,viewport:()=>state.stepViewport,blocked:facePushPullBusy});
    var cylinderSplitPanel=form.querySelector('#step-cylinder-split');
    var cylinderSplit=cylinderSplitPanel&&createStepCylinderSplitEditor(cylinderSplitPanel,{onChange:sketchChanged,viewport:()=>state.stepViewport,blocked:facePushPullBusy});
    var faceCatalog,cylinderOption,restoredCylinderIds=[];
    var describe=stepIntent(form,data,body,()=>{
      var cut=currentCut();
      if(cut)return {operation:'cut-box',originMetres:cut.origin,sizeMetres:cut.size};
      return precise.hidden?null:operation.value==='rotate'?currentRotation():currentPlanarEdit()||currentDirectionalExtrusion()||currentFaceReplace()||alignmentEditor?.currentEdit()||splitEditor?.currentEdit()||currentShellEdit()
        ||currentMultiFaceOffset()||currentDiameterEdit()||currentSurfaceEdit()||cylinderSplit?.currentEdit()||currentFaceMerge()||currentEdgeFinishEdit()
        ||currentHoleHeal()||profileEditor?.currentEdit()||holeEditor?.currentEdit()
        ||draftEditor?.currentEdit()||edgeEditor?.currentEdit();
    },()=>{
      if(precise.hidden)return {};
      var context={operation:isCylinderSplit()?'split-face':operation.value};
      if(faceCatalog?.id===body.value){
        var choices=isMultiFaceOffset()?[...openedFaces.keys()]:isFaceOffset()||isFaceReplace()||isFaceSplit()||isBodySplitReference()
          ||isDirectionalExtrusion()||isFaceAlignment()?[face.value]:[];
        var faceIds=choices.filter(id=>faceCatalog.planes.has(id));
        if((isCylinderSplit()||operation.value==='resize-cylinder'&&cylinderRange?.local())&&faceCatalog.cylinders.has(face.value))faceIds=[face.value];
        if(isFaceMerge())faceIds=[...openedFaces.keys()].filter(id=>faceCatalog.mergeFaces.has(id));
        if(isEdgeFinishEdit())faceIds=[...openedFaces.keys()].filter(id=>edgeFinishSurface(faceCatalog.finishFaces.get(id)?.surface));
        if(faceIds.length)context.faceIds=faceIds;
      }
      return context;
    });
    var selected,anchor,previous=state.stepRequest?.edit;
    function showBounds(carryFace){
      var next=bodies.find(function(item){return item.id===body.value;});
      if(selected && selected!==next){anchor=null;angle.value='';writeVector(origins,['','','']);}
      selected=next;
      bodySplitReadings?.querySelectorAll('[data-step-body-split-piece]').forEach(row=>{
        row.toggleAttribute('data-step-current-piece',row.dataset.stepBodySplitPiece===selected?.id);
      });
      var bounds=selected?.geometry.boundsMetres.map(value=>(Math.abs(value)<.0000005?0:value).toLocaleString('zh-CN',{maximumFractionDigits:6}));
      syncFaceCatalog(carryFace);syncSubmit();
      if(describe)describe.disabled=!selected;
      state.stepViewport?.select(selected?.id || '');
      syncEdgeEditor();
      var selection=form.querySelector('#step-selection');
      selection.hidden=!!selected;
      selection.textContent=selected?'':'请在模型上点选要修改的零件，也可在精确调整中选择。';
      form.querySelector('#step-bounds').textContent=bounds?'范围（米） X '+bounds[0]+' 至 '+bounds[3]+'，Y '+bounds[1]+' 至 '+bounds[4]+'，Z '+bounds[2]+' 至 '+bounds[5]:'';
      syncCut();syncRotation();notifySize();
    }
    function selectBodySplitPiece(piece){
      if(facePushPullBusy()||!bodySplitResult?.pieces.includes(piece))return;
      if(!form){
        state.stepViewport?.select(piece.bodyId);
        state.stepViewport?.setFacePicking('all',piece.cutFaceIds.map(id=>Number(id.slice(5))));
        return;
      }
      clearError();cancelFaceContinuation();
      operation.value='split-body-plane';bodySplitMethod.value='coordinates';body.value=piece.bodyId;
      writeVector(planePoint,['','','']);
      viewSplitPiece=piece;showBounds();showFields();
    }
    function editBodySplitCut(piece,faceId){
      if(!form||facePushPullBusy()||data.stepFaceOffsetEdits!==true||!bodySplitResult?.pieces.includes(piece)||!piece.cutFaceIds.includes(faceId))return;
      if(facePageOffset(Number(faceId.slice(5)))>${CAD_IMPORTED_STEP_FACE_MAX_OFFSET}){error('此切口面的编号超出可读取范围。');return;}
      clearError();cancelFaceContinuation();viewSplitPiece=undefined;
      operation.value='offset-face';body.value=piece.bodyId;faceOffsetMm.value='';
      if(faceOffsetMode)faceOffsetMode.value='supports';
      if(faceOffsetFacetHelp)faceOffsetFacetHelp.hidden=true;
      showBounds({ids:[faceId],splitCut:piece});showFields();showPrecise(true);
      operation.focus();
    }
    function fields(group,legend,fill,min,units='（米）',max=100000){
      return '<fieldset class="step-vector" data-step-vector="'+group+'"><legend>'+legend+(units || '')+'</legend><div>'
        +['X','Y','Z'].map(function(axis,index){return '<label>'+axis+'<input type="number" required step="any" min="'+min
          +'" max="'+max+'" '+(fill?'value="'+(Array.isArray(fill)?fill[index]:0)+'"':'')+'></label>';}).join('')+'</div></fieldset>';
    }
    if(splitPanel)splitEditor=createStepSplitEditor(splitPanel,{profiles:data.stepFaceSplitProfileEdits===true,
      initialMode:previous?.operation==='split-face'?previous.profile?.kind:undefined,fields,onChange:sketchChanged,
      viewport:()=>state.stepViewport,blocked:facePushPullBusy});
    var vectors=form.querySelector('#step-vectors');
    vectors.innerHTML=fields('deltaMetres','移动距离',true,-100000)
      +fields('originMetres','切除起点',false,-100000)+fields('sizeMetres','切除尺寸',false,0.001)
      +fields('pivotMetres','旋转中心坐标',false,-100000)
      +fields('pointMetres','平面上一点',false,-100000)+fields('normal','平面法向',[1,0,0],-100000,false)
      +fields('replacePoint','目标平面上一点',false,-100000000,'（毫米）',100000000)+fields('replaceNormal','目标平面法向',false,-100000,false)
      +(data.stepDirectionalExtrusionEdits===true?fields('directionalDelta','世界坐标位移',false,-100000000,'（毫米）',100000000):'')
      +(hasExtrusionTarget?fields('directionalDirection','世界坐标方向',false,-100000,false):'');
    var vectorFields=Array.from(vectors.querySelectorAll('fieldset'));
    var [delta,origins,sizes,pivotInputs,planePoint,planeNormal,replacePoint,replaceNormal,directionalInputs=[],directionalDirectionInputs=[]]
      =vectorFields.map(field=>Array.from(field.querySelectorAll('input')));
    var replaceInputs=[...replacePoint,...replaceNormal],faceReplaceSource=null,referenceCatalog;
    function writeVector(inputs,values){inputs.forEach((input,axis)=>{input.value=values[axis];});}
    function readVector(inputs){return inputs.map(input=>input.valueAsNumber);}
    function isEdgeEdit(){return operation.value==='fillet-edges'||operation.value==='chamfer-edges';}
    function isProfileEdit(){return operation.value==='extrude-profile';}
    function isDirectionalExtrusion(){return operation.value==='extrude-directional';}
    function isFaceAlignment(){return operation.value==='align-body-to-face';}
    function isDirectionalProfile(){return isDirectionalExtrusion()&&directionalBase?.value==='profile';}
    function isDirectionalTarget(){return isDirectionalExtrusion()&&directionalMethod?.value==='target';}
    function isDirectionalCustom(){return isDirectionalTarget()&&directionalDirectionMode.value==='custom';}
    function isHoleEdit(){return operation.value==='drill-holes';}
    function isHoleHeal(){return operation.value==='heal-hole';}
    function isDraftEdit(){return operation.value==='draft-faces';}
    function isFaceOffset(){return operation.value==='offset-face';}
    function isMultiFaceOffset(){return operation.value==='offset-faces';}
    function isFaceReplace(){return operation.value==='replace-face';}
    function isFaceSplit(){return operation.value==='split-face';}
    function isBodySplit(){return operation.value==='split-body-plane';}
    function isBodySplitReference(){return isBodySplit()&&bodySplitMethod?.value==='face';}
    function isCylinderSplit(){return operation.value==='split-cylinder';}
    function isFaceMerge(){return operation.value==='merge-faces';}
    function isEdgeFinishResize(){return operation.value==='resize-edge-finish';}
    function isChamferResize(){return isEdgeFinishResize()&&finishKind.value==='chamfer';}
    function isChamferSetbacks(){return isChamferResize()&&chamferMode?.value==='setbacks';}
    function isEdgeFinishEdit(){return isEdgeFinishResize()||operation.value==='remove-edge-finish';}
    function isReferenceFaceReplace(){return isFaceReplace()&&replaceTargetMode?.value==='reference';}
    function multipleFaces(mode){return ['all','draft','offset-faces','merge-faces','edge-finish'].includes(mode);}
    function faceLimit(mode){
      if(mode==='offset-faces')return ${CAD_STEP_MULTI_FACE_OFFSET_LIMIT};
      if(mode==='merge-faces')return stepMergeLimit;
      if(mode==='edge-finish')return isChamferSetbacks()?1:isEdgeFinishResize()?stepEdgeFinishResizeLimit:stepEdgeFinishRemovalLimit;
      return mode==='draft'?${CAD_STEP_DRAFT_FACE_LIMIT}:${CAD_IMPORTED_STEP_SHELL_FACE_LIMIT};
    }
    function facePageOffset(number){return Math.floor((number-1)/${CAD_IMPORTED_STEP_FACE_PAGE_SIZE})*${CAD_IMPORTED_STEP_FACE_PAGE_SIZE};}
    function faceContinuation(){
      var kind=operation.value,bodyId=faceCatalog?.id;
      if(!bodyId||continuedBody!==bodyId||selectionRequired)return;
      if(kind==='resize-edge-finish'){
        if(finishResize?.bodyId===bodyId&&finishResize.ids.every(id=>facePageOffset(Number(id.slice(5)))<=${CAD_IMPORTED_STEP_FACE_MAX_OFFSET}))
          return finishResize;
        return;
      }
      if(kind==='extrude-directional'){
        if(directionalCap?.bodyId===bodyId&&facePageOffset(Number(directionalCap.ids[0].slice(5)))<=${CAD_IMPORTED_STEP_FACE_MAX_OFFSET})
          return directionalCap;
        return;
      }
      if(kind==='align-body-to-face'){
        if(alignmentResume?.bodyId===bodyId&&facePageOffset(Number(alignmentResume.ids[0].slice(5)))<=${CAD_IMPORTED_STEP_FACE_MAX_OFFSET})
          return alignmentResume;
        return;
      }
      if(!['offset-face','offset-faces','replace-face','split-face','resize-cylinder','split-cylinder','merge-faces','edit-surface'].includes(kind))return;
      var saved=data.continuation,revision=data.revision,ids,join,activeFaceId;
      if(kind==='split-face'){if(splitInsideId)ids=[splitInsideId];}
      else if(kind==='merge-faces'){if(mergedFaceId)ids=[mergedFaceId];}
      else if(kind==='resize-cylinder'){if(cylinderResultIds.length)ids=cylinderResultIds;}
      else if(kind==='split-cylinder'){if(cylinderSplitResultIds.length)ids=cylinderSplitResultIds;}
      else if(saved?.bodyId===bodyId&&saved.operation===kind){ids=saved.faceIds;join=saved.faceOffsetMode;}
      else if(previous?.operation===kind&&revision?.operation===kind&&revision.bodyId===previous.bodyId
        &&revision.sourceStepSha256===previous.stepSha256&&previous.runtimeSha256===data.nativeRuntimeSha256){
        if(kind==='edit-surface'&&isStepFaceId(revision.surfaceEdit?.resultFaceId))ids=[revision.surfaceEdit.resultFaceId];
        else if(kind==='offset-face'){
          ids=[revision.faceOffset?.resultFaceId];join=previous.preserveFillets?'fillets':previous.preserveFacetLayout?'facets':undefined;
        }else if(kind==='offset-faces'&&validStepMultiFaceOffsetReadback(revision.faceOffsets)){
          ids=revision.faceOffsets.map(item=>item.resultFaceId);
          activeFaceId=revision.faceOffsets.find(item=>item.sourceFaceId===state.stepRequest?.multiFaceView?.faceId)?.resultFaceId;
        }else if(kind==='replace-face'&&validStepFaceReplaceReadback(revision.faceReplace))ids=[revision.faceReplace.resultFaceId];
      }
      var multi=kind==='offset-faces';
      if(!Array.isArray(ids)||(['resize-cylinder','split-cylinder'].includes(kind)?!validStepCylinderResultIds(ids):multi?ids.length<2||ids.length>${CAD_STEP_MULTI_FACE_OFFSET_LIMIT}:ids.length!==1)
        ||!ids.every(id=>isStepFaceId(id)&&facePageOffset(Number(id.slice(5)))<=${CAD_IMPORTED_STEP_FACE_MAX_OFFSET})
        ||new Set(ids).size!==ids.length)return;
      return {ids,activeFaceId,join:kind==='offset-face'&&['fillets','facets'].includes(join)?join:undefined};
    }
    function sketchChanged(){clearError();syncSubmit();notifySize();}
    function currentRestoredEdges(){return !selectionRequired&&restoredEdges?.bodyId===body.value?restoredEdges:undefined;}
    function syncEdgeEditor(){
      var restored=currentRestoredEdges();
      edgeEditor?.update(body.value,operation.value,!precise.hidden,restored);
      if(selectRestoredEdges){
        selectRestoredEdges.hidden=!(restored&&edgeEditor&&operation.value==='remove-edge-finish');
        if(!selectRestoredEdges.hidden)selectRestoredEdges.textContent='选择已恢复的 '+restored.ids.length+' 条锐边';
      }
    }
    function isFaceDistance(){return operation.value==='measure-face-distance';}
    function isSurfaceEdit(){return operation.value==='edit-surface';}
    function isLocalNormalPull(){return surfaceTarget?.supportsNormalPull&&surfaceMethod?.value==='normal';}
    function normalPoint(){
      if(surfacePointInputs.length!==3||!surfacePointInputs.every(input=>input.validity.valid))return;
      var point=surfacePointInputs.map(input=>input.valueAsNumber/1000);
      if(stepPushPullVector(point))return point;
    }
    function stepSurfaceInput(){
      var methods=surfaceMethod&&!surfaceMethod.parentElement.hidden?[surfaceMethod]:[];
      if(isLocalNormalPull())return [...methods,surfacePick,surfaceNormalDistance,...surfacePointInputs];
      return !surfaceControls?.hidden?[...methods,surfaceControl,surfaceControlAxis,...surfaceDeltas]:
        surfaceRejoin&&!surfaceRejoin.parentElement.hidden?[surfaceDistance,surfaceRejoin]:[surfaceDistance];
    }
    function currentSurfaceEdit(){
      if(!isSurfaceEdit()||!face.value||!surfaceTarget||surfaceTarget.bodyId!==selected?.id||surfaceTarget.faceId!==face.value)return null;
      if(surfaceTarget.analytic){
        var distanceMetres=surfaceDistance.valueAsNumber/1000;
        var preserveTangency=surfaceTarget.kind==='torus'&&surfaceRejoin?.value==='tangent';
        return surfaceDistance.validity.valid&&Math.abs(distanceMetres)>=.000001?{faceId:face.value,distanceMetres,
          ...(preserveTangency?{preserveTangency:true}:{})}:null;
      }
      if(isLocalNormalPull()){
        var pointMetres=normalPoint(),distanceMetres=surfaceNormalDistance.valueAsNumber/1000;
        return !surfaceTarget.normalPicking&&pointMetres&&surfaceNormalDistance.validity.valid&&Math.abs(distanceMetres)>=.000001
          ?{faceId:face.value,normalPull:{pointMetres,distanceMetres}}:null;
      }
      var drafts=surfaceTarget.drafts;
      if(!drafts?.size||drafts.size>32||surfaceTarget.invalid||surfaceTarget.dragging)return null;
      return {faceId:face.value,controlMoves:[...drafts].map(([key,deltaMetres])=>{
        var {u,v}=surfaceTarget.points.get(key);return {u,v,deltaMetres};
      })};
    }
    function syncSurfaceFields(){
      if(!surfacePanel)return;
      var faceId=!precise.hidden&&isSurfaceEdit()?face.value:'',bodyId=selected?.id;
      if(surfaceTarget?.bodyId===bodyId&&surfaceTarget?.faceId===faceId)return;
      surfaceTarget={bodyId,faceId};
      surfaceControls.hidden=true;surfaceDistance.parentElement.hidden=true;
      surfaceDistance.value='';surfaceDeltas.forEach(input=>{input.value='0';});
      surfaceMethod.value='controls';surfaceMethod.parentElement.hidden=true;surfaceAnchor.hidden=true;
      surfacePointInputs.forEach(input=>{input.value='';});surfaceNormalDistance.value='';
      surfacePick.setAttribute('aria-pressed','false');
      if(surfaceRejoin){surfaceRejoin.parentElement.hidden=true;surfaceRejoin.value='fixed';}
      surfaceControl.replaceChildren();surfaceStatus.textContent='';
      if(!faceId||!bodyId)return;
      var type=face.options[face.selectedIndex]?.dataset.surface;
      if(['cylinder','cone','sphere','torus'].includes(type)){
        surfaceTarget.analytic=true;surfaceTarget.kind=type;surfaceDistance.parentElement.hidden=false;
        if(surfaceRejoin)surfaceRejoin.parentElement.hidden=type!=='torus';
        showSurfacePullStatus();return;
      }
      var target=surfaceTarget,offset=Number(faceId.slice(5))-1;
      if(offset>${CAD_IMPORTED_STEP_FACE_MAX_OFFSET})return;
      var pin={bodyId,stepSha256:data.stepSha256,runtimeSha256:data.nativeRuntimeSha256};
      surfaceStatus.textContent='正在读取控制点…';
      void callPanelTool('cedge_edit_step',{uri:data.uri,inspectFaces:{...pin,offset,limit:1,includeCurved:true,controlNetFaceId:faceId}},30000).then(reply=>{
        if(surfaceTarget!==target||state.importedStep!==data)return;
        var response=drawingPreviewResult(reply),list=response?.structuredContent||response;
        var row=list?.faces?.[0],net=row?.controlNet;
        if(list?.kind!=='foundry_cad_step_faces'||list.bodyId!==pin.bodyId||list.stepSha256!==pin.stepSha256
          ||list.runtimeSha256!==pin.runtimeSha256||row?.id!==faceId||!Array.isArray(net?.points)||net.points.length>256
          ||net.trimBoundary!==undefined&&!validStepControlTrim(net.trimBoundary)){
          surfaceStatus.textContent='当前曲面没有可安全移动的内部控制点。';return;
        }
        target.points=new Map();target.drafts=new Map();
        target.trimBoundary=net.trimBoundary;
        target.supportsNormalPull=net.normalPull===true;
        if(validStepControlRefinement(net.refinement,[net.uCount,net.vCount],!!target.trimBoundary))
          target.refinement={source:net.refinement.sourceCounts,result:[net.uCount,net.vCount]};
        var rows=new Map(),columns=new Map();
        for(var point of net.points){
          if(!Number.isSafeInteger(point?.u)||!Number.isSafeInteger(point?.v)||!stepPushPullVector(point.positionMetres))continue;
          var key=point.u+','+point.v;
          target.points.set(key,point);
          if(!rows.has(point.u))rows.set(point.u,[]);
          if(!columns.has(point.v))columns.set(point.v,[]);
          rows.get(point.u).push(key);columns.get(point.v).push(key);
          if(point.editable!==true)continue;
          surfaceControl.add(new Option('U '+point.u+' · V '+point.v+' · ('+point.positionMetres.map(value=>formatStepNumber(value*1000)).join(', ')+') mm',key));
        }
        var lines=[...rows.values(),...columns.values()].filter(path=>path.length>1);
        target.contours=lines;
        if(target.trimBoundary){
          target.contours=[];
          for(var path of lines)for(var i=1;i<path.length;i++){
            if(target.points.get(path[i-1]).editable&&target.points.get(path[i]).editable)
              target.contours.push([path[i-1],path[i]]);
          }
        }
        surfaceMethod.parentElement.hidden=!target.supportsNormalPull;
        syncSplineMethod();
        if(!surfaceControl.options.length)surfaceStatus.textContent='当前曲面没有可安全移动的内部控制点。';
        syncSubmit();notifySize();
      }).catch(()=>{if(surfaceTarget===target&&state.importedStep===data){surfaceStatus.textContent='暂时无法读取控制点。请重新选择曲面。';notifySize();}});
    }
    function syncSplineMethod(){
      var local=isLocalNormalPull();
      surfaceAnchor.hidden=!local;
      surfaceControls.hidden=local||!surfaceControl.options.length;
      if(local){
        surfacePick.disabled=!state.stepViewport?.canPickFace(surfaceTarget.bodyId,Number(surfaceTarget.faceId.slice(5)),true);
        surfaceStatus.textContent='拾取或输入曲面内一点。正值沿法向向外，负值向内。';
      }else if(surfaceTarget?.drafts)showControlDraftStatus(surfaceTarget);
    }
    function setNormalPicking(picking){
      if(!surfaceTarget)return;
      surfaceTarget.normalPicking=picking;
      surfacePick.setAttribute('aria-pressed',String(picking));
      surfaceStatus.textContent=picking?'请在当前选中的曲面上拾取一点。按 Esc 取消。':'拾取或输入曲面内一点。正值沿法向向外，负值向内。';
      if(picking)state.stepViewport?.focus();
      sketchChanged();
    }
    function acceptNormalPick(id,faceNumber,point){
      if(!isLocalNormalPull()||!surfaceTarget.normalPicking)return false;
      if(id!==surfaceTarget.bodyId||'face-'+faceNumber!==surfaceTarget.faceId||!stepPushPullVector(point)){
        surfaceStatus.textContent='请选择当前曲面的内部位置。';notifySize();return true;
      }
      surfacePointInputs.forEach((input,axis)=>{input.value=Number((point[axis]*1000).toPrecision(14));});
      setNormalPicking(false);
      surfaceNormalDistance.focus();
      return true;
    }
    function showSurfacePullStatus(){
      surfaceStatus.textContent=surfaceRejoin?.value==='tangent'?'原相切端面可沿轴随动。':
        surfaceTarget?.kind==='torus'?'端面位置保持，原相切处的夹角可能改变。':'正值增加材料，负值移除材料。';
    }
    function showControlDraftStatus(target){
      if(target.invalid)surfaceStatus.textContent='请输入至少 0.001 毫米的有效位移，或将位移清零。';
      else if(target.drafts.size>32)surfaceStatus.textContent='单次最多应用 32 个控制点，请将部分位移清零。';
      else if(target.axisUnavailable)surfaceStatus.textContent='当前视角无法沿此轴拖动。可旋转模型或输入位移。';
      else surfaceStatus.textContent=target.drafts.size?target.drafts.size+' 个控制点有待应用的位移。':
        (target.refinement?'控制网已从 '+target.refinement.source.join('×')+' 等形细化为 '+target.refinement.result.join('×')+'。':'')
        +(target.trimBoundary?.seamCount
          ?(target.trimBoundary.seamCount===target.trimBoundary.edgeCount?'闭合接缝两侧已锁定。':'闭合接缝和端部边界已锁定。'):
          target.trimBoundary?'裁剪边及附近的控制点已锁定。':'边界和接缝切向已锁定。')
        +'拖动视口中的内部控制点，按 Esc 取消本次拖动。';
    }
    function writeSurfaceDelta(delta){
      surfaceDeltas.forEach((input,index)=>{input.value=Number(((delta?.[index]??0)*1000).toPrecision(15));});
    }
    function chooseSurfaceControl(target,key){
      if(target!==surfaceTarget||target.points?.get(key)?.editable!==true)return;
      surfaceControl.value=key;
      target.invalid=false;target.axisUnavailable=false;
      writeSurfaceDelta(target.drafts.get(key));showControlDraftStatus(target);sketchChanged();
    }
    function storeSurfaceDelta(target,key,delta){
      var length=Math.hypot(...delta);
      target.invalid=!surfaceDeltas.every(input=>input.validity.valid)||!Number.isFinite(length)
        ||length!==0&&(length<.000001||length>100000);
      if(!target.invalid){
        if(length)target.drafts.set(key,delta);
        else target.drafts.delete(key);
      }
      target.axisUnavailable=false;
      showControlDraftStatus(target);sketchChanged();
    }
    function syncControlNetGuide(){
      var viewport=state.stepViewport,target=surfaceTarget,key=surfaceControl?.value;
      if(!viewport)return;
      if(isLocalNormalPull()){
        viewport.setControlNetGuide(null);
        var anchor=normalPoint();
        viewport.setNormalPullGuide({bodyId:target.bodyId,picking:!!target.normalPicking,points:anchor?[anchor]:[],
          onCancel:()=>setNormalPicking(false)});
        return;
      }
      viewport.setNormalPullGuide(null);
      if(target?.points?.get(key)?.editable!==true){viewport.setControlNetGuide(null);return;}
      var controls=new Map();
      for(var [id,point] of target.points){
        var delta=target.drafts.get(id),original=point.positionMetres;
        controls.set(id,{key:id,original,delta:delta??[0,0,0],position:delta?original.map((value,i)=>value+delta[i]):original});
      }
      viewport.setControlNetGuide({bodyId:target.bodyId,token:target,axis:Number(surfaceControlAxis.value),selected:key,
        disabled:facePushPullBusy()||submit.hasAttribute('aria-busy'),contours:target.contours.map(path=>path.map(id=>controls.get(id))),
        points:[...target.points].filter(([,point])=>point.editable===true).map(([id])=>controls.get(id)),
        onSelect:key=>chooseSurfaceControl(target,key),
        onAxisUnavailable:()=>{if(surfaceTarget===target){target.axisUnavailable=true;showControlDraftStatus(target);notifySize();}},
        onPreview:(key,value)=>{
          if(surfaceTarget!==target||surfaceControl.value!==key)return;
          target.dragging=true;submit.disabled=true;writeSurfaceDelta(value);
        },
        onEnd:(key,value)=>{
          target.dragging=false;
          if(surfaceTarget!==target||surfaceControl.value!==key)return;
          writeSurfaceDelta(value??target.drafts.get(key));
          if(value)storeSurfaceDelta(target,key,value);else{showControlDraftStatus(target);sketchChanged();}
        }});
    }
    function faceMode(){
      if(isFaceDistance())return 'measure-distance';
      if(isSurfaceEdit())return 'surface-edit';
      if(operation.value==='resize-cylinder'||isCylinderSplit())return 'cylinder';
      if(isFaceMerge())return 'merge-faces';
      if(isEdgeFinishEdit())return 'edge-finish';
      if(isHoleHeal())return 'bore';
      if(operation.value==='shell-faces')return 'all';
      if(isDraftEdit())return 'draft';
      if(isMultiFaceOffset())return 'offset-faces';
      if(isFaceReplace())return 'replace-face';
      if(isFaceSplit())return 'split-face';
      return operation.value==='extrude-face'||isFaceOffset()||isProfileEdit()||isDirectionalExtrusion()||isFaceAlignment()||isHoleEdit()||isBodySplitReference()?'planar':false;
    }
    function syncSubmit(){
      var mode=faceMode(),multi=multipleFaces(mode),chosen=multi?[...openedFaces.keys()]:mode==='cylinder'&&restoredCylinderIds.length?restoredCylinderIds:face.value?[face.value]:[];
      var directionalProfile=!precise.hidden&&isDirectionalProfile(),editingProfile=!precise.hidden&&(isProfileEdit()||isDirectionalProfile());
      var drilling=!precise.hidden&&isHoleEdit();
      var drafting=!precise.hidden&&isDraftEdit();
      if(editingProfile&&!profileEditor){
        profileEditor=createStepProfileEditor(sketchChanged);
        extrusion.after(profileEditor.element);
      }
      if(drilling&&!holeEditor){
        holeEditor=createStepHoleEditor(sketchChanged);
        extrusion.after(holeEditor.element);
      }
      if(drafting&&!draftEditor){
        draftEditor=createStepDraftEditor(sketchChanged,removeTarget);
        facePanel.before(draftEditor.element);
      }
      var plane=faceCatalog?.planes.get(face.value);
      syncFaceReplacePlane(isFaceReplace()?plane:undefined);
      var split=splitEditor?.update(isFaceSplit(),!precise.hidden,isFaceSplit()?plane:undefined,selected?.id,submit.hasAttribute('aria-busy'));
      var busy=submit.hasAttribute('aria-busy'),resizing=operation.value==='resize-cylinder',splittingCylinder=isCylinderSplit();
      faceFinder?.update(precise.hidden?undefined:faceCatalog,
        operation.value+(isEdgeFinishEdit()?'/'+finishKind.value+'/'+isChamferSetbacks():''));
      var measuring=!precise.hidden&&isFaceDistance();
      syncSurfaceFields();
      syncControlNetGuide();
      faceDistance?.update(measuring,selected?.id,face.value,face.options[face.selectedIndex]?.dataset.surface,plane?.outwardNormal);
      state.stepViewport?.setFaceDistance(measuring?faceDistance.measurement():null);
      var pairedChamfer=isChamferSetbacks(),chamferFace=pairedChamfer&&chosen.length===1?chosen[0]:undefined;
      var expectedSetbacks=finishResize&&finishResize.bodyId===selected?.id&&finishResize.ids[0]===chamferFace?finishResize.expectedSetbacks:undefined;
      chamferEditor?.update(pairedChamfer,!precise.hidden,selected?.id,chamferFace,expectedSetbacks,busy);
      var curve=mode==='cylinder'?faceCatalog?.cylinders.get(face.value):undefined;
      cylinderRange?.update(!precise.hidden&&resizing,resizing?curve:undefined,resizing?selected?.id:undefined,busy,
        restoredCylinderIds.length>0,cylinderSplitResultIds.includes(face.value));
      var cylinderSplitEdit=cylinderSplit?.update(splittingCylinder,!precise.hidden,splittingCylinder?curve:undefined,
        splittingCylinder?selected?.id:undefined,busy);
      var profile=profileEditor?.update(editingProfile,plane,directionalProfile),holes=holeEditor?.update(drilling,plane);
      directionalTargets?.update(isDirectionalTarget(),plane,selected?.id);
      var aligning=!precise.hidden&&isFaceAlignment(),alignment=alignmentEditor?.update(aligning,plane,selected?.id);
      var travel=isDirectionalExtrusion()?directionalTravel(plane,profile?.sketch):null;
      var directionalEdit=travel&&currentDirectionalExtrusion(travel,profile?.sketch);
      var contours=profile?.contours||holes?.contours||null;
      if(directionalProfile&&contours&&directionalEdit)contours=[...contours,contours[0].map(point=>
        point.map((value,axis)=>value+travel.deltaMetres[axis]))];
      showDirectionalDepth(travel);
      draftEditor?.update(drafting,faceCatalog?.planes,openedFaces);
      if(profileEditor||holeEditor)state.stepViewport?.setProfileOutline(contours);
      if(!submit.hasAttribute('aria-busy'))submit.disabled=measuring||!selected||(mode&&chosen.length===0)
        ||(multi&&faceCatalog?.loading)||faceCatalog?.pointPick?.current()||(resizing&&!currentDiameterEdit())||(splittingCylinder&&!cylinderSplitEdit)
        ||(isEdgeEdit()&&(!edgeEditor?.hasSelection()||edgeEditor.waitingForPoint()))
        ||(isProfileEdit()&&!profile?.edit)||(isHoleEdit()&&!holes?.edit)||(isDraftEdit()&&!draftEditor?.currentEdit())
        ||(isDirectionalExtrusion()&&!directionalEdit)||(isFaceAlignment()&&!alignment)
        ||(isFaceOffset()&&!currentPlanarEdit())||(isMultiFaceOffset()&&!currentMultiFaceOffset())||(isFaceReplace()&&!currentFaceReplace())
        ||(isFaceSplit()&&!split)||(isBodySplit()&&!currentPlanarEdit())||(isFaceMerge()&&!currentFaceMerge())||(isEdgeFinishEdit()&&!currentEdgeFinishEdit())
        ||(isSurfaceEdit()&&!currentSurfaceEdit());
      var neutral=draftEditor?.neutralFaceId()||chamferEditor?.focusedFace();
      var splitHighlight=viewSplitPiece?.bodyId===selected?.id?viewSplitPiece?.cutFaceIds:undefined;
      var targetHighlight=aligning?alignmentEditor.currentTarget():!precise.hidden&&isDirectionalTarget()&&directionalTargets.current();
      var measurementTarget=measuring&&faceDistance.current();
      var viewPlane=!precise.hidden&&mode&&!faceCatalog?.pointPick?.current()
        ?faceCatalog?.planes.get(isMultiFaceOffset()&&openedFaces.has(multiFaceHandleId)?multiFaceHandleId:chosen.at(-1)):undefined;
      state.stepViewport?.setFaceView(viewPlane&&selected?{bodyId:selected.id,id:viewPlane.id,outwardNormal:viewPlane.outwardNormal}:null);
      state.stepViewport?.setFacePicking(splitHighlight?'all':!precise.hidden&&(['cylinder','bore','draft','merge-faces','edge-finish','measure-distance','surface-edit'].includes(mode)?'all':mode),
        (splitHighlight||chosen).map(id=>Number(id.slice(5))),neutral?Number(neutral.slice(5)):undefined,
        measurementTarget?{bodyId:measurementTarget.bodyId,faceNumber:Number(measurementTarget.faceId.slice(5))}
          :targetHighlight?{bodyId:targetHighlight.bodyId,faceNumber:Number(targetHighlight.id.slice(5))}:undefined);
      syncFacePushPull(plane);
    }
    function syncFacePushPull(plane){
      var viewport=state.stepViewport;
      if(!viewport||data.stepFaceOffsetEdits!==true&&data.stepMultiFaceOffsetEdits!==true)return;
      var active=!precise.hidden&&isFaceOffset(),groupActive=!precise.hidden&&isMultiFaceOffset(),busy=submit.hasAttribute('aria-busy');
      viewport.setFacePushPullAction(data.stepFaceOffsetEdits===true?{active,busy,onStart:()=>startFacePushPull('offset-face')}:null,
        data.stepMultiFaceOffsetEdits===true?{active:groupActive,busy,onStart:()=>startFacePushPull('offset-faces'),onModeChange:function(mode){
          if(facePushPullBusy()||!groupActive||(mode!=='together'&&mode!=='individual'))return;
          multiPushPullMode=mode;faceStatus.textContent='';syncSubmit();
        }}:null);
      if(groupActive){syncMultiFacePushPull(viewport,busy);return;}
      if(!active||!selected||!plane){viewport.setFacePushPull(null);return;}
      var bodyId=selected.id,faceId=plane.id;
      viewport.setFacePushPull({bodyId,faceNumber:Number(faceId.slice(5)),centerMetres:plane.centerMetres,
        outwardNormal:plane.outwardNormal,distanceMetres:currentPlanarEdit()?.distanceMetres??0,busy,
        onCommit:function(distanceMetres){
          if(facePushPullBusy()||precise.hidden
            ||!isFaceOffset()||body.value!==bodyId||face.value!==faceId||faceCatalog?.planes.get(faceId)!==plane
            ||!Number.isFinite(distanceMetres)||Math.abs(distanceMetres)>100000)return;
          faceOffsetMm.value=distanceMetres===0?'':(distanceMetres*1000).toFixed(3);
          clearError();syncSubmit();
          if(distanceMetres!==0)submit.click();
        }});
    }
    function facePushPullBusy(){
      return state.importedStep!==data||state.stepRequest||state.reopenRequest||state.saveRequest;
    }
    function startFacePushPull(kind){
      if(facePushPullBusy()||(!precise.hidden&&operation.value===kind))return;
      operation.value=kind;stepOperationChanged();showPrecise(true);
    }
    function multiFaceOffsetDistance(input){
      if(input.value===''&&!input.validity.badInput)return 0;
      return input.validity.valid?input.valueAsNumber/1000:NaN;
    }
    function syncMultiFacePushPull(viewport,busy){
      var page=faceCatalog,bodyId=selected?.id,mode=multiPushPullMode;
      var entries=[...multiFaceTargets.children].map(function(row){
        var id=row.dataset.faceId,plane=page?.planes.get(id),input=row.querySelector('input');
        row.toggleAttribute('data-step-active-face',id===multiFaceHandleId);
        return {id,plane,input,distance:multiFaceOffsetDistance(input)};
      });
      var active=entries.find(entry=>entry.id===multiFaceHandleId);
      if(!bodyId||!active||!page||page.id!==bodyId||entries.some(entry=>!entry.plane||!Number.isFinite(entry.distance))){
        viewport.setFacePushPull(null);return;
      }
      var members=entries.map(({id,plane,distance})=>({faceNumber:Number(id.slice(5)),centerMetres:plane.centerMetres,
        outwardNormal:plane.outwardNormal,distanceMetres:distance}));
      var activeMember=members[entries.indexOf(active)];
      var affected=mode==='together'?entries:[active];
      viewport.setFacePushPull({...activeMember,bodyId,busy,group:{mode,members},onCommit:function(_distance,moves){
        if(facePushPullBusy()||precise.hidden||!isMultiFaceOffset()||faceCatalog!==page||body.value!==bodyId
          ||multiFaceHandleId!==active.id||multiPushPullMode!==mode||openedFaces.size!==entries.length
          ||entries.some(entry=>!openedFaces.has(entry.id)||!entry.input.isConnected||multiFaceOffsetDistance(entry.input)!==entry.distance)
          ||!Array.isArray(moves)||moves.length!==affected.length)return;
        if(!affected.every((entry,index)=>moves[index]?.faceNumber===Number(entry.id.slice(5))
          &&Number.isFinite(moves[index].distanceMetres)&&Math.abs(moves[index].distanceMetres)<=100000))return;
        affected.forEach((entry,index)=>{entry.input.value=Number((moves[index].distanceMetres*1000).toPrecision(15));});
        clearError();faceStatus.textContent='';syncSubmit();
        if(mode==='together'&&entries.length>=2){
          if(currentMultiFaceOffset())submit.click();
          else faceStatus.textContent='每个面需要至少 0.001 毫米的非零位移，才能预览整组。';
        }
      }});
    }
    function syncFaceCatalog(carryFace){
      var mode=faceMode(),id=mode?selected?.id:undefined;
      if(faceCatalog?.id!==id||(id&&faceCatalog?.mode!==mode)){
        faceCatalog=id?{id:id,mode,next:0,pending:new Set(),loadedPages:new Map(),planes:new Map(),cylinders:new Map(),mergeFaces:new Map(),finishFaces:new Map()}:undefined;
        openedFaces.clear();multiFaceHandleId=undefined;restoredCylinderIds=[];renderOpenings();renderMergeTargets();renderFinishTargets();multiFaceTargets.replaceChildren();
        if(finishSize)finishSize.value='';
        writeVector(directionalInputs,['','','']);
        var prompt=new Option(mode==='all'?'添加开口面':mode==='draft'?'添加侧壁':mode==='offset-faces'?'添加平面':mode==='merge-faces'?'添加相邻面'
          :mode==='cylinder'?'请选择圆柱面':mode==='bore'?'请选择内孔圆柱壁':mode==='replace-face'?'请选择原平面'
          :mode==='edge-finish'?'添加过渡面':mode==='measure-distance'?'请选择第一个面':mode==='surface-edit'?'请选择曲面':'请选择平面','');prompt.disabled=true;
        face.replaceChildren(prompt);face.value='';face.disabled=true;faceMore.hidden=true;faceStatus.textContent='';
        syncCylinder();
      }
      if(carryFace&&faceCatalog){
        faceCatalog.continuation=typeof carryFace==='string'?{ids:[carryFace]}:carryFace;
        if(faceCatalog.continuation.splitCut){faceCatalog.pending.clear();face.value='';}
      }
      if(!precise.hidden&&mode&&faceCatalog){
        if(faceCatalog.continuation)continueFaces(faceCatalog);
        else if(faceCatalog.next===0&&!faceCatalog.attempted)void loadFaces();
      }
    }
    function renderFaceTargets(container,removeLabel,removeAttribute){
      if(!container)return;
      container.replaceChildren(...Array.from(openedFaces,([id,label])=>{
        var item=document.createElement('li'),remove=document.createElement('button');
        remove.type='button';remove.className='file-preview-button';remove.textContent='移除';remove.setAttribute('aria-label',removeLabel+id.slice(5));
        if(removeAttribute){item.dataset.faceId=id;remove.setAttribute(removeAttribute,'');}
        remove.addEventListener('click',()=>{removeTarget(id);if(removeAttribute)face.focus();});
        item.append(label,remove);return item;
      }));
    }
    function renderOpenings(){renderFaceTargets(shellOpenings,'移除开口面 ');}
    function renderMergeTargets(){renderFaceTargets(mergeTargets,'移除合并面 ','data-step-merge-remove');}
    function renderFinishTargets(){renderFaceTargets(finishTargets,'移除过渡面 ','data-step-edge-finish-remove');}
    function edgeFinishSurface(surface,kind=finishKind?.value){
      return kind==='fillet'?surface==='cylinder'||surface==='torus':kind==='chamfer'&&(surface==='plane'||surface==='cone');
    }
    function refreshFinishOptions(page){
      face.replaceChildren(face.options[0]);
      page.finishFaces.forEach(item=>{
        if(edgeFinishSurface(item.surface))face.add(new Option(item.label,item.id));
      });
      face.value='';face.disabled=face.options.length<=1;
    }
    function renderMultiFaceOffsets(){
      if(!openedFaces.has(multiFaceHandleId))multiFaceHandleId=openedFaces.keys().next().value;
      for(var row of [...multiFaceTargets.children])if(!openedFaces.has(row.dataset.faceId))row.remove();
      var rendered=new Set([...multiFaceTargets.children].map(row=>row.dataset.faceId));
      for(const id of openedFaces.keys()){
        if(rendered.has(id))continue;
        var item=document.createElement('li'),label=document.createElement('label'),distance=document.createElement('input'),remove=document.createElement('button');
        item.dataset.faceId=id;label.textContent='面 '+id.slice(5)+' 位移（毫米）';
        distance.type='number';distance.required=true;distance.step='any';distance.min='-100000000';distance.max='100000000';
        label.append(distance);
        remove.type='button';remove.className='file-preview-button';remove.textContent='移除';remove.setAttribute('aria-label','移除面 '+id.slice(5));
        remove.addEventListener('click',()=>{removeTarget(id);if(!remove.isConnected)face.focus();});
        item.append(label,remove);multiFaceTargets.append(item);
      }
    }
    function removeTarget(id){
      if(submit.hasAttribute('aria-busy'))return;
      cancelFaceContinuation();
      cancelChamferPick();
      openedFaces.delete(id);
      if(!faceCatalog?.loading)faceStatus.textContent='';
      if(faceMode()==='all')renderOpenings();
      if(isMultiFaceOffset())renderMultiFaceOffsets();
      if(isFaceMerge())renderMergeTargets();
      if(isEdgeFinishEdit())renderFinishTargets();
      sketchChanged();
    }
    function syncCylinder(option){
      if(cylinderOption!==option)diameterMm.value='';
      cylinderOption=option;
      diameterMm.disabled=!option;
      diameterCurrent.hidden=!option;
      diameterCurrent.textContent=option?option.dataset.cylinderLabel+'当前直径 '+formatStepNumber(Number(option.dataset.diameterMm))+' mm':'';
    }
    function clearSingleFace(){
      face.value='';restoredCylinderIds=[];
      if(isDirectionalExtrusion())writeVector(directionalInputs,['','','']);
      syncCylinder();syncSubmit();
    }
    function cancelChamferPick(modeChanged=false){
      if(faceCatalog?.mode!=='edge-finish'||!modeChanged&&!isChamferSetbacks())return;
      faceCatalog.chamferPick=undefined;faceCatalog.pending.clear();
    }
    function applyFace(id,cylinderGroup){
      var option=[...face.options].find(item=>item.value===id);
      if(!option)return false;
      var mode=faceMode();
      if(!multipleFaces(mode)){
        if(isDirectionalExtrusion()&&face.value!==id)writeVector(directionalInputs,['','','']);
        face.value=id;
        if(mode==='cylinder'){restoredCylinderIds=cylinderGroup||[];syncCylinder(option);}
        if(mode==='cylinder'||mode==='bore')faceStatus.textContent='';
      }
      else {
        if(!faceCatalog?.loading)faceStatus.textContent='';
        if(mode==='draft'&&id===draftEditor?.neutralFaceId())faceStatus.textContent='请另选侧壁。当前面是基准面。';
        else if(openedFaces.has(id))openedFaces.delete(id);
        else if(mode==='merge-faces'&&[...openedFaces.keys()].some(other=>!sameStepMergeSupport(faceCatalog.mergeFaces.get(id),faceCatalog.mergeFaces.get(other))))
          faceStatus.textContent='请选择位于同一平面或同一曲面上的相邻面。';
        else if(isChamferSetbacks()){openedFaces.clear();openedFaces.set(id,option.textContent);}
        else if(openedFaces.size<faceLimit(mode)){
          openedFaces.set(id,option.textContent);
          if(mode==='offset-faces')multiFaceHandleId=id;
        }
        else faceStatus.textContent='一次最多选择 '+faceLimit(mode)+' 个'+(mode==='draft'?'侧壁':mode==='merge-faces'?'面'
          :mode==='edge-finish'?'过渡面':'开口面')+'。';
        face.value='';if(mode==='all')renderOpenings();else if(mode==='offset-faces')renderMultiFaceOffsets();else if(mode==='merge-faces')renderMergeTargets();
        else if(mode==='edge-finish')renderFinishTargets();
      }
      syncSubmit();notifySize();return true;
    }
    function chooseFace(number){
      var page=faceCatalog;
      if(!page||precise.hidden||!faceMode()||submit.hasAttribute('aria-busy'))return;
      cancelFaceContinuation();
      if(isChamferSetbacks()){page.chamferPick=number;page.pending.clear();}
      if(!Number.isSafeInteger(number)){
        if(!multipleFaces(page.mode)){page.pending.clear();clearSingleFace();}return;
      }
      if(applyFace('face-'+number))return;
      if(!multipleFaces(page.mode)){clearSingleFace();page.pending.clear();}
      if(!page.loading){void loadFaces(number);return;}
      if(page.pending.has(number))page.pending.delete(number);
      else if(page.pending.size<faceLimit(page.mode))page.pending.add(number);
    }
    function cancelFaceContinuation(){
      if(!faceCatalog)return;
      faceCatalog.continuation=undefined;faceCatalog.pointPick=undefined;faceFinder?.stopChoice();
    }
    function selectFaceByPoint(id,current,report,match){
      var page=faceCatalog;
      if(!page||!current()||precise.hidden||facePushPullBusy()){report('请等当前操作完成后重新选择。');return;}
      var number=Number(id.slice(5));
      if(facePageOffset(number)>${CAD_IMPORTED_STEP_FACE_MAX_OFFSET}){report('这个面的编号超出可读取范围。');return;}
      page.continuation=undefined;page.pending.clear();page.browsePending=false;cancelChamferPick();
      page.pointPick={id,number,current,report,match};
      continuePointFace(page);syncSubmit();notifySize();
    }
    function continuePointFace(page){
      var candidate=page.pointPick;
      if(!candidate||page.loading)return;
      if(!candidate.current()){page.pointPick=undefined;return;}
      var option=[...face.options].find(item=>item.value===candidate.id);
      if(option){
        page.pointPick=undefined;
        var known=page.planes.get(candidate.id)||page.finishFaces.get(candidate.id)||page.mergeFaces.get(candidate.id);
        var surface=known?.surface??option.dataset.surface;
        var match=candidate.match;
        if(match.surface!==undefined&&match.surface!==surface
          ||surface==='plane'&&match.outwardNormal&&stepUnitDirection(known?.outwardNormal)
          &&Math.hypot(...splitVector(known.outwardNormal,match.outwardNormal))>1e-7){
          candidate.report('候选面的类型或法向与当前 STEP 不符。');return;
        }
        var ownsFace=()=>multipleFaces(page.mode)?openedFaces.has(candidate.id):face.value===candidate.id;
        if(!ownsFace())applyFace(candidate.id);
        candidate.report(ownsFace()?'已选择面 '+candidate.number+'。':'这个面不适用于当前操作。');return;
      }
      if(page.loadedPages.has(facePageOffset(candidate.number))){
        page.pointPick=undefined;candidate.report('这个面不适用于当前操作。');return;
      }
      void loadFaces(candidate.number,false);
    }
    function showFaceMore(page){
      faceMore.hidden=page.next===undefined;
      faceMore.textContent=page.next===0?'加载第一页':'加载下一页';
    }
    function continueFaces(page){
      var saved=page.continuation;
      if(!saved||precise.hidden||page.loading||submit.hasAttribute('aria-busy'))return;
      var finishing=page.mode==='edge-finish';
      if(finishing&&(!isEdgeFinishResize()||finishKind.value!==saved.finish||Boolean(saved.paired)!==isChamferSetbacks())){
        cancelFaceContinuation();return;
      }
      var catalog=page.mode==='cylinder'?page.cylinders:page.mode==='merge-faces'?page.mergeFaces:finishing?page.finishFaces:page.planes;
      var missing=saved.ids.filter((id,index)=>{
        var item=catalog.get(id);
        if(!item||finishing&&!edgeFinishSurface(item.surface,saved.finish))return true;
        if(saved.splitCut&&!matchesStepBodySplitCutFace(item,bodySplitResult,saved.splitCut))return true;
        if(saved.directional&&!matchesStepDirectionalCap(item,saved.directional))return true;
        if(saved.alignment&&!matchesStepAlignmentPlane(item,saved.alignment.afterCenterMetres,saved.alignment.resultOutwardNormal))return true;
        var radius=finishing&&saved.finish==='fillet'?stepMeasuredFilletRadius(item):undefined;
        return radius!==undefined&&saved.sizes&&Math.abs(radius-saved.sizes[index])>stepEdgeFinishSizeTolerance(saved.sizes[index]);
      }).map(id=>Number(id.slice(5)));
      if(missing.some(number=>page.loadedPages.has(facePageOffset(number)))){
        cancelFaceContinuation();faceStatus.textContent=page.mode==='cylinder'?'请重新选择要编辑的圆柱面。'
          :finishing?'请重新选择要编辑的过渡面。':saved.splitCut?'未能确认该切口面，请从当前实体重新选择。'
          :saved.directional?'未能确认拉伸的结果面，请重新选择。':'请重新选择要编辑的平面。';return;
      }
      if(missing.length){void loadFaces(missing[0],false);return;}
      cancelFaceContinuation();
      if(saved.join&&faceOffsetMode){
        if([...faceOffsetMode.options].some(option=>option.value===saved.join))faceOffsetMode.value=saved.join;
        if(faceOffsetFacetHelp)faceOffsetFacetHelp.hidden=faceOffsetMode.value!=='facets';
      }
      if(page.mode==='offset-faces'){
        var labels=new Map([...face.options].map(option=>[option.value,option.textContent]));
        saved.ids.forEach(id=>openedFaces.set(id,labels.get(id)));
        multiFaceHandleId=saved.activeFaceId??saved.ids[0];
        renderMultiFaceOffsets();
      }else if(finishing){
        saved.ids.forEach(id=>openedFaces.set(id,catalog.get(id).label));
        renderFinishTargets();
      }else{
        var applied=applyFace(saved.ids[0],page.mode==='cylinder'&&saved.ids.every(id=>cylinderResultIds.includes(id)||cylinderSplitResultIds.includes(id))?saved.ids:undefined);
        if(applied&&saved.alignmentTarget&&isFaceAlignment()){
          var expected=saved.alignment&&{centerMetres:saved.alignment.targetCenterMetres,outwardNormal:saved.alignment.targetOutwardNormal};
          alignmentEditor.pick(saved.alignmentTarget.bodyId,Number(saved.alignmentTarget.faceId.slice(5)),expected);
        }
      }
    }
    async function readStepFacePage(query){
      var reply=drawingPreviewResult(await callPanelTool('cedge_edit_step',{uri:data.uri,inspectFaces:query},80000));
      var list=reply?.structuredContent || reply;
      if(reply?.isError||list?.ok!==true||list.kind!=='foundry_cad_step_faces'||list.bodyId!==query.bodyId
        ||list.stepSha256!==query.stepSha256||list.runtimeSha256!==query.runtimeSha256||list.offset!==query.offset
        ||list.includeCurved!==query.includeCurved||!Array.isArray(list.faces)||list.faces.length>query.limit
        ||(list.nextOffset!==undefined&&list.nextOffset!==query.offset+query.limit))throw new Error('STEP faces unavailable');
      return list;
    }
    async function loadFaces(number,choose=true){
      var page=faceCatalog;
      var size=${CAD_IMPORTED_STEP_FACE_PAGE_SIZE};
      var offset=number===undefined?page?.next:facePageOffset(number);
      if(!page||page.loading||offset===undefined||submit.hasAttribute('aria-busy'))return;
      var cylinderMode=page.mode==='cylinder'||page.mode==='bore';
      var cylinderPrompt=page.mode==='bore'?'请选择内孔圆柱壁，可从列表中查找。':'请选择圆柱面，可从列表中查找。';
      var finishing=page.mode==='edge-finish',finish=finishing?finishKind.value:undefined;
      var paired=isChamferSetbacks();
      var finishPrompt='请选择与过渡类型相符的面。';
      if((cylinderMode||['draft','offset-faces','merge-faces','edge-finish','measure-distance'].includes(page.mode))&&number!==undefined&&page.loadedPages.has(offset)){
        faceStatus.textContent=cylinderMode?cylinderPrompt
          :page.mode==='draft'?'请选择平面、圆柱面或圆锥面作为侧壁。':page.mode==='merge-faces'?'请选择可合并的平面或标准曲面。'
          :finishing?finishPrompt:page.mode==='measure-distance'?'请选择第一个面。':'请选择平面。';return;
      }
      page.loading=page.attempted=true;page.retry=undefined;
      if(!choose&&offset!==page.next)showFaceMore(page);else faceMore.hidden=true;
      faceStatus.textContent='正在从 STEP 读取'+(['all','draft','merge-faces','edge-finish','measure-distance'].includes(page.mode)?'面'
        :page.mode==='bore'?'内孔圆柱壁':cylinderMode?'圆柱面':'平面')+'…';
      syncSubmit();notifySize();
      var query={bodyId:page.id,stepSha256:data.stepSha256,runtimeSha256:data.nativeRuntimeSha256,
        offset,limit:size,...(!['planar','offset-faces','replace-face','split-face'].includes(page.mode)?{includeCurved:true}:{})};
      function active(){return form.isConnected&&state.importedStep===data&&faceCatalog===page;}
      try{
        var list=await (page.mode==='measure-distance'?faceDistance.inspect(query):readStepFacePage(query));
        if(!active())return;
        var labels=stepFaceSurfaceLabels;
        list.faces.forEach(function(item){
          if(!isStepFaceId(item?.id)||!stepPlaneVector(item.centerMetres))return;
          if(facePageOffset(Number(item.id.slice(5)))!==offset)return;
          if([...face.options].some(option=>option.value===item.id))return;
          if(page.mode==='merge-faces'){
            if(!eligibleStepMergeFace(item))return;
            page.mergeFaces.set(item.id,item);
          }
          var center=item.centerMetres.map(v=>formatStepNumber(v*1000)).join(', '),label='面 '+item.id.slice(5);
          if(finishing){
            if(!['plane','cylinder','cone','torus'].includes(item.surface)||!Number.isFinite(item.areaM2)||item.areaM2<=0
              ||page.finishFaces.has(item.id))return;
            label+=' · '+labels[item.surface]+' · '+formatStepNumber(item.areaM2*1e6)+' mm² · 中心 ('+center+') mm';
            var radius=stepMeasuredFilletRadius(item);
            if(radius!==undefined)label+=' · R '+formatStepNumber(radius*1000)+' mm';
            if(item.surface==='plane'&&stepUnitDirection(item.outwardNormal))page.planes.set(item.id,item);
            page.finishFaces.set(item.id,{...item,label});return;
          }
          var mergeResult=page.id===continuedBody&&item.id===mergedFaceId;
          if(mergeResult)label+=' · 合并结果';
          var splitInside=page.id===continuedBody&&item.id===splitInsideId;
          if(cylinderMode){
            if(item.surface!=='cylinder'||!Number.isFinite(item.radiusMetres)||item.radiusMetres<=0
              ||page.mode==='bore'&&item.cylinderKind!=='bore')return;
            var cylinderLabel=item.cylinderKind==='bore'?'孔壁':item.cylinderKind==='outer'?'外圆':'圆柱面';
            var diameterMillimetres=item.radiusMetres*2000;
            var resultCylinder=page.mode==='cylinder'&&page.id===continuedBody&&cylinderResultIds.includes(item.id);
            if(resultCylinder)label+=' · 改径结果';
            var splitCylinder=page.mode==='cylinder'&&page.id===continuedBody&&cylinderSplitResultIds.includes(item.id);
            if(splitCylinder){
              var band=cylinderSplitBands.get(item.id),axis=stepCylinderAxis(item.axisStartMetres,item.axisEndMetres);
              label+=band===undefined?' · 分段结果':' · 第 '+(band+1)+' 段';
              if(axis)label+=' · 轴长 '+formatStepNumber(axis.length*1000)+' mm';
            }
            var cylinder=new Option(label+' · '+cylinderLabel+' · Ø '+formatStepNumber(diameterMillimetres)+' mm · 中心 ('+center+') mm',item.id);
            cylinder.dataset.diameterMm=diameterMillimetres;cylinder.dataset.cylinderLabel=cylinderLabel;cylinder.dataset.surface='cylinder';
            if(resultCylinder)cylinder.setAttribute('data-step-cylinder-result','');
            if(splitCylinder)cylinder.setAttribute('data-step-cylinder-split-result','');
            if(mergeResult)cylinder.setAttribute('data-step-merge-result','');
            page.cylinders.set(item.id,item);face.add(cylinder);return;
          }
          var hasNormal=stepUnitDirection(item.outwardNormal);
          if(query.includeCurved){
            if(!Object.hasOwn(labels,item.surface)||!Number.isFinite(item.areaM2)||item.areaM2<=0)return;
            if(page.mode==='draft'&&!['plane','cylinder','cone'].includes(item.surface))return;
            if(page.mode==='surface-edit'&&!['cylinder','cone','sphere','torus','bspline','bezier'].includes(item.surface))return;
            if(item.surface==='plane'&&hasNormal)page.planes.set(item.id,item);
            label+=' · '+labels[item.surface]+' · 面心 ('+center+') mm';
            if(Number.isFinite(item.radiusMetres))label+=' · R '+formatStepNumber(item.radiusMetres*1000)+' mm';
          }else {
            if(!hasNormal||!Number.isFinite(item.areaM2)||item.areaM2<=0||(item.surface!==undefined&&item.surface!=='plane'))return;
            page.planes.set(item.id,item);
            if(page.id===continuedBody&&splitFaceIds.includes(item.id))label+=(splitInside?' · 内区面积 ':' · 分区面积 ')+formatStepNumber(item.areaM2*1e6)+' mm²';
            label+=' · 面心 ('+center+') mm · 法向 ('+item.outwardNormal.map(formatStepNumber).join(', ')+')';
          }
          var option=new Option(label,item.id);option.dataset.surface=item.surface??'plane';
          if(splitInside)option.setAttribute('data-step-split-inside-region','');
          if(mergeResult)option.setAttribute('data-step-merge-result','');
          face.add(option);
        });
        page.loadedPages.set(offset,list.nextOffset);
        while(page.loadedPages.has(page.next))page.next=page.loadedPages.get(page.next);
        if(finishing)refreshFinishOptions(page);
        face.disabled=face.options.length<=1;
        faceStatus.textContent=face.disabled?(page.next===undefined?(page.mode==='bore'?'当前实体没有可选的内孔圆柱壁。':'没有可选面。')
          :'这一页没有可选面，可以继续查找。'):'';
        if(choose&&!page.pointPick&&number!==undefined&&(!finishing||finish===finishKind.value&&paired===isChamferSetbacks())
          &&(!paired||page.chamferPick===number)
          &&(multipleFaces(page.mode)||page.pending.size===0)&&!applyFace('face-'+number))
          faceStatus.textContent=cylinderMode?cylinderPrompt:finishing?finishPrompt:'请从面列表中选择。';
        showFaceMore(page);
      }catch{
        if(active()){
          if(choose){page.retry=number;faceMore.hidden=false;faceMore.textContent='重新读取';}
          else {page.continuation=undefined;showFaceMore(page);}
          var candidate=page.pointPick;
          if(candidate&&facePageOffset(candidate.number)===offset){
            page.pointPick=undefined;candidate.report('暂时无法核对这个面，请重新选择。');
          }
          faceStatus.textContent='暂时无法读取面。';
        }
      }finally{
        page.loading=false;
        if(active()){
          for(var pending of page.pending){page.pending.delete(pending);chooseFace(pending);if(page.loading)break;}
          if(!page.loading&&page.browsePending){page.browsePending=false;void loadFaces();}
          if(page.loadedPages.has(offset))continueFaces(page);
          continuePointFace(page);
          syncSubmit();notifySize();
        }
      }
    }
    function currentPlanarEdit(){
      if(operation.value==='trim-plane'){
        var normal=readVector(planeNormal);
        if([...planePoint,...planeNormal].every(input=>input.validity.valid)&&Math.hypot(...normal)>=1e-9)
          return {operation:'trim-plane',pointMetres:readVector(planePoint),normal,keepSide:keepSide.value};
      }
      if(isBodySplit()){
        var plane;
        if(isBodySplitReference()){
          var reference=faceCatalog?.planes.get(face.value);
          if(!reference||!bodySplitOffset.validity.valid)return null;
          var length=Math.hypot(...reference.outwardNormal),offset=bodySplitOffset.valueAsNumber/1000;
          var direction=reference.outwardNormal.map(value=>value/length);
          plane={pointMetres:reference.centerMetres.map((value,axis)=>value+offset*direction[axis]),normal:direction};
        }else{
          if(![...planePoint,...planeNormal].every(input=>input.validity.valid))return null;
          plane={pointMetres:readVector(planePoint),normal:readVector(planeNormal)};
        }
        return validStepBodySplitPlane(plane)?{operation:'split-body-plane',...plane}:null;
      }
      if((operation.value==='extrude-face'||isFaceOffset())&&face.value){
        var input=isFaceOffset()?faceOffsetMm:extrusionMm;
        if(input.validity.valid&&Math.abs(input.valueAsNumber)>=.001)
          return {operation:operation.value,faceId:face.value,distanceMetres:input.valueAsNumber/1000,
            ...(isFaceOffset()&&faceOffsetMode?.value==='fillets'?{preserveFillets:true}:{}),
            ...(isFaceOffset()&&faceOffsetMode?.value==='facets'?{preserveFacetLayout:true}:{})};
      }
      return null;
    }
    function directionalTravel(plane,sketch){
      if(!plane||faceCatalog?.id!==selected?.id)return null;
      var deltaMetres,target,inclined=false;
      if(isDirectionalTarget()){
        var reference=directionalTargets.current();
        if(!reference)return null;
        var direction;
        if(isDirectionalCustom()){
          if(!directionalDirectionInputs.every(input=>input.validity.valid))return null;
          direction=readVector(directionalDirectionInputs);
        }
        target={bodyId:reference.bodyId,faceId:reference.id,...(direction?{direction}:{})};
        var start=isDirectionalProfile()&&sketch?sketch.originMetres:plane.centerMetres;
        inclined=!stepExtrusionParallel(plane.outwardNormal,reference.outwardNormal);
        deltaMetres=stepExtrusionToPlaneDelta(start,plane.outwardNormal,{pointMetres:reference.centerMetres,normal:reference.outwardNormal},
          direction,hasInclinedExtrusionTarget);
        if(!deltaMetres)return {faceId:plane.id,target};
      }else{
        if(!directionalInputs.every(input=>input.validity.valid))return null;
        deltaMetres=readVector(directionalInputs).map(value=>value/1000);
        if(!stepDirectionalVector(deltaMetres))return null;
      }
      return {faceId:plane.id,deltaMetres,target,inclined,depth:stepPlaneDot(deltaMetres,plane.outwardNormal)};
    }
    function currentDirectionalExtrusion(travel,sketch=profileEditor?.currentSketch()){
      if(!isDirectionalExtrusion())return null;
      if(travel===undefined)travel=directionalTravel(faceCatalog?.planes.get(face.value),sketch);
      if(!travel?.deltaMetres||Math.hypot(...travel.deltaMetres)<stepDirectionalMinMetres
        ||!stepDirectionalDepthUsable(travel.depth,travel.deltaMetres))return null;
      var {faceId,deltaMetres,target}=travel;
      var command={operation:'extrude-directional',faceId,...(target?{target}:{deltaMetres})};
      if(!isDirectionalProfile())return command;
      if(!sketch)return null;
      var {profile,originMetres,referenceDirection}=sketch;
      return {...command,profile,originMetres,referenceDirection};
    }
    function showDirectionalDepth(travel){
      if(!directionalDepth)return;
      directionalDepth.hidden=!travel;
      if(!travel){directionalDepth.textContent='';return;}
      if(!travel.deltaMetres){
        directionalDepth.textContent=travel.target.direction?'自定方向需要朝向并穿过目标平面。':'目标面超出可拉伸范围。';
        return;
      }
      directionalDepth.textContent=stepDirectionalDepthUsable(travel.depth,travel.deltaMetres)
        ?(travel.depth>0?'加料':'切除')+(travel.inclined?' · 底面中心法向位移 ':' · 法向深度 ')+formatStepNumber(travel.depth*1000)+' mm'
        :'沿面法向的位移至少需要 0.001 毫米。';
    }
    function syncFaceReplacePlane(plane){
      if(plane===faceReplaceSource)return;
      faceReplaceSource=plane;
      writeVector(replacePoint,plane?plane.centerMetres.map(value=>Number((value*1000).toFixed(6))):['','','']);
      writeVector(replaceNormal,plane?plane.outwardNormal.map(value=>Number(value.toFixed(12))):['','','']);
      replaceInputs.forEach(input=>{input.disabled=!plane;});
      if(referenceBody){
        referenceBody.disabled=referenceOffset.disabled=!plane;
        referenceOffset.value='';setReferenceBody('');
      }
    }
    function setReferenceStatus(message){referenceStatus.textContent=message;referenceStatus.hidden=!message;}
    function setReferenceBody(id){
      if(referenceCatalog?.id===id)return;
      referenceBody.value=id;
      referenceCatalog=id?{id,next:0,planes:new Map(),pages:new Map()}:undefined;
      var prompt=new Option('请选择参考平面','');prompt.disabled=true;
      referenceFace.replaceChildren(prompt);referenceFace.value='';referenceFace.disabled=true;referenceMore.hidden=true;
      setReferenceStatus('');
    }
    async function loadReferencePlanes(faceId){
      var page=referenceCatalog,limit=${CAD_IMPORTED_STEP_FACE_PAGE_SIZE};
      if(!page||!isReferenceFaceReplace()||precise.hidden||submit.hasAttribute('aria-busy'))return;
      if(faceId&&page.planes.has(faceId)){
        referenceFace.value=faceId;setReferenceStatus('');syncSubmit();notifySize();return;
      }
      if(page.loading){if(faceId)page.pending=faceId;return;}
      var offset=faceId?Math.floor((Number(faceId.slice(5))-1)/limit)*limit:page.next;
      if(offset===undefined)return;
      if(page.pages.has(offset)){setReferenceStatus('请点选平面，或从列表中选择参考平面。');notifySize();return;}
      page.loading=true;page.failed=false;page.retry=undefined;referenceMore.hidden=true;referenceFace.disabled=true;
      setReferenceStatus('正在从 STEP 读取参考平面…');syncSubmit();notifySize();
      function active(){return form.isConnected&&state.importedStep===data&&referenceCatalog===page;}
      try{
        var list=await readStepFacePage({bodyId:page.id,stepSha256:data.stepSha256,runtimeSha256:data.nativeRuntimeSha256,offset,limit});
        if(!active())return;
        for(var item of list.faces){
          if(!isStepFaceId(item?.id)||!stepPlaneVector(item.centerMetres)||!stepUnitDirection(item.outwardNormal)||page.planes.has(item.id)
            ||(page.id===body.value&&item.id===face.value))continue;
          page.planes.set(item.id,item);
          var center=item.centerMetres.map(value=>formatStepNumber(value*1000)).join(', ');
          referenceFace.add(new Option('面 '+item.id.slice(5)+' · 中心 ('+center+') mm',item.id));
        }
        page.pages.set(offset,list.nextOffset);
        while(page.next!==undefined&&page.pages.has(page.next))page.next=page.pages.get(page.next);
        referenceFace.disabled=page.planes.size===0;
        if(faceId&&page.planes.has(faceId))referenceFace.value=faceId;
        setReferenceStatus(faceId&&!page.planes.has(faceId)?'请点选平面，或从列表中选择参考平面。'
          :referenceFace.disabled&&page.next===undefined?'此实体没有可选的参考平面。':'');
      }catch{
        if(active()){page.failed=true;page.retry=faceId;setReferenceStatus('暂时无法读取参考平面。');}
      }finally{
        page.loading=false;
        if(active()){
          referenceFace.disabled=page.planes.size===0;
          referenceMore.hidden=!page.failed&&page.next===undefined;
          referenceMore.textContent=page.failed?'重试读取参考平面':'加载参考平面下一页';
          var next=page.pending;page.pending=undefined;
          syncSubmit();notifySize();
          if(next)void loadReferencePlanes(next);
        }
      }
    }
    function chooseReferencePlane(id,number){
      var faceId='face-'+number;
      if(!isStepFaceId(faceId)||!bodies.some(item=>item.id===id)){setReferenceStatus('请点选实体上的平面，或从列表中选择参考平面。');notifySize();return;}
      if(id===body.value&&faceId===face.value){setReferenceStatus('请选择与原平面不同的参考平面。');notifySize();return;}
      setReferenceBody(id);void loadReferencePlanes(faceId);
    }
    function currentReplaceReference(){return referenceCatalog?.planes.get(referenceFace?.value);}
    function currentFaceReplace(){
      if(!isFaceReplace()||!faceReplaceSource)return null;
      var targetPlane,resolved;
      if(isReferenceFaceReplace()){
        var measured=currentReplaceReference();
        if(!measured||referenceCatalog.loading||!referenceOffset.validity.valid)return null;
        var reference={bodyId:referenceCatalog.id,faceId:measured.id};
        if(reference.bodyId===body.value&&reference.faceId===face.value)return null;
        if(referenceOffset.value!=='')reference.offsetMetres=referenceOffset.valueAsNumber/1000;
        targetPlane={reference};resolved=stepReferencePlane(measured,reference.offsetMetres??0);
      }else{
        if(!replaceInputs.every(input=>input.validity.valid))return null;
        targetPlane=resolved={pointMetres:readVector(replacePoint).map(value=>value/1000),normal:readVector(replaceNormal)};
      }
      var source={pointMetres:faceReplaceSource.centerMetres,normal:faceReplaceSource.outwardNormal};
      if(!validStepTargetPlane(targetPlane)||Math.abs(stepPlaneDot(source.normal,resolved.normal))<=1e-7*Math.hypot(...resolved.normal)
        ||sameStepPlane(source,resolved))return null;
      return {operation:'replace-face',faceId:face.value,targetPlane};
    }
    function currentShellEdit(){
      if(operation.value==='shell-faces'&&openedFaces.size&&shellThickness.validity.valid)
        return {operation:'shell-faces',faceIds:[...openedFaces.keys()],thicknessMetres:shellThickness.valueAsNumber/1000,direction:shellDirection.value};
      return null;
    }
    function currentMultiFaceOffset(){
      if(!isMultiFaceOffset()||openedFaces.size<2)return null;
      var inputs=[...multiFaceTargets.querySelectorAll('input')];
      if(inputs.length!==openedFaces.size||inputs.some(input=>!input.validity.valid||Math.abs(input.valueAsNumber)<.001))return null;
      return {operation:'offset-faces',faces:inputs.map(input=>({faceId:input.closest('li').dataset.faceId,distanceMetres:input.valueAsNumber/1000}))};
    }
    function currentDiameterEdit(){
      if(operation.value!=='resize-cylinder'||!cylinderOption||!diameterMm.validity.valid||!Number.isFinite(diameterMm.valueAsNumber))return null;
      if(diameterMm.valueAsNumber===Number(cylinderOption.dataset.diameterMm))return null;
      var local=cylinderRange?.local(),axisRange=local?cylinderRange.request():undefined;
      if(local&&!axisRange)return null;
      return {operation:'resize-cylinder',faceId:cylinderOption.value,diameterMetres:diameterMm.valueAsNumber/1000,...(axisRange?{axisRange}:{})};
    }
    function currentFaceMerge(){
      if(!isFaceMerge()||!selected||faceCatalog?.id!==selected.id)return null;
      var faceIds=[...openedFaces.keys()];
      return stepMergeFaceIds(faceIds)&&faceIds.every(id=>faceCatalog.mergeFaces.has(id))?{operation:'merge-faces',faceIds}:null;
    }
    function currentEdgeFinishEdit(){
      if(!isEdgeFinishEdit()||!selected||faceCatalog?.id!==selected.id)return null;
      var edit={operation:operation.value,finish:finishKind.value,faceIds:[...openedFaces.keys()]};
      if(!edit.faceIds.every(id=>edgeFinishSurface(faceCatalog.finishFaces.get(id)?.surface)))return null;
      if(isEdgeFinishResize()){
        if(isChamferSetbacks()){
          var setbacks=chamferEditor.draft();
          if(!setbacks)return null;
          edit.setbacks=setbacks;
        }else{
          if(!finishSize.validity.valid)return null;
          edit.sizeMetres=finishSize.valueAsNumber/1000;
        }
        return validStepEdgeFinishResizeEdit(edit)?edit:null;
      }
      return validStepEdgeFinishRemovalEdit(edit)?edit:null;
    }
    function currentHoleHeal(){return isHoleHeal()&&isStepFaceId(face.value)?{operation:'heal-hole',faceId:face.value}:null;}
    function currentRotation(){
      var degrees=angle.valueAsNumber,custom=pivotMode.value==='custom';
      if(!selected||!angle.validity.valid||Math.abs(degrees)<0.000001||custom&&!pivotInputs.every(input=>input.validity.valid))return null;
      return {operation:'rotate',axis:axis.value,angleDegrees:degrees,...(custom?{pivotMetres:readVector(pivotInputs)}:{})};
    }
    function syncRotation(){
      if(operation.value!=='rotate')return;
      var edit=precise.hidden?null:currentRotation(),bounds=selected?.geometry.boundsMetres;
      var pivot=edit&&(edit.pivotMetres||bounds.slice(0,3).map((value,i)=>(value+bounds[i+3])/2));
      state.stepViewport?.previewRotate('xyz'.indexOf(axis.value),angle.valueAsNumber,pivot,submit.hasAttribute('aria-busy'));
    }
    function currentCut(){
      return operation.value==='cut-box'&&selected&&[...origins,...sizes].every(input=>input.validity.valid)
        ?{origin:readVector(origins),size:readVector(sizes)}:null;
    }
    function syncCut(){state.stepViewport?.setCut(!precise.hidden&&operation.value==='cut-box',precise.hidden?null:currentCut());}
    function originAt(point,size){return point.map((value,axis)=>Number((value-size[axis]/2).toFixed(6)));}
    function placeCut(point){
      if(precise.hidden||!selected||operation.value!=='cut-box'||submit.hasAttribute('aria-busy'))return false;
      var bounds=selected.geometry.boundsMetres;
      var size=sizes.map((input,axis)=>input.validity.valid?input.valueAsNumber:
        Number(Math.min(100000,Math.max(.001,(bounds[axis+3]-bounds[axis])*.2)).toFixed(6)));
      var origin=originAt(point,size);
      if(!origin.every(value=>Number.isFinite(value)&&Math.abs(value)<=100000)){
        error('该位置超出切除坐标范围，请调整切除尺寸或输入坐标。');return false;
      }
      anchor=point;writeVector(origins,origin);writeVector(sizes,size);clearError();syncCut();return true;
    }
    if(previous?.stepSha256===data.revision?.sourceStepSha256&&previous?.bodyId===data.revision?.bodyId){
      if(previous?.operation==='cut-box')writeVector(sizes,previous.sizeMetres);
      if(previous?.operation==='rotate'){
        axis.value=previous.axis;
        if(previous.pivotMetres){pivotMode.value='custom';writeVector(pivotInputs,previous.pivotMetres);}
      }
    }
    vectors.addEventListener('input',function(event){
      if(origins.includes(event.target))anchor=null;
      if(anchor&&sizes.includes(event.target)&&sizes.every(input=>input.validity.valid))
        writeVector(origins,originAt(anchor,readVector(sizes)));
      syncCut();
      if(pivotInputs.includes(event.target)){clearError();syncRotation();}
      if(replaceInputs.includes(event.target)){clearError();syncSubmit();}
      if(isBodySplit()&&(planePoint.includes(event.target)||planeNormal.includes(event.target)))sketchChanged();
      if(isDirectionalExtrusion()&&(directionalInputs.includes(event.target)||directionalDirectionInputs.includes(event.target)))sketchChanged();
    });
    function showFields(carryFace){
      vectorFields[0].hidden=operation.value!=='move';
      vectorFields[1].hidden=vectorFields[2].hidden=operation.value!=='cut-box';
      trim.hidden=operation.value!=='trim-plane';
      vectorFields[4].hidden=vectorFields[5].hidden=trim.hidden&&(!isBodySplit()||isBodySplitReference());
      if(bodySplitPanel){bodySplitPanel.hidden=!isBodySplit();bodySplitReference.hidden=!isBodySplitReference();}
      if(directionalPanel)directionalPanel.hidden=!isDirectionalExtrusion();
      if(directionalTargetPanel)directionalTargetPanel.hidden=!isDirectionalTarget();
      if(alignmentPanel)alignmentPanel.hidden=!isFaceAlignment();
      if(vectorFields[8])vectorFields[8].hidden=!isDirectionalExtrusion()||isDirectionalTarget();
      if(vectorFields[9])vectorFields[9].hidden=!isDirectionalCustom();
      var mode=faceMode();
      var usesReference=isReferenceFaceReplace();
      bodyLabel.textContent=isFaceDistance()?'第一个实体':'实体';
      submit.hidden=isFaceDistance();
      facePanel.hidden=!mode;
      if(surfacePanel)surfacePanel.hidden=!isSurfaceEdit();
      faceLabel.textContent=mode==='all'?'开口面':mode==='draft'?'侧壁':mode==='cylinder'?'圆柱面':mode==='bore'?'内孔圆柱壁'
        :mode==='replace-face'?'原平面':mode==='merge-faces'?'相邻面':mode==='edge-finish'?'过渡面'
        :isFaceDistance()?'第一个面':isSurfaceEdit()?'曲面':isFaceAlignment()?'待对齐平面':isBodySplitReference()?'基准面':'平面';
      holeHealHelp.hidden=!isHoleHeal();
      faceReplaceHelp.hidden=!isFaceReplace()||usesReference;
      if(replaceMethod)replaceMethod.hidden=!isFaceReplace();
      if(referencePanel)referencePanel.hidden=!usesReference;
      if(isFaceSplit())face.setAttribute('aria-describedby','step-face-split-help');
      else if(isCylinderSplit())face.setAttribute('aria-describedby','step-cylinder-split-axis-reference');
      else if(isFaceMerge())face.setAttribute('aria-describedby','step-merge-help');
      else if(isEdgeFinishEdit())face.setAttribute('aria-describedby','step-edge-finish-help');
      else if(isBodySplitReference())face.setAttribute('aria-describedby','step-body-split-help');
      else if(isHoleHeal()||isFaceReplace())face.setAttribute('aria-describedby',isHoleHeal()?holeHealHelp.id:usesReference?'step-face-replace-reference-help':faceReplaceHelp.id);
      else face.removeAttribute('aria-describedby');
      extrusion.hidden=operation.value!=='extrude-face';
      faceOffset.hidden=!isFaceOffset();
      multiFaceOffset.hidden=!isMultiFaceOffset();
      if(mergePanel)mergePanel.hidden=!isFaceMerge();
      if(finishPanel)finishPanel.hidden=!isEdgeFinishEdit();
      showFinishFields();
      shell.hidden=operation.value!=='shell-faces';
      diameter.hidden=operation.value!=='resize-cylinder';
      rotation.hidden=operation.value!=='rotate';
      vectorFields[3].hidden=rotation.hidden||pivotMode.value!=='custom';
      vectorFields[6].hidden=vectorFields[7].hidden=!isFaceReplace()||usesReference;
      if(rotation.hidden)state.stepViewport?.previewMove(null);
      else syncRotation();
      syncCut();syncFaceCatalog(carryFace);syncEdgeEditor();syncSubmit();
      notifySize();
    }
    body.addEventListener('change',function(){viewSplitPiece=undefined;cancelFaceContinuation();showBounds();});
    function stepOperationChanged(){
      var carryFace,nextMode=faceMode();
      if(faceCatalog?.mode==='merge-faces'&&openedFaces.size===1&&openedFaces.has(mergedFaceId)){
        var merged=faceCatalog.mergeFaces.get(mergedFaceId);
        if(merged?.surface==='plane'&&['planar','replace-face','split-face','offset-faces'].includes(nextMode)
          ||merged?.surface==='cylinder'&&nextMode==='cylinder')carryFace=mergedFaceId;
      }
      if(faceCatalog?.id===directionalCap?.bodyId&&face.value&&face.value===directionalCap?.ids[0]
        &&nextMode!==faceCatalog?.mode&&['replace-face','split-face','offset-faces'].includes(nextMode))carryFace=directionalCap;
      cancelFaceContinuation();
      cancelChamferPick(true);
      viewSplitPiece=undefined;
      if(finishSize)finishSize.value='';
      writeVector(directionalInputs,['','','']);
      if(operation.value==='resize-cylinder'&&cylinderSplitResultIds.includes(face.value))restoredCylinderIds=[];
      showFields(carryFace);
    }
    operation.addEventListener('change',stepOperationChanged);
    surfaceDistance?.addEventListener('input',sketchChanged);
    surfaceRejoin?.addEventListener('change',()=>{showSurfacePullStatus();sketchChanged();});
    surfaceMethod?.addEventListener('change',()=>{
      if(!surfaceTarget?.supportsNormalPull)return;
      if(surfaceTarget.normalPicking)setNormalPicking(false);
      syncSplineMethod();sketchChanged();
    });
    surfacePick?.addEventListener('click',()=>{if(isLocalNormalPull())setNormalPicking(!surfaceTarget.normalPicking);});
    surfaceNormalDistance?.addEventListener('input',sketchChanged);
    surfacePointInputs.forEach(input=>input.addEventListener('input',()=>{
      if(surfaceTarget?.normalPicking)setNormalPicking(false);else sketchChanged();
    }));
    surfaceControl?.addEventListener('change',()=>chooseSurfaceControl(surfaceTarget,surfaceControl.value));
    surfaceControlAxis?.addEventListener('change',()=>{
      if(surfaceTarget?.drafts){surfaceTarget.axisUnavailable=false;showControlDraftStatus(surfaceTarget);sketchChanged();}
    });
    surfaceDeltas.forEach(input=>input.addEventListener('input',()=>{
      var key=surfaceControl.value;
      if(surfaceTarget?.points?.get(key)?.editable!==true)return;
      var delta=surfaceDeltas.map(field=>field.value===''&&!field.validity.badInput?0:field.valueAsNumber/1000);
      storeSurfaceDelta(surfaceTarget,key,delta);
    }));
    directionalBase?.addEventListener('change',sketchChanged);
    directionalMethod?.addEventListener('change',function(){clearError();showFields();});
    directionalDirectionMode?.addEventListener('change',function(){clearError();showFields();});
    bodySplitMethod?.addEventListener('change',function(){viewSplitPiece=undefined;cancelFaceContinuation();clearError();showFields();});
    bodySplitOffset?.addEventListener('input',sketchChanged);
    function showFinishFields(){
      if(isEdgeFinishEdit())finishPanel.querySelector('#step-edge-finish-help span').textContent=faceLimit('edge-finish');
      if(chamferModeField)chamferModeField.hidden=!isChamferResize();
      if(finishSizeField){
        finishSizeField.hidden=!isEdgeFinishResize()||isChamferSetbacks();
        finishSizeField.querySelector('label').textContent=finishKind.value==='fillet'?'目标圆角半径（毫米）':'目标等距倒角尺寸（毫米）';
      }
    }
    finishKind?.addEventListener('change',function(){
      if(!isEdgeFinishEdit()||faceCatalog?.mode!=='edge-finish')return;
      var hadSelection=openedFaces.size>0;
      cancelFaceContinuation();
      cancelChamferPick(true);
      openedFaces.clear();renderFinishTargets();refreshFinishOptions(faceCatalog);
      if(finishSize)finishSize.value='';
      showFinishFields();
      if(!faceCatalog.loading)faceStatus.textContent=hadSelection?'已清空原选择，请按新的类型选择过渡面。':'';
      sketchChanged();
    });
    chamferMode?.addEventListener('change',function(){
      cancelFaceContinuation();cancelChamferPick(true);showFinishFields();
      if(isChamferSetbacks()&&openedFaces.size>1){
        openedFaces.clear();renderFinishTargets();faceStatus.textContent='双侧退距一次编辑一个倒角面，请重新选择。';
      }else if(!faceCatalog?.loading)faceStatus.textContent='';
      sketchChanged();
    });
    finishSize?.addEventListener('input',sketchChanged);
    selectRestoredEdges?.addEventListener('click',function(){
      if(!currentRestoredEdges()||!edgeEditor||facePushPullBusy())return;
      operation.value=finishKind.value==='chamfer'?'chamfer-edges':'fillet-edges';
      stepOperationChanged();showPrecise(true);
      operation.focus();
    });
    pivotMode.addEventListener('change',function(){clearError();showFields();});
    axis.addEventListener('change',function(){clearError();syncRotation();});
    angle.addEventListener('input',function(){clearError();syncRotation();});
    face.addEventListener('change',function(){
      if(isDirectionalExtrusion())writeVector(directionalInputs,['','','']);
      cancelFaceContinuation();cancelChamferPick();clearError();if(face.value)applyFace(face.value);else clearSingleFace();
    });
    diameterMm.addEventListener('input',function(){clearError();syncSubmit();});
    faceOffsetMm.addEventListener('input',function(){clearError();syncSubmit();});
    multiFaceTargets.addEventListener('input',function(){clearError();faceStatus.textContent='';syncSubmit();});
    multiFaceTargets.addEventListener('focusin',function(event){
      var id=event.target.closest('li[data-face-id]')?.dataset.faceId;
      if(event.target.matches('input')&&openedFaces.has(id)&&multiFaceHandleId!==id){multiFaceHandleId=id;syncSubmit();}
    });
    faceOffsetMode?.addEventListener('change',function(){
      if(faceCatalog?.continuation)faceCatalog.continuation.join=undefined;
      if(faceOffsetFacetHelp)faceOffsetFacetHelp.hidden=faceOffsetMode.value!=='facets';
      clearError();syncSubmit();notifySize();
    });
    faceMore.addEventListener('click',function(){
      var page=faceCatalog;if(!page)return;
      cancelFaceContinuation();
      if(page.loading){page.browsePending=true;faceMore.hidden=true;}
      else void loadFaces(page.retry);
    });
    replaceTargetMode?.addEventListener('change',function(){clearError();showFields();});
    referenceBody?.addEventListener('change',function(){clearError();setReferenceBody(referenceBody.value);syncSubmit();void loadReferencePlanes();});
    referenceFace?.addEventListener('change',function(){clearError();setReferenceStatus('');syncSubmit();notifySize();});
    referenceOffset?.addEventListener('input',function(){clearError();syncSubmit();});
    referenceMore?.addEventListener('click',function(){void loadReferencePlanes(referenceCatalog?.retry);});
    function showPrecise(open){
      precise.hidden=!open;toggle.setAttribute('aria-expanded',String(open));syncCut();syncRotation();syncFaceCatalog();syncEdgeEditor();syncSubmit();notifySize();
    }
    toggle.addEventListener('click',function(){if(!precise.hidden)cancelFaceContinuation();showPrecise(precise.hidden);});
    submit.addEventListener('click',async function(){
      if(isFaceDistance())return;
      var edgeMode=isEdgeEdit(),shellMode=operation.value==='shell-faces',diameterMode=operation.value==='resize-cylinder';
      var draftMode=isDraftEdit(),multiOffsetMode=isMultiFaceOffset(),healMode=isHoleHeal(),replaceMode=isFaceReplace();
      var splitMode=isFaceSplit(),cylinderSplitMode=isCylinderSplit(),mergeMode=isFaceMerge(),finishMode=isEdgeFinishEdit();
      var bodySplitMode=isBodySplit();
      var directionalMode=isDirectionalExtrusion(),directionalProfile=isDirectionalProfile();
      var alignmentMode=isFaceAlignment();
      var pairedChamfer=isChamferSetbacks();
      var replaceReferenceMode=isReferenceFaceReplace();
      var sketchEditor=isProfileEdit()?profileEditor:isHoleEdit()?holeEditor:null;
      var inputs=isSurfaceEdit()?[face,...stepSurfaceInput()]:alignmentMode?[face,...alignmentEditor.controls()]:directionalMode?[face,directionalBase,...(directionalMethod?[directionalMethod]:[]),
        ...(isDirectionalTarget()?[...directionalTargets.controls(),directionalDirectionMode,...(isDirectionalCustom()?directionalDirectionInputs:[])]:directionalInputs),
        ...(directionalProfile?profileEditor.controls():[])]
        :sketchEditor?[face,...sketchEditor.controls()]:draftMode?draftEditor?.controls() || []:edgeMode?[]:operation.value==='move'?delta:operation.value==='cut-box'?[...origins,...sizes]
        :operation.value==='trim-plane'?[keepSide,...planePoint,...planeNormal]
         :bodySplitMode?[bodySplitMethod,...(isBodySplitReference()?[face,bodySplitOffset]:[...planePoint,...planeNormal])]
         :operation.value==='extrude-face'?[face,extrusionMm]:isFaceOffset()?[face,faceOffsetMm,...(faceOffsetMode?[faceOffsetMode]:[])]
         :multiOffsetMode?[...multiFaceTargets.querySelectorAll('input')]:shellMode?[shellThickness,shellDirection]:diameterMode?[face,diameterMm,...(cylinderRange?.controls()||[])]
         :healMode?[face]:replaceMode?(replaceReferenceMode?[face,referenceBody,referenceFace,referenceOffset]:[face,...replaceInputs])
        :splitMode?[face,...splitEditor.controls()]:cylinderSplitMode?[face,...cylinderSplit.controls()]:mergeMode?[face]
        :finishMode?[face,finishKind,...(isChamferResize()&&chamferMode?[chamferMode]:[]),
          ...(pairedChamfer?chamferEditor.controls():isEdgeFinishResize()?[finishSize]:[])]
        :[axis,angle,pivotMode,...(pivotMode.value==='custom'?pivotInputs:[])];
      if(state.importedStep!==data||state.stepRequest||state.saveRequest||!body.value||!inputs.every(input=>input.reportValidity()))return;
      var edit={operation:operation.value,bodyId:body.value,stepSha256:data.stepSha256,runtimeSha256:data.nativeRuntimeSha256};
      if(operation.value==='rotate'){
        var rotated=currentRotation();
        if(!rotated){error('请输入有效的非零旋转角度。');return;}
        Object.assign(edit,rotated);
      }else if(operation.value==='move')edit.deltaMetres=readVector(delta);
      else if(operation.value==='cut-box'){edit.originMetres=readVector(origins);edit.sizeMetres=readVector(sizes);}
      else if(isSurfaceEdit()){
        var surfaceEdit=currentSurfaceEdit();
        if(!surfaceEdit)return;
        Object.assign(edit,surfaceEdit);
      }
      else if(alignmentMode){
        var alignment=alignmentEditor.currentEdit();
        if(!alignment)return;
        Object.assign(edit,alignment);
      }
      else if(directionalMode){
        var directionalEdit=currentDirectionalExtrusion();
        if(!directionalEdit)return;
        Object.assign(edit,directionalEdit);
      }
      else if(sketchEditor){
        var sketchEdit=sketchEditor.currentEdit();
        if(!sketchEdit)return;
        Object.assign(edit,sketchEdit);
      }
      else if(edgeMode){
        var selectedEdit=edgeEditor?.currentEdit(true);
        if(!selectedEdit)return;
        Object.assign(edit,selectedEdit);
      }
      else if(shellMode){
        var shellEdit=currentShellEdit();
        if(!shellEdit)return;
        Object.assign(edit,shellEdit);
      }
      else if(draftMode){
        var draftEdit=draftEditor?.currentEdit();
        if(!draftEdit)return;
        Object.assign(edit,draftEdit);
      }
      else if(multiOffsetMode){
        var multiOffset=currentMultiFaceOffset();
        if(!multiOffset)return;
        Object.assign(edit,multiOffset);
      }
      else if(diameterMode){
        var diameterEdit=currentDiameterEdit();
        if(!diameterEdit)return;
        Object.assign(edit,diameterEdit);
      }
      else if(healMode){
        var heal=currentHoleHeal();
        if(!heal)return;
        Object.assign(edit,heal);
      }
      else if(replaceMode){
        var replacement=currentFaceReplace();
        if(!replacement)return;
        Object.assign(edit,replacement);
      }
      else if(splitMode){
        var split=splitEditor.currentEdit();
        if(!split)return;
        Object.assign(edit,split);
      }
      else if(cylinderSplitMode){
        var segmentsEdit=cylinderSplit.currentEdit();
        if(!segmentsEdit)return;
        Object.assign(edit,segmentsEdit);
      }
      else if(mergeMode){
        var mergeEdit=currentFaceMerge();
        if(!mergeEdit)return;
        Object.assign(edit,mergeEdit);
      }
      else if(finishMode){
        var finishEdit=currentEdgeFinishEdit();
        if(!finishEdit)return;
        Object.assign(edit,finishEdit);
      }
      else{
        var planar=currentPlanarEdit();
        if(!planar){error(operation.value==='trim-plane'?'请输入非零平面法向。'
          :bodySplitMode?'请选择基准面或输入有效的分割平面。':'请选择平面并输入至少 0.001 毫米的移动量。');return;}
        Object.assign(edit,planar);
      }
      if(edit.deltaMetres && Math.hypot(...edit.deltaMetres)<0.000001){error('请输入移动距离。');return;}
      var controls=[body,operation,...inputs,...(shellMode||draftMode||multiOffsetMode?[face]:[]),...(replaceMode&&replaceTargetMode?[replaceTargetMode]:[]),
        ...(mergeMode?[...mergeTargets.querySelectorAll('button')]:[]),
        ...(finishMode?[...finishPanel.querySelectorAll('button')]:[]),...(bodySplitReadings?[...bodySplitReadings.querySelectorAll('button,select')]:[])];
      controls.forEach(input=>{input.disabled=true;});
      if(edgeMode)edgeEditor.setBusy(true);
      var viewport=state.stepViewport,saveButton=node('content').querySelector('[data-cad-save]:enabled');
      if(saveButton)saveButton.disabled=true;
      if(edit.deltaMetres)viewport?.previewMove(edit.deltaMetres);
      try{
        var request=openImportedStep(submit,{uri:data.uri,edit:edit,replaceSource:replaceMode?faceReplaceSource:undefined,
          replaceReference:replaceReferenceMode?currentReplaceReference():undefined,
          splitSource:splitMode?splitEditor.source():undefined,
          bodySplitSource:bodySplitMode?selected?.geometry:undefined,
          directionalSource:directionalMode?{face:faceCatalog.planes.get(edit.faceId),sketch:directionalProfile?profileEditor.currentSketch():undefined,
            target:edit.target?directionalTargets.current():undefined}:undefined,
          alignmentSource:alignmentMode?{...alignmentEditor.source(),bodies}:undefined,
          cylinderSplitSource:cylinderSplitMode?cylinderSplit.source():undefined,
          cylinderSource:diameterMode&&edit.axisRange?faceCatalog?.cylinders.get(edit.faceId):undefined,
          mergeSource:mergeMode?edit.faceIds.map(id=>faceCatalog.mergeFaces.get(id)):undefined,
          finishSources:finishMode?edit.faceIds.map(id=>faceCatalog.finishFaces.get(id)):undefined,
          setbackSources:pairedChamfer?chamferEditor.measurements():undefined,
          multiFaceView:multiOffsetMode?{mode:multiPushPullMode,faceId:multiFaceHandleId}:undefined,
          onDemand:stepEditRoute(edit.operation,data).onDemand},false);
        if(edit.operation==='rotate')syncRotation();
        if(edit.operation==='offset-face'||multiOffsetMode)syncFacePushPull(faceCatalog?.planes.get(face.value));
        if(splitMode||cylinderSplitMode||diameterMode&&cylinderRange||isSurfaceEdit())syncSubmit();
        await request;
      }
      finally{
        if(form.isConnected){
          viewport?.previewMove(null);
          controls.forEach(input=>{input.disabled=false;});
          if(edgeMode)edgeEditor.setBusy(false);
          if(saveButton?.isConnected)saveButton.disabled=false;
          if(edit.operation==='offset-face'||edit.operation==='edit-surface'||multiOffsetMode||splitMode||cylinderSplitMode||diameterMode&&cylinderRange||alignmentMode)syncSubmit();
        }
      }
    });
    form.addEventListener('keydown',function(event){
      if(event.key==='Enter' && event.target.matches('input')){event.preventDefault();submit.click();}
    });
    node('content').append(form);
    state.stepViewport=mountStepViewport(img,mesh,data,bodies,showImage,function(id,faceNumber,edgeId,event){
      if(state.importedStep!==data||submit.hasAttribute('aria-busy'))return;
      if(acceptNormalPick(id,faceNumber,event?.surface))return;
      if(!precise.hidden&&isFaceDistance()&&faceDistance.pick(id,faceNumber))return;
      if(splitEditor?.acceptPick(id,faceNumber,event?.surface)||cylinderSplit?.acceptPick(id,faceNumber,event?.surface)
        ||cylinderRange?.acceptPick(id,faceNumber,event?.surface))return;
      if(!precise.hidden&&isReferenceFaceReplace()&&faceReplaceSource){chooseReferencePlane(id,faceNumber);return;}
      if(!precise.hidden&&isDirectionalTarget()&&faceCatalog?.planes.has(face.value)){directionalTargets.pick(id,faceNumber);return;}
      if(!precise.hidden&&isFaceAlignment()&&id!==selected?.id&&faceCatalog?.planes.has(face.value)){alignmentEditor.pick(id,faceNumber);return;}
      if(!precise.hidden&&isBodySplitReference()&&body.value&&body.value!==id){
        faceStatus.textContent='请在当前实体上选择基准面。可从实体列表切换。';notifySize();return;
      }
      if(!precise.hidden&&isFaceMerge()&&openedFaces.size&&body.value!==id){
        faceStatus.textContent='待合并的面须属于同一实体。可从实体列表切换。';notifySize();return;
      }
      if(!precise.hidden&&isEdgeFinishEdit()&&openedFaces.size&&body.value!==id){
        faceStatus.textContent='过渡面须属于同一实体。可从实体列表切换。';notifySize();return;
      }
      if(!precise.hidden&&isMultiFaceOffset()&&openedFaces.size){
        if(body.value!==id){faceStatus.textContent='同一组平面需属于同一个实体。可从实体列表切换。';notifySize();return;}
        var hit='face-'+faceNumber;
        if(openedFaces.has(hit)&&!event?.shiftKey){
          cancelFaceContinuation();multiFaceHandleId=hit;faceStatus.textContent='';syncSubmit();notifySize();return;
        }
      }
      if(body.value!==id){viewSplitPiece=undefined;body.value=id;showBounds();}
      if(edgeId&&isEdgeEdit())edgeEditor?.toggle(edgeId);else chooseFace(faceNumber);
    },placeCut);
    if(!state.stepViewport)showImage(true);
    var workbenchContent=node('content'),workbenchFrame=img.closest('.step-viewport')||img;
    if(document.documentElement.dataset.stepWorkbench==='true'&&workbenchFrame?.parentElement===workbenchContent){
      var inspector=document.createElement('aside');inspector.className='step-web-inspector';inspector.setAttribute('aria-label','STEP 编辑属性');
      for(var child of [...workbenchContent.children])if(child!==workbenchFrame)inspector.append(child);
      workbenchContent.append(inspector);
    }
    showBounds();showFields();
    var continuation=faceContinuation();
    if(continuation)faceCatalog.continuation=continuation;
    if(continuation||previous||currentRestoredEdges()||isFaceSplit()&&splitFaceIds.length&&continuedBody===body.value&&!selectionRequired)showPrecise(true);
  }
  function formatStepNumber(value){return new Intl.NumberFormat('zh-CN',{maximumSignificantDigits:7}).format(value);}
  function stepViewportArgs(args){
    var input={...args,presentation:'app-viewport'};
    if(supportsStepViewportGzip())input.viewportEncoding='${STEP_VIEWPORT_DELTA_ENCODING}';
    return input;
  }
  function stepJobLabel(args) {
    return args.reopen?'正在恢复编辑…':args.edit?(['move','rotate'].includes(args.edit.operation)?'正在校验 STEP…':'正在生成预览…'):'正在打开模型…';
  }
  async function waitForStepJob(button,args,current,job) {
    var base=stepViewportArgs({uri:args.uri});
    var nativeTool=args.reopen?'cedge_open_saved_cad':stepEditRoute(args.edit?.operation).name,onDemand=args.onDemand===true;
    var profile=stepHasProfile(args.edit),profileSha256=profile?await stepProfileDigest(args.edit):undefined;
    function matchesProfile(edit){
      if(!profile)return args.edit?.operation!=='extrude-directional'||edit.profileSha256===undefined;
      if(!edit.profileSha256)return false;
      if(profileSha256&&edit.profileSha256!==profileSha256)return false;
      profileSha256=edit.profileSha256;
      return true;
    }
    var output=await waitForPanelJob({tool:onDemand?'${PLATFORM_MCP_EXECUTE_TOOL}':nativeTool,button,current,job,pending:stepJob,label:stepJobLabel(args),
      input:previous=>{
        var input=previous?{...base,jobId:previous.jobId}:{...base,defer:true,...(args.edit?{edit:args.edit}:{})};
        return onDemand?{name:nativeTool,arguments:input}:input;
      },
      matches:(next,previous)=>next.uri===args.uri&&(!previous||next.jobId===previous.jobId)
        &&Boolean(next.reopen)===Boolean(args.reopen)&&Boolean(next.edit)===Boolean(args.edit)
        &&(!args.edit||['bodyId','stepSha256','runtimeSha256','operation','deltaMetres','originMetres','sizeMetres','axis','angleDegrees','pivotMetres',
          'pointMetres','normal','keepSide','faceId','distanceMetres','edgeIds','radiusMetres','includeTangentChain','faceIds','thicknessMetres','direction','diameterMetres',
           'extent','referenceDirection','centersMetres','seat','neutralFaceId','preserveFillets','preserveFacetLayout','finish','sizeMetres','controlMoves','normalPull','preserveTangency'].every(field=>JSON.stringify(next.edit[field])===JSON.stringify(args.edit[field])))
        &&(args.edit?.operation!=='offset-faces'||(next.edit.faces.length===args.edit.faces.length&&next.edit.faces.every((item,index)=>
          item.faceId===args.edit.faces[index].faceId&&item.distanceMetres===args.edit.faces[index].distanceMetres)))
        &&(args.edit?.operation!=='replace-face'||sameStepFaceReplaceTarget(args.edit.targetPlane,next.edit.targetPlane))
        &&(args.edit?.operation!=='extrude-directional'||sameStepExtrusionTarget(args.edit.target,next.edit.target))
        &&(args.edit?.operation!=='align-body-to-face'||sameStepAlignmentDraft(args.edit,next.edit))
        &&(args.edit?.operation!=='resize-edge-finish'||sameStepChamferSetbackDraft(args.edit.setbacks,next.edit.setbacks))
        &&(args.edit?.operation!=='split-face'||(args.edit.cylinder?sameStepCylinderSplitDraft(next.edit.cylinder,args.edit.cylinder):
          !next.edit.cylinder&&sameStepSplitDraft(next.edit,args.edit)))
        &&(args.edit?.operation!=='resize-cylinder'||sameStepCylinderAxisRange(next.edit.axisRange,args.edit.axisRange))
        &&matchesProfile(next.edit),
      mismatch:'STEP 任务与当前操作不一致，请重试。',timeout:'暂时无法取回 STEP 预览，请重试当前操作。'});
    return {result:output?.result,profileSha256};
  }
  async function stepProfileDigest(edit){
    if(edit.profileSha256)return edit.profileSha256;
    if(!edit.profile||!globalThis.crypto?.subtle)return;
    function canonical(item){
      if(Array.isArray(item))return item.map(canonical);
      if(item&&typeof item==='object')return Object.fromEntries(Object.keys(item).sort().map(key=>[key,canonical(item[key])]));
      return item;
    }
    var bytes=new TextEncoder().encode(JSON.stringify(canonical(edit.profile)));
    var hash=await crypto.subtle.digest('SHA-256',bytes);
    return Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');
  }
  function resumeStepJob(job) {
    if(state.stepRequest||state.reopenRequest)return;
    if(!canCall()){error('正在生成 STEP 预览，可在对话中查看进度。');return;}
    var button=document.createElement('button');button.type='button';button.className='file-preview-button';
    button.textContent=job.edit?'重试修改':'重试打开';
    if(state.cadFile)node('content').append(button);else node('content').replaceChildren(button);
    var args={uri:job.uri,edit:job.edit,reopen:job.reopen,onDemand:stepEditRoute(job.edit?.operation,job).onDemand};
    button.addEventListener('click',function(){
      void openImportedStep(button,args,false,stepHasProfile(job.edit)?job:undefined);
    });
    void openImportedStep(button,args,false,job);
  }
  async function openImportedStep(button,args,fromWorkspace,job) {
    if(!canCall() || state.stepRequest || state.reopenRequest || state.saveRequest || !button?.isConnected)return;
    var active={generation:state.generation,edit:args.edit,multiFaceView:args.multiFaceView};state.stepRequest=active;
    var label=button.textContent;button.disabled=true;button.setAttribute('aria-busy','true');
    button.textContent=stepJobLabel(args);clearError();notifySize();
    try{
      var current=()=>!disposed&&active.generation===state.generation&&button.isConnected;
      var {result,profileSha256}=await waitForStepJob(button,args,current,job);
      if(disposed || active.generation!==state.generation || !button.isConnected)return;
      var data=stepResult(result);
      if(result?.isError || data?.kind!=='foundry_cad_step_preview' || data.ok!==true
        || (args.reopen&&result?._meta?.['cedge/cadSavedOrigin']?.file?.uri!==args.uri)
        || (args.edit?data.revision?.sourceStepSha256!==args.edit.stepSha256||data.revision?.bodyId!==args.edit.bodyId
          ||data.revision?.operation!==args.edit.operation||data.nativeRuntimeSha256!==args.edit.runtimeSha256
          ||(args.edit.operation==='resize-cylinder'&&(data.revision.sourceFaceId!==args.edit.faceId||data.revision.diameterMetres!==args.edit.diameterMetres
            ||(args.edit.axisRange?data.stepCylinderRangeEdits!==true||!matchesStepCylinderRangeReadback(args.edit,data.revision,args.cylinderSource)
              :data.revision.sourceAxisStartMetres!==undefined||data.revision.sourceAxisEndMetres!==undefined)))
          ||(args.edit.operation==='drill-holes'&&(data.revision.sourceFaceId!==args.edit.faceId
            ||!Array.isArray(data.revision.holes)||data.revision.holes.length!==(args.edit.centersMetres?.length??1)))
          ||(args.edit.operation==='heal-hole'&&!matchesStepHoleHealReadback(args.edit.faceId,data.revision,data.stepHoleHealCurvedOpenings))
          ||(args.edit.operation==='replace-face'&&(args.edit.targetPlane.reference&&data.stepFaceReplaceReferenceEdits!==true
            ||!matchesStepFaceReplaceReadback(args.edit,data.revision,args.replaceSource,args.replaceReference)))
          ||(args.edit.operation==='split-face'&&(args.edit.cylinder
            ?data.stepFaceSplitCylinderEdits!==true||data.revision.faceSplit!==undefined||!readStepCylinderSplitReceipt(data.revision,args.edit,args.cylinderSplitSource)
            :data.revision.cylinderSplit!==undefined||args.edit.profile&&data.stepFaceSplitProfileEdits!==true
              ||!matchesStepFaceSplitReadback(args.edit,data.revision,args.splitSource)))
          ||(args.edit.operation==='split-body-plane'&&(data.stepBodySplitEdits!==true||data.revision.resultBodyId!==undefined
            ||!matchesStepBodySplitReadback(args.edit,data.revision,data.bodies,args.bodySplitSource)))
          ||(args.edit.operation==='extrude-directional'&&(data.stepDirectionalExtrusionEdits!==true
            ||args.edit.target&&data.stepExtrusionToPlaneEdits!==true
            ||data.revision.directionalExtrusion?.endOutwardNormal!==undefined&&data.stepExtrusionToInclinedPlaneEdits!==true
            ||!matchesStepDirectionalReadback(args.edit,data.revision,args.directionalSource,profileSha256)))
          ||(args.edit.operation==='align-body-to-face'&&(data.stepFaceAlignmentEdits!==true
            ||args.edit.clockingDegrees!==undefined&&data.stepFaceAlignmentClockingEdits!==true
            ||!matchesStepAlignmentReadback(args.edit,data.revision,args.alignmentSource,data.bodies)))
          ||(args.edit.operation==='merge-faces'&&(data.stepFaceMergeEdits!==true||!matchesStepFaceMergeReadback(args.edit,data.revision,args.mergeSource)))
          ||(args.edit.operation==='remove-edge-finish'&&(data.stepEdgeFinishRemovalEdits!==true
            ||!matchesStepEdgeFinishRemovalReadback(args.edit,data.revision,args.finishSources)))
          ||(args.edit.operation==='resize-edge-finish'&&(data.stepEdgeFinishResizeEdits!==true
            ||args.edit.setbacks&&data.stepChamferSetbackEdits!==true
            ||!matchesStepEdgeFinishResizeReadback(args.edit,data.revision,args.finishSources,args.setbackSources)))
           ||(args.edit.operation==='draft-faces'&&(data.revision.draft?.neutral?.sourceFaceId!==args.edit.neutralFaceId
             ||!args.edit.faceIds.every(id=>data.revision.draft.faces?.some(face=>face.sourceFaceId===id&&Math.abs(face.angleDegrees-args.edit.angleDegrees)<=1e-5))))
           ||(args.edit.operation==='offset-face'&&(data.revision.faceOffset?.sourceFaceId!==args.edit.faceId
             ||!Number.isFinite(data.revision.faceOffset.distanceMetres)||Math.abs(data.revision.faceOffset.distanceMetres-args.edit.distanceMetres)>1e-8
             ||Boolean(data.revision.faceOffset.filletRadiiMetres?.length)!==(args.edit.preserveFillets===true)
             ||Boolean(data.revision.faceOffset.facetAdjustment)!==(args.edit.preserveFacetLayout===true)))
          ||(args.edit.operation==='offset-faces'&&!matchesStepMultiFaceOffsetReadback(args.edit.faces,data.revision.faceOffsets))
          ||(args.edit.operation==='edit-surface'&&(data.stepSurfaceEdits!==true
            ||args.edit.preserveTangency&&data.stepToroidalTangencyEdits!==true||!matchesStepSurfaceReadback(args.edit,data.revision.surfaceEdit)))
          ||(args.edit.operation==='extrude-profile'&&(data.revision.sourceFaceId!==args.edit.faceId||data.revision.extent!==args.edit.extent
            ||!(/^[a-f0-9]{64}$/u.test(data.revision.profileSha256 || ''))||(profileSha256&&data.revision.profileSha256!==profileSha256))):data.uri!==args.uri))
        throw new Error(result?.content?.find(item=>item.type==='text')?.text || 'STEP 还未生成预览，请重试。');
      if(fromWorkspace){collapseDrawingPreview();state.workspaceCad=true;}
      try{acceptCadFile(result);}catch(problem){if(fromWorkspace)state.workspaceCad=false;throw problem;}
      ++state.generation;document.documentElement.dataset.view='cad-file';notifySize();
    }catch(problem){
      if(!disposed && active.generation===state.generation && button.isConnected){
        button.disabled=false;button.removeAttribute('aria-busy');button.textContent=label;
        error(problem.message || 'STEP 还未生成预览，请重试。');notifySize();
      }
    }finally{if(state.stepRequest===active)state.stepRequest=null;}
  }
`;
