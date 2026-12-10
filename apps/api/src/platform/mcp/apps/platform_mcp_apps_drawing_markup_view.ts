export const drawingMarkupViewScript=String.raw`
  function addDrawingMarkup(panel,actions,layer,image,drawing,data,inspectRegion,draftCandidates){
    var frame=data.frame, marker=state.cadRevision?.label==='图纸'?state.cadRevision.reference:null;
    if(!frame || ![frame.left,frame.bottom,frame.right,frame.top].every(Number.isFinite)
      || frame.right<=frame.left || frame.top<=frame.bottom || !/^[a-f0-9]{64}$/u.test(data.imageSha256 || '')
      || !/^[a-f0-9]{64}$/u.test(data.sceneSha256 || ''))return;

    var canvas=document.createElement('canvas');canvas.setAttribute('aria-hidden','true');
    canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
    var context=canvas.getContext('2d');if(!context)return;
    var brushWidth=Math.max(3,canvas.width/150);
    canvas.className='drawing-markup';layer.append(canvas);
    var strokes=[], stroke=null, pointer=null, marking=false;
    var mark=document.createElement('button');mark.className='file-preview-button';mark.type='button';
    mark.textContent='画笔';mark.setAttribute('aria-pressed','false');actions.append(mark);
    var undo=document.createElement('button');undo.className='file-preview-button';undo.type='button';undo.textContent='撤销一笔';undo.hidden=true;actions.append(undo);
    var form=document.createElement('div');form.className='file-preview-handoff drawing-markup-controls';form.hidden=true;
    form.innerHTML='<button class="file-preview-button" type="button" data-markup-focus>聚焦圈选</button>'
      +(inspectRegion?'<button class="file-preview-button" type="button" data-markup-inspect>查看圈内图元</button>':'')
      +(canSendToConversation()?'<label for="drawing-markup-intent">圈选位置要怎么处理？</label><textarea id="drawing-markup-intent" rows="2" maxlength="2000" placeholder="例如，检查这段墙线是否连通"></textarea><button class="file-preview-button" type="button" data-markup-send>发送标注和要求</button>':'')
      +'<span class="subtle" role="status"></span>';
    var intent=form.querySelector('textarea'),send=form.querySelector('[data-markup-send]');
    var inspect=form.querySelector('[data-markup-inspect]'),status=form.querySelector('[role=status]');
    var submitting=false;
    panel.append(form);
    function refresh(){
      undo.hidden=!strokes.length;form.hidden=!strokes.length;notifySize();
    }
    function setMarking(active){
      marking=active;canvas.classList.toggle('active',active);mark.setAttribute('aria-pressed',String(active));
      mark.textContent=active?'完成圈选':'画笔';
    }
    function point(event){
      var rect=canvas.getBoundingClientRect();
      function clamped(value){return Math.round(Math.min(1,Math.max(0,value))*10000)/10000;}
      return [clamped((event.clientX-rect.left)/rect.width),clamped((event.clientY-rect.top)/rect.height)];
    }
    function draw(){
      var width=canvas.width,height=canvas.height;
      context.clearRect(0,0,width,height);context.strokeStyle='#d93a32';context.fillStyle='#d93a32';
      context.lineWidth=brushWidth;context.lineCap='round';context.lineJoin='round';
      (stroke?strokes.concat([stroke]):strokes).forEach(function(path){
        context.beginPath();
        if(path.length===1){context.arc(path[0][0]*width,path[0][1]*height,context.lineWidth*.8,0,2*Math.PI);context.fill();return;}
        path.forEach(function(p,index){if(index===0)context.moveTo(p[0]*width,p[1]*height);else context.lineTo(p[0]*width,p[1]*height);});
        context.stroke();
      });
    }
    mark.addEventListener('click',function(){
      if(marking){setMarking(false);if(strokes.length)(inspect || intent)?.focus();return;}
      if(strokes.length>=8){status.textContent='最多可圈选八笔，可以先撤销一笔。';return;}
      setMarking(true);
    });
    undo.addEventListener('click',function(){strokes.pop();status.textContent='';draw();refresh();});
    canvas.addEventListener('pointerdown',function(event){
      if(!marking || pointer!==null || event.button!==0 || strokes.length>=8)return;
      pointer=event.pointerId;stroke=[point(event)];canvas.setPointerCapture(pointer);draw();
    });
    canvas.addEventListener('pointermove',function(event){
      if(event.pointerId!==pointer || !stroke)return;
      var p=point(event),previous=stroke.at(-1);
      if(Math.hypot(p[0]-previous[0],p[1]-previous[1])<.004)return;
      if(stroke.length===64)stroke=stroke.filter(function(_,index){return index%2===0;});
      stroke.push(p);draw();
    });
    function finish(event){
      if(event.pointerId!==pointer)return;
      if(event.type==='pointerup' && stroke)strokes.push(stroke);
      pointer=null;stroke=null;draw();refresh();
      if(strokes.length===8)setMarking(false);
    }
    ['pointerup','pointercancel','lostpointercapture'].forEach(function(name){canvas.addEventListener(name,finish);});
    var x=function(value){return frame.left+value*(frame.right-frame.left);};
    var y=function(value){return frame.top-value*(frame.top-frame.bottom);};
    function markedBounds(){
      var points=strokes.flat(),xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
      var left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys);
      // A dot or straight stroke has visible thickness even when its path has no area.
      if(left===right){
        var radiusX=brushWidth*.8/canvas.width;
        left=Math.max(0,left-radiusX);right=Math.min(1,right+radiusX);
      }
      if(top===bottom){
        var radiusY=brushWidth*.8/canvas.height;
        top=Math.max(0,top-radiusY);bottom=Math.min(1,bottom+radiusY);
      }
      return [x(left),y(bottom),x(right),y(top)];
    }
    form.querySelector('[data-markup-focus]').onclick=function(){
      if(!strokes.length)return;
      setMarking(false);focusDrawingBounds(panel,layer,frame,markedBounds());
    };
    async function submit(isInspection,button){
      var message=intent?.value.trim();
      if(!strokes.length || submitting || (!isInspection && !canSendToConversation()))return;
      if(!isInspection && !message){intent.focus();status.textContent='请填写圈选位置的处理要求。';return;}
      var details={drawing:drawing,sceneSha256:data.sceneSha256,previewSha256:data.imageSha256,view:'top',
        bounds:markedBounds(),
        strokes:strokes.map(path=>path.map(p=>[x(p[0]),y(p[1])])),...(marker?{revision:marker}:{}),...(data.job?{job:data.job}:{})};
      submitting=true;button.disabled=true;status.textContent=isInspection?'正在读取圈内图元…':'';setMarking(false);
      try{
        if(isInspection){await inspectRegion(details.bounds);if(form.isConnected)status.textContent='';return;}
        if(inspectRegion && drawing.uri)details.inspect={operation:'cedge_edit_drawing',arguments:{operation:'inspect',uri:drawing.uri,
          sourceSha256:drawing.sourceSha256,region:details.bounds}};
        if(draftCandidates && marker?.inspect?.operation==='cedge_inspect_cad_draft' && marker.inspect.arguments?.uri===drawing.draftUri){
          var ids=draftCandidates(details.bounds);
          if(ids.length){
            details.candidateEntityIds=ids;
            details.inspect={...marker.inspect,arguments:{...marker.inspect.arguments,entityIds:ids}};
          }
        }
        await sendToConversation('请根据这份图纸上圈选的区域处理我的要求。坐标使用该图纸的坐标系。\n'+JSON.stringify(details)+'\n'+message);
        if(form.isConnected){strokes=[];intent.value='';draw();refresh();}
      }catch{if(form.isConnected)status.textContent=isInspection?'范围读取未完成，请重试。':'标注还未发到对话，请重试。';}
      finally{submitting=false;if(form.isConnected)button.disabled=false;}
    }
    if(inspect)inspect.onclick=function(){submit(true,inspect);};
    if(send)send.onclick=function(){submit(false,send);};
  }
`;
