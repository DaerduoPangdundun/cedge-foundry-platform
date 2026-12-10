import {CAD_IMPORTED_STEP_FACE_MAX_OFFSET,CAD_IMPORTED_STEP_FACE_PAGE_SIZE} from "#shared/cad-model-preview";
import {CAD_IMPORTED_STEP_FACE_DISTANCE_TOOL} from "../platform_mcp_cad_imported_step.js";
import {PLATFORM_MCP_EXECUTE_TOOL} from "../platform_mcp_discovery_contract.js";

export const stepFaceDistanceScript=String.raw`
  function stepFaceDistanceFields(){
    return '<div id="step-face-distance" hidden><div class="step-fields">'
      +'<div><label for="step-measure-second-body">第二个实体</label><select id="step-measure-second-body" disabled></select></div>'
      +'<div><label for="step-measure-second-face">第二个面</label><select id="step-measure-second-face" disabled><option>请先选择第一个面</option></select></div></div>'
      +'<p class="subtle">测量所选两面的最短距离。最近点使用世界坐标（XYZ，毫米）。</p>'
      +'<div class="step-actions"><button type="button" class="file-preview-button" data-step-measure-pick-second aria-pressed="false" hidden>在模型中点选第二个面</button>'
      +'<button type="button" class="file-preview-button" data-step-measure-second-more hidden>加载更多候选面</button>'
      +'<button type="button" class="file-preview-button" data-step-measure-face-distance disabled>测量面间距</button></div>'
      +'<p class="subtle" id="step-face-distance-status" role="status" hidden></p>'
      +'<div class="step-preview-notice" data-step-face-distance-result role="status" hidden><strong></strong><div></div><div></div>'
      +'<div data-step-face-angle hidden></div></div></div>';
  }
  function sameStepDistanceFace(first,second){return first?.bodyId===second?.bodyId&&first?.faceId===second?.faceId;}
  function validStepFaceAngle(angle,first,second){
    if(angle===undefined)return true;
    if(first.surface!=='plane'||second.surface!=='plane'||!angle||typeof angle!=='object'||Array.isArray(angle)||Object.keys(angle).length!==4
      ||!Number.isFinite(angle.degrees)||angle.degrees<0||angle.degrees>90||!Number.isFinite(angle.normalDegrees)
      ||angle.normalDegrees<0||angle.normalDegrees>180||!stepUnitDirection(angle.firstOutwardNormal)||!stepUnitDirection(angle.secondOutwardNormal))return false;
    var a=angle.firstOutwardNormal,b=angle.secondOutwardNormal;
    if(stepUnitDirection(first.outwardNormal)&&Math.hypot(...splitVector(a,first.outwardNormal))>1e-7
      ||stepUnitDirection(second.outwardNormal)&&Math.hypot(...splitVector(b,second.outwardNormal))>1e-7)return false;
    var cross=stepPlaneCrossLength(a,b),dot=stepPlaneDot(a,b),degrees=180/Math.PI;
    return Math.abs(angle.degrees-Math.atan2(cross,Math.abs(dot))*degrees)<=1e-7
      &&Math.abs(angle.normalDegrees-Math.atan2(cross,dot)*degrees)<=1e-7;
  }
  function validStepFaceDistance(value,query,first,second){
    if(value?.kind!=='foundry_cad_step_face_distance'||value.ok!==true||value.stepSha256!==query.stepSha256
      ||value.nativeRuntimeSha256!==query.runtimeSha256||!sameStepDistanceFace(value.first,query.first)||!sameStepDistanceFace(value.second,query.second)
      ||!stepPlaneVector(value.firstPointMetres)||!stepPlaneVector(value.secondPointMetres)
      ||!Number.isFinite(value.distanceMetres)||value.distanceMetres<0||!validStepFaceAngle(value.planeAngle,first,second))return false;
    var gap=Math.hypot(...splitVector(value.firstPointMetres,value.secondPointMetres)),reported=value.distanceMetres;
    if(!Number.isFinite(gap))return false;
    if(gap===0||reported===0)return gap===reported;
    var scale=Math.max(.001,gap,reported,...value.firstPointMetres.map(Math.abs),...value.secondPointMetres.map(Math.abs));
    return Math.abs(gap-reported)<=8*Number.EPSILON*scale;
  }
  function createStepFaceDistance(panel,data,bodies,readPage,onChange){
    var secondBody=panel.querySelector('#step-measure-second-body'),secondFace=panel.querySelector('#step-measure-second-face');
    var more=panel.querySelector('[data-step-measure-second-more]'),pick=panel.querySelector('[data-step-measure-pick-second]');
    var measure=panel.querySelector('[data-step-measure-face-distance]'),status=panel.querySelector('#step-face-distance-status');
    var result=panel.querySelector('[data-step-face-distance-result]'),[distance,witnessFirst,witnessSecond,angles]=result.children;
    var bodyIds=new Set(bodies.map(body=>body.id)),pageSize=${CAD_IMPORTED_STEP_FACE_PAGE_SIZE};
    var first,catalog,request,reading,picking=false,lastRead;
    var bodyPrompt=new Option('请先选择第一个面','');bodyPrompt.disabled=true;secondBody.replaceChildren(bodyPrompt);
    for(var body of bodies)secondBody.add(new Option('实体 '+body.id.slice(5),body.id));
    secondBody.value='';
    function note(message){status.textContent=message;status.hidden=!message;}
    function resetResult(){request=reading=undefined;result.hidden=true;angles.hidden=true;note('');}
    function isActive(page){return Boolean(first&&panel.isConnected&&!panel.hidden&&state.importedStep===data&&catalog===page);}
    function offsetFor(id){return Math.floor((Number(id.slice(5))-1)/pageSize)*pageSize;}
    function current(){return catalog?.faces.get(secondFace.value);}
    function blocked(){return Boolean(state.stepRequest||state.saveRequest||state.reopenRequest);}
    function show(){
      secondBody.disabled=!first;
      secondFace.disabled=secondFace.options.length<=1;
      more.hidden=!first||!catalog||Boolean(catalog.loading)
        ||catalog.retry===undefined&&(catalog.next===undefined||catalog.next>${CAD_IMPORTED_STEP_FACE_MAX_OFFSET});
      more.textContent=catalog?.retry===undefined?'加载更多候选面':'重新读取候选面';
      pick.hidden=!first||!state.stepViewport;
      pick.setAttribute('aria-pressed',String(picking));
      pick.textContent=picking?'取消点选第二个面':'在模型中点选第二个面';
      measure.disabled=!first||!current()||Boolean(request)||blocked();
    }
    function fillFaces(selected=''){
      var prompt=new Option(first?'请选择第二个面':'请先选择第一个面','');prompt.disabled=true;secondFace.replaceChildren(prompt);
      for(var face of catalog?.faces.values()||[]){
        if(sameStepDistanceFace(first,face))continue;
        var type=stepFaceSurfaceLabels[face.surface],center=face.centerMetres.map(value=>formatStepNumber(value*1000)).join(', ');
        secondFace.add(new Option('面 '+face.faceId.slice(5)+' · '+type+' · 中心 ('+center+') mm',face.faceId));
      }
      secondFace.value=[...secondFace.options].some(option=>option.value===selected)?selected:'';
    }
    function setCatalog(bodyId){
      catalog=bodyId?{bodyId,faces:new Map(),pages:new Map(),next:0}:undefined;
      secondBody.value=bodyId||'';fillFaces();
    }
    function inspect(query){
      // Both lists can reuse the last page when they refer to the same STEP body.
      if(lastRead?.bodyId===query.bodyId&&lastRead.offset===query.offset)return lastRead.result;
      var read={bodyId:query.bodyId,offset:query.offset};lastRead=read;
      read.result=readPage(query).catch(error=>{if(lastRead===read)lastRead=undefined;throw error;});
      return read.result;
    }
    function settlePick(page){
      var id=page.intent;
      if(!id)return;
      if(page.faces.has(id)){
        secondFace.value=id;page.intent=undefined;picking=false;note('');return;
      }
      var offset=offsetFor(id);
      if(offset>${CAD_IMPORTED_STEP_FACE_MAX_OFFSET}||page.pages.has(offset)){
        page.intent=undefined;note('该面无法作为第二个测量面。');return;
      }
      if(!page.loading)void load(page,offset);
    }
    async function load(page,offset){
      if(!isActive(page)||page.loading||offset===undefined||offset>${CAD_IMPORTED_STEP_FACE_MAX_OFFSET}||page.pages.has(offset))return;
      page.loading=true;page.retry=undefined;note('正在读取第二个实体的面…');show();
      try{
        var list=await inspect({bodyId:page.bodyId,stepSha256:data.stepSha256,runtimeSha256:data.nativeRuntimeSha256,offset,limit:pageSize,includeCurved:true});
        if(!isActive(page))return;
        for(var item of list.faces){
          if(!isStepFaceId(item?.id)||offsetFor(item.id)!==offset||page.faces.has(item.id)
            ||!stepPlaneVector(item.centerMetres)||!Number.isFinite(item.areaM2)||item.areaM2<=0
            ||typeof item.surface!=='string'||!Object.hasOwn(stepFaceSurfaceLabels,item.surface))continue;
          page.faces.set(item.id,{bodyId:page.bodyId,faceId:item.id,surface:item.surface,centerMetres:item.centerMetres,outwardNormal:item.outwardNormal});
        }
        page.pages.set(offset,list.nextOffset);
        while(page.pages.has(page.next))page.next=page.pages.get(page.next);
        fillFaces(secondFace.value);
        note(secondFace.options.length<=1&&page.next===undefined?'这个实体没有可选的第二个面。':'');
      }catch{
        if(isActive(page)){page.retry=offset;note('暂时无法读取第二个实体的面。');}
      }finally{
        page.loading=false;
        if(isActive(page)){
          if(page.retry===undefined)settlePick(page);
          show();onChange();
        }
      }
    }
    secondBody.addEventListener('change',function(){
      if(!first||!bodyIds.has(secondBody.value))return;
      picking=false;resetResult();setCatalog(secondBody.value);show();onChange();void load(catalog,0);
    });
    secondFace.addEventListener('change',function(){
      if(catalog)catalog.intent=undefined;
      picking=false;resetResult();show();onChange();
    });
    pick.addEventListener('click',function(){
      if(!first||blocked())return;
      if(!picking&&!state.stepViewport?.focus()){
        note('暂时无法在模型中点选，请从列表选择第二个面。');onChange();return;
      }
      picking=!picking;
      if(!picking&&catalog)catalog.intent=undefined;
      note(picking?'在模型中点选与第一个面不同的第二个面。':'');show();onChange();
    });
    more.addEventListener('click',()=>{if(catalog)void load(catalog,catalog.retry??catalog.next);});
    function witness(point){return point.map((value,index)=>'XYZ'[index]+' '+formatStepNumber(value*1000)).join(' · ')+' mm';}
    measure.addEventListener('click',async function(){
      var start=first,other=current();
      if(!start||!other||sameStepDistanceFace(start,other)||!isActive(catalog)||request||blocked())return;
      var token={uri:data.uri,stepSha256:data.stepSha256,runtimeSha256:data.nativeRuntimeSha256,
        first:{bodyId:start.bodyId,faceId:start.faceId},second:{bodyId:other.bodyId,faceId:other.faceId}};
      resetResult();request=token;note('正在测量最短距离…');show();onChange();
      function active(){return request===token&&isActive(catalog);}
      try{
        var onDemand=data.stepFaceDistanceMeasurementsOnDemand===true;
        var response=drawingPreviewResult(await callPanelTool(onDemand?'${PLATFORM_MCP_EXECUTE_TOOL}':'${CAD_IMPORTED_STEP_FACE_DISTANCE_TOOL}',
          onDemand?{name:'${CAD_IMPORTED_STEP_FACE_DISTANCE_TOOL}',arguments:token}:token,80000));
        if(!active())return;
        var reply=response?.structuredContent||response;
        if(response?.isError||!validStepFaceDistance(reply,token,start,other))throw new Error('Unverified STEP face distance');
        var label=formatStepNumber(reply.distanceMetres*1000)+' mm';
        reading={bodyId:start.bodyId,firstPointMetres:reply.firstPointMetres,secondPointMetres:reply.secondPointMetres,distanceMetres:reply.distanceMetres,label};
        distance.textContent='最短距离 '+label;
        witnessFirst.textContent='第一面最近点 '+witness(reply.firstPointMetres);
        witnessSecond.textContent='第二面最近点 '+witness(reply.secondPointMetres);
        if(reply.planeAngle){
          angles.textContent='平面夹角 '+formatStepNumber(reply.planeAngle.degrees)+'° · 法向夹角 '+formatStepNumber(reply.planeAngle.normalDegrees)+'°';
          angles.hidden=false;
        }
        result.hidden=false;note('');
      }catch{
        if(active())note('暂时无法核对所选两面的距离。');
      }finally{
        if(active()){request=undefined;show();onChange();}
      }
    });
    return {inspect,current,measurement:function(){return reading;},
      update:function(active,bodyId,faceId,surface,outwardNormal){
        panel.hidden=!active;
        var next=active&&bodyIds.has(bodyId)&&isStepFaceId(faceId)?{bodyId,faceId,surface,outwardNormal}:undefined;
        if(sameStepDistanceFace(first,next)){if(!active)lastRead=undefined;show();return;}
        var previous=first;first=next;picking=false;resetResult();
        if(!active)lastRead=undefined;
        if(!first)setCatalog('');
        else if(previous?.bodyId===first.bodyId&&catalog){catalog.intent=undefined;fillFaces();}
        else {setCatalog(first.bodyId);void load(catalog,0);}
        show();
      },
      pick:function(bodyId,number){
        if(!first||!picking)return false;
        var id='face-'+number;
        if(!bodyIds.has(bodyId)||!isStepFaceId(id)||sameStepDistanceFace(first,{bodyId,faceId:id})){
          note('请选择和第一个面不同的第二个面。');onChange();return true;
        }
        resetResult();
        if(catalog?.bodyId!==bodyId)setCatalog(bodyId);
        secondFace.value='';catalog.intent=id;settlePick(catalog);show();onChange();return true;
      }
    };
  }
`;
