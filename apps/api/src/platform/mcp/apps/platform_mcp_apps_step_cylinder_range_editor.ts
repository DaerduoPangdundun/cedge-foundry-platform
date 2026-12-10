import {CAD_IMPORTED_STEP_DIAMETER_RANGE_FACE_LIMIT,CAD_IMPORTED_STEP_DIAMETER_RANGE_MIN_METRES} from "#shared/cad-model-preview";

export const stepCylinderRangeEditorScript=String.raw`
  var stepCylinderRangeTolerance=1e-8,stepCylinderRangeMinimum=${CAD_IMPORTED_STEP_DIAMETER_RANGE_MIN_METRES};
  function stepCylinderPoint(point){return stepPlaneVector(point)&&point.every(value=>Math.abs(value)<=100000);}
  function stepCylinderAxis(startMetres,endMetres){
    if(!stepCylinderPoint(startMetres)||!stepCylinderPoint(endMetres))return null;
    var delta=endMetres.map((value,axis)=>value-startMetres[axis]),length=Math.hypot(...delta);
    return length>0?{startMetres,endMetres,length,direction:delta.map(value=>value/length)}:null;
  }
  function stepCylinderStation(axis,point){return stepPlaneDot(point.map((value,index)=>value-axis.startMetres[index]),axis.direction);}
  function stepCylinderAxisPoint(axis,station){return axis.startMetres.map((value,index)=>value+axis.direction[index]*station);}
  function validStepCylinderAxisRange(range){
    return (stepCylinderAxis(range?.startMetres,range?.endMetres)?.length??0)>=stepCylinderRangeMinimum;
  }
  function sameStepCylinderAxisRange(a,b){
    if(!a||!b)return a===b;
    function same(first,second){return first.every((value,index)=>value===second[index]);}
    return same(a.startMetres,b.startMetres)&&same(a.endMetres,b.endMetres)||same(a.startMetres,b.endMetres)&&same(a.endMetres,b.startMetres);
  }
  function validStepCylinderResultIds(ids){
    return Array.isArray(ids)&&ids.length>=1&&ids.length<=${CAD_IMPORTED_STEP_DIAMETER_RANGE_FACE_LIMIT}&&ids.every((id,index)=>
      isStepFaceId(id)&&(index===0||Number(id.slice(5))>Number(ids[index-1].slice(5))));
  }
  function stepCylinderStationInBand(axis,point,coaxial){
    var station=stepCylinderStation(axis,point);
    if(station < -stepCylinderRangeTolerance||station>axis.length+stepCylinderRangeTolerance)return null;
    if(coaxial){
      var projected=stepCylinderAxisPoint(axis,station);
      if(Math.hypot(...point.map((value,index)=>value-projected[index]))>stepCylinderRangeTolerance)return null;
    }
    return station;
  }
  function readStepCylinderRangeReceipt(revision){
    var axis=stepCylinderAxis(revision?.sourceAxisStartMetres,revision?.sourceAxisEndMetres);
    var edited=stepCylinderAxis(revision?.axisStartMetres,revision?.axisEndMetres);
    if(!axis||!edited||!isStepFaceId(revision.sourceFaceId)||!validStepCylinderResultIds(revision.resultFaceIds)
      ||!['bore','outer'].includes(revision.cylinderKind)||![revision.sourceDiameterMetres,revision.diameterMetres].every(value=>Number.isFinite(value)&&value>0)
      ||revision.sourceDiameterMetres===revision.diameterMetres)return null;
    var start=stepCylinderStationInBand(axis,edited.startMetres,true),end=stepCylinderStationInBand(axis,edited.endMetres,true);
    if(start===null||end===null||end-start<stepCylinderRangeMinimum-1e-12)return null;
    var before=revision.before,after=revision.after;
    if(![before,after].every(geometry=>geometry?.valid===true&&geometry.solidCount===1&&Number.isFinite(geometry.volumeM3)&&geometry.volumeM3>0))return null;
    var oldDiameter=revision.sourceDiameterMetres,newDiameter=revision.diameterMetres,length=end-start;
    var expected=Math.PI/4*(newDiameter-oldDiameter)*(newDiameter+oldDiameter)*length*(revision.cylinderKind==='bore'?-1:1);
    var measured=after.volumeM3-before.volumeM3;
    if(!Number.isFinite(expected)||Math.sign(measured)!==Math.sign(expected)||expected===0
      ||Math.abs(measured-expected)>Math.max(1e-14,Math.abs(expected)*1e-5))return null;
    return {axis,start,end,length};
  }
  function matchesStepCylinderRangeReadback(edit,revision,row){
    var result=readStepCylinderRangeReceipt(revision);
    if(!result||!validStepCylinderAxisRange(edit.axisRange))return false;
    var {axis,start,end}=result;
    var requested=[edit.axisRange.startMetres,edit.axisRange.endMetres].map(point=>stepCylinderStationInBand(axis,point,false));
    if(requested.includes(null))return false;
    requested.sort((a,b)=>a-b);
    if(Math.abs(requested[0]-start)>stepCylinderRangeTolerance||Math.abs(requested[1]-end)>stepCylinderRangeTolerance)return false;
    if(!row)return true;
    return row.id===edit.faceId&&row.cylinderKind===revision.cylinderKind&&Math.abs(row.radiusMetres*2-revision.sourceDiameterMetres)<=stepCylinderRangeTolerance
      &&[row.axisStartMetres,row.axisEndMetres].every(point=>stepCylinderPoint(point)&&stepCylinderStationInBand(axis,point,true)!==null);
  }
  function createStepCylinderRangeEditor(panel,options){
    panel.innerHTML='<label for="step-cylinder-range-mode">改径范围</label><select id="step-cylinder-range-mode">'
      +'<option value="full">整个圆柱面</option><option value="local">指定轴段</option></select>'
      +'<p id="step-cylinder-axis-reference" class="subtle" hidden></p><div id="step-cylinder-range-offsets" hidden><div class="step-fields">'
      +'<label>起点轴向距离（毫米）<input type="number" required step="any" id="step-cylinder-range-start-mm" aria-describedby="step-cylinder-axis-reference"></label>'
      +'<label>终点轴向距离（毫米）<input type="number" required step="any" id="step-cylinder-range-end-mm" aria-describedby="step-cylinder-axis-reference"></label></div>'
      +'<div><button type="button" class="file-preview-button" data-step-cylinder-range-pick aria-describedby="step-cylinder-range-status" hidden>在圆柱面上选两点</button></div>'
      +'<p class="subtle" id="step-cylinder-range-status" role="status" hidden></p></div>';
    var mode=panel.querySelector('#step-cylinder-range-mode'),reference=panel.querySelector('#step-cylinder-axis-reference');
    var fullMode=mode.querySelector('option[value="full"]');
    var fields=panel.querySelector('#step-cylinder-range-offsets'),start=panel.querySelector('#step-cylinder-range-start-mm');
    var end=panel.querySelector('#step-cylinder-range-end-mm'),pick=panel.querySelector('[data-step-cylinder-range-pick]');
    var status=panel.querySelector('#step-cylinder-range-status');
    var row=null,axis=null,bodyId,visible=false,busy=false,picking=false,firstStation;
    function local(){return mode.value==='local';}
    function setStatus(message){status.textContent=message;status.hidden=!message;}
    function resetPicking(){picking=false;firstStation=undefined;setStatus('');}
    function cancelPicking(restoreFocus=true){resetPicking();options.onChange();if(restoreFocus)pick.focus();}
    function displayEndMillimetres(){return Number((axis.length*1000).toFixed(9));}
    function request(){
      if(!axis||picking||!start.validity.valid||!end.validity.valid)return null;
      function fromMillimetres(value){
        return value===0?axis.startMetres:value===displayEndMillimetres()||value===axis.length*1000?axis.endMetres:stepCylinderAxisPoint(axis,value/1000);
      }
      var range={startMetres:fromMillimetres(start.valueAsNumber),endMetres:fromMillimetres(end.valueAsNumber)};
      return validStepCylinderAxisRange(range)?range:null;
    }
    function draftChanged(){
      resetPicking();
      if(local()&&axis&&[start,end].every(input=>Number.isFinite(input.valueAsNumber))){
        if(Math.abs(start.valueAsNumber-end.valueAsNumber)<stepCylinderRangeMinimum*1000)setStatus('轴段至少长 0.001 毫米。');
        else if(!request())setStatus('轴段端点超出坐标范围。');
      }
      options.onChange();
    }
    function acceptPick(id,faceNumber,surface){
      if(!picking)return false;
      if(id!==bodyId||'face-'+faceNumber!==row?.id||!stepPlaneVector(surface)){
        setStatus('请在已选圆柱面上点选。');options.onChange();return true;
      }
      var station=stepCylinderStation(axis,surface);
      if(!stepCylinderPoint(stepCylinderAxisPoint(axis,station))){setStatus('点选位置超出坐标范围。');options.onChange();return true;}
      if(firstStation===undefined){firstStation=station;setStatus('已选第一个轴向位置，请点选第二个位置。');}
      else if(Math.abs(station-firstStation)<stepCylinderRangeMinimum)setStatus('两处轴向位置至少相隔 0.001 毫米。');
      else {
        start.value=Number((firstStation*1000).toFixed(6));end.value=Number((station*1000).toFixed(6));
        resetPicking();setStatus('已选定轴段。');
      }
      options.onChange();return true;
    }
    panel.addEventListener('input',event=>{if(event.target.matches('input'))draftChanged();});
    mode.addEventListener('change',draftChanged);
    pick.addEventListener('click',function(){
      if(!visible||!local()||!axis||busy||options.blocked())return;
      if(picking){cancelPicking();return;}
      if(!options.viewport()?.focus()){setStatus('模型视图暂不可点选，请输入轴向距离。');options.onChange();return;}
      picking=true;firstStation=undefined;setStatus('请在已选圆柱面上点选第一个轴向位置。');options.onChange();
    });
    return {local,request,controls:()=>local()?[mode,start,end]:[mode],acceptPick,update:function(shown,selected,nextBody,busyState,restored,prefillSlice){
      visible=shown;busy=busyState;
      if(row!==(selected??null)||bodyId!==nextBody){
        row=selected??null;bodyId=nextBody;resetPicking();start.value=end.value='';
        fullMode.textContent=prefillSlice?'整个圆柱带':'整个圆柱面';
        axis=row&&['bore','outer'].includes(row.cylinderKind)?stepCylinderAxis(row.axisStartMetres,row.axisEndMetres):null;
        if(!axis)mode.value='full';else if(restored)mode.value='local';
        if(axis&&prefillSlice){mode.value='local';start.value=0;end.value=displayEndMillimetres();}
        if(axis){
          var world=point=>'('+point.map(value=>formatStepNumber(value*1000)).join(', ')+')';
          reference.textContent='所选面的轴段：0 至 '+formatStepNumber(axis.length*1000)+' mm。轴线起点 '+world(axis.startMetres)
            +' mm，朝 '+world(axis.endMetres)+' mm 为正。';
        }
      }
      if(!visible&&picking)resetPicking();
      mode.disabled=!axis||busy;reference.hidden=!axis;fields.hidden=!local();start.disabled=end.disabled=!axis||busy;
      var viewport=options.viewport();
      pick.hidden=!(row&&axis&&viewport?.canPickFace(bodyId,Number(row.id.slice(5)),true));
      pick.disabled=busy;pick.setAttribute('aria-pressed',String(picking));pick.textContent=picking?'取消点选':'在圆柱面上选两点';
      if(visible&&local()&&axis){
        var value=request(),points=picking&&firstStation!==undefined?[stepCylinderAxisPoint(axis,firstStation)]:value?[value.startMetres,value.endMetres]:[];
        viewport?.setCylinderRangeGuide({bodyId,picking,points,contour:points,closed:false,onCancel:cancelPicking});
      }else viewport?.setCylinderRangeGuide(null);
    }};
  }
`;
