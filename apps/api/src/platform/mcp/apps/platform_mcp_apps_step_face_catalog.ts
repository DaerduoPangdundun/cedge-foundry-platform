import {CAD_IMPORTED_STEP_FACE_MAX_OFFSET,CAD_IMPORTED_STEP_FACE_PAGE_SIZE} from "#shared/cad-model-preview";

// Included inside drawStep. Keep page requests, selection and cancellation scoped to its face catalog.
export const stepFaceCatalogScript=String.raw`    function syncFaceCatalog(carryFace){
      var mode=faceMode(),id=mode?selected?.id:undefined;
      if(faceCatalog?.id!==id||(id&&faceCatalog?.mode!==mode)){
        faceCatalog=id?{id:id,mode,next:0,pending:new Set(),loadedPages:new Map(),planes:new Map(),cylinders:new Map(),mergeFaces:new Map(),finishFaces:new Map()}:undefined;
        openedFaces.clear();multiFaceHandleId=undefined;restoredCylinderIds=[];renderOpenings();renderMergeTargets();renderFinishTargets();multiFaceTargets.replaceChildren();
        if(finishSize)finishSize.value='';
        writeVector(directionalInputs,['','','']);
        var prompt=new Option(mode==='all'?'添加开口面':mode==='draft'?'添加侧壁':mode==='offset-faces'?'添加平面':mode==='merge-faces'?'添加相邻面'
          :mode==='cylinder'?'请选择圆柱面':mode==='bore'?'请选择内孔圆柱壁':mode==='replace-face'?'请选择原平面'
          :mode==='edge-finish'?'添加过渡面':mode==='measure-distance'?'请选择第一个面':mode==='surface-edit'?'请选择曲面':'请选择平面','');prompt.disabled=true;
        face.replaceChildren(prompt);face.value='';face.disabled=true;faceMore.hidden=true;faceStatus.textContent='';
        syncCylinder();
      }
      if(carryFace&&faceCatalog){
        faceCatalog.continuation=typeof carryFace==='string'?{ids:[carryFace]}:carryFace;
        if(faceCatalog.continuation.splitCut){faceCatalog.pending.clear();face.value='';}
      }
      if(!precise.hidden&&mode&&faceCatalog){
        if(faceCatalog.continuation)continueFaces(faceCatalog);
        else if(faceCatalog.next===0&&!faceCatalog.attempted)void loadFaces();
      }
    }
    function renderFaceTargets(container,removeLabel,removeAttribute){
      if(!container)return;
      container.replaceChildren(...Array.from(openedFaces,([id,label])=>{
        var item=document.createElement('li'),remove=document.createElement('button');
        remove.type='button';remove.className='file-preview-button';remove.textContent='移除';remove.setAttribute('aria-label',removeLabel+id.slice(5));
        if(removeAttribute){item.dataset.faceId=id;remove.setAttribute(removeAttribute,'');}
        remove.addEventListener('click',()=>{removeTarget(id);if(removeAttribute)face.focus();});
        item.append(label,remove);return item;
      }));
    }
    function renderOpenings(){renderFaceTargets(shellOpenings,'移除开口面 ');}
    function renderMergeTargets(){renderFaceTargets(mergeTargets,'移除合并面 ','data-step-merge-remove');}
    function renderFinishTargets(){renderFaceTargets(finishTargets,'移除过渡面 ','data-step-edge-finish-remove');}
    function edgeFinishSurface(surface,kind=finishKind?.value){
      return kind==='fillet'?surface==='cylinder'||surface==='torus':kind==='chamfer'&&(surface==='plane'||surface==='cone');
    }
    function refreshFinishOptions(page){
      face.replaceChildren(face.options[0]);
      page.finishFaces.forEach(item=>{
        if(edgeFinishSurface(item.surface))face.add(new Option(item.label,item.id));
      });
      face.value='';face.disabled=face.options.length<=1;
    }
    function renderMultiFaceOffsets(){
      if(!openedFaces.has(multiFaceHandleId))multiFaceHandleId=openedFaces.keys().next().value;
      for(var row of [...multiFaceTargets.children])if(!openedFaces.has(row.dataset.faceId))row.remove();
      var rendered=new Set([...multiFaceTargets.children].map(row=>row.dataset.faceId));
      for(const id of openedFaces.keys()){
        if(rendered.has(id))continue;
        var item=document.createElement('li'),label=document.createElement('label'),distance=document.createElement('input'),remove=document.createElement('button');
        item.dataset.faceId=id;label.textContent='面 '+id.slice(5)+' 位移（毫米）';
        distance.type='number';distance.required=true;distance.step='any';distance.min='-100000000';distance.max='100000000';
        label.append(distance);
        remove.type='button';remove.className='file-preview-button';remove.textContent='移除';remove.setAttribute('aria-label','移除面 '+id.slice(5));
        remove.addEventListener('click',()=>{removeTarget(id);if(!remove.isConnected)face.focus();});
        item.append(label,remove);multiFaceTargets.append(item);
      }
    }
    function removeTarget(id){
      if(submit.hasAttribute('aria-busy'))return;
      cancelFaceContinuation();
      cancelChamferPick();
      openedFaces.delete(id);
      if(!faceCatalog?.loading)faceStatus.textContent='';
      if(faceMode()==='all')renderOpenings();
      if(isMultiFaceOffset())renderMultiFaceOffsets();
      if(isFaceMerge())renderMergeTargets();
      if(isEdgeFinishEdit())renderFinishTargets();
      sketchChanged();
    }
    function syncCylinder(option){
      if(cylinderOption!==option)diameterMm.value='';
      cylinderOption=option;
      diameterMm.disabled=!option;
      diameterCurrent.hidden=!option;
      diameterCurrent.textContent=option?option.dataset.cylinderLabel+'当前直径 '+formatStepNumber(Number(option.dataset.diameterMm))+' mm':'';
    }
    function clearSingleFace(){
      face.value='';restoredCylinderIds=[];
      if(isDirectionalExtrusion())writeVector(directionalInputs,['','','']);
      syncCylinder();syncSubmit();
    }
    function cancelChamferPick(modeChanged=false){
      if(faceCatalog?.mode!=='edge-finish'||!modeChanged&&!isChamferSetbacks())return;
      faceCatalog.chamferPick=undefined;faceCatalog.pending.clear();
    }
    function applyFace(id,cylinderGroup){
      var option=[...face.options].find(item=>item.value===id);
      if(!option)return false;
      var mode=faceMode();
      if(!multipleFaces(mode)){
        if(isDirectionalExtrusion()&&face.value!==id)writeVector(directionalInputs,['','','']);
        face.value=id;
        if(mode==='cylinder'){restoredCylinderIds=cylinderGroup||[];syncCylinder(option);}
        if(mode==='cylinder'||mode==='bore')faceStatus.textContent='';
      }
      else {
        if(!faceCatalog?.loading)faceStatus.textContent='';
        if(mode==='draft'&&id===draftEditor?.neutralFaceId())faceStatus.textContent='请另选侧壁。当前面是基准面。';
        else if(openedFaces.has(id))openedFaces.delete(id);
        else if(mode==='merge-faces'&&[...openedFaces.keys()].some(other=>!sameStepMergeSupport(faceCatalog.mergeFaces.get(id),faceCatalog.mergeFaces.get(other))))
          faceStatus.textContent='请选择位于同一平面或同一曲面上的相邻面。';
        else if(isChamferSetbacks()){openedFaces.clear();openedFaces.set(id,option.textContent);}
        else if(openedFaces.size<faceLimit(mode)){
          openedFaces.set(id,option.textContent);
          if(mode==='offset-faces')multiFaceHandleId=id;
        }
        else faceStatus.textContent='一次最多选择 '+faceLimit(mode)+' 个'+(mode==='draft'?'侧壁':mode==='merge-faces'?'面'
          :mode==='edge-finish'?'过渡面':'开口面')+'。';
        face.value='';if(mode==='all')renderOpenings();else if(mode==='offset-faces')renderMultiFaceOffsets();else if(mode==='merge-faces')renderMergeTargets();
        else if(mode==='edge-finish')renderFinishTargets();
      }
      syncSubmit();notifySize();return true;
    }
    function chooseFace(number){
      var page=faceCatalog;
      if(!page||precise.hidden||!faceMode()||submit.hasAttribute('aria-busy'))return;
      cancelFaceContinuation();
      if(isChamferSetbacks()){page.chamferPick=number;page.pending.clear();}
      if(!Number.isSafeInteger(number)){
        if(!multipleFaces(page.mode)){page.pending.clear();clearSingleFace();}return;
      }
      if(applyFace('face-'+number))return;
      if(!multipleFaces(page.mode)){clearSingleFace();page.pending.clear();}
      if(!page.loading){void loadFaces(number);return;}
      if(page.pending.has(number))page.pending.delete(number);
      else if(page.pending.size<faceLimit(page.mode))page.pending.add(number);
    }
    function cancelFaceContinuation(){
      if(!faceCatalog)return;
      faceCatalog.continuation=undefined;faceCatalog.pointPick=undefined;faceFinder?.stopChoice();
    }
    function selectFaceByPoint(id,current,report,match){
      var page=faceCatalog;
      if(!page||!current()||precise.hidden||facePushPullBusy()){report('请等当前操作完成后重新选择。');return;}
      var number=Number(id.slice(5));
      if(facePageOffset(number)>${CAD_IMPORTED_STEP_FACE_MAX_OFFSET}){report('这个面的编号超出可读取范围。');return;}
      page.continuation=undefined;page.pending.clear();page.browsePending=false;cancelChamferPick();
      page.pointPick={id,number,current,report,match};
      continuePointFace(page);syncSubmit();notifySize();
    }
    function continuePointFace(page){
      var candidate=page.pointPick;
      if(!candidate||page.loading)return;
      if(!candidate.current()){page.pointPick=undefined;return;}
      var option=[...face.options].find(item=>item.value===candidate.id);
      if(option){
        page.pointPick=undefined;
        var known=page.planes.get(candidate.id)||page.finishFaces.get(candidate.id)||page.mergeFaces.get(candidate.id);
        var surface=known?.surface??option.dataset.surface;
        var match=candidate.match;
        if(match.surface!==undefined&&match.surface!==surface
          ||surface==='plane'&&match.outwardNormal&&stepUnitDirection(known?.outwardNormal)
          &&Math.hypot(...splitVector(known.outwardNormal,match.outwardNormal))>1e-7){
          candidate.report('候选面的类型或法向与当前 STEP 不符。');return;
        }
        var ownsFace=()=>multipleFaces(page.mode)?openedFaces.has(candidate.id):face.value===candidate.id;
        if(!ownsFace())applyFace(candidate.id);
        candidate.report(ownsFace()?'已选择面 '+candidate.number+'。':'这个面不适用于当前操作。');return;
      }
      if(page.loadedPages.has(facePageOffset(candidate.number))){
        page.pointPick=undefined;candidate.report('这个面不适用于当前操作。');return;
      }
      void loadFaces(candidate.number,false);
    }
    function showFaceMore(page){
      faceMore.hidden=page.next===undefined;
      faceMore.textContent=page.next===0?'加载第一页':'加载下一页';
    }
    function continueFaces(page){
      var saved=page.continuation;
      if(!saved||precise.hidden||page.loading||submit.hasAttribute('aria-busy'))return;
      var finishing=page.mode==='edge-finish';
      if(finishing&&(!isEdgeFinishResize()||finishKind.value!==saved.finish||Boolean(saved.paired)!==isChamferSetbacks())){
        cancelFaceContinuation();return;
      }
      var catalog=page.mode==='cylinder'?page.cylinders:page.mode==='merge-faces'?page.mergeFaces:finishing?page.finishFaces:page.planes;
      var missing=saved.ids.filter((id,index)=>{
        var item=catalog.get(id);
        if(!item||finishing&&!edgeFinishSurface(item.surface,saved.finish))return true;
        if(saved.splitCut&&!matchesStepBodySplitCutFace(item,bodySplitResult,saved.splitCut))return true;
        if(saved.directional&&!matchesStepDirectionalCap(item,saved.directional))return true;
        if(saved.alignment&&!matchesStepAlignmentPlane(item,saved.alignment.afterCenterMetres,saved.alignment.resultOutwardNormal))return true;
        var radius=finishing&&saved.finish==='fillet'?stepMeasuredFilletRadius(item):undefined;
        return radius!==undefined&&saved.sizes&&Math.abs(radius-saved.sizes[index])>stepEdgeFinishSizeTolerance(saved.sizes[index]);
      }).map(id=>Number(id.slice(5)));
      if(missing.some(number=>page.loadedPages.has(facePageOffset(number)))){
        cancelFaceContinuation();faceStatus.textContent=page.mode==='cylinder'?'请重新选择要编辑的圆柱面。'
          :finishing?'请重新选择要编辑的过渡面。':saved.splitCut?'未能确认该切口面，请从当前实体重新选择。'
          :saved.directional?'未能确认拉伸的结果面，请重新选择。':'请重新选择要编辑的平面。';return;
      }
      if(missing.length){void loadFaces(missing[0],false);return;}
      cancelFaceContinuation();
      if(saved.join&&faceOffsetMode){
        if([...faceOffsetMode.options].some(option=>option.value===saved.join))faceOffsetMode.value=saved.join;
        if(faceOffsetFacetHelp)faceOffsetFacetHelp.hidden=faceOffsetMode.value!=='facets';
      }
      if(page.mode==='offset-faces'){
        var labels=new Map([...face.options].map(option=>[option.value,option.textContent]));
        saved.ids.forEach(id=>openedFaces.set(id,labels.get(id)));
        multiFaceHandleId=saved.activeFaceId??saved.ids[0];
        renderMultiFaceOffsets();
      }else if(finishing){
        saved.ids.forEach(id=>openedFaces.set(id,catalog.get(id).label));
        renderFinishTargets();
      }else{
        var applied=applyFace(saved.ids[0],page.mode==='cylinder'&&saved.ids.every(id=>cylinderResultIds.includes(id)||cylinderSplitResultIds.includes(id))?saved.ids:undefined);
        if(applied&&saved.alignmentTarget&&isFaceAlignment()){
          var expected=saved.alignment&&{centerMetres:saved.alignment.targetCenterMetres,outwardNormal:saved.alignment.targetOutwardNormal};
          alignmentEditor.pick(saved.alignmentTarget.bodyId,Number(saved.alignmentTarget.faceId.slice(5)),expected);
        }
      }
    }
    async function readStepFacePage(query){
      var reply=drawingPreviewResult(await callPanelTool('cedge_edit_step',{uri:data.uri,inspectFaces:query},80000));
      var list=reply?.structuredContent || reply;
      if(reply?.isError||list?.ok!==true||list.kind!=='foundry_cad_step_faces'||list.bodyId!==query.bodyId
        ||list.stepSha256!==query.stepSha256||list.runtimeSha256!==query.runtimeSha256||list.offset!==query.offset
        ||list.includeCurved!==query.includeCurved||!Array.isArray(list.faces)||list.faces.length>query.limit
        ||(list.nextOffset!==undefined&&list.nextOffset!==query.offset+query.limit))throw new Error('STEP faces unavailable');
      return list;
    }
    async function loadFaces(number,choose=true){
      var page=faceCatalog;
      var size=${CAD_IMPORTED_STEP_FACE_PAGE_SIZE};
      var offset=number===undefined?page?.next:facePageOffset(number);
      if(!page||page.loading||offset===undefined||submit.hasAttribute('aria-busy'))return;
      var cylinderMode=page.mode==='cylinder'||page.mode==='bore';
      var cylinderPrompt=page.mode==='bore'?'请选择内孔圆柱壁，可从列表中查找。':'请选择圆柱面，可从列表中查找。';
      var finishing=page.mode==='edge-finish',finish=finishing?finishKind.value:undefined;
      var paired=isChamferSetbacks();
      var finishPrompt='请选择与过渡类型相符的面。';
      if((cylinderMode||['draft','offset-faces','merge-faces','edge-finish','measure-distance'].includes(page.mode))&&number!==undefined&&page.loadedPages.has(offset)){
        faceStatus.textContent=cylinderMode?cylinderPrompt
          :page.mode==='draft'?'请选择平面、圆柱面或圆锥面作为侧壁。':page.mode==='merge-faces'?'请选择可合并的平面或标准曲面。'
          :finishing?finishPrompt:page.mode==='measure-distance'?'请选择第一个面。':'请选择平面。';return;
      }
      page.loading=page.attempted=true;page.retry=undefined;
      if(!choose&&offset!==page.next)showFaceMore(page);else faceMore.hidden=true;
      faceStatus.textContent='正在从 STEP 读取'+(['all','draft','merge-faces','edge-finish','measure-distance'].includes(page.mode)?'面'
        :page.mode==='bore'?'内孔圆柱壁':cylinderMode?'圆柱面':'平面')+'…';
      syncSubmit();notifySize();
      var query={bodyId:page.id,stepSha256:data.stepSha256,runtimeSha256:data.nativeRuntimeSha256,
        offset,limit:size,...(!['planar','offset-faces','replace-face','split-face'].includes(page.mode)?{includeCurved:true}:{})};
      function active(){return form.isConnected&&state.importedStep===data&&faceCatalog===page;}
      try{
        var list=await (page.mode==='measure-distance'?faceDistance.inspect(query):readStepFacePage(query));
        if(!active())return;
        var labels=stepFaceSurfaceLabels;
        list.faces.forEach(function(item){
          if(!isStepFaceId(item?.id)||!stepPlaneVector(item.centerMetres))return;
          if(facePageOffset(Number(item.id.slice(5)))!==offset)return;
          if([...face.options].some(option=>option.value===item.id))return;
          if(page.mode==='merge-faces'){
            if(!eligibleStepMergeFace(item))return;
            page.mergeFaces.set(item.id,item);
          }
          var center=item.centerMetres.map(v=>formatStepNumber(v*1000)).join(', '),label='面 '+item.id.slice(5);
          if(finishing){
            if(!['plane','cylinder','cone','torus'].includes(item.surface)||!Number.isFinite(item.areaM2)||item.areaM2<=0
              ||page.finishFaces.has(item.id))return;
            label+=' · '+labels[item.surface]+' · '+formatStepNumber(item.areaM2*1e6)+' mm² · 中心 ('+center+') mm';
            var radius=stepMeasuredFilletRadius(item);
            if(radius!==undefined)label+=' · R '+formatStepNumber(radius*1000)+' mm';
            if(item.surface==='plane'&&stepUnitDirection(item.outwardNormal))page.planes.set(item.id,item);
            page.finishFaces.set(item.id,{...item,label});return;
          }
          var mergeResult=page.id===continuedBody&&item.id===mergedFaceId;
          if(mergeResult)label+=' · 合并结果';
          var splitInside=page.id===continuedBody&&item.id===splitInsideId;
          if(cylinderMode){
            if(item.surface!=='cylinder'||!Number.isFinite(item.radiusMetres)||item.radiusMetres<=0
              ||page.mode==='bore'&&item.cylinderKind!=='bore')return;
            var cylinderLabel=item.cylinderKind==='bore'?'孔壁':item.cylinderKind==='outer'?'外圆':'圆柱面';
            var diameterMillimetres=item.radiusMetres*2000;
            var resultCylinder=page.mode==='cylinder'&&page.id===continuedBody&&cylinderResultIds.includes(item.id);
            if(resultCylinder)label+=' · 改径结果';
            var splitCylinder=page.mode==='cylinder'&&page.id===continuedBody&&cylinderSplitResultIds.includes(item.id);
            if(splitCylinder){
              var band=cylinderSplitBands.get(item.id),axis=stepCylinderAxis(item.axisStartMetres,item.axisEndMetres);
              label+=band===undefined?' · 分段结果':' · 第 '+(band+1)+' 段';
              if(axis)label+=' · 轴长 '+formatStepNumber(axis.length*1000)+' mm';
            }
            var cylinder=new Option(label+' · '+cylinderLabel+' · Ø '+formatStepNumber(diameterMillimetres)+' mm · 中心 ('+center+') mm',item.id);
            cylinder.dataset.diameterMm=diameterMillimetres;cylinder.dataset.cylinderLabel=cylinderLabel;cylinder.dataset.surface='cylinder';
            if(resultCylinder)cylinder.setAttribute('data-step-cylinder-result','');
            if(splitCylinder)cylinder.setAttribute('data-step-cylinder-split-result','');
            if(mergeResult)cylinder.setAttribute('data-step-merge-result','');
            page.cylinders.set(item.id,item);face.add(cylinder);return;
          }
          var hasNormal=stepUnitDirection(item.outwardNormal);
          if(query.includeCurved){
            if(!Object.hasOwn(labels,item.surface)||!Number.isFinite(item.areaM2)||item.areaM2<=0)return;
            if(page.mode==='draft'&&!['plane','cylinder','cone'].includes(item.surface))return;
            if(page.mode==='surface-edit'&&!['cylinder','cone','sphere','torus','bspline','bezier'].includes(item.surface))return;
            if(item.surface==='plane'&&hasNormal)page.planes.set(item.id,item);
            label+=' · '+labels[item.surface]+' · 面心 ('+center+') mm';
            if(Number.isFinite(item.radiusMetres))label+=' · R '+formatStepNumber(item.radiusMetres*1000)+' mm';
          }else {
            if(!hasNormal||!Number.isFinite(item.areaM2)||item.areaM2<=0||(item.surface!==undefined&&item.surface!=='plane'))return;
            page.planes.set(item.id,item);
            if(page.id===continuedBody&&splitFaceIds.includes(item.id))label+=(splitInside?' · 内区面积 ':' · 分区面积 ')+formatStepNumber(item.areaM2*1e6)+' mm²';
            label+=' · 面心 ('+center+') mm · 法向 ('+item.outwardNormal.map(formatStepNumber).join(', ')+')';
          }
          var option=new Option(label,item.id);option.dataset.surface=item.surface??'plane';
          if(splitInside)option.setAttribute('data-step-split-inside-region','');
          if(mergeResult)option.setAttribute('data-step-merge-result','');
          face.add(option);
        });
        page.loadedPages.set(offset,list.nextOffset);
        while(page.loadedPages.has(page.next))page.next=page.loadedPages.get(page.next);
        if(finishing)refreshFinishOptions(page);
        face.disabled=face.options.length<=1;
        faceStatus.textContent=face.disabled?(page.next===undefined?(page.mode==='bore'?'当前实体没有可选的内孔圆柱壁。':'没有可选面。')
          :'这一页没有可选面，可以继续查找。'):'';
        if(choose&&!page.pointPick&&number!==undefined&&(!finishing||finish===finishKind.value&&paired===isChamferSetbacks())
          &&(!paired||page.chamferPick===number)
          &&(multipleFaces(page.mode)||page.pending.size===0)&&!applyFace('face-'+number))
          faceStatus.textContent=cylinderMode?cylinderPrompt:finishing?finishPrompt:'请从面列表中选择。';
        showFaceMore(page);
      }catch{
        if(active()){
          if(choose){page.retry=number;faceMore.hidden=false;faceMore.textContent='重新读取';}
          else {page.continuation=undefined;showFaceMore(page);}
          var candidate=page.pointPick;
          if(candidate&&facePageOffset(candidate.number)===offset){
            page.pointPick=undefined;candidate.report('暂时无法核对这个面，请重新选择。');
          }
          faceStatus.textContent='暂时无法读取面。';
        }
      }finally{
        page.loading=false;
        if(active()){
          for(var pending of page.pending){page.pending.delete(pending);chooseFace(pending);if(page.loading)break;}
          if(!page.loading&&page.browsePending){page.browsePending=false;void loadFaces();}
          if(page.loadedPages.has(offset))continueFaces(page);
          continuePointFace(page);
          syncSubmit();notifySize();
        }
      }
    }`;
