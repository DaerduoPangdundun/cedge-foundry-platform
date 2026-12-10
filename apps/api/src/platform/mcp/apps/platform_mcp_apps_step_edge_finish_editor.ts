import {CAD_IMPORTED_STEP_EDGE_ID,CAD_IMPORTED_STEP_EDGE_MIN_METRES,CAD_IMPORTED_STEP_EDGE_PAGE_SIZE} from "#shared/cad-model-preview";
import {CAD_STEP_EDGE_FINISH_REMOVAL_LIMIT,CAD_STEP_EDGE_FINISH_RESIZE_LIMIT,CAD_STEP_EDGE_FINISH_RESTORED_EDGE_LIMIT} from "#shared/cad-profile";
import {PLATFORM_MCP_EXECUTE_TOOL} from "../platform_mcp_discovery_contract.js";

export const stepEdgeFinishEditorScript=String.raw`
  var stepEdgeFinishRemovalLimit=${CAD_STEP_EDGE_FINISH_REMOVAL_LIMIT},stepEdgeFinishResizeLimit=${CAD_STEP_EDGE_FINISH_RESIZE_LIMIT};
  var stepEdgeFinishMinMetres=${CAD_IMPORTED_STEP_EDGE_MIN_METRES};
  function isStepEdgeFinish(value){return value==='fillet'||value==='chamfer';}
  function validStepEdgeFinishFaceIds(ids,limit=stepEdgeFinishResizeLimit){
    return Array.isArray(ids)&&ids.length>=1&&ids.length<=limit&&ids.every(isStepFaceId)&&new Set(ids).size===ids.length;
  }
  function validStepEdgeFinishRemovalEdit(edit){
    return isStepEdgeFinish(edit?.finish)&&validStepEdgeFinishFaceIds(edit.faceIds,stepEdgeFinishRemovalLimit);
  }
  function validStepEdgeFinishResizeEdit(edit){
    if(!isStepEdgeFinish(edit?.finish)||!validStepEdgeFinishFaceIds(edit.faceIds))return false;
    if(edit.setbacks!==undefined)return edit.finish==='chamfer'&&edit.faceIds.length===1&&edit.sizeMetres===undefined
      &&validStepChamferSetbacks(edit.setbacks,edit.faceIds[0]);
    return Number.isFinite(edit.sizeMetres)&&edit.sizeMetres>=stepEdgeFinishMinMetres&&edit.sizeMetres<=100000;
  }
  function validStepChamferSetbacks(sides,transitionFaceId,measured=false){
    return Array.isArray(sides)&&sides.length===2&&sides.every(side=>isStepFaceId(side?.faceId)&&side.faceId!==transitionFaceId
      &&Number.isFinite(side.distanceMetres)&&(measured?side.distanceMetres>0&&['plane','cylinder'].includes(side.surface)
        :side.distanceMetres>=stepEdgeFinishMinMetres&&side.distanceMetres<=100000&&side.surface===undefined))
      &&sides[0].faceId!==sides[1].faceId;
  }
  function sameStepChamferSetbackDraft(first,second){
    if(first===undefined||second===undefined)return first===second;
    return first.length===second.length&&first.every((side,index)=>side.faceId===second[index].faceId&&side.distanceMetres===second[index].distanceMetres);
  }
  function closeStepChamferSetback(actual,expected){
    return Math.abs(actual-expected)<=stepEdgeFinishSizeTolerance(expected);
  }
  function stepChamferSupportLabel(side){
    return '面 '+side.faceId.slice(5)+'（'+(side.surface==='cylinder'?'圆柱面':'平面')+'）';
  }
  function matchesStepChamferSupportReadings(sides,witnesses){
    return sides.every(side=>witnesses.some(witness=>witness.faceId===side.faceId&&witness.surface===side.surface
      &&closeStepChamferSetback(side.distanceMetres,witness.distanceMetres)));
  }
  function stepEdgePageOffset(id){
    return Math.floor((Number(id.slice(5))-1)/${CAD_IMPORTED_STEP_EDGE_PAGE_SIZE})*${CAD_IMPORTED_STEP_EDGE_PAGE_SIZE};
  }
  function validRestoredStepEdgeIds(ids){
    return Array.isArray(ids)&&ids.length>=1&&ids.length<=${CAD_STEP_EDGE_FINISH_RESTORED_EDGE_LIMIT}
      &&ids.every((id,index)=>typeof id==='string'&&${CAD_IMPORTED_STEP_EDGE_ID}.test(id)
        &&(index===0||Number(id.slice(5))>Number(ids[index-1].slice(5))));
  }
  function stepSharpEdge(edge){
    return (edge?.curve==='line'||edge?.curve==='circle')&&Number.isFinite(edge.lengthMetres)&&edge.lengthMetres>0;
  }
  function validStepEdgeFinishRemovalReadback(value,revision){
    if(!validStepEdgeFinishRemovalEdit({finish:value?.finish,faceIds:value?.sourceFaceIds})
      ||!Array.isArray(value.sourceAreasM2)||value.sourceAreasM2.length!==value.sourceFaceIds.length
      ||!value.sourceAreasM2.every(area=>Number.isFinite(area)&&area>0)
      ||!Array.isArray(value.restoredEdges)||!validRestoredStepEdgeIds(value.restoredEdges.map(edge=>edge?.edgeId))
      ||!value.restoredEdges.every(stepSharpEdge))return false;
    return validStepEdgeFinishMaterialChange(value,revision);
  }
  function validStepEdgeFinishMaterialChange(value,revision){
    var {before,after}=revision,{addedVolumeM3:added,removedVolumeM3:removed}=value;
    if(![before,after].every(body=>body?.valid===true&&body.solidCount===1&&Number.isFinite(body.volumeM3)&&body.volumeM3>0
      &&Array.isArray(body.boundsMetres)&&body.boundsMetres.length===6&&body.boundsMetres.every(Number.isFinite)
      &&body.boundsMetres.slice(0,3).every((lower,axis)=>lower<=body.boundsMetres[axis+3]))
      ||![added,removed].every(volume=>Number.isFinite(volume)&&volume>=0)||!Number.isFinite(added+removed)||added+removed<=0)return false;
    var tolerance=Math.max(1e-14,Math.max(added,removed)*1e-5);
    return removed<=before.volumeM3+tolerance&&added<=after.volumeM3+tolerance
      &&Math.abs(after.volumeM3-before.volumeM3-(added-removed))<=tolerance;
  }
  function matchesStepEdgeFinishRemovalReadback(edit,revision,sources){
    var measured=revision.edgeFinishRemoval;
    if(!validStepEdgeFinishRemovalReadback(measured,revision)||measured.finish!==edit.finish
      ||measured.sourceFaceIds.length!==edit.faceIds.length||!measured.sourceFaceIds.every((id,index)=>id===edit.faceIds[index]))return false;
    return !sources||sources.length===measured.sourceFaceIds.length&&sources.every((face,index)=>face?.id===measured.sourceFaceIds[index]
      &&Math.abs(face.areaM2-measured.sourceAreasM2[index])<=Math.max(1e-14,face.areaM2*1e-6));
  }
  function stepEdgeFinishSizeTolerance(sizeMetres){return Math.max(1e-8,sizeMetres*1e-7);}
  function stepMeasuredFilletRadius(face){
    var radius=face?.surface==='cylinder'?face.radiusMetres:face?.surface==='torus'?face.minorRadiusMetres:undefined;
    return Number.isFinite(radius)&&radius>0?radius:undefined;
  }
  function validStepEdgeFinishResizeReadback(value,revision){
    if(!isStepEdgeFinish(value?.finish)||!validStepEdgeFinishFaceIds(value.sourceFaceIds)||!validStepEdgeFinishFaceIds(value.resultFaceIds)
      ||value.sourceFaceIds.length!==value.resultFaceIds.length)return false;
    if(!validStepEdgeFinishMaterialChange(value,revision))return false;
    var count=value.sourceFaceIds.length;
    if(value.sourceSetbacks!==undefined||value.resultSetbacks!==undefined)return value.finish==='chamfer'&&count===1
      &&value.sourceSizesMetres===undefined&&value.resultSizesMetres===undefined
      &&validStepChamferSetbacks(value.sourceSetbacks,value.sourceFaceIds[0],true)&&validStepChamferSetbacks(value.resultSetbacks,value.resultFaceIds[0],true)
      &&value.sourceSetbacks.every((side,index)=>side.surface===value.resultSetbacks[index].surface);
    return [value.sourceSizesMetres,value.resultSizesMetres].every(sizes=>Array.isArray(sizes)&&sizes.length===count
      &&sizes.every(size=>Number.isFinite(size)&&size>0));
  }
  function matchesStepEdgeFinishResizeReadback(edit,revision,sources,inspected){
    var measured=revision.edgeFinishResize;
    if(!validStepEdgeFinishResizeReadback(measured,revision)||measured.finish!==edit.finish||measured.sourceFaceIds.length!==edit.faceIds.length
      ||!measured.sourceFaceIds.every((id,index)=>id===edit.faceIds[index]))return false;
    if(edit.setbacks)return !!measured.sourceSetbacks&&edit.setbacks.every((target,index)=>measured.sourceSetbacks[index].faceId===target.faceId
      &&closeStepChamferSetback(measured.resultSetbacks[index].distanceMetres,target.distanceMetres))
      &&edit.setbacks.some((target,index)=>Math.abs(measured.sourceSetbacks[index].distanceMetres-measured.resultSetbacks[index].distanceMetres)
        >stepEdgeFinishSizeTolerance(target.distanceMetres))
      &&(!inspected||matchesStepChamferSupportReadings(measured.sourceSetbacks,inspected));
    if(measured.sourceSetbacks)return false;
    var tolerance=stepEdgeFinishSizeTolerance(edit.sizeMetres);
    if(!measured.resultSizesMetres.every(size=>Math.abs(size-edit.sizeMetres)<=tolerance)
      ||!measured.resultSizesMetres.some((size,index)=>Math.abs(size-measured.sourceSizesMetres[index])>tolerance))return false;
    return !sources||sources.length===measured.sourceFaceIds.length&&sources.every((face,index)=>{
      var radius=edit.finish==='fillet'?stepMeasuredFilletRadius(face):undefined;
      return face?.id===measured.sourceFaceIds[index]&&(radius===undefined
        ||Math.abs(radius-measured.sourceSizesMetres[index])<=stepEdgeFinishSizeTolerance(radius));
    });
  }
  function createStepChamferSetbackEditor(panel,data,onChange,onInput){
    panel.innerHTML='<p class="subtle" data-step-chamfer-setback-status role="status"></p>'
      +'<div class="step-fields" data-step-chamfer-setback-fields></div>'
      +'<button type="button" class="file-preview-button" data-step-retry-chamfer-setbacks hidden>重新读取退距</button>';
    var status=panel.querySelector('[data-step-chamfer-setback-status]'),fields=panel.querySelector('[data-step-chamfer-setback-fields]');
    var retry=panel.querySelector('[data-step-retry-chamfer-setbacks]'),current,inputs=[],focused;
    function message(text){status.hidden=!text;status.textContent=text;}
    function render(measurements){
      focused=undefined;fields.replaceChildren();inputs=[];
      for(const side of measurements){
        const label=document.createElement('label'),input=document.createElement('input'),title=stepChamferSupportLabel(side);
        label.dataset.stepChamferSupport=side.faceId;
        label.textContent=title+' · 当前 '+formatStepNumber(side.distanceMetres*1000)+' mm';
        input.type='number';input.required=true;input.step='any';input.min=stepEdgeFinishMinMetres*1000;input.max=100000000;
        input.value=Number((side.distanceMetres*1000).toPrecision(15));input.setAttribute('aria-label',title+'目标退距（毫米）');
        input.addEventListener('focus',()=>{focused=label.dataset.stepChamferSupport;label.setAttribute('data-step-chamfer-active-support','');onChange();});
        input.addEventListener('blur',()=>{if(focused===side.faceId)focused=undefined;label.removeAttribute('data-step-chamfer-active-support');onChange();});
        input.addEventListener('input',onInput);label.append(input);fields.append(label);inputs.push(input);
      }
    }
    async function load(request){
      request.started=true;retry.hidden=true;message('正在读取倒角两侧的退距…');
      var query={bodyId:request.bodyId,faceId:request.faceId,stepSha256:data.stepSha256,runtimeSha256:data.nativeRuntimeSha256};
      var input={uri:data.uri,inspectChamfer:query},route=stepEditRoute('resize-edge-finish',data);
      function active(){return panel.isConnected&&state.importedStep===data&&current===request;}
      try{
        var reply=drawingPreviewResult(await callPanelTool(route.onDemand?'${PLATFORM_MCP_EXECUTE_TOOL}':route.name,
          route.onDemand?{name:route.name,arguments:input}:input,80000));
        if(!active())return;
        var result=reply?.structuredContent||reply;
        if(reply?.isError||result?.ok!==true||result.kind!=='foundry_cad_step_chamfer_setbacks'||result.bodyId!==query.bodyId
          ||result.faceId!==query.faceId||result.stepSha256!==query.stepSha256||result.nativeRuntimeSha256!==query.runtimeSha256
          ||!validStepChamferSetbacks(result.supports,query.faceId,true)
          ||Number(result.supports[0].faceId.slice(5))>=Number(result.supports[1].faceId.slice(5))
          ||request.expected&&!matchesStepChamferSupportReadings(result.supports,request.expected))
          throw new Error('Chamfer setbacks unavailable');
        request.supports=result.supports;message('');render(result.supports);
      }catch{
        if(!active())return;
        message('无法核对当前倒角的两侧退距。');retry.hidden=false;
      }finally{
        if(active())onChange();
      }
    }
    retry.addEventListener('click',()=>{if(current&&!retry.hidden){void load(current);onChange();}});
    return {
      update:function(active,visible,bodyId,faceId,expected,busy){
        panel.hidden=!active;
        if(!active||!bodyId||!faceId){
          if(current){current=undefined;render([]);}
          retry.hidden=true;message(active?'请选择一个要编辑的倒角面。':'');return;
        }
        if(current?.bodyId!==bodyId||current?.faceId!==faceId){
          current={bodyId,faceId,expected};render([]);retry.hidden=true;
        }
        if(visible&&!busy&&!current.started)void load(current);
      },
      focusedFace:function(){return focused;},
      controls:function(){return inputs;},
      measurements:function(){return current?.supports;},
      draft:function(){
        var original=current?.supports;
        if(!original||inputs.length!==2||inputs.some(input=>!input.validity.valid))return null;
        var proposed=original.map((side,index)=>({faceId:side.faceId,distanceMetres:inputs[index].valueAsNumber/1000}));
        return proposed.some((side,index)=>!closeStepChamferSetback(original[index].distanceMetres,side.distanceMetres))?proposed:null;
      }
    };
  }
`;
