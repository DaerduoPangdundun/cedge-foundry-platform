import {localDrawingPreviewScript} from "./platform_mcp_apps_drawing_local_view.js";

export const importedDrawingViewScript=String.raw`
  ${localDrawingPreviewScript}
  function originalDrawingEditor(value,link) {
    return ['image/vnd.dxf','image/vnd.dwg'].includes(link?.mimeType) && value?.operation==='cedge_edit_drawing'
      && value.arguments?.operation==='inspect' && value.arguments?.uri===link.uri ? value:null;
  }
  function originalDrawingResult(value) {
    var result=drawingPreviewResult(value);
    return result?.structuredContent || result;
  }
  function originalDrawingJob(value) {
    var job=originalDrawingResult(value);
    return job?.kind==='foundry_cad_drawing_edit_pending' && job.ok===true
      && /^foundry:\/\/cad-downloads\/v1\//u.test(job.uri || '')
      && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u.test(job.jobId || '')
      && /^[a-f0-9]{64}$/u.test(job.sourceSha256 || '') && ['repair','draw'].includes(job.editOperation)?job:null;
  }
  function isOriginalDrawingResult(value) {
    return ['foundry_cad_drawing_repair','foundry_cad_drawing_repair_failed'].includes(originalDrawingResult(value)?.kind);
  }
  function isOriginalDrawingPreview(value) {
    var data=originalDrawingResult(value);
    return data?.kind==='foundry_cad_drawing_preview_status' || data?.previewRead===true;
  }
  function originalDrawingImage(result,meta) {
    var value=inlinePng(result) || meta['cedge/drawingRepairImage'];
    return value?.type==='image' && value.mimeType==='image/png' && typeof value.data==='string'
      && value.data.length<=524288 && /^iVBORw0KGgo[A-Za-z0-9+/=]+$/u.test(value.data)?value:null;
  }
  async function originalDrawingVector(vector,data) {
    if(!vector || vector.encoding!=='gzip+base64' || typeof vector.data!=='string' || vector.data.length>305836
      || !/^[A-Za-z0-9+/]+={0,2}$/u.test(vector.data) || !/^[a-f0-9]{64}$/u.test(vector.sha256 || '')
      || vector.sha256!==data.imageSha256 || !Number.isSafeInteger(vector.rawBytes) || vector.rawBytes<1 || vector.rawBytes>4194304)
      throw new Error('Invalid drawing preview.');
    var compressed=Uint8Array.from(atob(vector.data),function(value){return value.charCodeAt(0);});
    if(compressed.byteLength>229376)throw new Error('Invalid drawing preview.');
    if(globalThis.crypto?.subtle){
      var digest=new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256',compressed));
      if(Array.from(digest,function(byte){return byte.toString(16).padStart(2,'0');}).join('')!==vector.sha256)throw new Error('Invalid drawing preview.');
    }
    var bytes=new Uint8Array(vector.rawBytes);
    await inflateCadPreview(compressed,bytes);
    var xml=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
    if(!xml.startsWith('<svg xmlns="http://www.w3.org/2000/svg" ') || !xml.endsWith('</svg>'))throw new Error('Invalid drawing preview.');
    var src=await new Promise(function(resolve,reject){
      var encoder=new FileReader();encoder.onload=function(){resolve(encoder.result);};encoder.onerror=reject;
      encoder.readAsDataURL(new Blob([bytes],{type:'image/svg+xml'}));
    });
    var probe=new Image();probe.src=src;
    await probe.decode();
    return validDrawingRepairRegion(data.viewRegion)?{src:src,svg:xml}:{src:src};
  }
  function canDrawVector() {
    return typeof DecompressionStream==='function' && typeof FileReader==='function' && typeof Image.prototype.decode==='function';
  }
  function changedDrawingDetail(panel,data) {
    var changed=data.revision?.changed ?? data.continuation?.targets;
    if(!Array.isArray(changed)||!changed.length||!Array.isArray(data.entities))return false;
    var entities=data.entities.filter(item=>changed.some(target=>item.handle===target.handle&&item.fingerprint===target.fingerprint));
    if(!entities.length||data.revision&&entities.length!==changed.length)return false;
    if(entities.some(entity=>!['LINE','LWPOLYLINE','POLYLINE'].includes(entity.type)
      || !Array.isArray(entity.vertices)||entity.vertices.length<2||entity.vertices.length>256
      || !entity.vertices.every(point=>Array.isArray(point)&&point.length===2&&point.every(Number.isFinite))))return false;
    var points=entities.flatMap(entity=>entity.vertices);
    if(points.length>512)return false;
    var xs=points.map(function(point){return point[0];}),ys=points.map(function(point){return point[1];});
    var x0=Math.min(...xs),y0=Math.min(...ys),dx=Math.max(...xs)-x0,dy=Math.max(...ys)-y0;
    var scale=Math.min(224/Math.max(dx,1e-12),58/Math.max(dy,1e-12));
    var locate=point=>[128+(point[0]-x0-dx/2)*scale,45-(point[1]-y0-dy/2)*scale];
    var ns='http://www.w3.org/2000/svg',graphic=document.createElementNS(ns,'svg');
    graphic.setAttribute('viewBox','0 0 256 90');graphic.style.width='100%';graphic.style.height='64px';graphic.style.stroke='none';
    graphic.setAttribute('role','img');graphic.setAttribute('aria-label',data.revision?'已修改的图元':'已恢复的图元');
    for(var entity of entities){
      var coordinates=entity.vertices.map(locate);
      if(entity.closed)coordinates.push(coordinates[0]);
      var line=document.createElementNS(ns,'polyline');line.setAttribute('points',coordinates.map(function(p){return p.join(',');}).join(' '));
      line.setAttribute('fill','none');line.setAttribute('stroke','var(--accent, #145cf0)');line.setAttribute('stroke-width','2');graphic.append(line);
    }
    if(entities.length===1)points.map(locate).forEach(function(point){
      var dot=document.createElementNS(ns,'circle');dot.setAttribute('cx',point[0]);dot.setAttribute('cy',point[1]);dot.setAttribute('r','2');
      dot.setAttribute('fill','var(--accent, #145cf0)');graphic.append(dot);
    });
    panel.append(graphic);return true;
  }
  function monitorDrawingPreview(panel,data,onReady,embeddedVector,viewRegion,showDetail,openOverview) {
    var draftUri=data.uri,sourceSha256=data.sourceSha256;
    var original=!data.revision;
    var actions=document.createElement('div');actions.className='drawing-image-actions';
    var status=document.createElement('span');status.className='subtle';status.setAttribute('role','status');actions.append(status);
    var retry=document.createElement('button');retry.type='button';retry.className='file-preview-button';retry.textContent='重试看图';retry.hidden=true;actions.append(retry);
    if(openOverview){
      var overview=document.createElement('button');overview.type='button';overview.className='file-preview-button';
      overview.textContent='查看全图';overview.onclick=openOverview;actions.append(overview);
    }
    panel.append(actions);if(showDetail)changedDrawingDetail(panel,data);
    function current(){return !disposed && panel.isConnected && state.importedDrawing===data;}
    async function poll(retrying,rasterOnly){
      retry.hidden=true;status.textContent=viewRegion?'正在加载局部…':original?'正在加载图纸…':'全图更新中…';notifySize();
      var vector=!rasterOnly&&canDrawVector(),deadline=Date.now()+160000,delay=750,failures=0;
      while(current() && Date.now()<deadline){
        try{
          var args={operation:'preview',uri:draftUri,sourceSha256:sourceSha256};
          if(viewRegion)args.viewRegion=viewRegion;
          if(vector)args.presentation='app-vector';
          if(retrying)args.retry=true;
          var result=drawingPreviewResult(await callPanelTool('cedge_edit_drawing',args,14000));
          if(!current())return;
          var shape=originalDrawingResult(result);
          if(result?.isError || shape?.uri!==draftUri || shape.sourceSha256!==sourceSha256)break;
          if(JSON.stringify(shape.viewRegion??null)!==JSON.stringify(viewRegion??null))break;
          retrying=false;failures=0;
          if(shape.kind==='foundry_cad_drawing_preview_status'){
            if(shape.state==='failed' && vector){vector=false;continue;}
            if(shape.state!=='pending')break;
          }else if(shape.kind==='foundry_cad_drawing_repair' && shape.previewRead===true && shape.ok===true){
            if(!/^[a-f0-9]{64}$/u.test(shape.imageSha256 || '')||!/^[a-f0-9]{64}$/u.test(shape.sceneSha256 || ''))break;
            var picture=originalDrawingImage(result,result._meta || {});
            if(!picture && vector) {
              try{picture=await originalDrawingVector(result._meta?.['cedge/drawingRepairVector'],shape);}
              catch{vector=false;continue;}
            }
            if(!current())return;
            if(!picture)break;
            onReady(picture,shape);return;
          }else break;
        }catch{if(++failures>=3)break;}
        await new Promise(function(resolve){setTimeout(resolve,delay);});
        delay=Math.min(2500,delay+500);
      }
      if(current()){status.textContent=viewRegion?'局部未能加载':original?'图纸未能加载':'全图未能更新';retry.hidden=false;notifySize();}
    }
    retry.onclick=function(){if(current()&&!retry.hidden)void poll(true);};
    if(embeddedVector&&canDrawVector()){
      status.textContent='正在加载图纸…';
      void originalDrawingVector(embeddedVector,data).then(function(picture){
        if(current())onReady(picture,data);
      },function(){
        if(!current())return;
        if(canCall())void poll(false,true);
        else{status.textContent='图纸未能加载';notifySize();}
      });
    }else if(canCall())void poll(false);
    else status.textContent='当前客户端无法显示图纸预览';
  }
  function drawingUnit(code) {
    return ({1:'英寸',2:'英尺',4:'毫米',5:'厘米',6:'米',7:'千米'})[code] || '源图单位';
  }
  function captureDrawingRepairViewport() {
    if(validDrawingRepairRegion(state.importedDrawing?.viewRegion))return {region:state.importedDrawing.viewRegion};
    var view=node('content').querySelector('.drawing-image-viewport.zoomed');
    var layer=view?.querySelector('.drawing-image-layer');
    var frame=state.importedDrawing?.frame;
    if(!layer || !layer.clientWidth || !layer.clientHeight || !frame || frame.right<=frame.left || frame.top<=frame.bottom)return null;
    return {x:frame.left+(view.scrollLeft+view.clientWidth/2)*(frame.right-frame.left)/layer.clientWidth,
      y:frame.top-(view.scrollTop+view.clientHeight/2)*(frame.top-frame.bottom)/layer.clientHeight,
      scale:layer.clientWidth/(frame.right-frame.left)};
  }
  function validDrawingRepairRegion(value) {
    return Array.isArray(value)&&value.length===4&&value.every(coordinate=>Number.isFinite(coordinate)&&Math.abs(coordinate)<=1e12)
      &&value[0]<=value[2]&&value[1]<=value[3];
  }
  function drawingContextRegion(bounds,units) {
    if(!validDrawingRepairRegion(bounds))return;
    var [left,bottom,right,top]=bounds;
    var minimum=({1:32,2:2.67,4:800,5:80,6:.8,7:.0008})[units] || 32;
    var padX=Math.max(1.75*(right-left),minimum/2),padY=Math.max(1.75*(top-bottom),minimum/2);
    return [Math.max(-1e12,left-padX),Math.max(-1e12,bottom-padY),Math.min(1e12,right+padX),Math.min(1e12,top+padY)];
  }
  function drawImportedDrawingPicture(panel,data,png,retained,openOverview,zoomRegion,source) {
    var actions=document.createElement('div');actions.className='drawing-image-actions';
    var viewport=document.createElement('div');viewport.className='drawing-image-viewport';
    var layer=document.createElement('div');layer.className='drawing-image-layer';layer.style.setProperty('--drawing-fit-width','100%');
    var img=document.createElement('img');img.alt=data.file.mimeType==='image/vnd.dwg'?'原始 DWG 修复预览':'原始 DXF 修复预览';layer.append(img);viewport.append(layer);
    var zoom=document.createElement('button');zoom.type='button';zoom.className='file-preview-button';
    zoom.textContent='放大';zoom.dataset.drawingZoomControl='';
    if(zoomRegion)zoom.dataset.drawingLocalZoom='';
    else zoom.setAttribute('aria-pressed','false');
    zoom.onclick=function(){
      if(zoomRegion&&!viewport.classList.contains('zoomed')&&!panel.querySelector('.drawing-markup.active,.drawing-markup-controls:not([hidden])')){
        zoomRegion();
      }else zoomDrawingPreview(zoom);
    };
    actions.append(zoom);
    if(openOverview){
      var overview=document.createElement('button');overview.type='button';overview.className='file-preview-button';
      overview.textContent='查看全图';overview.onclick=openOverview;actions.append(overview);
    }
    if(data.previewComplete===false){
      var notice=document.createElement('span');notice.className='subtle';notice.textContent='预览中部分图元未显示';actions.append(notice);
    }
    panel.append(actions,viewport);
    var selection=document.createElement('div');selection.className='drawing-selection';selection.hidden=true;
    selection.setAttribute('aria-hidden','true');layer.append(selection);
    var target=document.createElement('div');target.className='drawing-move-target';target.hidden=true;
    target.setAttribute('role','img');target.setAttribute('aria-label','拟移动位置');layer.append(target);
    var queuedMarks=document.createElement('div');queuedMarks.className='drawing-queued-marks';queuedMarks.setAttribute('aria-hidden','true');
    layer.append(queuedMarks);
    function centerAt(x,y){
      if(!viewport.classList.contains('zoomed'))zoomDrawingPreview(zoom);
      viewport.scrollLeft=x*layer.clientWidth-viewport.clientWidth/2;
      viewport.scrollTop=y*layer.clientHeight-viewport.clientHeight/2;
    }
    function selectionFrame(box){
      var frame=data.frame;
      if(!frame || ![frame.left,frame.bottom,frame.right,frame.top].every(Number.isFinite)
        || frame.right<=frame.left || frame.top<=frame.bottom)return null;
      if(box[2]<frame.left||box[0]>frame.right||box[3]<frame.bottom||box[1]>frame.top)return null;
      var x=value=>Math.max(0,Math.min(1,(value-frame.left)/(frame.right-frame.left)));
      var y=value=>Math.max(0,Math.min(1,(frame.top-value)/(frame.top-frame.bottom)));
      return [x(box[0]),y(box[3]),x(box[2]),y(box[1])];
    }
    function showBounds(element,area){
      element.hidden=!area;
      if(!area)return;
      element.style.left=(area[0]*100)+'%';element.style.top=(area[1]*100)+'%';
      element.style.width=((area[2]-area[0])*100)+'%';element.style.height=((area[3]-area[1])*100)+'%';
      if(element===selection){
        element.style.left=((area[0]+area[2])*50)+'%';element.style.top=((area[1]+area[3])*50)+'%';
        element.style.transform='translate(-50%,-50%)';
      }
    }
    function showMoveTarget(bounds,dx,dy,vertex){
      var area=null;
      if(bounds && Number.isFinite(dx) && Number.isFinite(dy) && (dx!==0 || dy!==0)){
        var moved=[bounds[0]+dx,bounds[1]+dy,bounds[2]+dx,bounds[3]+dy],frame=data.frame;
        if(frame && moved.every(Number.isFinite) && moved[0]<=frame.right && moved[2]>=frame.left
          && moved[1]<=frame.top && moved[3]>=frame.bottom)area=selectionFrame(moved);
      }
      showBounds(target,area);
      target.classList.toggle('move-vertex',vertex);
      if(vertex && area){target.style.removeProperty('width');target.style.removeProperty('height');}
    }
    function showQueuedEdits(entries){
      queuedMarks.replaceChildren();
      var frame=data.frame;
      if(!frame||frame.right<=frame.left||frame.top<=frame.bottom||!entries.size)return;
      var ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
      svg.setAttribute('viewBox','0 0 1000 1000');svg.setAttribute('preserveAspectRatio','none');
      entries.forEach(function(entry){
        var {command,bounds,points}=entry;
        var offsets=new Map(),delta=command.operation==='move'?command.deltaDrawingUnits:null;
        if(command.operation==='move-vertex')offsets.set(command.vertexIndex,command.deltaDrawingUnits);
        if(command.operation==='move-vertices'){
          command.vertices.forEach(vertex=>offsets.set(vertex.vertexIndex,vertex.deltaDrawingUnits));
        }
        if((delta||offsets.size)&&points.length>=2&&points.every(point=>Array.isArray(point)&&point.length===2&&point.every(Number.isFinite))){
          var moved=points.map(function(point,index){
            var offset=delta??offsets.get(index);
            return offset?[point[0]+offset[0],point[1]+offset[1]]:point;
          });
          var xs=moved.map(point=>point[0]),ys=moved.map(point=>point[1]);
          if(!selectionFrame([Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)]))return;
          var shape=document.createElementNS(ns,entry.closed?'polygon':'polyline');
          shape.setAttribute('points',moved.map(point=>[
            (point[0]-frame.left)*1000/(frame.right-frame.left),(frame.top-point[1])*1000/(frame.top-frame.bottom)
          ].join(',')).join(' '));
          shape.setAttribute('vector-effect','non-scaling-stroke');svg.append(shape);
          return;
        }
        var box=delta?[bounds[0]+delta[0],bounds[1]+delta[1],bounds[2]+delta[0],bounds[3]+delta[1]]:bounds;
        var area=selectionFrame(box);
        if(!area)return;
        var marker=document.createElement('div');marker.className='drawing-move-target';
        showBounds(marker,area);queuedMarks.append(marker);
        if(command.operation==='set-text'||command.operation==='set-attribute'){
          var text=document.createElement('span');text.className='drawing-queued-label';
          text.style.left=(area[0]*100)+'%';text.style.top=(area[1]*100)+'%';
          text.textContent=(command.text??command.value).slice(0,80);queuedMarks.append(text);
        }
      });
      if(svg.childElementCount)queuedMarks.prepend(svg);
    }
    img.addEventListener('load',function(){
      if(!img.isConnected)return;
      var frame=data.frame;
      if(retained&&!retained.region&&frame&&frame.right>frame.left&&frame.top>frame.bottom){
        var width=Math.max(viewport.clientWidth,Math.min(10000,retained.scale*(frame.right-frame.left)));
        layer.style.setProperty('--drawing-zoom-width',width+'px');
        centerAt((retained.x-frame.left)/(frame.right-frame.left),(frame.top-retained.y)/(frame.top-frame.bottom));
      }
      if(canCall())addDrawingMarkup(panel,actions,layer,img,{sourceSha256:source.sourceSha256,fileName:source.file.name,
        get uri(){return source.uri;}},data,function(bounds){
        return openImportedDrawing(null,{operation:'inspect',uri:source.uri,sourceSha256:source.sourceSha256,region:bounds},false);
      });
      notifySize();
    },{once:true});
    img.src=png.src || 'data:image/png;base64,'+png.data;
    return {selection:selection,selectionFrame:selectionFrame,showBounds:showBounds,
      showMoveTarget:showMoveTarget,showQueuedEdits:showQueuedEdits};
  }
  function curveParameterFields(units) {
    var field=document.createElement('fieldset');field.className='step-vector';
    field.innerHTML='<legend>圆参数</legend><div><label>半径（'+drawingUnit(units)+'）'
      +'<input type="number" name="radiusDrawingUnits" min="0" max="1000000000000" step="any" required></label></div>'
      +'<div data-curve-angles><label>起始角（°）<input type="number" name="startAngleDegrees" min="-360" max="360" step="any" required></label>'
      +'<label>终止角（°）<input type="number" name="endAngleDegrees" min="-360" max="360" step="any" required></label></div>';
    return field;
  }
  function showCurveParameters(field,visible,arc) {
    field.hidden=field.disabled=!visible;
    field.querySelector('legend').textContent=arc?'圆弧参数（角度从 +X 逆时针计）':'圆参数';
    var angles=field.querySelector('[data-curve-angles]');angles.hidden=!arc;
    angles.querySelectorAll('input').forEach(input=>{input.disabled=!arc;});
  }
  function readCurveParameters(field) {
    var values={};
    for(var input of field.querySelectorAll('input:not(:disabled)')){
      if(!input.reportValidity())return null;
      values[input.name]=input.valueAsNumber;
    }
    if(!(values.radiusDrawingUnits>0)){error('请输入大于零的半径。');return null;}
    if('startAngleDegrees' in values && (values.endAngleDegrees-values.startAngleDegrees)%360===0){
      error('请输入圆心角大于零的圆弧。');return null;
    }
    return values;
  }
  function addImportedDraftForm(data,selectedEntity,editor) {
    var dxf=data.format==='DXF';
    if(dxf&&!selectedEntity)return;
    var form=document.createElement('form');form.id='drawing-draft-form';form.className='file-preview-handoff';
    form.innerHTML='<div class="step-fields"><div><label for="drawing-draft-kind">续画图元</label><select id="drawing-draft-kind">'
      +'<option value="line">直线</option><option value="polyline">多段线</option>'
      +(dxf?'':'<option value="circle">圆</option><option value="arc">圆弧</option><option value="text">单行文字</option>')+'</select></div></div>'
      +'<div data-draft-points></div><div class="drawing-image-actions" data-draft-polyline hidden>'
      +'<button type="button" class="file-preview-button" data-draft-add>增加顶点</button>'
      +'<button type="button" class="file-preview-button" data-draft-remove>移除最后一个顶点</button>'
      +'<label><input type="checkbox" data-draft-closed>闭合</label></div>'
      +'<button type="submit" class="file-preview-button">续画预览</button>';
    var kind=form.querySelector('select'),points=form.querySelector('[data-draft-points]');
    var add=form.querySelector('[data-draft-add]'),remove=form.querySelector('[data-draft-remove]');
    var closed=form.querySelector('[data-draft-closed]'),submit=form.querySelector('[type="submit"]');
    var curveFields=dxf?null:curveParameterFields(data.insUnits);
    if(curveFields)submit.before(curveFields);
    var textFields=dxf?null:document.createElement('fieldset');
    if(textFields){
      textFields.className='step-vector';textFields.innerHTML='<legend>单行文字</legend><label>文字内容<input name="text" maxlength="8192" required></label>'
        +'<div><label>文字高度（'+drawingUnit(data.insUnits)+'）<input type="number" name="heightDrawingUnits" min="0" max="1000000000000" step="any" required></label></div>';
      submit.before(textFields);
    }
    function update() {
      var polyline=kind.value==='polyline',arc=kind.value==='arc',curved=arc||kind.value==='circle',text=kind.value==='text';
      form.querySelector('[data-draft-polyline]').hidden=!polyline;
      points.firstElementChild.querySelector('legend').textContent=curved?'圆心':text?'文字起点':'顶点 1';
      for(var i=1;i<points.children.length;++i){
        var visible=i===1?!curved&&!text:polyline;
        points.children[i].hidden=points.children[i].disabled=!visible;
      }
      if(curveFields)showCurveParameters(curveFields,curved,arc);
      if(textFields)textFields.hidden=textFields.disabled=!text;
      add.disabled=points.children.length>=256;
      remove.disabled=points.children.length<=2;
      notifySize();
    }
    function addPoint() {
      var row=document.createElement('fieldset'),number=points.children.length+1;
      row.className='step-vector drawing-repair-offset';
      row.innerHTML='<legend>顶点 '+number+'</legend><div><label>X<input type="number" step="any" required min="-1000000000000" max="1000000000000"></label>'
        +'<label>Y<input type="number" step="any" required min="-1000000000000" max="1000000000000"></label></div>';
      points.append(row);
    }
    addPoint();addPoint();update();
    kind.onchange=update;
    add.onclick=function(){addPoint();update();points.lastElementChild.querySelector('input').focus();};
    remove.onclick=function(){if(points.children.length>2)points.lastElementChild.remove();update();};
    form.onsubmit=function(event){
      event.preventDefault();
      var selected=Array.from(points.children).filter(row=>!row.disabled)
        .map(row=>Array.from(row.querySelectorAll('input'),input=>input.valueAsNumber));
      var entity;
      if(kind.value==='line')entity={kind:'line',start:selected[0],end:selected[1]};
      else if(kind.value==='polyline')entity={kind:'polyline',points:selected,closed:closed.checked};
      else if(kind.value==='text'){
        var height=textFields.querySelector('[name="heightDrawingUnits"]').valueAsNumber;
        if(!(height>0)){error('请输入大于零的文字高度。');return;}
        entity={kind:'text',position:selected[0],heightDrawingUnits:height,text:textFields.querySelector('[name="text"]').value};
      }
      else{
        var parameters=readCurveParameters(curveFields);if(!parameters)return;
        entity={kind:kind.value,center:selected[0],...parameters};
      }
      openImportedDrawing(submit,{operation:'draw',uri:data.uri,sourceSha256:data.sourceSha256,entities:[entity],
        ...(dxf?{anchorHandle:selectedEntity.value}:{})},false);
    };
    var details=document.createElement('details'),summary=document.createElement('summary'),hint=document.createElement('p');
    details.className='drawing-editor';summary.textContent='添加图形';
    if(dxf){hint.className='subtle';hint.textContent='新图形使用所选对象的图层和楼层。';form.prepend(hint);}
    details.append(summary,form);details.ontoggle=notifySize;
    editor.append(details);
  }
  function drawImportedDrawing(data,png,embeddedVector) {
    state.importedDrawing=data;
    var queued=drawingQueuedCommands(data);
    if(!queued){
      queued=new Map();
      state.drawingQueuedEdits={uri:data.uri,sourceSha256:data.sourceSha256,entries:queued};
    }
    var savedRegion=data.continuation?.selectionRegion;
    if(validDrawingRepairRegion(savedRegion))state.drawingRepairRegion={uri:data.uri,bounds:savedRegion};
    if(!data.revision && Array.isArray(data.continuation?.targets)){
      var savedTarget=data.continuation.targets[0],savedEntity=data.entities?.[0];
      state.selectDrawingVertex=Boolean(savedEntity && savedTarget?.handle===savedEntity.handle
        && savedTarget.fingerprint===savedEntity.fingerprint && Number.isSafeInteger(savedTarget.vertexIndex)
        && savedTarget.vertexIndex>=0 && savedTarget.vertexIndex<savedEntity.vertices?.length);
      state.drawingRepairVertex=state.selectDrawingVertex?savedTarget.vertexIndex:undefined;
    }
    var retained=state.drawingRepairViewport;
    var viewer=document.createElement('div');node('content').append(viewer);
    var picture,updateSelection,overview,detail,pending,pendingKey,activeView;
    function showView(view) {
      pending=null;pendingKey=null;activeView=view;
      state.drawingRepairViewport=null;
      data.viewRegion=view.region;data.frame=view.shape.frame;
      data.previewComplete=view.shape.previewComplete;data.previewPending=false;
      data.sceneSha256=view.shape.sceneSha256;data.imageSha256=view.shape.imageSha256;
      viewer.replaceChildren(view.panel);picture=view.picture;picture.showQueuedEdits(queued);updateSelection?.();notifySize();
    }
    function buildView(image,shape,region,key,zoomRegion) {
      var panel=document.createElement('section');panel.className='drawing-preview';
      var imageData={...data,frame:shape.frame,imageSha256:shape.imageSha256,sceneSha256:shape.sceneSha256,previewComplete:shape.previewComplete};
      var view={panel:panel,shape:imageData,region:region,key:key,picture:drawImportedDrawingPicture(panel,imageData,image,
        region?null:retained,region?function(){requestView();}:undefined,zoomRegion,data)};
      if(region)detail=view;else overview=view;
      showView(view);
    }
    function showLocalView(tile,region,key){
      var image=cropDrawingVector(tile,region);
      if(!image)return false;
      var spanX=region[2]-region[0],spanY=region[3]-region[1];
      var closer=[region[0]+spanX/6,region[1]+spanY/6,region[2]-spanX/6,region[3]-spanY/6];
      var zoomRegion=spanX>0.0002&&spanY>0.0002?function(){requestView(closer);}:undefined;
      buildView(image,{...tile.shape,frame:image.frame},region,key,zoomRegion);
      return true;
    }
    function requestView(region,vector) {
      var key=JSON.stringify(region??null),cached=region?(detail?.key===key?detail:null):overview;
      if(cached){if(cached!==activeView||pending)showView(cached);return;}
      if(pendingKey===key)return;
      var tile=state.drawingPreviewTile;
      if(region&&tile?.uri===data.uri&&tile.sourceSha256===data.sourceSha256&&showLocalView(tile,region,key))return;
      pending?.remove();pending=document.createElement('section');pending.className='drawing-preview';pendingKey=key;
      viewer.append(pending);
      var requested=region&&canDrawVector()?drawingPreviewNeighborhood(region):region;
      monitorDrawingPreview(pending,data,function(image,shape){
        var nextTile=drawingVectorTile(image,shape);
        if(nextTile&&nextTile.sourceSha256===data.sourceSha256){
          if(nextTile.uri===data.uri)state.drawingPreviewTile=nextTile;
          if(showLocalView(nextTile,region,key))return;
        }
        buildView(image,shape,shape.viewRegion??region,key);
      },vector,requested,!picture,
        region&&!picture?function(){requestView();}:undefined);
    }
    function showChangedPreview(region){
      if(data.format!=='DWG'||!(data.file?.size>=4*1024*1024))return false;
      var panel=document.createElement('section');panel.className='drawing-preview';
      if(!changedDrawingDetail(panel,data))return false;
      var actions=document.createElement('div');actions.className='drawing-image-actions';
      var status=document.createElement('span');status.className='subtle';status.setAttribute('role','status');
      status.textContent=data.revision?'已更新的图元':'已定位上次修改';actions.append(status);
      function addView(label,bounds){
        var button=document.createElement('button');button.type='button';button.className='file-preview-button';button.textContent=label;
        button.onclick=function(){requestView(bounds);};actions.append(button);
      }
      if(region)addView('查看局部',region);
      addView('查看全图');
      panel.prepend(actions);viewer.append(panel);pending=panel;
      return true;
    }
    var onlyEntity=data.entities?.length===1?data.entities[0]:null;
    var focusTarget=onlyEntity&&[...(data.revision?.changed??[]),...(data.continuation?.targets??[])]
      .some(item=>item.handle===onlyEntity.handle&&item.fingerprint===onlyEntity.fingerprint);
    var explicitHandle=state.drawingRepairQuery?.uri===data.uri&&state.drawingRepairQuery.handle===onlyEntity?.handle;
    var queriedRegion=state.drawingRepairQuery?.uri===data.uri?state.drawingRepairQuery.region:undefined;
    var initialRegion=validDrawingViewportRegion(queriedRegion)?queriedRegion:
      retained?.region??((focusTarget||explicitHandle)&&drawingContextRegion(onlyEntity?.bounds,data.insUnits));
    if(png)buildView(png,data);
    else if(embeddedVector)requestView(undefined,embeddedVector);
    else if(canCall()&&!showChangedPreview(initialRegion||undefined))requestView(initialRegion||undefined);
    if(!canCall())return;
    var editor=document.createElement('details'),summary=document.createElement('summary');
    editor.className='drawing-editor';summary.textContent='精确调整';editor.append(summary);
    editor.open=state.drawingEditorOpen===true;
    editor.ontoggle=function(){
      if(!editor.isConnected||state.importedDrawing!==data)return;
      state.drawingEditorOpen=editor.open;updateSelection?.();notifySize();
    };
    var form=document.createElement('div');form.id='drawing-repair-form';form.className='file-preview-handoff';
    var queueActions=document.createElement('div');queueActions.className='drawing-image-actions drawing-queue-actions';
    queueActions.hidden=true;queueActions.setAttribute('data-drawing-queue','');
    var queueStatus=document.createElement('span');queueStatus.className='subtle';queueStatus.setAttribute('role','status');
    var applyQueue=document.createElement('button');applyQueue.type='button';applyQueue.className='file-preview-button';
    applyQueue.textContent='应用暂存修改';applyQueue.setAttribute('data-drawing-queue-apply','');
    var removeQueued=document.createElement('button');removeQueued.type='button';removeQueued.className='file-preview-button';
    removeQueued.textContent='移除最后一项';removeQueued.setAttribute('data-drawing-queue-remove','');
    queueActions.append(queueStatus,applyQueue,removeQueued);
    function refreshQueue(){
      queueActions.hidden=queued.size===0;
      queueStatus.textContent=queued.size?'待应用 '+queued.size+' 项':'';
      if(submit)submit.hidden=queued.size>0;
      picture?.showQueuedEdits(queued);
      notifySize();
    }
    applyQueue.onclick=function(){
      if(!queued.size||!drawingLocalRevisionMatches(state.drawingQueuedEdits,data))return;
      openImportedDrawing(applyQueue,{operation:'repair',uri:data.uri,sourceSha256:data.sourceSha256,
        commands:Array.from(queued.values(),entry=>entry.command)},false);
    };
    removeQueued.onclick=function(){
      if(state.drawingRepairRequest||state.saveRequest||!drawingLocalRevisionMatches(state.drawingQueuedEdits,data))return;
      var last=Array.from(queued.keys()).pop();
      if(last!==undefined)queued.delete(last);
      clearError();refreshQueue();
    };
    var entities=(Array.isArray(data.entities)?data.entities:[]).filter(function(item){
      return /^[a-fA-F0-9]{1,16}$/u.test(item?.handle || '') && /^[a-f0-9]{64}$/u.test(item.fingerprint || '')
        && typeof item.type==='string' && Array.isArray(item.bounds) && item.bounds.length===4 && item.bounds.every(Number.isFinite);
    });
    var pair=state.drawingRepairQuery?.uri===data.uri?state.drawingRepairQuery:null,entity;
    if(!entities.length){
      var empty=document.createElement('p');empty.className='subtle';empty.textContent='当前范围没有可修复的模型图元。';form.append(empty);
    }else{
      form.innerHTML='<div class="step-fields" data-drawing-edit-choices><div><label for="drawing-repair-entity">调整对象</label><select id="drawing-repair-entity"></select></div>'
        +'<div><label for="drawing-repair-command">调整方式</label><select id="drawing-repair-command"><option value="move">移动图元</option>'
        +'<option value="move-vertex" hidden disabled>移动顶点</option><option value="set-text" hidden disabled>修改文字</option>'
        +'<option value="set-attribute" hidden disabled>修改属性值</option>'
        +'<option value="set-curve" hidden disabled>修改圆或圆弧</option>'
        +'<option value="set-block-transform" hidden disabled>旋转或缩放图块</option>'
        +'<option value="set-layer" hidden disabled>调整图层</option><option value="erase" hidden disabled>移除图元</option>'
        +'</select></div></div><p id="drawing-repair-bounds" class="subtle"></p>'
        +'<button class="file-preview-button" type="button" data-drawing-locate>定位图元</button>'
        +'<div id="drawing-repair-vertices" hidden></div><fieldset class="step-vector drawing-repair-offset"><legend>偏移量（'+drawingUnit(data.insUnits)+'）</legend>'
        +'<div><label>X<input type="number" value="0" step="any" required min="-1000000000000" max="1000000000000"></label>'
        +'<label>Y<input type="number" value="0" step="any" required min="-1000000000000" max="1000000000000"></label></div></fieldset>'
        +'<div id="drawing-repair-layer-field" hidden><label for="drawing-repair-layer">目标图层</label>'
        +'<input id="drawing-repair-layer" list="drawing-repair-layers" pattern="[0-9a-fA-F]{1,16}" required autocomplete="off">'
        +'<datalist id="drawing-repair-layers"></datalist></div>'
        +'<div id="drawing-repair-text-field" hidden><label for="drawing-repair-text">文字</label><textarea id="drawing-repair-text" maxlength="8192" rows="4" required></textarea>'
        +'<button type="button" class="file-preview-button" data-drawing-load-text hidden>读取文字内容</button></div>'
        +'<button type="button" class="file-preview-button" data-drawing-repair-submit>预览修改</button>';
      entity=form.querySelector('#drawing-repair-entity');
      var operation=form.querySelector('#drawing-repair-command');
      var choices=form.querySelector('[data-drawing-edit-choices]');
      entity.parentElement.hidden=entities.length===1;
      var locate=form.querySelector('[data-drawing-locate]');
      var attributeLinks=document.createElement('div');attributeLinks.className='drawing-image-actions';
      locate.after(attributeLinks);
      var offsetField=form.querySelector('.drawing-repair-offset'),layerField=form.querySelector('#drawing-repair-layer-field');
      var coordinates=Array.from(offsetField.querySelectorAll('input')),layerInput=form.querySelector('#drawing-repair-layer');
      var layerChoices=form.querySelector('#drawing-repair-layers'),layerNames=new Map();
      var textField=form.querySelector('#drawing-repair-text-field'),textInput=form.querySelector('#drawing-repair-text');
      var loadText=form.querySelector('[data-drawing-load-text]');
      var submit=form.querySelector('[data-drawing-repair-submit]');
      submit.textContent='应用修改';
      var stage=document.createElement('button');stage.type='button';stage.className='file-preview-button';
      stage.textContent='暂存修改';stage.setAttribute('data-drawing-repair-stage','');submit.after(stage);
      var curveFields=curveParameterFields(data.insUnits);submit.before(curveFields);
      var blockField=document.createElement('fieldset');blockField.className='step-vector';blockField.id='drawing-repair-block';
      blockField.innerHTML='<legend>图块变换</legend><div><label>旋转角（°）'
        +'<input type="number" name="rotationDegrees" min="-360" max="360" step="any" required></label></div>'
        +'<div>'+['X','Y','Z'].map(axis=>'<label>'+axis+' 缩放<input type="number" name="scale'+axis+'" min="-1000000000000" max="1000000000000" step="any" required></label>').join('')+'</div>';
      submit.before(blockField);
      var blockRotation=blockField.querySelector('[name="rotationDegrees"]');
      var blockScale=Array.from(blockField.querySelectorAll('[name^="scale"]'));
      if(Array.isArray(data.layers))data.layers.forEach(function(layer){
        if(!/^[a-fA-F0-9]{1,16}$/u.test(layer?.handle || '')||typeof layer.name!=='string')return;
        layerNames.set(layer.handle,layer.name);
        var option=document.createElement('option');option.value=layer.handle;option.label=layer.name;layerChoices.append(option);
      });
      entities.forEach(function(item){var option=document.createElement('option');option.value=item.handle;
        option.textContent=[item.handle,item.type,item.layerName||layerNames.get(item.layerHandle)].filter(Boolean).join(' · ');entity.append(option);});
      function updateMoveTarget(){
        if(!picture)return;
        if(!editor.open||offsetField.hidden){picture.showMoveTarget(null,0,0,false);return;}
        var selected=entities.find(item=>item.handle===entity.value),vertex=operation.value==='move-vertex';
        var vertexIndex=form.querySelector('#drawing-repair-vertex-index')?.value;
        var point=vertex && vertexIndex!==undefined?selected?.vertices?.[Number(vertexIndex)]:null;
        var bounds=vertex?(point?[point[0],point[1],point[0],point[1]]:null):selected?.bounds;
        var deltas=coordinates.map(input=>input.valueAsNumber);
        picture.showMoveTarget(bounds,deltas[0],deltas[1],vertex);
      }
      updateSelection=function(){
        var explicitSelection=Boolean(pair?.handle||pair?.region&&entities.length===1||data.continuation?.targets?.length||data.revision);
        var selected=entities.find(item=>item.handle===entity.value);
        var area=selected&&(editor.open||explicitSelection)?picture?.selectionFrame(selected.bounds):null;
        locate.hidden=!selected;
        locate.onclick=function(){var region=drawingContextRegion(selected?.bounds,data.insUnits);if(region)requestView(region);};
        if(!picture)return;
        picture.showBounds(picture.selection,area);updateMoveTarget();
      };
      function update() {
        var selected=entities.find(item=>item.handle===entity.value),box=selected.bounds;
        var info=form.querySelector('#drawing-repair-bounds');
        var number=new Intl.NumberFormat('zh-CN',{useGrouping:false,maximumFractionDigits:9});
        info.textContent='范围（'+drawingUnit(data.insUnits)+'） X '+number.format(box[0])+' 至 '+number.format(box[2])+'，Y '+number.format(box[1])+' 至 '+number.format(box[3]);
        if(selected.block){
          var definition=selected.block.definitionName||selected.block.definitionHandle;
          info.textContent='图块 '+definition+' · 插入点（'+drawingUnit(data.insUnits)+'） X '+number.format(box[0])+'，Y '+number.format(box[1]);
        }
        if(selected.attribute)info.textContent='图块 '+selected.attribute.blockHandle+' · 属性 '+(selected.attribute.tag||selected.handle);
        attributeLinks.replaceChildren();
        function attributeLink(handle,label){
          var button=document.createElement('button');button.type='button';button.className='file-preview-button';
          button.textContent=label;
          button.onclick=function(){openImportedDrawing(button,{operation:'inspect',uri:data.uri,sourceSha256:data.sourceSha256,handle},false);};
          attributeLinks.append(button);
        }
        if(selected.attribute)attributeLink(selected.attribute.blockHandle,'查看所属图块');
        else if(selected.block?.hasAttributes){
          if(Array.isArray(selected.block.attributes)){
            selected.block.attributes.forEach(item=>attributeLink(item.handle,[item.tag,item.handle].filter(Boolean).join(' · ')));
          }else attributeLink(selected.handle,'查看图块属性');
        }
        attributeLinks.hidden=!attributeLinks.childElementCount;
        var layerName=selected.layerName||layerNames.get(selected.layerHandle)||selected.layerHandle;
        if(layerName)info.textContent+=' · 图层 '+layerName;
        var moveCommand=operation.querySelector('[value="move"]');
        var annotation=selected.type==='TEXT'||selected.type==='MTEXT';
        moveCommand.hidden=moveCommand.disabled=data.format!=='DXF'&&((annotation&&selected.canMove!==true)||Boolean(selected.attribute)||selected.block?.canMove===false);
        var vertexCommand=operation.querySelector('[value="move-vertex"]');
        vertexCommand.hidden=vertexCommand.disabled=selected.type!=='LWPOLYLINE'||selected.vertexCount>256;
        var textCommand=operation.querySelector('[value="set-text"]');
        textCommand.hidden=textCommand.disabled=selected.canEditText!==true;
        var attributeCommand=operation.querySelector('[value="set-attribute"]');
        attributeCommand.hidden=attributeCommand.disabled=!selected.attribute;
        var layerCommand=operation.querySelector('[value="set-layer"]');
        layerCommand.hidden=layerCommand.disabled=!selected.layerHandle;
        var eraseCommand=operation.querySelector('[value="erase"]');
        eraseCommand.hidden=eraseCommand.disabled=selected.canErase!==true;
        var curveCommand=operation.querySelector('[value="set-curve"]');
        curveCommand.hidden=curveCommand.disabled=!selected.curve;
        var blockCommand=operation.querySelector('[value="set-block-transform"]');
        blockCommand.hidden=blockCommand.disabled=!selected.block||(selected.block.hasAttributes===true&&selected.block.canTransform!==true);
        var available=Array.from(operation.options).filter(option=>!option.disabled);
        if(operation.selectedOptions[0]?.disabled)operation.value=available[0]?.value||'';
        operation.parentElement.hidden=available.length<2;
        choices.hidden=entity.parentElement.hidden&&operation.parentElement.hidden;
        offsetField.hidden=operation.value!=='move'&&operation.value!=='move-vertex';
        layerField.hidden=operation.value!=='set-layer';
        var editingAttribute=operation.value==='set-attribute';
        textField.hidden=operation.value!=='set-text'&&!editingAttribute;
        showCurveParameters(curveFields,operation.value==='set-curve',selected.type==='ARC');
        if(!curveFields.hidden)curveFields.querySelectorAll('input').forEach(input=>{input.value=selected.curve[input.name]??'';});
        blockField.hidden=blockField.disabled=operation.value!=='set-block-transform';
        if(!blockField.hidden){
          blockRotation.value=selected.block.rotationDegrees;
          blockScale.forEach((input,index)=>{input.value=selected.block.scale[index];});
        }
        if(!layerField.hidden)layerInput.value=selected.layerHandle;
        if(!textField.hidden){
          textField.querySelector('label').textContent=editingAttribute?'属性值':'文字';
          textInput.required=!editingAttribute;
          textInput.rows=editingAttribute?1:4;
          loadText.textContent=editingAttribute?'读取属性值':'读取完整文字';
          var value=editingAttribute?selected.text:selected.plainText??selected.text;
          textInput.hidden=typeof value!=='string';loadText.hidden=!textInput.hidden;
          if(!textInput.hidden)textInput.value=value;
          loadText.onclick=function(){openImportedDrawing(loadText,{operation:'inspect',uri:data.uri,sourceSha256:data.sourceSha256,handle:selected.handle},false);};
        }
        submit.disabled=!operation.value;
        updateSelection();
        var vertices=form.querySelector('#drawing-repair-vertices');vertices.replaceChildren();vertices.hidden=operation.value!=='move-vertex';
        if(vertices.hidden){updateMoveTarget();notifySize();return;}
        if(!selected.vertices?.length){
          var load=document.createElement('button');load.type='button';load.className='file-preview-button';load.textContent='读取顶点';vertices.append(load);
          load.onclick=function(){openImportedDrawing(load,{operation:'inspect',uri:data.uri,sourceSha256:data.sourceSha256,handle:selected.handle},false,true);};
        }else{
          var label=document.createElement('label'),select=document.createElement('select');label.htmlFor='drawing-repair-vertex-index';label.textContent='顶点';
          select.id=label.htmlFor;
          selected.vertices.forEach(function(point,index){
            var option=document.createElement('option');option.value=String(index);
            option.textContent=String(index+1)+' · ('+number.format(point[0])+', '+number.format(point[1])+')';select.append(option);
          });
          if(Number.isSafeInteger(state.drawingRepairVertex)&&state.drawingRepairVertex<selected.vertices.length)
            select.value=String(state.drawingRepairVertex);
          vertices.append(label,select);
        }
        updateMoveTarget();notifySize();
      }
      function readRepairCommand(){
        var selected=entities.find(item=>item.handle===entity.value);
        if(!selected)return;
        var command={operation:operation.value,handle:selected.handle,fingerprint:selected.fingerprint};
        if(operation.value==='set-layer'){
          if(!layerInput.reportValidity())return;
          if(layerInput.value.toUpperCase()===selected.layerHandle.toUpperCase()){error('请选择另一图层。');return;}
          command.layerHandle=layerInput.value;
        }else if(operation.value==='set-text'){
          if(textInput.hidden){error('请先读取文字内容。');return;}
          if(!textInput.reportValidity())return;
          if(textInput.value===(selected.plainText??selected.text)){error('请修改文字后预览。');return;}
          command.text=textInput.value;
          if(typeof selected.plainText==='string')command.textFormat='plain';
        }else if(operation.value==='set-attribute'){
          if(textInput.hidden){error('请先读取属性值。');return;}
          if(/[\u0000-\u001f\u007f]/u.test(textInput.value)){error('请输入单行属性值。');return;}
          if(textInput.value===selected.text){error('请修改属性值后预览。');return;}
          command.value=textInput.value;
        }else if(operation.value==='set-curve'){
          var parameters=readCurveParameters(curveFields);if(!parameters)return;
          command.radiusDrawingUnits=parameters.radiusDrawingUnits;
          if(parameters.startAngleDegrees!==selected.curve.startAngleDegrees || parameters.endAngleDegrees!==selected.curve.endAngleDegrees){
            command.startAngleDegrees=parameters.startAngleDegrees;
            command.endAngleDegrees=parameters.endAngleDegrees;
          }else if(command.radiusDrawingUnits===selected.curve.radiusDrawingUnits){error('请修改曲线参数后预览。');return;}
        }else if(operation.value==='set-block-transform'){
          if(![blockRotation,...blockScale].every(input=>input.reportValidity()))return;
          var scale=blockScale.map(input=>input.valueAsNumber),rotation=blockRotation.valueAsNumber;
          if(scale.some(factor=>factor===0)){error('缩放比例须为非零数值。');return;}
          if(scale.some((factor,index)=>factor!==selected.block.scale[index]))command.scale=scale;
          if((rotation-selected.block.rotationDegrees)%360!==0)command.rotationDegrees=rotation;
          if(command.scale===undefined&&command.rotationDegrees===undefined){error('请修改角度或缩放比例后预览。');return;}
        }else if(operation.value!=='erase'){
          if(!coordinates.every(input=>input.reportValidity()))return;
          var delta=coordinates.map(input=>input.valueAsNumber);
          if(delta.every(value=>value===0)){error('请输入移动距离。');return;}
          var vertex=form.querySelector('#drawing-repair-vertex-index');
          if(operation.value==='move-vertex' && !vertex){error('请读取并选择顶点。');return;}
          command.deltaDrawingUnits=delta;
          if(vertex)command.vertexIndex=Number(vertex.value);
        }
        return {command,selected};
      }
      submit.onclick=function(){
        if(queued.size)return;
        var next=readRepairCommand();
        if(next)openImportedDrawing(submit,{operation:'repair',uri:data.uri,sourceSha256:data.sourceSha256,commands:[next.command]},false);
      };
      stage.onclick=function(){
        if(state.drawingRepairRequest||state.saveRequest||!drawingLocalRevisionMatches(state.drawingQueuedEdits,data))return;
        var next=readRepairCommand();
        if(!next)return;
        try{stageDrawingCommand(queued,data,next.command,next.selected);}
        catch(problem){error(problem.message);notifySize();return;}
        clearError();refreshQueue();
      };
      form.onkeydown=function(event){
        if(event.key==='Enter' && event.target.matches('input')){
          event.preventDefault();(queued.size?stage:submit).click();
        }
      };
      form.oninput=updateMoveTarget;
      function rememberOperation(){
        update();
        state.drawingRepairOperation={uri:data.uri,handle:entity.value,operation:operation.value};
      }
      entity.onchange=rememberOperation;operation.onchange=rememberOperation;
      var preferred=state.drawingRepairOperation;
      if(preferred?.uri===data.uri&&preferred.handle===entity.value&&Array.from(operation.options).some(option=>option.value===preferred.operation)){
        operation.value=preferred.operation;
      }
      if(state.selectDrawingVertex && entities[0].type==='LWPOLYLINE')operation.value='move-vertex';
      update();
    }
    if(data.nextOffset!==null && Number.isSafeInteger(data.nextOffset)){
      var more=document.createElement('button');more.type='button';more.className='file-preview-button';more.textContent='下一页图元';form.append(more);
      more.onclick=function(){openImportedDrawing(more,{operation:'inspect',uri:data.uri,sourceSha256:data.sourceSha256,offset:data.nextOffset,
        ...(pair?.region?{region:pair.region}:{})},false);};
    }
    var region=state.drawingRepairRegion?.bounds;
    if(region&&!pair?.region){
      var room=document.createElement('button');room.type='button';room.className='file-preview-button';
      room.textContent='回到圈选范围';
      room.onclick=function(){openImportedDrawing(room,{operation:'inspect',uri:data.uri,sourceSha256:data.sourceSha256,region},false);};
      form.prepend(room);
    }
    if(entities.length||data.canDraw===true||region){
      editor.append(form);
      if(data.canDraw===true)addImportedDraftForm(data,entity,editor);
      node('content').append(editor);
    }else if(pair?.region||pair?.handle){node('content').append(form);}
    node('content').append(queueActions);
    refreshQueue();
  }
  async function waitForDrawingJob(button,args,current,job) {
    var {uri,sourceSha256}=args;
    var output=await waitForPanelJob({tool:'cedge_edit_drawing',button,current,job,pending:originalDrawingJob,label:'正在修改图纸…',
      input:previous=>previous?{operation:'edit-status',uri,sourceSha256,jobId:previous.jobId}:{...args,defer:true},
      matches:(next,previous)=>next.uri===uri&&next.sourceSha256===sourceSha256&&next.editOperation===args.operation
        &&(!previous||next.jobId===previous.jobId),
      mismatch:'图纸任务与当前修改不一致，请重试。',timeout:'暂时无法取回修改结果，请重试当前操作。'});
    if(output?.job&&!output.result?.isError&&originalDrawingResult(output.result)?.jobId!==output.job.jobId)
      throw new Error('图纸版本与当前修改不一致，请重试。');
    return output?.result;
  }
  function resumeDrawingJob(job) {
    if(state.drawingRepairRequest||state.saveRequest)return;
    if(!canCall()){error('正在修改图纸，请在对话中查看进度。');return;}
    var button=document.createElement('button');button.type='button';button.className='file-preview-button';
    button.textContent='重试读取修改';
    if(state.cadFile)node('content').append(button);else node('content').replaceChildren(button);
    var args={operation:job.editOperation,uri:job.uri,sourceSha256:job.sourceSha256};
    var resume=()=>void openImportedDrawing(button,args,false,false,job);
    button.addEventListener('click',resume);resume();
  }
  async function openImportedDrawing(button,args,fromWorkspace,selectVertex,job) {
    if(!canCall() || state.drawingRepairRequest || state.saveRequest || state.stepRequest || button && !button.isConnected)return;
    if(args.operation==='draw'&&!job&&drawingQueuedCommands(state.importedDrawing)?.size){
      error('请先应用或移除暂存修改，再绘制新图元。');notifySize();return;
    }
    var active={generation:state.generation};state.drawingRepairRequest=active;
    var label=button?.textContent;
    var edit=args.operation!=='inspect';
    if(button){button.disabled=true;button.setAttribute('aria-busy','true');button.textContent=edit?'正在提交修改…':'正在读取图元…';}
    clearError();notifySize();
    try {
      var vector=canDrawVector(),input={...args,deferPreview:true};
      if(vector)input.presentation='app-vector';
      var current=()=>!disposed&&active.generation===state.generation&&(!button||button.isConnected);
      var result=edit?await waitForDrawingJob(button,input,current,job)
        :drawingPreviewResult(await callPanelTool('cedge_edit_drawing',input,60000));
      if(disposed || active.generation!==state.generation || button && !button.isConnected)return;
      var data=originalDrawingResult(result);
      if(fromWorkspace && result?.isError && data?.fallback==='drawing-preview' && button){
        var index=button.dataset.fileDrawingRepair;
        var file=state.data?.selection?.files.items[Number(index)];
        if(file && drawingReference(state.data,file)){
          delete button.dataset.fileDrawingRepair;button.dataset.filePreview=index;
          button.disabled=false;button.removeAttribute('aria-busy');
          return openFilePreview(button);
        }
      }
      if(result?.isError || data?.kind!=='foundry_cad_drawing_repair' || data.ok!==true
        || (edit?data.revision?.sourceSha256!==args.sourceSha256:data.uri!==args.uri)){
        throw new Error(result?.content?.find(item=>item.type==='text')?.text || '未能读取图纸修复结果，请重试。');
      }
      var picture;
      if(data.previewPending!==true && vector && !originalDrawingImage(result,result?._meta || {})){
        try{picture=await originalDrawingVector(result._meta?.['cedge/drawingRepairVector'],data);}
        catch(problem){
          if(disposed || active.generation!==state.generation || button && !button.isConnected)return;
          // A failed image decode can recover from the returned revision without replaying the edit.
          var fallback=args.operation==='inspect'?args:{operation:'inspect',uri:data.uri,sourceSha256:data.sourceSha256};
          var other=drawingPreviewResult(await callPanelTool('cedge_edit_drawing',fallback,60000));
          var readback=originalDrawingResult(other);
          picture=originalDrawingImage(other,other?._meta || {});
          if(other?.isError || readback?.uri!==data.uri || readback.sourceSha256!==data.sourceSha256 || !picture)throw problem;
        }
      }
      if(disposed || active.generation!==state.generation || button && !button.isConnected)return;
      if(fromWorkspace){collapseDrawingPreview();state.workspaceCad=true;}
      state.drawingEditorOpen=!fromWorkspace&&node('content').querySelector('details.drawing-editor')?.open===true;
      state.drawingRepairQuery=args.operation==='inspect'?{uri:data.uri,region:args.region,handle:args.handle}:null;
      var previousRegion=state.drawingRepairRegion;
      var region=validDrawingRepairRegion(args.region)?args.region:
        !fromWorkspace&&previousRegion?.uri===args.uri?previousRegion.bounds:null;
      state.drawingRepairRegion=region?{uri:data.uri,bounds:region}:null;
      state.drawingRepairViewport=fromWorkspace?null:captureDrawingRepairViewport() || state.drawingRepairViewport;
      var command=args.operation==='repair'&&args.commands?.length===1?args.commands[0]:null;
      var vertexEdit=command?.operation==='move-vertex';
      var previousOperation=state.drawingRepairOperation;
      if(command&&data.entities?.some(item=>item.handle===command.handle)){
        state.drawingRepairOperation={uri:data.uri,handle:command.handle,operation:command.operation};
      }else if(fromWorkspace||previousOperation?.uri!==data.uri)state.drawingRepairOperation=null;
      state.selectDrawingVertex=Boolean(selectVertex||vertexEdit);
      state.drawingRepairVertex=vertexEdit?args.commands[0].vertexIndex:undefined;
      try{acceptCadFile(result,picture);}catch(problem){
        state.drawingRepairRegion=previousRegion;
        state.drawingRepairOperation=previousOperation;
        if(fromWorkspace)state.workspaceCad=false;
        throw problem;
      }
      ++state.generation;document.documentElement.dataset.view='cad-file';notifySize();
    }catch(problem){
      if(!disposed && active.generation===state.generation && (!button || button.isConnected)){
        if(button){button.disabled=false;button.removeAttribute('aria-busy');button.textContent=label;}
        error(problem.message||'图纸修复尚未完成，请重试。');notifySize();
      }
    }finally{if(state.drawingRepairRequest===active)state.drawingRepairRequest=null;}
  }
`;
