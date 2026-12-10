import {CAD_IMPORTED_STEP_BODY_ID} from "#shared/cad-model-preview";

export const stepFaceAlignmentEditorScript=String.raw`
  var stepAlignmentPositionTolerance=1e-8,stepAlignmentNormalTolerance=1e-7,stepAlignmentRotationResolution=1e-12,stepAlignmentMaxGap=100000;
  function stepFaceAlignmentFields(clocking){
    return '<div id="step-face-alignment" hidden><div class="step-fields">'
      +'<div><label for="step-alignment-target-body">基准实体</label><select id="step-alignment-target-body" disabled></select></div>'
      +'<div><label for="step-alignment-target-face">基准平面</label><select id="step-alignment-target-face" disabled></select></div></div>'
      +'<p class="subtle">选定待对齐平面后，也可在模型上点选另一实体的基准平面。</p>'
      +'<p class="subtle" id="step-alignment-target-status" role="status" hidden></p>'
      +'<button type="button" class="file-preview-button" id="step-alignment-target-more" hidden>加载基准平面下一页</button>'
      +'<div class="step-fields"><div><label for="step-alignment-orientation">两个面的朝向</label>'
      +'<select id="step-alignment-orientation"><option value="opposed">相向</option><option value="same">同向</option></select></div>'
      +'<div><label for="step-alignment-placement">平面内位置</label><select id="step-alignment-placement">'
      +'<option value="project">保留横向位置</option><option value="center">两个面中心对齐</option></select></div></div>'
      +'<label for="step-alignment-gap">间隙（毫米）</label><input id="step-alignment-gap" type="number" required step="any" min="'
      +(-stepAlignmentMaxGap*1000)+'" max="'+(stepAlignmentMaxGap*1000)+'" value="0" aria-describedby="step-alignment-gap-help">'
      +'<p class="subtle" id="step-alignment-gap-help">正值沿基准面外法向留间隙，负值沿反方向移动。</p>'
      +(clocking?'<label for="step-alignment-clocking">面内旋转（度）</label><input id="step-alignment-clocking" type="number" step="any" min="-180" max="180" value="0" aria-describedby="step-alignment-clocking-help">'
        +'<p class="subtle" id="step-alignment-clocking-help">以基准面外法向为轴，按右手方向旋转为正。</p>':'')
      +'<p class="subtle" id="step-alignment-status" role="status" hidden></p></div>';
  }
  function stepAlignmentTarget(value){
    return !!value&&Object.keys(value).length===2&&typeof value.bodyId==='string'&&${CAD_IMPORTED_STEP_BODY_ID}.test(value.bodyId)&&isStepFaceId(value.faceId);
  }
  function sameStepAlignmentTarget(first,second){return first?.bodyId===second?.bodyId&&first?.faceId===second?.faceId;}
  function validStepAlignmentModes(value){
    return ['opposed','same'].includes(value.orientation)&&['project','center'].includes(value.placement)
      &&Number.isFinite(value.gapMetres)&&Math.abs(value.gapMetres)<=stepAlignmentMaxGap;
  }
  function stepAlignmentClockingDegrees(value){return Number.isFinite(value)&&Math.abs(value)<=180;}
  function validStepAlignmentDraft(edit){
    return edit?.operation==='align-body-to-face'&&isStepFaceId(edit.faceId)&&stepAlignmentTarget(edit.target)
      &&edit.target.bodyId!==edit.bodyId&&validStepAlignmentModes(edit)
      &&(edit.clockingDegrees===undefined||stepAlignmentClockingDegrees(edit.clockingDegrees)&&edit.clockingDegrees!==0);
  }
  function sameStepAlignmentDraft(expected,actual){
    return validStepAlignmentDraft(actual)&&sameStepAlignmentTarget(expected.target,actual.target)
      &&expected.orientation===actual.orientation&&expected.placement===actual.placement&&expected.gapMetres===actual.gapMetres
      &&expected.clockingDegrees===actual.clockingDegrees;
  }
  function stepAlignmentCenter(before,center,normal,placement,gap){
    if(placement==='center')return center.map((point,axis)=>point+gap*normal[axis]);
    var travel=gap-stepPlaneDot(splitVector(before,center),normal);
    return before.map((point,axis)=>point+travel*normal[axis]);
  }
  function stepAlignmentNormal(target,orientation){return target.map(value=>orientation==='same'?value:-value);}
  function stepAlignmentVectorNear(first,second,tolerance){
    return stepPlaneVector(first)&&stepPlaneVector(second)&&Math.hypot(...splitVector(first,second))<=tolerance;
  }
  function matchesStepAlignmentPlane(face,center,normal){
    return stepAlignmentVectorNear(face?.centerMetres,center,stepAlignmentPositionTolerance)
      &&stepAlignmentVectorNear(face?.outwardNormal,normal,stepAlignmentNormalTolerance);
  }
  function sameStepAlignmentClockingDegrees(first,second){return Math.abs((first-second+540)%360-180)<=1e-6;}
  function validStepAlignmentClocking(value,axis,expected){
    if(!value||Object.keys(value).length!==3||!stepAlignmentClockingDegrees(value.degrees)
      ||!stepUnitDirection(value.baseDirection)||!stepUnitDirection(value.resultDirection))return false;
    var base=value.baseDirection,result=value.resultDirection;
    if(Math.abs(stepPlaneDot(base,axis))>stepAlignmentNormalTolerance||Math.abs(stepPlaneDot(result,axis))>stepAlignmentNormalTolerance)return false;
    var [x,y,z]=base,[u,v,w]=result;
    var signedSine=stepPlaneDot([y*w-z*v,z*u-x*w,x*v-y*u],axis);
    var degrees=Math.atan2(signedSine,stepPlaneDot(base,result))*180/Math.PI;
    return sameStepAlignmentClockingDegrees(value.degrees,degrees)
      &&(expected===undefined||sameStepAlignmentClockingDegrees(expected,value.degrees)&&sameStepAlignmentClockingDegrees(expected,degrees));
  }
  function validStepAlignmentReadback(value,expectedClocking){
    if(!isStepFaceId(value?.sourceFaceId)||!isStepFaceId(value.resultFaceId)||!stepAlignmentTarget(value.target)
      ||!validStepAlignmentModes(value)||!Number.isFinite(value.rotationDegrees)||value.rotationDegrees<0||value.rotationDegrees>180
      ||![value.beforeCenterMetres,value.afterCenterMetres,value.targetCenterMetres].every(stepPlaneVector)
      ||![value.sourceOutwardNormal,value.resultOutwardNormal,value.targetOutwardNormal].every(stepUnitDirection)
      ||value.clocking!==undefined&&!validStepAlignmentClocking(value.clocking,value.targetOutwardNormal,expectedClocking))return false;
    var expectedCenter=stepAlignmentCenter(value.beforeCenterMetres,value.targetCenterMetres,value.targetOutwardNormal,value.placement,value.gapMetres);
    var expectedNormal=stepAlignmentNormal(value.targetOutwardNormal,value.orientation);
    var measuredRotation=Math.atan2(stepPlaneCrossLength(value.sourceOutwardNormal,value.resultOutwardNormal),
      stepPlaneDot(value.sourceOutwardNormal,value.resultOutwardNormal))*180/Math.PI;
    return stepAlignmentVectorNear(value.afterCenterMetres,expectedCenter,stepAlignmentPositionTolerance)
      &&stepAlignmentVectorNear(value.resultOutwardNormal,expectedNormal,stepAlignmentNormalTolerance)
      &&Math.abs(value.rotationDegrees-measuredRotation)<=1e-6;
  }
  function sameStepAlignmentGeometry(first,second){
    return validStepMeasuredGeometry(first,1)&&validStepMeasuredGeometry(second,1)
      &&Math.abs(first.volumeM3-second.volumeM3)<=Math.max(1e-12,first.volumeM3*1e-9)
      &&first.boundsMetres.every((bound,axis)=>Math.abs(bound-second.boundsMetres[axis])<=stepAlignmentPositionTolerance);
  }
  function stepAlignmentPointInBounds(point,geometry){
    return point.every((value,axis)=>value>=geometry.boundsMetres[axis]-stepAlignmentPositionTolerance
      &&value<=geometry.boundsMetres[axis+3]+stepAlignmentPositionTolerance);
  }
  function matchesStepAlignmentReadback(edit,revision,witness,bodies){
    var result=revision.faceAlignment,before=revision.before,after=revision.after;
    if(!validStepAlignmentDraft(edit)||!validStepAlignmentReadback(result,edit.clockingDegrees)||result.sourceFaceId!==edit.faceId
      ||!sameStepAlignmentTarget(edit.target,result.target)||result.orientation!==edit.orientation||result.placement!==edit.placement
      ||Math.abs(result.gapMetres-edit.gapMetres)>stepAlignmentPositionTolerance
      ||(edit.clockingDegrees===undefined)!==(result.clocking===undefined)
      ||revision.assemblyPreserved!==true||revision.resultBodyId!==undefined&&revision.resultBodyId!==edit.bodyId
      ||!validStepMeasuredGeometry(before,1)||!validStepMeasuredGeometry(after,1)||!Array.isArray(bodies))return false;
    var resultGeometry=bodies.find(item=>item.id===edit.bodyId)?.geometry,datum=bodies.find(item=>item.id===edit.target.bodyId)?.geometry;
    var expected=stepAlignmentCenter(result.beforeCenterMetres,result.targetCenterMetres,result.targetOutwardNormal,edit.placement,edit.gapMetres);
    if(!sameStepAlignmentGeometry(after,resultGeometry)||!validStepMeasuredGeometry(datum,1)
      ||Math.abs(before.volumeM3-after.volumeM3)>Math.max(1e-12,before.volumeM3*1e-9)
      ||!stepAlignmentPointInBounds(result.beforeCenterMetres,before)||!stepAlignmentPointInBounds(result.afterCenterMetres,after)
      ||!stepAlignmentPointInBounds(result.targetCenterMetres,datum)||!stepAlignmentVectorNear(result.afterCenterMetres,expected,stepAlignmentPositionTolerance))return false;
    if(witness?.bodies&&(witness.bodies.length!==bodies.length||!witness.bodies.every((body,index)=>
      body.id===bodies[index].id&&sameStepAlignmentGeometry(body.geometry,body.id===edit.bodyId?before:bodies[index].geometry))))return false;
    return (!witness?.source||matchesStepAlignmentPlane(witness.source,result.beforeCenterMetres,result.sourceOutwardNormal))
      &&(!witness?.target||matchesStepAlignmentPlane(witness.target,result.targetCenterMetres,result.targetOutwardNormal));
  }
  function renderStepAlignmentReadback(measurement){
    var element=document.createElement('p');element.className='step-preview-notice';element.setAttribute('role','status');
    element.setAttribute('data-step-face-alignment-result','');
    element.textContent='已按基准面对齐 · '+(measurement.clocking?'法向旋转 ':'旋转 ')+formatStepNumber(measurement.rotationDegrees)+'° · 实测间隙 '
      +formatStepNumber(measurement.gapMetres*1000||0)+' mm · '+(measurement.orientation==='opposed'?'相向':'同向');
    if(measurement.clocking){
      var clocking=document.createElement('span');clocking.setAttribute('data-step-alignment-clocking-result','');
      clocking.textContent='面内旋转 '+formatStepNumber(measurement.clocking.degrees||0)+'°';element.append(' · ',clocking);
    }
    return element;
  }
  function createStepFaceAlignmentEditor(panel,data,bodies,readPage,onChange){
    var orientation=panel.querySelector('#step-alignment-orientation'),placement=panel.querySelector('#step-alignment-placement');
    var gap=panel.querySelector('#step-alignment-gap'),status=panel.querySelector('#step-alignment-status');
    var clocking=panel.querySelector('#step-alignment-clocking');
    var picker=createStepPlanarTargetPicker(panel,data,bodies,readPage,onChange,true,true);
    var source,sourceBody;
    function proposal(){
      var target=picker.current();
      if(!source||!target||target.bodyId===sourceBody||!gap.validity.valid||clocking&&!clocking.validity.valid)return null;
      var degrees=clocking?.valueAsNumber||0;
      var edit={operation:'align-body-to-face',bodyId:sourceBody,faceId:source.id,target:{bodyId:target.bodyId,faceId:target.id},
        orientation:orientation.value,placement:placement.value,gapMetres:gap.valueAsNumber/1000||0,...(degrees?{clockingDegrees:degrees}:{})};
      return validStepAlignmentDraft(edit)?edit:null;
    }
    function alreadyAligned(edit,target){
      if(edit.clockingDegrees!==undefined)return false;
      var center=stepAlignmentCenter(source.centerMetres,target.centerMetres,target.outwardNormal,edit.placement,edit.gapMetres);
      var normal=stepAlignmentNormal(target.outwardNormal,edit.orientation);
      var rotation=Math.atan2(stepPlaneCrossLength(source.outwardNormal,normal),stepPlaneDot(source.outwardNormal,normal));
      return rotation<=stepAlignmentRotationResolution&&stepAlignmentVectorNear(source.centerMetres,center,stepAlignmentPositionTolerance);
    }
    orientation.addEventListener('change',onChange);placement.addEventListener('change',onChange);gap.addEventListener('input',onChange);
    clocking?.addEventListener('input',onChange);
    return {
      update:function(active,face,bodyId){
        source=active?face:undefined;sourceBody=bodyId;picker.update(active,face,bodyId);
        var edit=proposal(),unchanged=edit&&alreadyAligned(edit,picker.current());
        status.hidden=!unchanged;status.textContent=unchanged?'当前实体已符合所选朝向、位置和间隙。':'';
        return unchanged?null:edit;
      },
      currentEdit:function(){var edit=proposal();return edit&&!alreadyAligned(edit,picker.current())?edit:null;},
      currentTarget:picker.current,
      source:function(){return {source,target:picker.current()};},
      pick:picker.pick,
      controls:function(){return [...picker.controls(),orientation,placement,gap,...(clocking?[clocking]:[])];},
      useReadback:function(value){
        if(!value)return;
        orientation.value=value.orientation;placement.value=value.placement;gap.value=value.gapMetres*1000||0;
      }
    };
  }
`;
