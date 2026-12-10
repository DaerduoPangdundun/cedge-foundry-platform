import {CAD_STEP_FACE_SPLIT_MIN_LENGTH_METRES,CAD_STEP_FACE_SPLIT_POLYGON_LIMIT} from "#shared/cad-profile";

export const stepSplitEditorScript=String.raw`
  var stepSplitPlaneTolerance=1e-8,stepSplitPointMinimum=${CAD_STEP_FACE_SPLIT_MIN_LENGTH_METRES};
  var stepSplitPolygonLimit=${CAD_STEP_FACE_SPLIT_POLYGON_LIMIT};
  function validStepSplitPoint(point){return stepPlaneVector(point)&&point.every(value=>Math.abs(value)<=100000);}
  function splitVector(a,b){return a.map((value,axis)=>value-b[axis]);}
  function splitPointDistance(point,plane){return stepPlaneDot(splitVector(point,plane.centerMetres),plane.outwardNormal);}
  function onStepSplitPlane(point,plane){return Math.abs(splitPointDistance(point,plane))<=stepSplitPlaneTolerance;}
  function validStepSplitLine(line){
    return validStepSplitPoint(line?.startMetres)&&validStepSplitPoint(line.endMetres)
      &&Math.hypot(...splitVector(line.endMetres,line.startMetres))>=stepSplitPointMinimum;
  }
  function validStepSplitProfile(profile){
    if(profile?.kind==='circle')return validStepSplitPoint(profile.centerMetres)&&Number.isFinite(profile.radiusMetres)
      &&profile.radiusMetres>=stepSplitPointMinimum&&profile.radiusMetres<=100000;
    var points=profile?.pointsMetres;
    return profile?.kind==='polygon'&&Array.isArray(points)&&points.length>=3&&points.length<=stepSplitPolygonLimit
      &&points.every(validStepSplitPoint)&&points.every((point,index)=>Math.hypot(...splitVector(point,points[(index+1)%points.length]))>=stepSplitPointMinimum);
  }
  function validStepSplitEdit(edit){
    return isStepFaceId(edit?.faceId)&&(edit.profile===undefined?validStepSplitLine(edit.line)
      :edit.line===undefined&&validStepSplitProfile(edit.profile));
  }
  function sameStepSplitDraft(a,b){
    function sameVector(first,second){return first.every((value,axis)=>value===second[axis]);}
    if(a.line||b.line)return !!a.line&&!!b.line&&sameVector(a.line.startMetres,b.line.startMetres)&&sameVector(a.line.endMetres,b.line.endMetres);
    if(a.profile?.kind!==b.profile?.kind)return false;
    var first=a.profile,second=b.profile;
    if(first.kind==='circle')return first.radiusMetres===second.radiusMetres&&sameVector(first.centerMetres,second.centerMetres);
    return first.pointsMetres.length===second.pointsMetres.length&&first.pointsMetres.every((point,index)=>sameVector(point,second.pointsMetres[index]));
  }
  function stepSplitEdgesIntersect(a,b,c,d){
    function side(p,q,r){
      var left=(q[0]-p[0])*(r[1]-p[1]),right=(q[1]-p[1])*(r[0]-p[0]),cross=left-right;
      return Math.abs(cross)<=4*Number.EPSILON*(Math.abs(left)+Math.abs(right))?0:Math.sign(cross);
    }
    function between(p,q,r){return p.every((value,axis)=>value>=Math.min(q[axis],r[axis])&&value<=Math.max(q[axis],r[axis]));}
    var ac=side(a,b,c),ad=side(a,b,d),ca=side(c,d,a),cb=side(c,d,b);
    return ac*ad<0&&ca*cb<0||ac===0&&between(c,a,b)||ad===0&&between(d,a,b)||ca===0&&between(a,c,d)||cb===0&&between(b,c,d);
  }
  function stepSplitProfilePoints(profile){return profile.kind==='circle'?[profile.centerMetres]:profile.pointsMetres;}
  function measureStepSplitProfile(profile,plane){
    if(!validStepSplitProfile(profile))return null;
    var world=stepSplitProfilePoints(profile);
    if(!world.every(point=>onStepSplitPlane(point,plane)))return null;
    if(profile.kind==='circle')return {perimeter:2*Math.PI*profile.radiusMetres,area:Math.PI*profile.radiusMetres**2};
    var {u,v}=stepPlaneBasis(plane),origin=world[0];
    var points=world.map(point=>{var local=splitVector(point,origin);return [stepPlaneDot(local,u),stepPlaneDot(local,v)];});
    var twiceArea=0,perimeter=0;
    for(var i=0;i<points.length;i++){
      var current=points[i],next=points[(i+1)%points.length];
      for(var j=i+2;j<points.length;j++){
        if(i===0&&j===points.length-1)continue;
        if(stepSplitEdgesIntersect(current,next,points[j],points[(j+1)%points.length]))return null;
      }
      perimeter+=Math.hypot(...splitVector(next,current));twiceArea+=current[0]*next[1]-current[1]*next[0];
    }
    return twiceArea!==0?{perimeter,area:Math.abs(twiceArea)/2}:null;
  }
  function createStepSplitEditor(panel,options){
    function xyz(name,legend){return options.fields(name,legend,false,-100000000,'（毫米）',100000000);}
    panel.innerHTML=(options.profiles?'<label for="step-face-split-mode">分面方式</label>'
      +'<select id="step-face-split-mode"><option value="line">直线</option><option value="circle">圆形</option><option value="polygon">多边形</option></select>':'')
      +'<p id="step-face-split-help" class="subtle"></p><div class="step-split-actions">'
      +'<button type="button" id="step-face-split-pick" data-step-split-pick class="file-preview-button" aria-describedby="step-face-split-status" hidden></button>'
      +(options.profiles?'<button type="button" data-step-split-finish class="file-preview-button" hidden>完成轮廓</button>':'')+'</div>'
      +'<p id="step-face-split-status" class="subtle" role="status" hidden></p>'
      +'<div data-step-split-line-fields>'+xyz('splitStart','分割线起点')+xyz('splitEnd','分割线终点')+'</div>'
      +(options.profiles?'<div data-step-split-circle-fields hidden>'+xyz('splitCenter','圆心')
        +'<label for="step-face-split-radius-mm">半径（毫米）</label><input id="step-face-split-radius-mm" type="number" required step="any" min=".001" max="100000000"></div>'
        +'<div data-step-split-polygon-fields hidden><ol id="step-face-split-polygon-points"></ol>'
        +'<button type="button" id="step-face-split-add-point" class="file-preview-button">添加顶点</button></div>':'');
    var modeInput=panel.querySelector('#step-face-split-mode'),pickButton=panel.querySelector('[data-step-split-pick]');
    var finishButton=panel.querySelector('[data-step-split-finish]'),help=panel.querySelector('#step-face-split-help');
    var status=panel.querySelector('#step-face-split-status'),lineFields=panel.querySelector('[data-step-split-line-fields]');
    var circleFields=panel.querySelector('[data-step-split-circle-fields]'),polygonFields=panel.querySelector('[data-step-split-polygon-fields]');
    var polygonList=panel.querySelector('#step-face-split-polygon-points'),add=panel.querySelector('#step-face-split-add-point');
    var start=inputs(lineFields.querySelector('[data-step-vector="splitStart"]')),end=inputs(lineFields.querySelector('[data-step-vector="splitEnd"]'));
    var center=inputs(circleFields?.querySelector('[data-step-vector="splitCenter"]')),radius=panel.querySelector('#step-face-split-radius-mm');
    var plane=null,bodyId,visible=false,busy=false,picking=false,picked=[];
    if(modeInput&&['circle','polygon'].includes(options.initialMode))modeInput.value=options.initialMode;
    function mode(){return modeInput?.value||'line';}
    function inputs(element){return element?[...element.querySelectorAll('input')]:[];}
    function readPoint(fields){return fields.map(input=>input.valueAsNumber/1000);}
    function writePoint(fields,point){fields.forEach((input,axis)=>{input.value=point?Number((point[axis]*1000).toFixed(6)):'';});}
    function setStatus(message){status.textContent=message;status.hidden=!message;}
    function resetPicking(){picking=false;picked=[];setStatus('');}
    function cancelPicking(restoreFocus=true){resetPicking();options.onChange();if(restoreFocus)pickButton.focus();}
    function renumberRows(){
      [...polygonList.children].forEach((row,index)=>{
        row.dataset.stepSplitVertex=String(index+1);row.querySelector('legend').textContent='顶点 '+(index+1)+'（毫米）';
        row.querySelector('button').setAttribute('aria-label','移除顶点 '+(index+1));
      });
    }
    function addVertex(point){
      var row=document.createElement('li');
      row.innerHTML=xyz('splitVertex','顶点')+'<button type="button" class="file-preview-button" data-step-split-remove-point>移除</button>';
      writePoint(inputs(row),point);polygonList.append(row);return row;
    }
    function resetPolygon(points=[]){
      if(!polygonList)return;
      polygonList.replaceChildren();
      for(var i=0;i<Math.max(3,points.length);i++)addVertex(points[i]);
      renumberRows();
    }
    function draft(){
      if(mode()==='line')return {line:{startMetres:readPoint(start),endMetres:readPoint(end)}};
      if(mode()==='circle')return {profile:{kind:'circle',centerMetres:readPoint(center),radiusMetres:radius.valueAsNumber/1000}};
      return {profile:{kind:'polygon',pointsMetres:[...polygonList.children].map(row=>readPoint(inputs(row)))}};
    }
    function pointsFor(value){return value.profile?stepSplitProfilePoints(value.profile):[value.line.startMetres,value.line.endMetres];}
    function controls(){return mode()==='line'?[...start,...end]:mode()==='circle'?[modeInput,...center,radius]:[modeInput,...inputs(polygonList)];}
    function currentEdit(){
      if(!visible||!plane||picking||!controls().every(input=>input.validity.valid))return null;
      var edit={operation:'split-face',faceId:plane.id,...draft()};
      if(!validStepSplitEdit(edit))return null;
      return (edit.profile?measureStepSplitProfile(edit.profile,plane):pointsFor(edit).every(point=>onStepSplitPlane(point,plane)))?edit:null;
    }
    function draftChanged(){
      resetPicking();var value=draft(),points=pointsFor(value);
      if(plane&&points.every(validStepSplitPoint)){
        if(!points.every(point=>onStepSplitPlane(point,plane)))setStatus(mode()==='line'?'两点都须位于已选平面。':'轮廓的点都须位于已选平面。');
        else if(mode()==='line'&&!validStepSplitLine(value.line))setStatus('两点至少相隔 0.001 毫米。');
        else if(mode()==='polygon'&&!measureStepSplitProfile(value.profile,plane))setStatus('多边形须围成有效区域，且相邻顶点至少相隔 0.001 毫米。');
      }
      options.onChange();
    }
    function circleOutline(profile){
      var {u,v}=stepPlaneBasis(plane);
      return Array.from({length:64},(_,index)=>{
        var angle=index*Math.PI/32;
        return stepPlanePoint(profile.centerMetres,u,v,profile.radiusMetres*Math.cos(angle),profile.radiusMetres*Math.sin(angle));
      });
    }
    function guide(edit){
      if(!visible||!plane)return null;
      var shape=mode(),points=picking?picked:edit?pointsFor(edit):[];
      return {bodyId,picking,onCancel:cancelPicking,points,infinite:shape==='line',closed:!picking,
        contour:shape==='polygon'?points:shape==='circle'&&edit?circleOutline(edit.profile):null};
    }
    function acceptPick(id,faceNumber,surface){
      if(!picking)return false;
      if(id!==bodyId||'face-'+faceNumber!==plane?.id||!stepPlaneVector(surface)){
        setStatus('请在已选平面上点选。');options.onChange();return true;
      }
      var distance=splitPointDistance(surface,plane),point=surface.map((value,axis)=>value-distance*plane.outwardNormal[axis]);
      if(!validStepSplitPoint(point)){setStatus('点选位置超出坐标范围。');options.onChange();return true;}
      var shape=mode(),previous=picked.at(-1),length=previous&&Math.hypot(...splitVector(point,previous));
      if(shape==='polygon'){
        if(picked.length>=stepSplitPolygonLimit)setStatus('已达 64 个顶点，可以完成轮廓。');
        else if(previous&&length<stepSplitPointMinimum)setStatus('相邻顶点至少相隔 0.001 毫米。');
        else {picked.push(point);setStatus('已选 '+picked.length+' 个顶点。');}
      }else if(!previous){
        picked.push(point);setStatus(shape==='circle'?'已选圆心，请点选圆周上的一点。':'已选起点，请点选终点。');
      }else if(length<stepSplitPointMinimum){
        setStatus(shape==='circle'?'半径至少为 0.001 毫米，请重新点选圆周。':'两点至少相隔 0.001 毫米，请重新点选终点。');
      }else if(shape==='circle'){
        if(length>100000)setStatus('圆的半径超出允许范围。');
        else {writePoint(center,previous);radius.value=Number((length*1000).toFixed(6));resetPicking();setStatus('已选定圆形轮廓。');}
      }else{
        writePoint(start,previous);writePoint(end,point);resetPicking();setStatus('已选定分割线。');
      }
      options.onChange();return true;
    }
    panel.addEventListener('input',event=>{if(event.target.matches('input'))draftChanged();});
    modeInput?.addEventListener('change',draftChanged);
    add?.addEventListener('click',function(){
      if(polygonList.children.length>=stepSplitPolygonLimit)return;
      var row=addVertex();renumberRows();draftChanged();row.querySelector('input').focus();
    });
    polygonList?.addEventListener('click',function(event){
      var button=event.target.closest('[data-step-split-remove-point]');
      if(!button||polygonList.children.length<=3)return;
      button.closest('li').remove();renumberRows();draftChanged();add.focus();
    });
    pickButton.addEventListener('click',function(){
      if(!visible||!plane||busy||options.blocked())return;
      if(picking){cancelPicking();return;}
      if(!options.viewport()?.focus()){setStatus('模型视图暂不可点选，请输入坐标。');options.onChange();return;}
      picking=true;picked=[];setStatus(mode()==='circle'?'请在已选平面上点选圆心。':mode()==='polygon'?'请按边界顺序点选多边形顶点。':'请在已选平面上点选起点。');
      options.onChange();
    });
    finishButton?.addEventListener('click',function(){
      if(!picking||mode()!=='polygon'||busy)return;
      if(!measureStepSplitProfile({kind:'polygon',pointsMetres:picked},plane)){
        setStatus('轮廓无法闭合，请检查顶点顺序、交叉和相邻间距。');options.onChange();return;
      }
      resetPolygon(picked);resetPicking();setStatus('已选定多边形轮廓。');options.onChange();pickButton.focus();
    });
    resetPolygon();
    return {controls,currentEdit,acceptPick,source:()=>plane,update:function(enabled,shown,nextPlane,nextBody,busyState){
      visible=enabled&&shown;busy=busyState;
      if(plane!==(nextPlane??null)||bodyId!==nextBody){
        plane=nextPlane??null;bodyId=nextBody;resetPicking();writePoint(start);writePoint(end);writePoint(center);
        if(radius)radius.value='';resetPolygon();
      }
      if(!visible&&picking)resetPicking();
      panel.hidden=!enabled;
      var shape=mode();lineFields.hidden=shape!=='line';
      var viewport=options.viewport();
      if(modeInput){
        circleFields.hidden=shape!=='circle';polygonFields.hidden=shape!=='polygon';modeInput.disabled=busy;
        finishButton.hidden=!picking||shape!=='polygon';finishButton.disabled=busy||picked.length<3;
        add.disabled=!plane||busy||polygonList.children.length>=stepSplitPolygonLimit;
        for(var remove of polygonList.querySelectorAll('[data-step-split-remove-point]'))remove.disabled=!plane||busy||polygonList.children.length<=3;
      }
      for(var input of inputs(panel))input.disabled=!plane||busy;
      help.textContent=shape==='circle'?'输入已选平面上的圆心和半径。':shape==='polygon'?'按边界顺序输入顶点，轮廓从末点闭合到起点。':'输入选定平面上的两点，分割线沿两点方向延伸。';
      pickButton.hidden=!(plane&&viewport?.canPickFace(bodyId,Number(plane.id.slice(5))));
      pickButton.disabled=busy;pickButton.setAttribute('aria-pressed',String(picking));
      pickButton.textContent=picking?'取消点选':shape==='polygon'?'在模型上逐点选取':'在模型上选两点';
      var edit=currentEdit();viewport?.setFaceSplitGuide(guide(edit));
      return edit;
    }};
  }
`;
