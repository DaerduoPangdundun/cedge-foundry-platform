import {PLATFORM_MCP_EXECUTE_TOOL} from "../platform_mcp_discovery_contract.js";
import {CAD_IMPORTED_STEP_FIND_EDGES_TOOL,CAD_IMPORTED_STEP_FIND_FACES_TOOL} from "../platform_mcp_cad_imported_step.js";
import {CAD_IMPORTED_STEP_EDGE_ID} from "#shared/cad-model-preview";
import {CAD_STEP_FIND_FACES_NEAR_POINT_MIN_TOLERANCE_METRES,CAD_STEP_FIND_FACES_NEAR_POINT_MAX_TOLERANCE_METRES} from "#shared/cad-profile";

export const stepPointFinderScript=String.raw`
  var stepPointFindMinimumTolerance=${CAD_STEP_FIND_FACES_NEAR_POINT_MIN_TOLERANCE_METRES};
  var stepPointFindMaximumTolerance=${CAD_STEP_FIND_FACES_NEAR_POINT_MAX_TOLERANCE_METRES},stepPointFindLimit=8;
  var stepEdgeCurveLabels={line:'直线',circle:'圆弧',ellipse:'椭圆弧',bspline:'样条',bezier:'贝塞尔曲线',other:'曲线'};
  var stepFaceSurfaceLabels={plane:'平面',cylinder:'圆柱面',cone:'圆锥面',sphere:'球面',torus:'环面',bspline:'样条曲面',bezier:'贝塞尔曲面',other:'曲面'};
  function stepPointFinderFields(kind){
    var label=kind==='edge'?'边':'面',prefix='step-find-'+kind;
    return '<details class="step-point-finder" id="'+prefix+'-by-point"><summary>按坐标查找'+label+'</summary>'
      +'<fieldset class="step-vector"><legend>世界坐标（毫米）</legend><div>'+['x','y','z'].map(axis=>
        '<label>'+axis.toUpperCase()+'<input type="number" id="'+prefix+'-'+axis+'" required step="any" min="-100000000" max="100000000"></label>').join('')
      +'</div></fieldset><div class="step-point-find-actions"><label for="'+prefix+'-tolerance">容差（毫米）'
      +'<input id="'+prefix+'-tolerance" type="number" required step="any" min="'+Number((stepPointFindMinimumTolerance*1000).toPrecision(15))
      +'" max="'+(stepPointFindMaximumTolerance*1000)+'" value="0.1"></label>'
      +'<button type="button" class="file-preview-button" data-step-find-'+kind+'>查找附近的'+label+'</button></div>'
      +'<p class="subtle" id="'+prefix+'-status" role="status" hidden></p><ul class="step-point-find-matches" id="'+prefix
      +'-matches" aria-label="候选'+label+'"></ul></details>';
  }
  function validStepPointMatchContext(match,isEdge){
    if(isEdge){
      if(match.surface!==undefined||match.outwardNormal!==undefined)return false;
      var faces=match.adjacentFaceIds;
      return faces===undefined||Array.isArray(faces)&&faces.length===2&&isStepFaceId(faces[0])&&isStepFaceId(faces[1])
        &&Number(faces[0].slice(5))<Number(faces[1].slice(5));
    }
    return match.adjacentFaceIds===undefined
      &&(match.surface===undefined||typeof match.surface==='string'&&Object.hasOwn(stepFaceSurfaceLabels,match.surface))
      &&(match.outwardNormal===undefined||match.surface!==undefined&&stepUnitDirection(match.outwardNormal));
  }
  function validStepPointFindReply(value,query,kind){
    var isEdge=kind==='edge',idField=isEdge?'edgeId':'faceId';
    if(value?.kind!=='foundry_cad_step_'+kind+'s_near_point'||value.ok===false||value.bodyId!==query.bodyId
      ||value.stepSha256!==query.stepSha256||value.nativeRuntimeSha256!==query.runtimeSha256
      ||isEdge&&value.faceId!==undefined
      ||!stepPlaneVector(value.pointMetres)||!value.pointMetres.every((coordinate,index)=>coordinate===query.pointMetres[index])
      ||value.toleranceMetres!==query.toleranceMetres||typeof value.truncated!=='boolean'||!Array.isArray(value.matches)
      ||value.matches.length>query.maxMatches||value.truncated&&value.matches.length!==query.maxMatches)return false;
    var ids=new Set(),previousDistance=-1,previousOrdinal=0;
    var radiusScale=Math.max(.001,query.toleranceMetres,...query.pointMetres.map(Math.abs)),radiusSlack=8*Number.EPSILON*radiusScale;
    for(var match of value.matches){
      var id=match?.[idField];
      if((isEdge?typeof id!=='string'||!${CAD_IMPORTED_STEP_EDGE_ID}.test(id)||typeof match.curve!=='string'
        ||!Object.hasOwn(stepEdgeCurveLabels,match.curve):!isStepFaceId(id))
        ||ids.has(id)||!stepPlaneVector(match.nearestPointMetres)||!validStepPointMatchContext(match,isEdge)
        ||!Number.isFinite(match.distanceMetres)||match.distanceMetres<0||match.distanceMetres>query.toleranceMetres+radiusSlack)return false;
      var ordinal=Number(id.slice(5)),distance=Math.hypot(...splitVector(match.nearestPointMetres,query.pointMetres));
      var roundoff=8*Number.EPSILON*Math.max(radiusScale,...match.nearestPointMetres.map(Math.abs));
      if(!Number.isFinite(distance)||distance>query.toleranceMetres+roundoff||Math.abs(distance-match.distanceMetres)>roundoff
        ||match.distanceMetres<previousDistance||match.distanceMetres===previousDistance&&ordinal<=previousOrdinal)return false;
      ids.add(id);previousDistance=match.distanceMetres;previousOrdinal=ordinal;
    }
    return true;
  }
  function stepPointMatchGeometry(match,isEdge){
    if(isEdge)return match.adjacentFaceIds?'相邻面 '+match.adjacentFaceIds.map(id=>id.slice(5)).join('、'):'';
    if(!match.outwardNormal)return '';
    return '世界法向 '+match.outwardNormal.map((value,index)=>{
      var component=Number(value.toFixed(6));
      return 'XYZ'[index]+' '+(component>0?'+':'')+component;
    }).join(' · ');
  }
  function createStepPointFinder(panel,data,kind,selectMatch,onChange,isSelected){
    var isEdge=kind==='edge',label=isEdge?'边':'面',prefix='#step-find-'+kind,matchAttribute='data-step-'+kind+'-point-match';
    var button=panel.querySelector('[data-step-find-'+kind+']'),status=panel.querySelector(prefix+'-status');
    var xyz=['x','y','z'].map(axis=>panel.querySelector(prefix+'-'+axis)),tolerance=panel.querySelector(prefix+'-tolerance');
    var list=panel.querySelector(prefix+'-matches'),page,context='',activeQuery,activeChoice;
    function busy(){return Boolean(state.stepRequest||state.reopenRequest||state.saveRequest);}
    function message(value){status.hidden=!value;status.textContent=value;}
    function refresh(){
      button.disabled=busy()||!page||Boolean(activeQuery)||![...xyz,tolerance].every(input=>input.validity.valid);
      list.querySelectorAll('button').forEach(item=>{
        item.disabled=busy()||Boolean(activeChoice);
        if(isSelected)item.setAttribute('aria-pressed',String(isSelected(item.getAttribute(matchAttribute))));
      });
    }
    function invalidate(){
      activeQuery=activeChoice=undefined;list.replaceChildren();message('');refresh();
    }
    function current(token){
      return panel.isConnected&&panel.open&&state.importedStep===data&&page===token.page&&context===token.context;
    }
    function render(result,token){
      if(!result.matches.length){message('在当前容差内没有找到'+label+'。');return;}
      message((result.truncated?'显示最接近的 ':'找到 ')+result.matches.length+(isEdge?' 条边。':' 个面。'));
      for(const match of result.matches){
        const row=document.createElement('li'),pick=document.createElement('button'),id=isEdge?match.edgeId:match.faceId;
        pick.type='button';pick.className='file-preview-button';pick.setAttribute(matchAttribute,id);
        var geometry=isEdge?stepEdgeCurveLabels[match.curve]:stepFaceSurfaceLabels[match.surface];
        pick.textContent=label+' '+id.slice(5)+(geometry?' · '+geometry:'')+' · 距离 '+formatStepNumber(match.distanceMetres*1000)+' mm';
        var extra=stepPointMatchGeometry(match,isEdge);
        if(extra){
          var contextLabel=document.createElement('span');contextLabel.className='step-point-match-context';contextLabel.textContent=extra;
          pick.append(contextLabel);
        }
        pick.addEventListener('click',function(){
          if(busy()||activeQuery||activeChoice||!pick.isConnected||!current(token))return;
          activeChoice=pick;message('正在核对候选'+label+'…');refresh();
          selectMatch(id,()=>current(token)&&pick.isConnected&&activeChoice===pick&&!busy(),function(outcome){
            if(!current(token)||!pick.isConnected||activeChoice!==pick)return;
            activeChoice=undefined;message(outcome);refresh();onChange();
          },match);
        });
        row.append(pick);list.append(row);
      }
    }
    button.addEventListener('click',async function(){
      if(busy()||activeQuery||!page||!panel.open||![...xyz,tolerance].every(input=>input.reportValidity()))return;
      var query={bodyId:page.id,stepSha256:data.stepSha256,runtimeSha256:data.nativeRuntimeSha256,
        pointMetres:xyz.map(input=>input.valueAsNumber/1000),toleranceMetres:tolerance.valueAsNumber/1000,maxMatches:stepPointFindLimit};
      invalidate();
      var token={page,context};activeQuery=token;message('正在查找附近的'+label+'…');refresh();onChange();
      try{
        var input={uri:data.uri,...query};
        var onDemand=(isEdge?data.stepFindEdgesNearPointOnDemand:data.stepFindFacesNearPointOnDemand)===true;
        var name=isEdge?'${CAD_IMPORTED_STEP_FIND_EDGES_TOOL}':'${CAD_IMPORTED_STEP_FIND_FACES_TOOL}';
        var response=drawingPreviewResult(await callPanelTool(onDemand?'${PLATFORM_MCP_EXECUTE_TOOL}':name,
          onDemand?{name,arguments:input}:input,80000));
        if(activeQuery!==token||!current(token))return;
        var result=response?.structuredContent||response;
        if(response?.isError||!validStepPointFindReply(result,query,kind))throw new Error('STEP point search unavailable');
        render(result,token);
      }catch{
        if(activeQuery===token&&current(token))message('暂时无法核对附近的'+label+'，请重试。');
      }finally{
        if(activeQuery===token&&current(token)){activeQuery=undefined;refresh();onChange();}
      }
    });
    panel.addEventListener('input',function(event){if(xyz.includes(event.target)||event.target===tolerance){invalidate();onChange();}});
    panel.addEventListener('keydown',function(event){
      if(event.key==='Enter'&&(xyz.includes(event.target)||event.target===tolerance)){event.preventDefault();event.stopPropagation();button.click();}
    });
    panel.addEventListener('toggle',function(){if(!panel.open){invalidate();onChange();}});
    return {
      update:function(nextPage,nextContext){
        if(page!==nextPage||context!==nextContext){page=nextPage;context=nextContext;invalidate();}
        refresh();
      },
      stopChoice:function(){
        if(activeChoice){activeChoice=undefined;message('');refresh();}
      },
      choosing:function(){return Boolean(activeChoice);}
    };
  }
`;
