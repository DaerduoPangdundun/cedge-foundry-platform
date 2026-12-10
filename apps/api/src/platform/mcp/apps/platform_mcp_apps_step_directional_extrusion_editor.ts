import {CAD_STEP_DIRECTIONAL_EXTRUSION_MIN_METRES} from "#shared/cad-profile";
import {CAD_IMPORTED_STEP_FACE_MAX_OFFSET,CAD_IMPORTED_STEP_FACE_PAGE_SIZE} from "#shared/cad-model-preview";
import {CAD_IMPORTED_STEP_BODY_ID} from "../../cad/modeling/cad_modeling_contract.js";

export const stepDirectionalExtrusionEditorScript=String.raw`
  var stepDirectionalMinMetres=${CAD_STEP_DIRECTIONAL_EXTRUSION_MIN_METRES},stepDirectionalPositionTolerance=1e-8;
  function stepDirectionalVector(value){
    return stepPlaneVector(value)&&value.every(coordinate=>Math.abs(coordinate)<=100000);
  }
  function validStepExtrusionTarget(target,bodyId,faceId){
    return typeof target?.bodyId==='string'&&${CAD_IMPORTED_STEP_BODY_ID}.test(target.bodyId)&&isStepFaceId(target.faceId)
      &&(target.bodyId!==bodyId||target.faceId!==faceId)
      &&(target.direction===undefined||stepDirectionalVector(target.direction)&&Math.hypot(...target.direction)>=1e-9);
  }
  function sameStepExtrusionTarget(first,second){
    if(first===undefined||second===undefined)return first===second;
    return first.bodyId===second.bodyId&&first.faceId===second.faceId
      &&(first.direction===undefined||second.direction===undefined?first.direction===second.direction
        :first.direction.every((value,axis)=>value===second.direction[axis]));
  }
  function stepExtrusionParallel(first,second){return stepPlaneCrossLength(first,second)<=1e-7;}
  function stepExtrusionToPlaneDelta(base,normal,plane,direction,allowInclined=false){
    if(!allowInclined&&!stepExtrusionParallel(normal,plane.normal))return null;
    var axis=direction||normal,length=Math.hypot(...axis);
    if(length<1e-9)return null;
    var unit=axis.map(value=>value/length);
    var projection=stepPlaneDot(unit,plane.normal);
    if(Math.abs(projection)<=1e-12)return null;
    var travel=stepPlaneDot(splitVector(plane.pointMetres,base),plane.normal)/projection;
    if(direction&&travel<=0)return null;
    var delta=unit.map(value=>value*travel);
    return stepDirectionalVector(delta)?delta:null;
  }
  function stepHasProfile(edit){
    return edit?.operation==='extrude-profile'||edit?.operation==='extrude-directional'
      &&(edit.profile!==undefined||edit.profileSha256!==undefined);
  }
  function validDirectionalStepPending(edit){
    if(!isStepFaceId(edit.faceId)||edit.profile!==undefined)return false;
    if(edit.target!==undefined?edit.deltaMetres!==undefined||!validStepExtrusionTarget(edit.target,edit.bodyId,edit.faceId)
      :!stepDirectionalVector(edit.deltaMetres)||Math.hypot(...edit.deltaMetres)<stepDirectionalMinMetres)return false;
    if(edit.profileSha256===undefined)return edit.originMetres===undefined&&edit.referenceDirection===undefined;
    return /^[a-f0-9]{64}$/u.test(edit.profileSha256||'')
      &&(edit.originMetres===undefined||stepDirectionalVector(edit.originMetres))
      &&(edit.referenceDirection===undefined||stepDirectionalVector(edit.referenceDirection)&&Math.hypot(...edit.referenceDirection)>=1e-9);
  }
  function stepDirectionalAreaMatches(actual,expected){
    return Math.abs(actual-expected)<=Math.max(1e-14,expected*1e-6);
  }
  function stepDirectionalVectorMatches(actual,expected,tolerance=stepDirectionalPositionTolerance){
    return Math.hypot(...splitVector(actual,expected))<=tolerance;
  }
  function stepDirectionalDepthUsable(depth,delta){
    return Math.abs(depth)+Number.EPSILON*Math.max(1,Math.hypot(...delta))*4>=stepDirectionalMinMetres;
  }
  function stepDirectionalCenterInBounds(point,bounds){
    return point.every((value,index)=>value>=bounds[index]-stepDirectionalPositionTolerance
      &&value<=bounds[index+3]+stepDirectionalPositionTolerance);
  }
  function validStepDirectionalReadback(value,revision){
    if(!isStepFaceId(value?.sourceFaceId)||!isStepFaceId(value.resultFaceId)||!['face','profile'].includes(value.sourceKind)
      ||!stepDirectionalVector(value.deltaMetres)||![value.baseCenterMetres,value.endCenterMetres].every(stepPlaneVector)
      ||!stepPlaneVector(value.outwardNormal)||Math.abs(Math.hypot(...value.outwardNormal)-1)>1e-7||!Number.isFinite(value.baseAreaM2)||value.baseAreaM2<=0
      ||!Number.isFinite(value.signedDepthMetres)||!stepDirectionalVectorMatches(splitVector(value.endCenterMetres,value.baseCenterMetres),value.deltaMetres))return false;
    var target=value.target;
    if(target!==undefined&&(!validStepExtrusionTarget(target)||target.direction!==undefined||!stepPlaneVector(target.pointMetres)
      ||!stepPlaneVector(target.normal)||Math.abs(Math.hypot(...target.normal)-1)>1e-7
      ||Math.abs(stepPlaneDot(splitVector(value.endCenterMetres,target.pointMetres),target.normal))>stepDirectionalPositionTolerance))return false;
    var measuredDepth=stepPlaneDot(value.deltaMetres,value.outwardNormal);
    if(!stepDirectionalDepthUsable(value.signedDepthMetres,value.deltaMetres)
      ||Math.sign(measuredDepth)!==Math.sign(value.signedDepthMetres)
      ||Math.abs(measuredDepth-value.signedDepthMetres)>stepDirectionalPositionTolerance)return false;
    if(target&&!stepExtrusionParallel(target.normal,value.outwardNormal)){
      if(!stepPlaneVector(value.endOutwardNormal)||Math.abs(Math.hypot(...value.endOutwardNormal)-1)>1e-7
        ||!stepExtrusionParallel(target.normal,value.endOutwardNormal)||!Number.isFinite(value.endAreaM2)||value.endAreaM2<=0)return false;
      var targetDepth=stepPlaneDot(value.deltaMetres,target.normal);
      var expectedArea=value.baseAreaM2*Math.abs(measuredDepth/targetDepth);
      if(Math.sign(stepPlaneDot(value.deltaMetres,value.endOutwardNormal))!==Math.sign(measuredDepth)
        ||!Number.isFinite(expectedArea)||!stepDirectionalAreaMatches(value.endAreaM2,expectedArea))return false;
    }else if(value.endOutwardNormal!==undefined||value.endAreaM2!==undefined)return false;
    var {before,after}=revision,{addedVolumeM3:added,removedVolumeM3:removed}=value;
    if(!validStepMeasuredGeometry(before,1)||!validStepMeasuredGeometry(after,1)
      ||!stepDirectionalCenterInBounds(value.baseCenterMetres,before.boundsMetres)||!stepDirectionalCenterInBounds(value.endCenterMetres,after.boundsMetres)
      ||Math.sign(after.volumeM3-before.volumeM3)!==Math.sign(measuredDepth)
      ||(measuredDepth>0?removed!==0||!Number.isFinite(added)||added<=0:added!==0||!Number.isFinite(removed)||removed<=0))return false;
    var amount=added+removed,tolerance=Math.max(1e-14,amount*1e-5),sweep=value.baseAreaM2*Math.abs(value.signedDepthMetres);
    var outer=measuredDepth>0?after.boundsMetres:before.boundsMetres,inner=measuredDepth>0?before.boundsMetres:after.boundsMetres;
    return Number.isFinite(sweep)&&amount<=sweep+Math.max(1e-14,sweep*1e-5)
      &&inner.every((bound,index)=>index<3?bound>=outer[index]-stepDirectionalPositionTolerance:bound<=outer[index]+stepDirectionalPositionTolerance)
      &&added<=after.volumeM3+tolerance&&removed<=before.volumeM3+tolerance&&Math.abs(after.volumeM3-before.volumeM3-(added-removed))<=tolerance;
  }
  function matchesStepDirectionalReadback(edit,revision,original,profileSha256){
    var readback=revision.directionalExtrusion,profile=stepHasProfile(edit);
    if(!validStepDirectionalReadback(readback,revision)||(revision.resultBodyId!==undefined&&revision.resultBodyId!==edit.bodyId)||readback.sourceFaceId!==edit.faceId
      ||(readback.sourceKind==='profile')!==profile)return false;
    if(edit.target){
      var target=readback.target,reference=original?.target;
      if(!target||!validStepExtrusionTarget(target,edit.bodyId,edit.faceId)||target.bodyId!==edit.target.bodyId||target.faceId!==edit.target.faceId
        ||reference&&(!stepExtrusionParallel(target.normal,reference.outwardNormal)
          ||[target.pointMetres,readback.endCenterMetres].some(point=>
            Math.abs(stepPlaneDot(splitVector(point,reference.centerMetres),reference.outwardNormal))>stepDirectionalPositionTolerance)))return false;
      var direction=edit.target.direction||readback.outwardNormal,length=Math.hypot(...direction),axis=direction.map(value=>value/length);
      var travel=stepPlaneDot(readback.deltaMetres,axis);
      if(edit.target.direction&&travel<=0||!stepDirectionalVectorMatches(readback.deltaMetres,axis.map(value=>travel*value)))return false;
    }else if(readback.target!==undefined||!stepDirectionalVectorMatches(readback.deltaMetres,edit.deltaMetres))return false;
    if(profile?!(/^[a-f0-9]{64}$/u.test(revision.profileSha256||''))||profileSha256&&revision.profileSha256!==profileSha256
      :revision.profileSha256!==undefined)return false;
    if(!original)return true;
    var {face,sketch}=original;
    if(!stepDirectionalVectorMatches(readback.outwardNormal,face.outwardNormal,1e-7)
      ||Math.abs(stepPlaneDot(splitVector(readback.baseCenterMetres,face.centerMetres),face.outwardNormal))>stepDirectionalPositionTolerance)return false;
    var witness=profile?(sketch&&{centerMetres:sketch.originMetres,areaM2:sketch.areaM2}):face;
    return !witness||stepDirectionalVectorMatches(readback.baseCenterMetres,witness.centerMetres)&&stepDirectionalAreaMatches(readback.baseAreaM2,witness.areaM2);
  }
  function matchesStepDirectionalCap(face,expected){
    return !!face&&stepDirectionalVectorMatches(face.centerMetres,expected.endCenterMetres)
      &&stepDirectionalVectorMatches(face.outwardNormal,expected.endOutwardNormal??expected.outwardNormal,1e-7)
      &&stepDirectionalAreaMatches(face.areaM2,expected.endAreaM2??expected.baseAreaM2);
  }
  function createStepPlanarTargetPicker(panel,data,bodies,readPage,onChange,allowInclined,otherBodiesOnly=false){
    var prefix=otherBodiesOnly?'#step-alignment-target':'#step-directional-target';
    var body=panel.querySelector(prefix+'-body'),face=panel.querySelector(prefix+'-face');
    var status=panel.querySelector(prefix+'-status'),more=panel.querySelector(prefix+'-more');
    var catalog,source,sourceBody,pageSize=${CAD_IMPORTED_STEP_FACE_PAGE_SIZE};
    var prompt=new Option('请选择目标实体','');prompt.disabled=true;body.replaceChildren(prompt);
    for(var item of bodies)body.add(new Option('实体 '+item.id.slice(5),item.id));
    function allowedBody(id){return (!otherBodiesOnly||id!==sourceBody)&&bodies.some(item=>item.id===id);}
    function note(message){status.hidden=!message;status.textContent=message;}
    function active(page){return panel.isConnected&&state.importedStep===data&&source&&catalog===page;}
    function ordinalOffset(id){return Math.floor((Number(id.slice(5))-1)/pageSize)*pageSize;}
    function showPages(){
      more.hidden=!catalog||catalog.loading||catalog.retry===undefined&&(catalog.next===undefined||catalog.next>${CAD_IMPORTED_STEP_FACE_MAX_OFFSET});
      more.textContent=catalog?.retry===undefined?'加载目标平面下一页':'重新读取目标平面';
      face.disabled=face.options.length<=1;
    }
    function setBody(bodyId){
      if(catalog?.bodyId===bodyId)return;
      catalog=bodyId?{bodyId,planes:new Map(),pages:new Map(),next:0}:undefined;
      body.value=bodyId;
      var initial=new Option(allowInclined?'请选择目标平面':'请选择平行的目标面','');initial.disabled=true;
      face.replaceChildren(initial);face.value='';showPages();note('');
    }
    function selectIntent(page){
      var intended=page.intent;
      if(!intended)return;
      var candidate=page.planes.get(intended.id);
      if(candidate){
        page.intent=undefined;
        if(intended.expected&&!matchesStepAlignmentPlane(candidate,intended.expected.centerMetres,intended.expected.outwardNormal)){
          note('无法核对已保存的基准平面，请从当前模型重新选择。');return;
        }
        face.value=intended.id;note('');return;
      }
      var offset=ordinalOffset(intended.id);
      if(offset>${CAD_IMPORTED_STEP_FACE_MAX_OFFSET}||page.pages.has(offset)){
        page.intent=undefined;note(allowInclined?'请选择另一张平面。':'请选择与底面平行的另一平面。');return;
      }
      if(!page.loading)void load(page,offset);
    }
    async function load(page,offset){
      if(!active(page)||page.loading||offset===undefined||offset>${CAD_IMPORTED_STEP_FACE_MAX_OFFSET}||page.pages.has(offset))return;
      page.loading=true;page.retry=undefined;showPages();note('正在读取目标平面…');onChange();
      try{
        var reply=await readPage({bodyId:page.bodyId,stepSha256:data.stepSha256,runtimeSha256:data.nativeRuntimeSha256,offset,limit:pageSize});
        if(!active(page))return;
        for(var item of reply.faces){
          if(!isStepFaceId(item?.id)||ordinalOffset(item.id)!==offset||page.planes.has(item.id)
            ||!stepPlaneVector(item.centerMetres)||!stepUnitDirection(item.outwardNormal)
            ||(item.surface!==undefined&&item.surface!=='plane')||!allowInclined&&!stepExtrusionParallel(source.outwardNormal,item.outwardNormal)
            ||(page.bodyId===sourceBody&&item.id===source.id))continue;
          page.planes.set(item.id,{...item,bodyId:page.bodyId});
          face.add(new Option('面 '+item.id.slice(5)+' · 中心 ('+item.centerMetres.map(value=>formatStepNumber(value*1000)).join(', ')+') mm',item.id));
        }
        page.pages.set(offset,reply.nextOffset);
        while(page.next!==undefined&&page.pages.has(page.next))page.next=page.pages.get(page.next);
        note(!page.planes.size&&page.next===undefined?(allowInclined?'这个实体没有可选的目标平面。':'这个实体没有可选的平行面。'):'');
      }catch{
        if(active(page)){page.retry=offset;note('暂时无法读取目标平面。');}
      }finally{
        page.loading=false;
        if(active(page)){
          if(page.retry===undefined)selectIntent(page);
          showPages();onChange();
        }
      }
    }
    body.addEventListener('change',function(){
      setBody(allowedBody(body.value)?body.value:'');onChange();
      if(catalog)void load(catalog,catalog.next);
    });
    face.addEventListener('change',function(){if(catalog)catalog.intent=undefined;note('');onChange();});
    more.addEventListener('click',()=>{if(catalog)void load(catalog,catalog.retry??catalog.next);});
    return {
      update:function(active,basePlane,bodyId){
        var next=active?basePlane:undefined;
        if(source===next&&sourceBody===bodyId)return;
        source=next;sourceBody=bodyId;setBody('');
        if(otherBodiesOnly)for(var option of body.options)if(option.value)option.disabled=option.value===bodyId;
        body.disabled=!source;
      },
      pick:function(bodyId,number,expected){
        if(!source)return;
        var id='face-'+number;
        if(!allowedBody(bodyId)||!isStepFaceId(id)){
          if(catalog)catalog.intent=undefined;
          face.value='';note(allowInclined?'请点选一个目标平面。':'请点选与底面平行的目标面。');onChange();return;
        }
        setBody(bodyId);face.value='';catalog.intent={id,expected};selectIntent(catalog);onChange();
      },
      current:function(){return catalog?.planes.get(face.value);},
      controls:function(){return [body,face,more];}
    };
  }
`;
