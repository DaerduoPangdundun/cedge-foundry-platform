import {CAD_STEP_HOLE_CENTER_LIMIT} from "#shared/cad-profile";

export const stepHoleEditorScript=String.raw`
  function createStepHoleEditor(onChange){
    var element=document.createElement('fieldset');element.id='step-hole-editor';element.hidden=true;
    function number(id,label,min,max,value,step){
      return '<label>'+label+'<input id="step-hole-'+id+'" type="number" required step="'+(step||'any')+'" min="'+min
        +'" max="'+max+'" '+(value===undefined?'':'value="'+value+'"')+'></label>';
    }
    element.innerHTML='<legend>工程孔尺寸</legend><div class="step-fields">'
      +'<label>孔型<select id="step-hole-type"><option value="plain">圆孔</option><option value="counterbore">柱形沉孔</option>'
      +'<option value="countersink">锥形沉头孔</option></select></label>'
      +'<label>终止方式<select id="step-hole-end"><option value="through">通孔</option><option value="blind">盲孔</option></select></label>'
      +number('diameter','孔径（毫米）',.001,100000000)+number('depth','总深（毫米）',.001,100000000)
      +number('seat-diameter','孔座直径（毫米）',.001,100000000)+number('seat-depth','沉孔深度（毫米）',.001,100000000)
      +number('angle','沉头夹角（度）',.001,179.999)
      +'<label>孔位<select id="step-hole-layout"><option value="single">单孔</option><option value="grid">矩形孔组</option></select></label>'
      +number('u','中心 U 偏移（毫米）',-100000000,100000000,0)+number('v','中心 V 偏移（毫米）',-100000000,100000000,0)
      +number('columns','U 向孔数',1,${CAD_STEP_HOLE_CENTER_LIMIT},2,1)+number('rows','V 向孔数',1,${CAD_STEP_HOLE_CENTER_LIMIT},2,1)
      +number('pitch-u','U 向孔距（毫米）',.001,100000000)+number('pitch-v','V 向孔距（毫米）',.001,100000000)
      +'</div><p class="subtle">孔位偏移以所选面的面积中心为基准，盲孔总深从该面量起。</p><p class="subtle" role="status" hidden></p>';
    var field=name=>element.querySelector('#step-hole-'+name);
    var type=field('type'),end=field('end'),diameter=field('diameter'),depth=field('depth'),layout=field('layout');
    var seatDiameter=field('seat-diameter'),seatDepth=field('seat-depth'),angle=field('angle'),uMm=field('u'),vMm=field('v');
    var columns=field('columns'),rows=field('rows'),pitchU=field('pitch-u'),pitchV=field('pitch-v');
    var inputs=[type,end,diameter,depth,layout,seatDiameter,seatDepth,angle,uMm,vMm,columns,rows,pitchU,pitchV];
    var status=element.querySelector('[role="status"]'),plane;
    function showInputs(){
      var grid=layout.value==='grid';
      depth.parentElement.hidden=end.value==='through';
      seatDiameter.parentElement.hidden=type.value==='plain';
      seatDepth.parentElement.hidden=type.value!=='counterbore';
      angle.parentElement.hidden=type.value!=='countersink';
      columns.parentElement.hidden=rows.parentElement.hidden=!grid;
      pitchU.parentElement.hidden=!grid||columns.valueAsNumber===1;
      pitchV.parentElement.hidden=!grid||rows.valueAsNumber===1;
    }
    function controls(){return inputs.filter(input=>!input.parentElement.hidden);}
    function labels(message){status.hidden=!message;status.textContent=message || '';}
    function read(draw){
      if(!plane||!controls().every(input=>input.validity.valid)){if(draw)labels();return {};}
      var kind=type.value,through=end.value==='through',grid=layout.value==='grid';
      var countU=grid?columns.valueAsNumber:1,countV=grid?rows.valueAsNumber:1;
      var bore=diameter.valueAsNumber,mouth=kind==='plain'?bore:seatDiameter.valueAsNumber;
      var stepU=countU>1?pitchU.valueAsNumber:0,stepV=countV>1?pitchV.valueAsNumber:0;
      var bearing=kind==='counterbore'?seatDepth.valueAsNumber:kind==='countersink'?(mouth-bore)/(2*Math.tan(angle.valueAsNumber*Math.PI/360)):0;
      var message=kind!=='plain'&&mouth<=bore?'孔座直径须大于孔径。'
        :!through&&bearing>=depth.valueAsNumber?'孔座须比盲孔总深浅。'
        :countU*countV>${CAD_STEP_HOLE_CENTER_LIMIT}?'一组最多加工 ${CAD_STEP_HOLE_CENTER_LIMIT} 个孔。'
        :(countU>1&&stepU<=mouth||countV>1&&stepV<=mouth)?'孔距须大于孔口直径。':'';
      if(draw)labels(message);
      if(message)return {};
      var {u,v}=stepPlaneBasis(plane),centers=[];
      for(var row=0;row<countV;row++)for(var column=0;column<countU;column++){
        var x=uMm.valueAsNumber+(column-(countU-1)/2)*stepU,y=vMm.valueAsNumber+(row-(countV-1)/2)*stepV;
        centers.push(stepPlanePoint(plane.centerMetres,u,v,x/1000,y/1000));
      }
      if(!centers.every(point=>point.every(value=>Number.isFinite(value)&&Math.abs(value)<=100000))){
        if(draw)labels('孔位超出坐标范围。');return {};
      }
      var edit={operation:'drill-holes',faceId:plane.id,centersMetres:centers,diameterMetres:bore/1000,
        extent:through?'through':depth.valueAsNumber/1000};
      if(kind==='counterbore')edit.seat={kind,diameterMetres:mouth/1000,depthMetres:bearing/1000};
      if(kind==='countersink')edit.seat={kind,diameterMetres:mouth/1000,includedAngleDegrees:angle.valueAsNumber};
      if(!draw)return {edit};
      var radii=kind==='plain'?[bore/2000]:[bore/2000,mouth/2000];
      var contours=centers.flatMap(point=>radii.map(radius=>Array.from({length:36},(_,index)=>{
        var theta=index*Math.PI/18;
        return stepPlanePoint(point,u,v,Math.cos(theta)*radius,Math.sin(theta)*radius);
      })));
      return {edit,contours};
    }
    element.addEventListener('input',function(event){if(event.target.matches('input')){showInputs();onChange();}});
    element.addEventListener('change',function(event){if(event.target.matches('select')){showInputs();onChange();}});
    showInputs();
    return {element,controls,currentEdit:()=>read(false).edit,update:function(active,selectedPlane){
      element.hidden=!active;
      plane=active?selectedPlane:null;
      return active?read(true):{};
    }};
  }
  function stepHoleMeasuredText(revision){
    if(revision?.operation!=='drill-holes'||!Array.isArray(revision.holes)||!revision.holes.length)return '';
    var first=revision.holes[0];
    if(!Number.isFinite(first?.diameterMetres))return '';
    var text='已回读 '+revision.holes.length+' 个孔 · 孔径 '+formatStepNumber(first.diameterMetres*1000)+' mm';
    if(first.extent==='through')text+=' · 通孔';
    else if(Number.isFinite(first.extent))text+=' · 总深 '+formatStepNumber(first.extent*1000)+' mm';
    var seat=first.seat;
    if(seat&&Number.isFinite(seat.diameterMetres)&&Number.isFinite(seat.depthMetres)){
      text+=' · '+(seat.kind==='counterbore'?'沉孔':'沉头孔')+' '+formatStepNumber(seat.diameterMetres*1000)+' mm，深 '+formatStepNumber(seat.depthMetres*1000)+' mm';
      if(Number.isFinite(seat.includedAngleDegrees))text+='，夹角 '+formatStepNumber(seat.includedAngleDegrees)+'°';
    }
    return text;
  }
`;
