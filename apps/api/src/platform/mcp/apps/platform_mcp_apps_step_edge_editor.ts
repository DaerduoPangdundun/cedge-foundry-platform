import {CAD_IMPORTED_STEP_EDGE_ID,CAD_IMPORTED_STEP_EDGE_MIN_METRES,CAD_IMPORTED_STEP_EDGE_PAGE_SIZE,CAD_IMPORTED_STEP_FACE_MAX_OFFSET,
  CAD_IMPORTED_STEP_EDGE_POLYLINE_LIMIT,CAD_IMPORTED_STEP_EDGE_SELECTION_LIMIT} from "#shared/cad-model-preview";
import {CAD_STEP_EDGE_POLYLINES_META} from "../platform_mcp_cad_imported_step.js";

export const stepEdgeEditorScript=String.raw`
  function createStepEdgeEditor(data,onChange){
    var element=document.createElement('fieldset');
    element.id='step-edge-editor';element.hidden=true;
    element.innerHTML='<legend>选边</legend><p class="subtle">可以在视图里点选边，也可以在列表里勾选。所选边使用同一尺寸。</p>'
      +'<div id="step-edge-list" class="step-edge-list"></div><p class="subtle" id="step-edge-status" role="status"></p>'
      +'<div class="step-edge-actions"><button class="file-preview-button" type="button" data-step-edge-prev hidden>上一页</button>'
      +'<button class="file-preview-button" type="button" data-step-edge-next hidden>下一页</button>'
      +'<button class="file-preview-button" type="button" data-step-edge-clear disabled>清空选边</button></div>'
      +(data.stepFindEdgesNearPoint===true?stepPointFinderFields('edge'):'')
      +'<div class="step-fields"><div><label for="step-edge-size"></label><input id="step-edge-size" type="number" step="any" required min="'
      +(${CAD_IMPORTED_STEP_EDGE_MIN_METRES}*1000)+'" max="100000000"></div>'
      +'<label class="step-edge-checkbox"><input type="checkbox" id="step-edge-tangent"> 沿相切边延续</label></div>';
    var list=element.querySelector('#step-edge-list'),status=element.querySelector('#step-edge-status');
    var size=element.querySelector('#step-edge-size'),tangent=element.querySelector('#step-edge-tangent');
    var previous=element.querySelector('[data-step-edge-prev]'),next=element.querySelector('[data-step-edge-next]');
    var clear=element.querySelector('[data-step-edge-clear]'),body,operation,visible=false,page,busy=false;
    var selected=new Map(),pageSize=${CAD_IMPORTED_STEP_EDGE_PAGE_SIZE},maxSelection=${CAD_IMPORTED_STEP_EDGE_SELECTION_LIMIT};
    var restored=new Map(),pointEdges=new Map(),restoring,attemptedRestore;
    var finderPanel=element.querySelector('#step-find-edge-by-point'),finder=finderPanel&&createStepPointFinder(finderPanel,data,'edge',
      selectEdgeByPoint,()=>{onChange();notifySize();},id=>selected.has(id));
    var labels=stepEdgeCurveLabels;
    function editorActive(){return visible&&Boolean(body)&&element.isConnected&&state.importedStep===data;}
    function catalog(){
      var entries=new Map(restored);
      pointEdges.forEach(edge=>entries.set(edge.id,edge));
      page?.edges.forEach(edge=>entries.set(edge.id,edge));
      return entries;
    }
    function updateViewer(){
      var drawn=new Map(selected);
      catalog().forEach(edge=>drawn.set(edge.id,edge));
      var edges=editorActive()?Array.from(drawn.values()).filter(edge=>edge.points).map(edge=>({id:edge.id,points:edge.points,chosen:selected.has(edge.id)})):[];
      state.stepViewport?.setEdgeOverlay(edges);
    }
    function selectionChanged(){
      var count=selected.size;
      clear.disabled=busy||count===0;clear.textContent=count?'清空选边（'+count+'）':'清空选边';
      list.querySelectorAll('input[type="checkbox"]').forEach(input=>{
        input.checked=selected.has(input.value);input.disabled=busy||!input.checked&&count>=maxSelection;
      });
      finder?.update(editorActive()?page:undefined,operation);
      updateViewer();onChange();
    }
    function toggle(id,fromPoint=false){
      if(!editorActive()||busy)return false;
      if(!fromPoint)finder?.stopChoice();
      var redraw=fromPoint;
      if(selected.has(id)){selected.delete(id);redraw=pointEdges.delete(id)||redraw;}
      else if(selected.size<maxSelection){
        var edge=catalog().get(id);
        if(!edge)return false;
        selected.set(id,edge);
      }else{status.textContent='一次最多选择 '+maxSelection+' 条边。';return false;}
      stopRestoring();
      if(redraw)render();else selectionChanged();
      return true;
    }
    async function selectEdgeByPoint(id,current,report,match){
      if(!editorActive()||busy||!current()){report('请等当前操作完成后重新选择。');return;}
      if(!selected.has(id)&&selected.size>=maxSelection){report('一次最多选择 '+maxSelection+' 条边。');return;}
      var offset=stepEdgePageOffset(id);
      if(offset>${CAD_IMPORTED_STEP_FACE_MAX_OFFSET}){report('这条边的编号超出可读取范围。');return;}
      stopRestoring();
      onChange();
      var edge=selected.get(id)||catalog().get(id);
      try{
        if(!edge){
          var verified=await readEdgePage(body,offset),entries=verified.edges.filter(candidate=>candidate.id===id);
          if(entries.length===1)edge=entries[0];
        }
      }catch{
        if(current())report('暂时无法核对这条边，请重新选择。');
        return;
      }
      if(!current()||!editorActive()||busy)return;
      if(!edge||edge.curve!==match.curve){report('这条边不适用于当前操作。');return;}
      pointEdges.set(id,edge);
      if(!toggle(id,true)){pointEdges.delete(id);report('暂时无法选择这条边。');return;}
      report((selected.has(id)?'已选择边 ':'已取消选择边 ')+id.slice(5)+'。');
    }
    function render(){
      list.replaceChildren();
      catalog().forEach(edge=>{
        var row=document.createElement('label'),check=document.createElement('input');
        row.className='step-edge-checkbox';check.type='checkbox';check.value=edge.id;
        var point=edge.pointMetres.map(value=>formatStepNumber(value*1000)).join(', ');
        if(restored.has(edge.id))row.setAttribute('data-step-restored-sharp-edge','');
        if(pointEdges.has(edge.id))row.setAttribute('data-step-point-matched-edge','');
        row.append(check,'边 '+edge.id.slice(5)+(restored.has(edge.id)?' · 恢复的锐边':'')+' · '+labels[edge.curve]+' · '
          +formatStepNumber(edge.lengthMetres*1000)+' mm · ('+point+') mm');
        check.addEventListener('change',()=>toggle(edge.id));list.append(row);
      });
      previous.hidden=!page||page.offset===0;
      next.hidden=page?.following===undefined&&page?.failed===undefined;
      next.textContent=page?.failed===undefined?'下一页':'重试读取';
      previous.disabled=next.disabled=busy||Boolean(page?.pending);
      size.disabled=tangent.disabled=busy;
      selectionChanged();notifySize();
    }
    async function readEdgePage(bodyId,offset){
      var query={bodyId,stepSha256:data.stepSha256,runtimeSha256:data.nativeRuntimeSha256,offset,limit:pageSize,includePolyline:true};
      var response=drawingPreviewResult(await callPanelTool('cedge_edit_step',{uri:data.uri,inspectEdges:query},80000));
      var items=response?.structuredContent||response;
      if(response?.isError||items?.ok!==true||items.kind!=='foundry_cad_step_edges'||items.bodyId!==query.bodyId||items.faceId!==undefined
        ||items.stepSha256!==query.stepSha256||items.runtimeSha256!==query.runtimeSha256||items.offset!==offset
        ||!Array.isArray(items.edges)||items.edges.length>pageSize||items.nextOffset!==undefined&&items.nextOffset!==offset+pageSize)
        throw new Error('STEP edges unavailable');
      var lines=response?._meta?.['${CAD_STEP_EDGE_POLYLINES_META}'],points=new Map();
      function vector(value){return Array.isArray(value)&&value.length===3&&value.every(Number.isFinite);}
      if(Array.isArray(lines)&&lines.length<=pageSize)for(var line of lines){
        if(${CAD_IMPORTED_STEP_EDGE_ID}.test(line?.id||'')&&Array.isArray(line.points)&&line.points.length>=2
           &&line.points.length<=${CAD_IMPORTED_STEP_EDGE_POLYLINE_LIMIT}&&line.points.every(vector))points.set(line.id,line.points);
      }
      var edges=items.edges.filter(edge=>${CAD_IMPORTED_STEP_EDGE_ID}.test(edge?.id||'')&&Object.hasOwn(labels,edge.curve)
        &&Number.isFinite(edge.lengthMetres)&&edge.lengthMetres>0&&vector(edge.pointMetres))
        .map(edge=>({...edge,points:points.get(edge.id)}));
      return {edges,offset,following:items.nextOffset,loaded:true};
    }
    function stopRestoring(){
      if(!restoring)return;
      restoring=undefined;status.textContent='';
    }
    async function load(offset){
      if(!editorActive()||page?.pending||busy)return;
      stopRestoring();
      finder?.stopChoice();
      var current=page;
      current.pending=true;current.failed=undefined;status.textContent='正在读取可编辑边…';render();
      try{
        var result=await readEdgePage(body,offset);
        if(!element.isConnected||state.importedStep!==data||page!==current)return;
        Object.assign(current,result);
        status.textContent=current.edges.length?'':current.following===undefined?'这一页没有可编辑的边。':'这一页没有可编辑的边，可以继续查看。';
      }catch{
        if(!element.isConnected||state.importedStep!==data||page!==current)return;
        current.failed=offset;status.textContent='暂时无法读取可编辑边。';
      }finally{
        current.pending=false;
        if(element.isConnected&&state.importedStep===data&&page===current)render();
      }
    }
    async function restoreSharpEdges(spec){
      var current=page,pin={page:current,body},offsets=[...new Set(spec.ids.map(stepEdgePageOffset))],entries=new Map(),first;
      attemptedRestore=spec;restoring=pin;status.textContent='正在核对恢复的锐边…';render();
      function active(){return restoring===pin&&page===pin.page&&body===pin.body&&editorActive();}
      try{
        var wanted=new Set(spec.ids),measurements=new Map((spec.measurements||[]).map(edge=>[edge.edgeId,edge]));
        for(var offset of offsets){
          if(offset>${CAD_IMPORTED_STEP_FACE_MAX_OFFSET})throw new Error('STEP edge offset unavailable');
          var result=current.loaded&&current.offset===offset?current:await readEdgePage(pin.body,offset);
          if(!active())return;
          first??=result;
          for(var edge of result.edges){
            if(!wanted.has(edge.id))continue;
            var measured=measurements.get(edge.id);
            if(entries.has(edge.id)||stepEdgePageOffset(edge.id)!==offset||!stepSharpEdge(edge)
              ||measured&&(measured.curve!==edge.curve||Math.abs(measured.lengthMetres-edge.lengthMetres)>Math.max(1e-8,measured.lengthMetres*1e-6)))
              throw new Error('STEP restored edge mismatch');
            entries.set(edge.id,edge);
          }
        }
        if(entries.size!==spec.ids.length)throw new Error('STEP restored edge unavailable');
        restored=new Map(spec.ids.map(id=>[id,entries.get(id)]));
        Object.assign(current,first);
        if(restored.size<=maxSelection)selected=new Map(restored);
        status.textContent=restored.size<=maxSelection?'已选中 '+restored.size+' 条恢复的锐边。':'请选择要处理的锐边。一次最多选择 '+maxSelection+' 条。';
      }catch{
        if(!active())return;
        if(!current.loaded)current.failed=0;
        status.textContent='无法核对全部恢复的锐边，请从边列表重新选择。';
      }finally{
        if(active()){restoring=undefined;render();}
      }
    }
    previous.addEventListener('click',()=>void load(Math.max(0,page.offset-pageSize)));
    next.addEventListener('click',()=>void load(page.failed??page.following));
    clear.addEventListener('click',()=>{stopRestoring();finder?.stopChoice();selected.clear();pointEdges.clear();render();});
    return {element,toggle,
      update:function(bodyId,nextOperation,active,restoredSpec){
        if(body!==bodyId){body=bodyId;page=undefined;selected.clear();restored.clear();pointEdges.clear();attemptedRestore=undefined;stopRestoring();status.textContent='';}
        operation=nextOperation;element.hidden=operation!=='fillet-edges'&&operation!=='chamfer-edges';
        visible=active&&!element.hidden;
        element.querySelector('label[for="step-edge-size"]').textContent=operation==='fillet-edges'?'圆角半径（毫米）':'倒角距离（毫米）';
        if(!visible||!body){if(restoring){stopRestoring();attemptedRestore=undefined;}render();return;}
        if(!page)page={id:body,offset:0,edges:[]};
        if(restoredSpec&&restoredSpec!==attemptedRestore&&!selected.size&&!page.pending&&!busy)void restoreSharpEdges(restoredSpec);
        else if(!restoring&&!page.loaded&&!page.pending&&page.failed===undefined)void load(0);
        else render();
      },
      setBusy:function(value){busy=value;render();},
      hasSelection:function(){return selected.size>0;},
      waitingForPoint:function(){return Boolean(finder?.choosing());},
      currentEdit:function(showValidity){
        if(!editorActive()||selected.size===0||!(showValidity?size.reportValidity():size.validity.valid))return null;
        var field=operation==='fillet-edges'?'radiusMetres':'distanceMetres';
        return {operation,edgeIds:[...selected.keys()],[field]:size.valueAsNumber/1000,...(tangent.checked?{includeTangentChain:true}:{})};
      }
    };
  }
`;
