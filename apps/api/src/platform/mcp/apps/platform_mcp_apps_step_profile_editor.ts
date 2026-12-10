export const stepProfileEditorScript=String.raw`
  function stepPlaneCross([x,y,z],[u,v,w]){return [y*w-z*v,z*u-x*w,x*v-y*u];}
  function stepPlaneBasis(plane){
    function normalize(vector){var length=Math.hypot(...vector);return vector.map(value=>value/length);}
    var normal=normalize(plane.outwardNormal),seed=Math.abs(normal[0])<.999999?[1,0,0]:[0,1,0];
    var u=normalize(stepPlaneCross(stepPlaneCross(normal,seed),normal));
    return {normal,u,v:stepPlaneCross(normal,u)};
  }
  function stepPlanePoint(origin,u,v,x,y){
    return origin.map((value,index)=>value+x*u[index]+y*v[index]);
  }
  function createStepProfileEditor(onChange){
    var element=document.createElement('fieldset');
    element.id='step-profile-editor';element.hidden=true;
    function numberField(id,label,min,max,value){
      return '<label><span>'+label+'</span><input id="step-profile-'+id+'" type="number" required step="any" min="'+min
        +'" max="'+max+'" '+(value===undefined?'':'value="'+value+'"')+'></label>';
    }
    element.innerHTML='<legend>轮廓与尺寸</legend><div class="step-fields">'
      +'<label>轮廓<select id="step-profile-shape"><option value="rectangle">矩形</option><option value="circle">圆形</option>'
      +'<option value="slot">圆头槽</option></select></label>'
      +'<label>成型方式<select id="step-profile-mode"><option value="pocket">定深切削</option><option value="through">贯穿切削</option>'
      +'<option value="boss">拉伸增料</option></select></label>'
      +numberField('width','宽度（毫米）',.001,100000000)+numberField('height','轮廓高度（毫米）',.001,100000000)
      +numberField('depth','切削深度（毫米）',.001,100000000)+numberField('angle','平面内角度（度）',-360,360,0)
      +numberField('u','中心 U 偏移（毫米）',-100000000,100000000,0)
      +numberField('v','中心 V 偏移（毫米）',-100000000,100000000,0)
      +'</div><p class="subtle">U/V 偏移以所选面的面积中心为基准。</p><p class="subtle" role="status" hidden></p>';
    var field=id=>element.querySelector('#step-profile-'+id);
    var shape=field('shape'),mode=field('mode'),width=field('width'),height=field('height');
    var depth=field('depth'),angle=field('angle'),offsetU=field('u'),offsetV=field('v');
    var status=element.querySelector('[role="status"]'),plane,directional=false;
    function setLabel(input,label){input.parentElement.querySelector('span').textContent=label;}
    function showInputs(){
      var circle=shape.value==='circle',slot=shape.value==='slot';
      setLabel(width,circle?'直径（毫米）':slot?'槽总长（毫米）':'宽度（毫米）');
      setLabel(height,slot?'槽宽（毫米）':'轮廓高度（毫米）');
      setLabel(depth,mode.value==='boss'?'增料高度（毫米）':'切削深度（毫米）');
      height.parentElement.hidden=circle;angle.parentElement.hidden=circle;mode.parentElement.hidden=directional;
      depth.parentElement.hidden=directional||mode.value==='through';
      var invalid=slot&&Number.isFinite(width.valueAsNumber)&&Number.isFinite(height.valueAsNumber)
        &&width.valueAsNumber<=height.valueAsNumber;
      var message=invalid?'圆头槽的总长须大于槽宽。':'';
      width.setCustomValidity(message);status.hidden=!invalid;status.textContent=message;
    }
    function controls(){
      return [shape,mode,width,height,depth,angle,offsetU,offsetV].filter(input=>!input.parentElement.hidden);
    }
    function arc(center,radius,start,sweep,steps){
      return Array.from({length:steps+1},(_,index)=>{
        var theta=start+sweep*index/steps;
        return [center+radius*Math.cos(theta),radius*Math.sin(theta)];
      });
    }
    function sketch(){
      var circle=shape.value==='circle';
      if(!plane||![width,offsetU,offsetV,...(circle?[]:[height,angle])].every(input=>input.validity.valid))return;
      var {normal,u,v}=stepPlaneBasis(plane);
      var origin=stepPlanePoint(plane.centerMetres,u,v,offsetU.valueAsNumber/1000,offsetV.valueAsNumber/1000);
      if(origin.some(value=>!Number.isFinite(value)||Math.abs(value)>100000))return;
      var theta=(circle?0:angle.valueAsNumber)*Math.PI/180;
      var reference=u.map((value,index)=>value*Math.cos(theta)+v[index]*Math.sin(theta)),vertical=stepPlaneCross(normal,reference);
      var half=width.valueAsNumber/2000,radius=height.valueAsNumber/2000,profile,path,areaM2;
      if(circle){
        profile={points:[[-half,0],[half,0]],arcs:[{edge:0,through:[0,half]},{edge:1,through:[0,-half]}]};
        path=arc(0,half,0,2*Math.PI,48);
        areaM2=Math.PI*half*half;
      }else if(shape.value==='slot'){
        var straight=half-radius;
        profile={points:[[-straight,-radius],[straight,-radius],[straight,radius],[-straight,radius]],
          arcs:[{edge:1,through:[half,0]},{edge:3,through:[-half,0]}]};
        path=[...arc(straight,radius,-Math.PI/2,Math.PI,20),...arc(-straight,radius,Math.PI/2,Math.PI,20)];
        areaM2=4*straight*radius+Math.PI*radius*radius;
      }else{
        profile={points:[[-half,-radius],[half,-radius],[half,radius],[-half,radius]]};path=profile.points;
        areaM2=4*half*radius;
      }
      return {profile,originMetres:origin,referenceDirection:reference,areaM2,
        outline:path.map(([x,y])=>stepPlanePoint(origin,reference,vertical,x,y))};
    }
    function command(drawn){
      if(directional||!drawn||mode.value!=='through'&&!depth.validity.valid)return null;
      var extent=mode.value==='through'?'through':depth.valueAsNumber*(mode.value==='pocket'?-.001:.001);
      return {operation:'extrude-profile',faceId:plane.id,profile:drawn.profile,originMetres:drawn.originMetres,
        referenceDirection:drawn.referenceDirection,extent};
    }
    element.addEventListener('input',function(event){if(event.target.matches('input')){showInputs();onChange();}});
    element.addEventListener('change',function(event){if(event.target.matches('select')){showInputs();onChange();}});
    showInputs();
    return {element,controls,currentSketch:sketch,currentEdit:()=>command(sketch()),update:function(active,selectedPlane,directionalMode=false){
      element.hidden=!active;
      if(directional!==directionalMode){directional=directionalMode;showInputs();}
      plane=active?selectedPlane:null;
      var drawn=sketch();
      return {edit:command(drawn),contours:drawn?[drawn.outline]:null,sketch:drawn};
    }};
  }
`;
