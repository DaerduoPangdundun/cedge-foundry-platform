import {STEP_VIEWPORT_DELTA_ENCODING} from "../platform_mcp_step_viewport.js";
import {PLATFORM_MCP_EXECUTE_TOOL} from "../platform_mcp_discovery_contract.js";

// Open, resume and poll edits. The active request owns delivery to the current viewport.
export const stepJobsScript=String.raw`  function formatStepNumber(value){return new Intl.NumberFormat('zh-CN',{maximumSignificantDigits:7}).format(value);}
  function stepViewportArgs(args){
    var input={...args,presentation:'app-viewport'};
    if(supportsStepViewportGzip())input.viewportEncoding='${STEP_VIEWPORT_DELTA_ENCODING}';
    return input;
  }
  function stepJobLabel(args) {
    return args.reopen?'正在恢复编辑…':args.edit?(['move','rotate'].includes(args.edit.operation)?'正在校验 STEP…':'正在生成预览…'):'正在打开模型…';
  }
  async function waitForStepJob(button,args,current,job) {
    var base=stepViewportArgs({uri:args.uri});
    var nativeTool=args.reopen?'cedge_open_saved_cad':stepEditRoute(args.edit?.operation).name,onDemand=args.onDemand===true;
    var profile=stepHasProfile(args.edit),profileSha256=profile?await stepProfileDigest(args.edit):undefined;
    function matchesProfile(edit){
      if(!profile)return args.edit?.operation!=='extrude-directional'||edit.profileSha256===undefined;
      if(!edit.profileSha256)return false;
      if(profileSha256&&edit.profileSha256!==profileSha256)return false;
      profileSha256=edit.profileSha256;
      return true;
    }
    var output=await waitForPanelJob({tool:onDemand?'${PLATFORM_MCP_EXECUTE_TOOL}':nativeTool,button,current,job,pending:stepJob,label:stepJobLabel(args),
      input:previous=>{
        var input=previous?{...base,jobId:previous.jobId}:{...base,defer:true,...(args.edit?{edit:args.edit}:{})};
        return onDemand?{name:nativeTool,arguments:input}:input;
      },
      matches:(next,previous)=>next.uri===args.uri&&(!previous||next.jobId===previous.jobId)
        &&Boolean(next.reopen)===Boolean(args.reopen)&&Boolean(next.edit)===Boolean(args.edit)
        &&(!args.edit||['bodyId','stepSha256','runtimeSha256','operation','deltaMetres','originMetres','sizeMetres','axis','angleDegrees','pivotMetres',
          'pointMetres','normal','keepSide','faceId','distanceMetres','edgeIds','radiusMetres','includeTangentChain','faceIds','thicknessMetres','direction','diameterMetres',
           'extent','referenceDirection','centersMetres','seat','neutralFaceId','preserveFillets','preserveFacetLayout','finish','sizeMetres','controlMoves','normalPull','preserveTangency'].every(field=>JSON.stringify(next.edit[field])===JSON.stringify(args.edit[field])))
        &&(args.edit?.operation!=='offset-faces'||(next.edit.faces.length===args.edit.faces.length&&next.edit.faces.every((item,index)=>
          item.faceId===args.edit.faces[index].faceId&&item.distanceMetres===args.edit.faces[index].distanceMetres)))
        &&(args.edit?.operation!=='replace-face'||sameStepFaceReplaceTarget(args.edit.targetPlane,next.edit.targetPlane))
        &&(args.edit?.operation!=='extrude-directional'||sameStepExtrusionTarget(args.edit.target,next.edit.target))
        &&(args.edit?.operation!=='align-body-to-face'||sameStepAlignmentDraft(args.edit,next.edit))
        &&(args.edit?.operation!=='resize-edge-finish'||sameStepChamferSetbackDraft(args.edit.setbacks,next.edit.setbacks))
        &&(args.edit?.operation!=='split-face'||(args.edit.cylinder?sameStepCylinderSplitDraft(next.edit.cylinder,args.edit.cylinder):
          !next.edit.cylinder&&sameStepSplitDraft(next.edit,args.edit)))
        &&(args.edit?.operation!=='resize-cylinder'||sameStepCylinderAxisRange(next.edit.axisRange,args.edit.axisRange))
        &&matchesProfile(next.edit),
      mismatch:'STEP 任务与当前操作不一致，请重试。',timeout:'暂时无法取回 STEP 预览，请重试当前操作。'});
    return {result:output?.result,profileSha256};
  }
  async function stepProfileDigest(edit){
    if(edit.profileSha256)return edit.profileSha256;
    if(!edit.profile||!globalThis.crypto?.subtle)return;
    function canonical(item){
      if(Array.isArray(item))return item.map(canonical);
      if(item&&typeof item==='object')return Object.fromEntries(Object.keys(item).sort().map(key=>[key,canonical(item[key])]));
      return item;
    }
    var bytes=new TextEncoder().encode(JSON.stringify(canonical(edit.profile)));
    var hash=await crypto.subtle.digest('SHA-256',bytes);
    return Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');
  }
  function resumeStepJob(job) {
    if(state.stepRequest||state.reopenRequest)return;
    if(!canCall()){error('正在生成 STEP 预览，可在对话中查看进度。');return;}
    var button=document.createElement('button');button.type='button';button.className='file-preview-button';
    button.textContent=job.edit?'重试修改':'重试打开';
    if(state.cadFile)node('content').append(button);else node('content').replaceChildren(button);
    var args={uri:job.uri,edit:job.edit,reopen:job.reopen,onDemand:stepEditRoute(job.edit?.operation,job).onDemand};
    button.addEventListener('click',function(){
      void openImportedStep(button,args,false,stepHasProfile(job.edit)?job:undefined);
    });
    void openImportedStep(button,args,false,job);
  }
  async function openImportedStep(button,args,fromWorkspace,job) {
    if(!canCall() || state.stepRequest || state.reopenRequest || state.saveRequest || !button?.isConnected)return;
    var active={generation:state.generation,edit:args.edit,multiFaceView:args.multiFaceView};state.stepRequest=active;
    var label=button.textContent;button.disabled=true;button.setAttribute('aria-busy','true');
    button.textContent=stepJobLabel(args);clearError();notifySize();
    try{
      var current=()=>!disposed&&active.generation===state.generation&&button.isConnected;
      var {result,profileSha256}=await waitForStepJob(button,args,current,job);
      if(disposed || active.generation!==state.generation || !button.isConnected)return;
      var data=stepResult(result);
      if(result?.isError || data?.kind!=='foundry_cad_step_preview' || data.ok!==true
        || (args.reopen&&result?._meta?.['cedge/cadSavedOrigin']?.file?.uri!==args.uri)
        || (args.edit?data.revision?.sourceStepSha256!==args.edit.stepSha256||data.revision?.bodyId!==args.edit.bodyId
          ||data.revision?.operation!==args.edit.operation||data.nativeRuntimeSha256!==args.edit.runtimeSha256
          ||(args.edit.operation==='resize-cylinder'&&(data.revision.sourceFaceId!==args.edit.faceId||data.revision.diameterMetres!==args.edit.diameterMetres
            ||(args.edit.axisRange?data.stepCylinderRangeEdits!==true||!matchesStepCylinderRangeReadback(args.edit,data.revision,args.cylinderSource)
              :data.revision.sourceAxisStartMetres!==undefined||data.revision.sourceAxisEndMetres!==undefined)))
          ||(args.edit.operation==='drill-holes'&&(data.revision.sourceFaceId!==args.edit.faceId
            ||!Array.isArray(data.revision.holes)||data.revision.holes.length!==(args.edit.centersMetres?.length??1)))
          ||(args.edit.operation==='heal-hole'&&!matchesStepHoleHealReadback(args.edit.faceId,data.revision,data.stepHoleHealCurvedOpenings))
          ||(args.edit.operation==='replace-face'&&(args.edit.targetPlane.reference&&data.stepFaceReplaceReferenceEdits!==true
            ||!matchesStepFaceReplaceReadback(args.edit,data.revision,args.replaceSource,args.replaceReference)))
          ||(args.edit.operation==='split-face'&&(args.edit.cylinder
            ?data.stepFaceSplitCylinderEdits!==true||data.revision.faceSplit!==undefined||!readStepCylinderSplitReceipt(data.revision,args.edit,args.cylinderSplitSource)
            :data.revision.cylinderSplit!==undefined||args.edit.profile&&data.stepFaceSplitProfileEdits!==true
              ||!matchesStepFaceSplitReadback(args.edit,data.revision,args.splitSource)))
          ||(args.edit.operation==='split-body-plane'&&(data.stepBodySplitEdits!==true||data.revision.resultBodyId!==undefined
            ||!matchesStepBodySplitReadback(args.edit,data.revision,data.bodies,args.bodySplitSource)))
          ||(args.edit.operation==='extrude-directional'&&(data.stepDirectionalExtrusionEdits!==true
            ||args.edit.target&&data.stepExtrusionToPlaneEdits!==true
            ||data.revision.directionalExtrusion?.endOutwardNormal!==undefined&&data.stepExtrusionToInclinedPlaneEdits!==true
            ||!matchesStepDirectionalReadback(args.edit,data.revision,args.directionalSource,profileSha256)))
          ||(args.edit.operation==='align-body-to-face'&&(data.stepFaceAlignmentEdits!==true
            ||args.edit.clockingDegrees!==undefined&&data.stepFaceAlignmentClockingEdits!==true
            ||!matchesStepAlignmentReadback(args.edit,data.revision,args.alignmentSource,data.bodies)))
          ||(args.edit.operation==='merge-faces'&&(data.stepFaceMergeEdits!==true||!matchesStepFaceMergeReadback(args.edit,data.revision,args.mergeSource)))
          ||(args.edit.operation==='remove-edge-finish'&&(data.stepEdgeFinishRemovalEdits!==true
            ||!matchesStepEdgeFinishRemovalReadback(args.edit,data.revision,args.finishSources)))
          ||(args.edit.operation==='resize-edge-finish'&&(data.stepEdgeFinishResizeEdits!==true
            ||args.edit.setbacks&&data.stepChamferSetbackEdits!==true
            ||!matchesStepEdgeFinishResizeReadback(args.edit,data.revision,args.finishSources,args.setbackSources)))
           ||(args.edit.operation==='draft-faces'&&(data.revision.draft?.neutral?.sourceFaceId!==args.edit.neutralFaceId
             ||!args.edit.faceIds.every(id=>data.revision.draft.faces?.some(face=>face.sourceFaceId===id&&Math.abs(face.angleDegrees-args.edit.angleDegrees)<=1e-5))))
           ||(args.edit.operation==='offset-face'&&(data.revision.faceOffset?.sourceFaceId!==args.edit.faceId
             ||!Number.isFinite(data.revision.faceOffset.distanceMetres)||Math.abs(data.revision.faceOffset.distanceMetres-args.edit.distanceMetres)>1e-8
             ||Boolean(data.revision.faceOffset.filletRadiiMetres?.length)!==(args.edit.preserveFillets===true)
             ||Boolean(data.revision.faceOffset.facetAdjustment)!==(args.edit.preserveFacetLayout===true)))
          ||(args.edit.operation==='offset-faces'&&!matchesStepMultiFaceOffsetReadback(args.edit.faces,data.revision.faceOffsets))
          ||(args.edit.operation==='edit-surface'&&(data.stepSurfaceEdits!==true
            ||args.edit.preserveTangency&&data.stepToroidalTangencyEdits!==true||!matchesStepSurfaceReadback(args.edit,data.revision.surfaceEdit)))
          ||(args.edit.operation==='extrude-profile'&&(data.revision.sourceFaceId!==args.edit.faceId||data.revision.extent!==args.edit.extent
            ||!(/^[a-f0-9]{64}$/u.test(data.revision.profileSha256 || ''))||(profileSha256&&data.revision.profileSha256!==profileSha256))):data.uri!==args.uri))
        throw new Error(result?.content?.find(item=>item.type==='text')?.text || 'STEP 还未生成预览，请重试。');
      if(fromWorkspace){collapseDrawingPreview();state.workspaceCad=true;}
      try{acceptCadFile(result);}catch(problem){if(fromWorkspace)state.workspaceCad=false;throw problem;}
      ++state.generation;document.documentElement.dataset.view='cad-file';notifySize();
    }catch(problem){
      if(!disposed && active.generation===state.generation && button.isConnected){
        button.disabled=false;button.removeAttribute('aria-busy');button.textContent=label;
        error(problem.message || 'STEP 还未生成预览，请重试。');notifySize();
      }
    }finally{if(state.stepRequest===active)state.stepRequest=null;}
  }`;
