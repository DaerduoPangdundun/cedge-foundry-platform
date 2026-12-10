import {CAD_IMPORTED_STEP_CYLINDER_SPLIT_FACE_LIMIT,CAD_IMPORTED_STEP_CYLINDER_SPLIT_MIN_METRES,CAD_IMPORTED_STEP_CYLINDER_SPLIT_STATION_LIMIT} from "#shared/cad-model-preview";

export const stepCylinderSplitEditorScript=String.raw`
  var cylinderSplitLimit=${CAD_IMPORTED_STEP_CYLINDER_SPLIT_STATION_LIMIT},cylinderSplitMin=${CAD_IMPORTED_STEP_CYLINDER_SPLIT_MIN_METRES};
  function validStepCylinderSplitDraft(cylinder){
    var stations=cylinder?.stationsMetres;
    return Array.isArray(stations)&&stations.length>=1&&stations.length<=cylinderSplitLimit&&stations.every(stepCylinderPoint);
  }
  function sameStepCylinderSplitDraft(first,second){
    if(!validStepCylinderSplitDraft(first)||!validStepCylinderSplitDraft(second)||first.stationsMetres.length!==second.stationsMetres.length)return false;
    var left=first.stationsMetres.map(point=>point.join(',')).sort(),right=second.stationsMetres.map(point=>point.join(',')).sort();
    return left.every((point,index)=>point===right[index]);
  }
  function cylinderSplitStations(axis,stations){
    if(stations.length<1||stations.length>cylinderSplitLimit||!stations.every(Number.isFinite))return null;
    var positions=[0,...stations.slice().sort((a,b)=>a-b),axis.length];
    return positions.slice(1).every((value,index)=>value-positions[index]+1e-12>=cylinderSplitMin)?positions:null;
  }
  function readStepCylinderSplitReceipt(revision,edit,source){
    var split=revision?.cylinderSplit,before=revision?.before,after=revision?.after;
    var axis=stepCylinderAxis(split?.axisStartMetres,split?.axisEndMetres);
    if(!axis||!isStepFaceId(split.sourceFaceId)||!['bore','outer'].includes(split.cylinderKind)||!Number.isFinite(split.diameterMetres)||split.diameterMetres<=0
      ||!validStepCylinderSplitDraft(split)||!Array.isArray(split.bands)||split.bands.length!==split.stationsMetres.length+1)return null;
    if(![before,after].every(value=>value?.valid===true&&value.solidCount===1&&Number.isFinite(value.volumeM3)&&value.volumeM3>0
      &&Array.isArray(value.boundsMetres)&&value.boundsMetres.length===6&&value.boundsMetres.every(Number.isFinite))
      ||Math.abs(before.volumeM3-after.volumeM3)>Math.max(1e-12,before.volumeM3*1e-9)
      ||before.boundsMetres.some((bound,index)=>Math.abs(bound-after.boundsMetres[index])>stepCylinderRangeTolerance))return null;
    if(edit&&(!validStepCylinderSplitDraft(edit.cylinder)||edit.faceId!==split.sourceFaceId||edit.cylinder.stationsMetres.length!==split.stationsMetres.length))return null;
    if(source&&(source.id!==split.sourceFaceId||source.cylinderKind!==split.cylinderKind
      ||Math.abs(source.radiusMetres*2-split.diameterMetres)>stepCylinderRangeTolerance||![source.axisStartMetres,source.axisEndMetres].every(point=>
        stepCylinderPoint(point)&&stepCylinderStationInBand(axis,point,true)!==null)))return null;
    var points=edit?.cylinder.stationsMetres||split.stationsMetres;
    var positions=cylinderSplitStations(axis,points.map(point=>stepCylinderStation(axis,point)));
    if(!positions)return null;
    var ordered=positions.map(station=>stepCylinderAxisPoint(axis,station));
    function samePoint(point,target){return stepCylinderPoint(point)&&Math.hypot(...point.map((value,index)=>value-target[index]))<=stepCylinderRangeTolerance;}
    if(!split.stationsMetres.every((point,index)=>samePoint(point,ordered[index+1])))return null;
    var ids=new Set(),lengths=[];
    for(var [index,band] of split.bands.entries()){
      if(!samePoint(band?.axisStartMetres,ordered[index])||!samePoint(band.axisEndMetres,ordered[index+1])
        ||!Number.isFinite(band.areaM2)||band.areaM2<=0||!validStepCylinderResultIds(band.resultFaceIds))return null;
      var length=stepCylinderStation(axis,band.axisEndMetres)-stepCylinderStation(axis,band.axisStartMetres),area=Math.PI*split.diameterMetres*length;
      if(length+1e-12<cylinderSplitMin||!Number.isFinite(area)||Math.abs(band.areaM2-area)>Math.max(1e-14,area*1e-6))return null;
      for(var id of band.resultFaceIds){
        if(ids.has(id)||ids.size>=${CAD_IMPORTED_STEP_CYLINDER_SPLIT_FACE_LIMIT})return null;
        ids.add(id);
      }
      lengths.push(length);
    }
    return {faceIds:[...ids].sort((a,b)=>Number(a.slice(5))-Number(b.slice(5))),bands:split.bands,lengths,diameterMetres:split.diameterMetres};
  }
  function createStepCylinderSplitEditor(panel,options){
    panel.innerHTML='<p class="subtle" id="step-cylinder-split-axis-reference" hidden></p><ol id="step-cylinder-split-stations"></ol>'
      +'<div class="step-split-actions"><button type="button" id="step-cylinder-split-add-station" class="file-preview-button">添加切点</button>'
      +'<button type="button" data-step-cylinder-split-pick class="file-preview-button" aria-describedby="step-cylinder-split-status" hidden>在圆柱面上点选</button>'
      +'<button type="button" data-step-cylinder-split-finish class="file-preview-button" hidden>完成点选</button></div>'
      +'<p class="subtle" id="step-cylinder-split-status" role="status" hidden></p>';
    var reference=panel.querySelector('#step-cylinder-split-axis-reference'),list=panel.querySelector('#step-cylinder-split-stations');
    var add=panel.querySelector('#step-cylinder-split-add-station'),pick=panel.querySelector('[data-step-cylinder-split-pick]');
    var finish=panel.querySelector('[data-step-cylinder-split-finish]'),status=panel.querySelector('#step-cylinder-split-status');
    var row=null,axis=null,bodyId,visible=false,busy=false,picking=false,picked=[];
    function controls(){return [...list.querySelectorAll('input')];}
    function setStatus(message){status.textContent=message;status.hidden=!message;}
    function resetPicking(){picking=false;picked=[];setStatus('');}
    function cancelPicking(restoreFocus=true){resetPicking();options.onChange();if(restoreFocus)pick.focus();}
    function renumber(){
      [...list.children].forEach((entry,index)=>{
        entry.querySelector('span').textContent='切点 '+(index+1)+'（毫米）';
        entry.querySelector('button').setAttribute('aria-label','移除切点 '+(index+1));
      });
    }
    function addStation(station){
      var entry=document.createElement('li');entry.innerHTML='<label><span></span><input type="number" step="any" required data-step-cylinder-split-station aria-describedby="step-cylinder-split-axis-reference"></label>'
        +'<button type="button" class="file-preview-button" data-step-cylinder-split-remove-station>移除</button>';
      var input=entry.querySelector('input');if(station!==undefined)input.value=Number((station*1000).toFixed(6));
      list.append(entry);return input;
    }
    function resetStations(stations=[]){list.replaceChildren();for(var i=0;i<Math.max(1,stations.length);i++)addStation(stations[i]);renumber();}
    function offsets(){return controls().map(input=>input.valueAsNumber/1000);}
    function currentEdit(){
      if(!visible||!axis||picking)return null;
      var values=offsets();if(!cylinderSplitStations(axis,values))return null;
      var cylinder={stationsMetres:values.map(value=>stepCylinderAxisPoint(axis,value))};
      return validStepCylinderSplitDraft(cylinder)?{operation:'split-face',faceId:row.id,cylinder}:null;
    }
    function draftChanged(){
      resetPicking();var values=offsets();
      if(axis&&values.every(Number.isFinite)&&!cylinderSplitStations(axis,values))
        setStatus('切点须在轴段内部，且与相邻切点和两端至少相隔 0.001 毫米。');
      options.onChange();
    }
    function acceptPick(id,faceNumber,surface){
      if(!picking)return false;
      if(id!==bodyId||'face-'+faceNumber!==row?.id||!stepPlaneVector(surface)){setStatus('请在已选圆柱面上点选。');options.onChange();return true;}
      var station=stepCylinderStation(axis,surface);
      if(picked.length===cylinderSplitLimit)setStatus('已达 '+cylinderSplitLimit+' 个切点，可以完成点选。');
      else if(!cylinderSplitStations(axis,[...picked,station]))setStatus('切点须在轴段内部，且与相邻切点和两端至少相隔 0.001 毫米。');
      else {picked.push(station);setStatus('已选 '+picked.length+' 个切点。');}
      options.onChange();return true;
    }
    function guide(edit){
      if(!visible||!axis)return null;
      var points=picking?picked.map(station=>stepCylinderAxisPoint(axis,station)):edit?.cylinder.stationsMetres||[];
      var {u,v}=stepPlaneBasis({outwardNormal:axis.direction});
      var contours=points.map(point=>Array.from({length:48},(_,index)=>{
        var angle=index*Math.PI/24;
        return stepPlanePoint(point,u,v,row.radiusMetres*Math.cos(angle),row.radiusMetres*Math.sin(angle));
      }));
      return {bodyId,picking,points,contours,closed:true,onCancel:cancelPicking};
    }
    list.addEventListener('input',event=>{if(event.target.matches('input'))draftChanged();});
    add.addEventListener('click',function(){
      if(list.children.length>=cylinderSplitLimit)return;
      var input=addStation();renumber();draftChanged();input.focus();
    });
    list.addEventListener('click',function(event){
      var remove=event.target.closest('[data-step-cylinder-split-remove-station]');
      if(!remove||list.children.length<=1)return;
      remove.closest('li').remove();renumber();draftChanged();add.focus();
    });
    pick.addEventListener('click',function(){
      if(!visible||!axis||busy||options.blocked())return;
      if(picking){cancelPicking();return;}
      if(!options.viewport()?.focus()){setStatus('模型视图暂不可点选，请输入距离。');options.onChange();return;}
      picking=true;picked=[];setStatus('请在已选圆柱面上点选切点。');options.onChange();
    });
    finish.addEventListener('click',function(){
      if(!picking||busy||!picked.length)return;
      resetStations(picked);resetPicking();setStatus('已选定切点。');options.onChange();pick.focus();
    });
    resetStations();
    return {controls,currentEdit,acceptPick,source:()=>row,update:function(enabled,shown,selection,nextBody,busyState){
      visible=enabled&&shown;busy=busyState;
      if(row!==(selection??null)||bodyId!==nextBody){
        row=selection??null;bodyId=nextBody;resetPicking();resetStations();
        axis=row&&['bore','outer'].includes(row.cylinderKind)?stepCylinderAxis(row.axisStartMetres,row.axisEndMetres):null;
        if(axis){
          var world=point=>'('+point.map(value=>formatStepNumber(value*1000)).join(', ')+')';
          reference.textContent='所选面的轴段：0 至 '+formatStepNumber(axis.length*1000)+' mm。轴线起点 '+world(axis.startMetres)
            +' mm，朝 '+world(axis.endMetres)+' mm 为正。';
        }
      }
      if(!visible&&picking)resetPicking();
      panel.hidden=!enabled;reference.hidden=!axis;
      var viewport=options.viewport();
      if(!enabled){viewport?.setCylinderSplitGuide(null);return null;}
      add.disabled=!axis||busy||list.children.length===cylinderSplitLimit;
      for(var input of controls())input.disabled=!axis||busy;
      for(var button of list.querySelectorAll('[data-step-cylinder-split-remove-station]'))button.disabled=!axis||busy||list.children.length<=1;
      pick.hidden=!(axis&&viewport?.canPickFace(bodyId,Number(row.id.slice(5)),true));
      pick.disabled=busy;pick.textContent=picking?'取消点选':'在圆柱面上点选';pick.setAttribute('aria-pressed',String(picking));
      finish.hidden=!picking;finish.disabled=busy||!picked.length;
      var edit=currentEdit();viewport?.setCylinderSplitGuide(guide(edit));return edit;
    }};
  }
`;
