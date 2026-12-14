import {CAD_IMPORTED_STEP_FACE_MAX_OFFSET} from "#shared/cad-model-preview";

// Included inside drawStep so control drafts and viewport drag callbacks belong to one form.
export const stepSurfaceEditorScript=String.raw`    function isSurfaceEdit(){return operation.value==='edit-surface';}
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
    }`;
