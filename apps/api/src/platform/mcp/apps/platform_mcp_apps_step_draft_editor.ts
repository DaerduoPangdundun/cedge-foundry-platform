export const stepDraftEditorScript=String.raw`
  function createStepDraftEditor(onChange,removeTarget){
    var element=document.createElement('fieldset');element.id='step-draft-editor';
    element.innerHTML='<legend>拔模设置</legend><div class="step-fields">'
      +'<label>基准面<select id="step-draft-neutral" required></select></label>'
      +'<label>目标斜度（°）<input id="step-draft-angle" type="number" required step="any"></label></div>'
      +'<label class="step-draft-checkbox"><input id="step-draft-tangent" type="checkbox">允许联动相切侧壁</label>'
      +'<p class="subtle">三维视图中的绿色为基准面，橙色为侧壁。请输入最终斜度。正角朝实体内侧倾斜，负角朝外倾斜。</p>'
      +'<ul id="step-draft-targets" aria-label="已选侧壁"></ul><p class="subtle" role="status" hidden></p>';
    var neutral=element.querySelector('#step-draft-neutral'),angle=element.querySelector('#step-draft-angle');
    var tangent=element.querySelector('#step-draft-tangent'),targets=element.querySelector('#step-draft-targets');
    var status=element.querySelector('[role="status"]'),catalog,optionsKey,targetKey,selectedWalls;
    function currentEdit(){
      if(element.hidden||!neutral.value||!selectedWalls?.size||!angle.validity.valid)return null;
      return {operation:'draft-faces',neutralFaceId:neutral.value,faceIds:[...selectedWalls.keys()],
        angleDegrees:angle.valueAsNumber,...(tangent.checked?{includeTangentChain:true}:{})};
    }
    element.addEventListener('input',function(event){
      if(event.target===angle||event.target===tangent)onChange();
    });
    neutral.addEventListener('change',onChange);
    return {element,controls:()=>[neutral,angle,tangent],currentEdit,neutralFaceId:()=>element.hidden?'':neutral.value,
      update:function(active,planes,walls){
        element.hidden=!active;
        if(!active)return;
        var entries=Array.from(planes || []).filter(([id])=>!walls.has(id));
        var key=entries.map(([id])=>id).join(',');
        if(planes!==catalog||key!==optionsKey){
          var previous=planes===catalog?neutral.value:'';
          neutral.replaceChildren(new Option('请选择基准平面',''),...entries.map(([id,plane])=>
            new Option('面 '+id.slice(5)+' · 面心 ('+plane.centerMetres.map(v=>formatStepNumber(v*1000)).join(', ')+') mm',id)));
          neutral.value=entries.some(([id])=>id===previous)?previous:'';
          catalog=planes;optionsKey=key;
        }
        selectedWalls=walls;
        key=[...walls.keys()].join(',');
        if(key!==targetKey){
          targets.replaceChildren(...Array.from(walls,([id,label])=>{
            var item=document.createElement('li'),remove=document.createElement('button');
            remove.type='button';remove.className='file-preview-button';remove.textContent='移除';
            remove.setAttribute('aria-label','移除侧壁 '+id.slice(5));remove.addEventListener('click',()=>removeTarget(id));
            item.append(label,remove);return item;
          }));
          targetKey=key;
        }
        var magnitude=Math.abs(angle.valueAsNumber);
        var invalid=Number.isFinite(magnitude)&&(magnitude<.0001||magnitude>=90);
        var message=invalid?'目标斜度的绝对值须至少为 0.0001°，并小于 90°。':'';
        angle.setCustomValidity(message);status.textContent=message;status.hidden=!message;
      }};
  }
  function stepDraftMeasuredText(revision){
    if(revision?.operation!=='draft-faces'||!revision.draft?.faces?.length)return '';
    var {faces,neutral}=revision.draft;
    if(!Number.isFinite(faces[0]?.angleDegrees)||!Number.isFinite(neutral?.areaM2))return '';
    var propagated=faces.filter(face=>face.propagated===true).length;
    return '已回读 '+faces.length+' 个侧壁 · 斜度 '+formatStepNumber(faces[0].angleDegrees)
      +'° · 基准面 '+formatStepNumber(neutral.areaM2*1000000)+' mm²'
      +(propagated?' · 含 '+propagated+' 个联动相切面':'');
  }
`;
