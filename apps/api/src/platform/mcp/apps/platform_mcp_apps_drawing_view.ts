export const drawingViewScript = String.raw`
  function drawingPreviewResult(result) {
    return result?.mcp_tool_result || result?.call_tool_result || result;
  }
  function isDrawingPreview(result) {
    var response=drawingPreviewResult(result);
    return (response?.structuredContent || response)?.kind==='foundry_cad_drawing_preview';
  }
  function inlinePng(result) {
    return drawingPreviewResult(result)?.content?.find(function(item) {
      return item.type==='image' && item.mimeType==='image/png' && typeof item.data==='string'
        && item.data.length<=524288 && /^iVBORw0KGgo[A-Za-z0-9+/=]+$/u.test(item.data);
    });
  }
  async function inflateCadPreview(compressed,bytes) {
    if(compressed[0]!==31 || compressed[1]!==139)throw new Error('Invalid compressed CAD preview.');
    var offset=0,reader=new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
    try{
      for(;;){
        var part=await reader.read();if(part.done)break;
        if(offset+part.value.byteLength>bytes.byteLength)throw new Error('Invalid compressed CAD preview length.');
        bytes.set(part.value,offset);offset+=part.value.byteLength;
      }
    }finally{await reader.cancel().catch(function(){});reader.releaseLock();}
    if(offset!==bytes.byteLength)throw new Error('Invalid compressed CAD preview length.');
  }
  function collapseDrawingPreview() {
    var preview=state.drawingPreview;
    if(!preview)return;
    preview.panel?.remove();preview.panel=null;
    preview.button.textContent='看图';preview.button.setAttribute('aria-expanded','false');
  }
  function showDrawingPreviewStatus(panel,message,retry) {
    var status=document.createElement('p');status.className='drawing-preview-status';status.textContent=message;
    panel.replaceChildren(status);panel.setAttribute('aria-busy',String(!retry && message==='正在读取图纸…'));
    if(retry){
      var button=document.createElement('button');button.type='button';button.className='file-preview-button';
      button.dataset.retryDrawingPreview='';button.textContent='重试';panel.append(button);
    }
    notifySize();
  }
  async function openFilePreview(button,retry) {
    var file=state.data?.selection?.files.items[Number(button.dataset.filePreview)], drawing=state.data && drawingReference(state.data,file);
    if(!drawing)return;
    return openDrawingPreview(button,drawing,retry);
  }
  async function openDrawingPreview(button,drawing,retry) {
    var preview=state.drawingPreview;
    var same=preview?.button===button && preview.drawing.fileId===drawing.fileId && preview.drawing.draftUri===drawing.draftUri
      && preview.drawing.sourceSha256===drawing.sourceSha256;
    if(same && preview.panel && !retry){collapseDrawingPreview();notifySize();return;}
    collapseDrawingPreview();
    if(!same){
      var random=crypto.getRandomValues(new Uint8Array(16));
      var requestId=Array.from(random,value=>value.toString(16).padStart(2,'0')).join('');
      preview={button:button,drawing:drawing, request:{fileId:drawing.fileId,sourceSha256:drawing.sourceSha256,requestId:requestId}};
      state.drawingPreview=preview;
    }
    var panel=document.createElement('section');panel.id='drawing-preview';panel.className='drawing-preview';
    panel.setAttribute('aria-label',drawing.fileName+' 预览');
    preview.panel=panel;button.closest('.file-row').after(panel);
    button.setAttribute('aria-expanded','true');button.textContent='收起';
    var current=function(){return !disposed && panel.isConnected && state.drawingPreview?.panel===panel;};
    if(!canCall()){
      showDrawingPreviewStatus(panel,'当前客户端未开放卡片内读图。',false);
      return;
    }
    showDrawingPreviewStatus(panel,'正在读取图纸…',false);
    var expires=Date.now()+75000;
    try {
      while(current() && Date.now()<expires){
        var args=drawing.draftUri?{uri:drawing.draftUri}:
          {projectId:drawing.projectId,resourceId:drawing.resourceId,resourceType:drawing.resourceType,drawingPreview:{...preview.request}};
        var readTimeout=drawing.draftUri?30000:22000;
        var result=drawingPreviewResult(await callPanelTool(drawing.draftUri?'cedge_preview_cad_draft':TOOL,args,Math.max(1,Math.min(readTimeout,expires-Date.now()))));
        if(!current())return;
        var data=result?.structuredContent || result;
        var versionMatches=drawing.draftUri?data?.draftUri===drawing.draftUri:data?.fileId===drawing.fileId;
        if(result?.isError || !isDrawingPreview(result) || !versionMatches || data.sourceSha256!==drawing.sourceSha256)throw new Error('drawing_preview_unavailable');
        if(data.phase==='ready'){
          var picture=inlinePng(result);
          if(!picture)throw new Error('drawing_image_unavailable');
          if(data.job)preview.request.job=data.job;
          var image=document.createElement('img');image.alt=drawing.fileName+' 图纸';image.src='data:image/png;base64,'+picture.data;
          await image.decode();
          if(!current())return;
          var viewport=document.createElement('div');viewport.className='drawing-image-viewport';
          var zoomed=Boolean(drawing.draftUri&&state.draftZoomed);
          viewport.classList.toggle('zoomed',zoomed);
          var layer=document.createElement('div');layer.className='drawing-image-layer';
          layer.style.setProperty('--drawing-fit-width',(520*image.naturalWidth/image.naturalHeight)+'px');
          layer.append(image);viewport.append(layer);
          var actions=document.createElement('div');actions.className='drawing-image-actions';
          var zoom=document.createElement('button');zoom.type='button';zoom.className='file-preview-button';zoom.dataset.zoomDrawingPreview='';
          zoom.setAttribute('aria-pressed',String(zoomed));zoom.textContent=zoomed?'适应宽度':'放大';actions.append(zoom);
          if(data.complete===false){
            var notice=document.createElement('span');notice.className='subtle';notice.textContent='部分图元未能显示';actions.append(notice);
          }
          panel.replaceChildren(actions,viewport);
          var draftControls=drawing.draftUri?addDraftDrawingControls(panel,actions,layer,drawing,data):null;
          if(canSendToConversation()||draftControls)
            addDrawingMarkup(panel,actions,layer,image,drawing,data,draftControls?.inspectRegion,draftControls?.candidates);
          panel.setAttribute('aria-busy','false');notifySize();return;
        }
        if(data.phase!=='processing' || !data.job){
          showDrawingPreviewStatus(panel,result.content?.find(item=>item.type==='text')?.text || '图纸暂时无法预览。',data.phase==='unavailable');return;
        }
        preview.request.job=data.job;
        panel.setAttribute('aria-busy','true');
        panel.querySelector('.drawing-preview-status').textContent='正在生成图纸预览…';
        await new Promise(function(resolve){setTimeout(resolve,400);});
      }
      if(current())showDrawingPreviewStatus(panel,'预览仍在生成，重试可继续读取。',true);
    } catch {
      if(current())showDrawingPreviewStatus(panel,'预览暂未加载，请重试。',true);
    }
  }
  function zoomDrawingPreview(button) {
    var viewport=button.closest('.drawing-preview').querySelector('.drawing-image-viewport');
    var zoomed=viewport.classList.toggle('zoomed');
    if(!zoomed)viewport.querySelector('.drawing-image-layer')?.style.removeProperty('--drawing-zoom-width');
    if(state.drawingPreview?.drawing.draftUri)state.draftZoomed=zoomed;
    button.setAttribute('aria-pressed',String(zoomed));button.textContent=zoomed?'适应宽度':'放大';notifySize();
  }
  function focusDrawingBounds(panel,layer,frame,bounds) {
    var viewport=layer.parentElement,w=layer.clientWidth,h=layer.clientHeight;
    if(!viewport?.clientWidth||!viewport.clientHeight||!w||!h)return;
    var spanX=frame.right-frame.left,spanY=frame.top-frame.bottom;
    var fx=Math.max(.015,(bounds[2]-bounds[0])/spanX),fy=Math.max(.015,(bounds[3]-bounds[1])/spanY);
    var x=((bounds[0]+bounds[2])/2-frame.left)/spanX,y=(frame.top-(bounds[1]+bounds[3])/2)/spanY;
    var width=Math.max(w,Math.min(10000,.82*Math.min(viewport.clientWidth/fx,viewport.clientHeight*w/(h*fy))));
    viewport.classList.add('zoomed');
    layer.style.setProperty('--drawing-zoom-width',width+'px');
    viewport.scrollLeft=x*layer.clientWidth-viewport.clientWidth/2;
    viewport.scrollTop=y*layer.clientHeight-viewport.clientHeight/2;
    var zoom=panel.querySelector('[data-zoom-drawing-preview],[data-drawing-zoom-control]');
    if(zoom){zoom.setAttribute('aria-pressed','true');zoom.textContent='适应宽度';}
    if(state.drawingPreview?.panel===panel&&state.drawingPreview.drawing.draftUri)state.draftZoomed=true;
    notifySize();
  }
  function pendingDraftRevisionResult(result) {
    var active=state.draftRevisionRequest;
    if(!active)return false;
    result=drawingPreviewResult(result);
    var parent=result?._meta?.['cedge/cadDraftRevision']?.parent;
    return Boolean(result?.structuredContent?.kind==='foundry_cad_draft_revision_failed'||parent?.uri===active.uri);
  }
  function addDraftDrawingControls(panel,actions,layer,drawing,data) {
    var selection=data.selection,frame=data.frame;
    if(!selection||!frame||!Number.isSafeInteger(selection.width)||!Number.isSafeInteger(selection.height)
      || selection.width<1||selection.height<1||selection.width>2000||selection.height>2000
      || ![frame.left,frame.right,frame.bottom,frame.top].every(Number.isFinite)
      || frame.right<=frame.left||frame.top<=frame.bottom||!Array.isArray(selection.entities)
      || selection.entities.length>64||typeof Path2D!=='function')return;
    var pathPattern=/^[MLCZ0-9.\- ]{1,49152}$/u,entries=new Map(),total=0;
    for(var item of selection.entities){
      if(typeof item?.id!=='string'||!/^[A-Za-z][A-Za-z0-9_-]{0,47}$/u.test(item.id)||entries.has(item.id)
        || (!item.stroke&&!item.label)||[item.stroke,item.label].some(path=>path!==undefined&&(typeof path!=='string'||!pathPattern.test(path))))return;
      total+=(item.stroke?.length||0)+(item.label?.length||0);if(total>49152)return;
      var tokens=((item.stroke||'')+(item.label||'')).match(/-?\d+(?:\.\d+)?/gu);
      if(!tokens||tokens.length<2||tokens.length%2!==0)return;
      var box=[Infinity,Infinity,-Infinity,-Infinity];
      for(var i=0;i<tokens.length;i+=2){
        var x=Number(tokens[i]),y=Number(tokens[i+1]);
        box[0]=Math.min(box[0],x);box[1]=Math.min(box[1],y);box[2]=Math.max(box[2],x);box[3]=Math.max(box[3],y);
      }
      if(!box.every(Number.isFinite))return;
      entries.set(item.id,{stroke:item.stroke?new Path2D(item.stroke):null,label:item.label?new Path2D(item.label):null,box:box});
    }
    if(!entries.size)return;
    var canvas=document.createElement('canvas');canvas.className='drawing-markup draft-drawing-pick';
    canvas.width=selection.width;canvas.height=selection.height;canvas.setAttribute('aria-hidden','true');
    var context=canvas.getContext('2d');if(!context)return;
    layer.append(canvas);
    var pick=document.createElement('button');pick.className='file-preview-button';pick.type='button';
    pick.textContent='点选图元';pick.setAttribute('aria-pressed','false');actions.append(pick);
    var tools=document.createElement('div');tools.className='cad-model-component-picker';
    var label=document.createElement('label');label.textContent='选择图元';label.htmlFor='cad-draft-component';
    var picker=document.createElement('select');picker.id=label.htmlFor;
    var move=document.createElement('button');move.className='file-preview-button';move.type='button';move.textContent='精确移动';
    move.setAttribute('aria-controls','cad-draft-move');move.setAttribute('aria-expanded','false');
    tools.append(label,picker,move);panel.append(tools);
    var status=document.createElement('p');status.className='drawing-preview-status';status.setAttribute('role','status');status.hidden=true;panel.append(status);
    var editor=document.createElement('div');editor.id='cad-draft-move';editor.className='file-preview-handoff';editor.hidden=true;
    editor.innerHTML='<fieldset class="step-vector drawing-repair-offset"><legend>偏移量</legend><div class="source-model-fields"><label>X<input type="number" step="any" min="-20000000" max="20000000" value="0" required></label><label>Y<input type="number" step="any" min="-20000000" max="20000000" value="0" required></label><label>单位<select><option value="mm">毫米</option><option value="m">米</option></select></label></div></fieldset><button class="file-preview-button" type="button">生成修改预览</button>';
    panel.append(editor);
    var offsets=Array.from(editor.querySelectorAll('input')),unit=editor.querySelector('select'),submit=editor.querySelector('button');
    var unitsPerMetre=1000;
    var current=function(){return !disposed && panel.isConnected && state.draftDrawing===drawing;};
    function showStatus(message){status.textContent=message;status.hidden=!message;notifySize();}
    function draw(){
      context.clearRect(0,0,canvas.width,canvas.height);
      var part=entries.get(picker.value);if(!part)return;
      context.save();
      if(!editor.hidden&&offsets.every(input=>input.validity.valid))context.translate(
        (offsets[0].valueAsNumber/unitsPerMetre)*canvas.width/(frame.right-frame.left),
        -(offsets[1].valueAsNumber/unitsPerMetre)*canvas.height/(frame.top-frame.bottom));
      context.strokeStyle='#1764e8';context.fillStyle='rgba(23,100,232,.2)';
      context.lineWidth=Math.max(2,canvas.width/280);context.lineJoin='round';context.lineCap='round';
      if(part.stroke)context.stroke(part.stroke);
      if(part.label)context.fill(part.label);
      context.restore();
    }
    function select(id){
      state.draftSelectedEntityId=entries.has(id)?id:'';
      picker.value=state.draftSelectedEntityId;updatePickerVisibility();
      editor.hidden=true;move.setAttribute('aria-expanded','false');
      offsets.forEach(input=>{input.value='0';});
      setDraftRevisionTarget();draw();showStatus('');
    }
    function updatePickerVisibility(){
      move.hidden=move.disabled=!picker.value;
      tools.hidden=picker.hidden&&move.hidden;
    }
    function options(ids,visible=false){
      picker.replaceChildren(new Option('选择图元',''),...ids.map(id=>new Option(id,id)));
      label.hidden=picker.hidden=!visible;
    }
    function candidates(bounds){
      var sx=canvas.width/(frame.right-frame.left),sy=canvas.height/(frame.top-frame.bottom);
      var pad=2*canvas.width/Math.max(1,canvas.getBoundingClientRect().width);
      var left=(bounds[0]-frame.left)*sx-pad,right=(bounds[2]-frame.left)*sx+pad;
      var top=(frame.top-bounds[3])*sy-pad,bottom=(frame.top-bounds[1])*sy+pad;
      return [...entries].filter(([,part])=>part.box[0]<=right&&part.box[2]>=left&&part.box[1]<=bottom&&part.box[3]>=top).map(([id])=>id);
    }
    options([...entries.keys()]);select(state.draftSelectedEntityId);
    picker.onchange=function(){
      var id=picker.value;
      if(id)options([...entries.keys()]);
      select(id);
      if(id)move.focus();
    };
    pick.onclick=function(){
      var active=canvas.classList.toggle('active');pick.setAttribute('aria-pressed',String(active));
      options([...entries.keys()],active);
      picker.value=state.draftSelectedEntityId;
      updatePickerVisibility();
      showStatus(active?'在图纸上点选要修改的图元。':'');
    };
    canvas.onpointerup=function(event){
      if(!current()||state.draftRevisionRequest||!canvas.classList.contains('active')||event.button!==0)return;
      var rect=canvas.getBoundingClientRect();if(!rect.width||!rect.height)return;
      var x=(event.clientX-rect.left)*canvas.width/rect.width,y=(event.clientY-rect.top)*canvas.height/rect.height;
      var hits=[];
      context.save();context.lineWidth=14*canvas.width/rect.width;context.lineCap='round';context.lineJoin='round';
      for(var [id,part] of entries){
        if(part.stroke&&context.isPointInStroke(part.stroke,x,y)||part.label&&context.isPointInPath(part.label,x,y))hits.push(id);
      }
      context.restore();
      if(hits.length===1){options([...entries.keys()]);select(hits[0]);}
      else if(hits.length>1){options(hits,true);select('');showStatus('此处有多个图元，请从列表选一个。');picker.focus();}
      else showStatus('请点在图元的线条或文字上。');
    };
    move.onclick=function(){
      if(!picker.value||state.draftRevisionRequest)return;
      editor.hidden=!editor.hidden;move.setAttribute('aria-expanded',String(!editor.hidden));
      if(!editor.hidden)offsets[0].focus();
      draw();notifySize();
    };
    editor.oninput=draw;
    unit.onchange=function(){
      var scale=unit.value==='mm'?1000:1;
      offsets.forEach(function(input){
        var metres=input.valueAsNumber/unitsPerMetre;
        input.min=String(-20000*scale);input.max=String(20000*scale);
        if(Number.isFinite(metres))input.value=String(metres*scale);
      });
      unitsPerMetre=scale;draw();
    };
    submit.onclick=async function(){
      var reference=state.cadRevision?.reference?.revise,entityId=picker.value;
      if(!current()||state.draftRevisionRequest||state.saveRequest||!entries.has(entityId)||reference?.operation!=='cedge_revise_cad_draft'
        || reference.arguments?.uri!==drawing.draftUri||!offsets.every(input=>input.reportValidity()))return;
      var offset=offsets.map(input=>input.valueAsNumber/unitsPerMetre);
      if(!offset.some(value=>value!==0)){showStatus('请输入 X 或 Y 的偏移量。');return;}
      var active={uri:drawing.draftUri};state.draftRevisionRequest=active;
      picker.disabled=pick.disabled=move.disabled=unit.disabled=submit.disabled=true;offsets.forEach(input=>input.readOnly=true);
      showStatus('正在生成修订预览…');
      try{
        var result=drawingPreviewResult(await callPanelTool(reference.operation,{...reference.arguments,commands:[{op:'move',entityId,offset}]},60000));
        if(!current()||state.draftRevisionRequest!==active)return;
        var parent=result?._meta?.['cedge/cadDraftRevision']?.parent;
        if(result?.isError||parent?.uri!==active.uri||parent.sourceSha256!==drawing.sourceSha256)
          throw new Error(result?.content?.find(item=>item.type==='text')?.text||'修订没有确认，请重试。');
        acceptCadFile(result);
      }catch(problem){if(current())showStatus(problem?.message||'修订没有确认，请重试。');}
      finally{
        if(state.draftRevisionRequest===active)state.draftRevisionRequest=null;
        if(current()){
          picker.disabled=pick.disabled=move.disabled=unit.disabled=submit.disabled=false;offsets.forEach(input=>input.readOnly=false);
          updateControls();
        }
      }
    };
    return {candidates:candidates,inspectRegion:function(bounds){
      if(!current()||state.draftRevisionRequest)return;
      var hits=candidates(bounds);
      if(!hits.length){showStatus('圈选范围内没有可选图元。');return;}
      options(hits,hits.length>1);select(hits.length===1?hits[0]:'');
      showStatus(hits.length===1?'已选中 '+hits[0]:'找到 '+hits.length+' 个候选图元，请从列表确认。');
      (hits.length===1?move:picker).focus();
    }};
  }
`;
