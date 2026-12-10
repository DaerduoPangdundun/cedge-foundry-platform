import { CAD_ASSEMBLY_COMPONENT_LIMIT } from "#shared/cad-model-preview";
import { objectViewScript } from "./platform_mcp_apps_objects_view.js";
import { drawingViewScript } from "./platform_mcp_apps_drawing_view.js";
import { drawingMarkupViewScript } from "./platform_mcp_apps_drawing_markup_view.js";
import { stepViewportScript } from "./platform_mcp_apps_step_viewport.js";
import { importedStepViewScript } from "./platform_mcp_apps_imported_step_view.js";
import { importedDrawingViewScript } from "./platform_mcp_apps_imported_drawing_view.js";

/** Self-contained view. No fetch, external bundles, cookies, storage or embedded console. */
export const platformMcpAppsView = String.raw`
(function () {
  "use strict";
  var TOOL = "foundry_workspace";
  var cadFileView = document.documentElement.dataset.view === "cad-file";
  var pending = new Map(), sequence = 0, hostOrigin = null, initialized = false, channel = "disconnected";
  var hostContext = {}, hostCapabilities = {}, hostTimeout = 12000, workspaceReadTimeout = 30000, disposed = false;
  var workspaceReadTimeoutMessage = '读取项目或文件超时，请重试。';
  var modalSelection = null, modalRestored = false;
  var state = { data: null, input: {}, tab: "resources", filter: "all", busy: false, generation: 0, projects: [], previewRequest: null };
  var icons = {
    folder: '<path d="M3 6h6l2 2h10v11H3z"/><path d="M3 6V4h6l2 2"/>',
    file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h4M9 12h6M9 16h6"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    data: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 4 16 4 16 0V5M4 12c0 4 16 4 16 0"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
    chevron: '<path d="m9 5 7 7-7 7"/>', refresh: '<path d="M20 7a9 9 0 1 0 1 8M20 2v6h-6"/>',
    expand: '<path d="M9 3H3v6M15 3h6v6M3 15v6h6M21 15v6h-6"/>',
    modal: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 8h18M8 8v13"/>',
    close: '<path d="m6 6 12 12M6 18 18 6"/>', shield: '<path d="M12 2 3 6v6c0 6 9 10 9 10s9-4 9-10V6z"/><path d="m8 12 3 3 5-6"/>'
  };
  function svg(name, cls) { return '<svg aria-hidden="true" class="' + (cls || '') + '" viewBox="0 0 24 24">' + (icons[name] || icons.file) + '</svg>'; }
  function node(id) { return document.getElementById(id); }
  ${objectViewScript}
  ${drawingViewScript}
  ${drawingMarkupViewScript}
  ${stepViewportScript}
  ${importedStepViewScript}
  ${importedDrawingViewScript}
  node('refresh').innerHTML = svg('refresh'); node('expand').innerHTML = svg('expand'); node('modal').innerHTML = svg('modal');
  function esc(value) { return String(value == null ? '' : value).replace(/[&<>"']/g, function(c) { return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function notify(method, params) { if (!disposed && window.parent !== window) window.parent.postMessage({jsonrpc:"2.0", method:method, params:params}, hostOrigin && hostOrigin !== 'null' ? hostOrigin : '*'); }
  function request(method, params, timeout) {
    if (disposed || window.parent === window) return Promise.reject(new Error('当前页面需要由支持 MCP Apps 的客户端打开。'));
    var id = 'cedge-ui-' + (++sequence);
    return new Promise(function(resolve, reject) {
      var timer = setTimeout(function() {
        pending.delete(id);
        reject(new Error(method === 'tools/call' ? workspaceReadTimeoutMessage : '客户端响应超时，请重试。'));
      }, timeout || hostTimeout);
      pending.set(id, { resolve:resolve, reject:reject, timer:timer, method:method });
      window.parent.postMessage({jsonrpc:'2.0',id:id,method:method,params:params},hostOrigin && hostOrigin !== 'null' ? hostOrigin : '*');
    });
  }
  function error(message) { node('notice').textContent = message; node('notice').className = 'notice error'; node('notice').hidden = false; }
  function clearError() { node('notice').hidden = true; }
  function usesStandardTools() { return channel === 'standard' && Boolean(hostCapabilities.serverTools); }
  function canCall() { return usesStandardTools() || channel !== 'disconnected' && typeof window.openai?.callTool === 'function'; }
  function updateControls() {
    var callable = canCall(); node('refresh').disabled = state.busy || !callable;
    node('project').disabled = state.busy || !callable || Boolean(state.data && state.data.scope.projectLocked);
    ['resources-tab','objects-tab'].forEach(function(id){node(id).disabled=state.busy || !state.data;});
    node('content').querySelectorAll('[data-file-download],[data-cad-download]').forEach(function(button){
      button.disabled=state.busy || state.downloadRequest?.generation===state.generation;
    });
    node('expand').hidden = !(initialized && (hostContext.availableDisplayModes || []).indexOf('fullscreen') >= 0) && !(window.openai && typeof window.openai.requestDisplayMode === 'function');
    node('modal').hidden = !(window.openai && typeof window.openai.requestModal === 'function');
    node('modal').disabled = state.busy || !state.data;
    node('connection').textContent = channel === 'disconnected' ? '等待连接' : '已连接';
    node('connection').style.color = channel === 'disconnected' ? 'var(--muted)' : '';
  }
  function theme(context) {
    hostContext = Object.assign({},hostContext,context || {});
    if (hostContext.theme === 'light' || hostContext.theme === 'dark') document.documentElement.style.colorScheme = hostContext.theme;
    document.documentElement.dataset.display = hostContext.displayMode || 'inline';
    var vars = hostContext.styles && hostContext.styles.variables || {};
    Object.keys(vars).forEach(function(key) { if (/^--(color-|font-|border-|shadow-)/.test(key) && typeof vars[key] === 'string') document.documentElement.style.setProperty(key,vars[key]); });
    var dimensions = hostContext.containerDimensions || {};
    document.documentElement.style.height = typeof dimensions.height === 'number' ? '100vh' : '';
    updateControls();
  }
  function unpack(result) {
    var data = result && (result.structuredContent || result);
    if (result && result.isError) throw new Error((result.content || []).filter(function(c){return c.type === 'text';}).map(function(c){return c.text;}).join('\n') || '当前操作未完成。');
    if (!data || data.kind !== 'foundry_mcp_workspace' || data.version !== 1 || !data.scope ||
      !Array.isArray(data.projects && data.projects.items) || !Array.isArray(data.resources && data.resources.items)) throw new Error('客户端返回了不完整的工作区数据。');
    return data;
  }
  function currentStepJob(result) {
    if(typeof stepJob==='function')return stepJob(result);
    return typeof stepEditJob==='function'?stepEditJob(result):null;
  }
  function accept(result, options) {
    var capacityMessage=(cadFileView||state.workspaceCad)&&cadModelRevisionProblem(drawingPreviewResult(result));
    if(capacityMessage){error(capacityMessage);notifySize();return;}
    if(cadFileView){
      var step=currentStepJob(result),drawing=originalDrawingJob(result),model=savedModelJob(result);
      if(step){
        if(typeof resumeStepJob==='function')resumeStepJob(step);else resumeStepEdit(step);
      }else if(drawing)resumeDrawingJob(drawing);else if(model)resumeSavedModelJob(model);else acceptCadFile(result);
      return;
    }
    var data = unpack(result), previous = state.data, append = options && options.append;
    if(state.workspaceCad)resetSavedCadDetail();
    clearError();
    if (append && previous && (!data.availability || data.availability.resourceListing!==false) && previous.scope.projectId === data.scope.projectId && !data.scope.resourceId) data.resources.items = previous.resources.items.concat(data.resources.items).filter(function(item,index,all){ return all.findIndex(function(other){return other.resourceId === item.resourceId;}) === index; });
    if (options && options.appendFiles && previous && (!data.availability || data.availability.files!==false) && previous.scope.projectId === data.scope.projectId && previous.scope.resourceId === data.scope.resourceId && previous.selection && data.selection) data.selection.files.items = previous.selection.files.items.concat(data.selection.files.items).filter(function(item,index,all){return all.findIndex(function(other){return other.fileId === item.fileId;}) === index;});
    state.projects = (state.input.projectCursor ? state.projects : []).concat((data.projects || {}).items || []).filter(function(item,index,all){return all.findIndex(function(other){return other.projectId === item.projectId;}) === index;});
    state.data = data;
    state.objectEditor=null;
    if(data.objectView){
      if(!previous || !previous.objectView || previous.scope.projectId!==data.scope.projectId)state.tab='objects';
      state.input.view='objects';
    }else if(state.tab==='objects')state.tab='resources';
    state.input = Object.assign({},state.input);
    ['projectId','resourceId'].forEach(function(key){if(data.scope[key])state.input[key]=data.scope[key];else delete state.input[key];});
    if(data.scope.resourceId && data.selection && data.selection.resource.resourceType)state.input.resourceType=data.selection.resource.resourceType;
    else if(!data.scope.resourceId){delete state.input.resourceType;delete state.input.fileCursor;}
    render();
  }
  function showBusy(value) { state.busy = value; node('root').classList.toggle('loading', value); node('root').setAttribute('aria-busy',String(value)); updateControls(); }
  function invalidate(message) {
    ++state.generation; state.data = null; state.projects = []; state.objectEditor=null; node('objects-tab').hidden=true;
    retainDrawingLocalRevision();
    if(cadFileView){
      disposeStepViewport();state.stepCamera=null;state.importedStep=null;
      state.cadModelViewport=null;state.modelComponentId='';state.modelComponentIds=[];
      state.cadFile=null;state.drawingRepairRegion=null;node('content').textContent='';showBusy(false);
      error('当前结果未提供可下载的文件。请在对话中重新生成或查看模型。');notifySize();return;
    }
    node('project').innerHTML = '<option value="">请重新读取项目</option>'; node('project').title = '';
    node('project-name').textContent = '请重新读取项目';
    node('project-more').hidden = true; node('project-more').dataset.cursor = '';
    node('lock').textContent = '当前授权范围'; node('lock').title = ''; node('lock').dataset.locked = 'false';
    node('observed').textContent = '尚未读取';
    node('content').innerHTML = '<div class="empty">未能读取工作区。' +
      (canCall() ? ' <button class="quiet-button" id="retry-read">重试读取</button>' : '请在对话中继续。') + '</div>';
    showBusy(false); error(message || '工作区读取失败。');
  }
  function readWorkspace(input) {
    return callPanelTool(TOOL,input,workspaceReadTimeout);
  }
  function callPanelTool(name, input, timeout) {
    if(usesStandardTools())return request('tools/call',{name:name,arguments:input},timeout);
    return withHostDeadline(function(){return window.openai.callTool(name,input);},timeout,workspaceReadTimeoutMessage);
  }
  async function waitForPanelJob(options) {
    var job=options.job,deadline=Date.now()+175000,failures=0,delay=job?750:0;
    while(options.current()&&Date.now()<deadline){
      if(delay)await new Promise(resolve=>setTimeout(resolve,Math.min(delay,Math.max(1,deadline-Date.now()))));
      if(!options.current()||Date.now()>=deadline)break;
      var result;
      try{
        result=drawingPreviewResult(await callPanelTool(options.tool,options.input(job),Math.min(15000,deadline-Date.now())));
      }catch{
        if(!options.current())return;
        if(++failures>=3)break;
        options.button.textContent='正在重新连接…';delay=1500;continue;
      }
      if(!options.current())return;
      if(result?.structuredContent?.failure?.code==='cad_mcp_queue_busy'){delay=2500;continue;}
      var next=options.pending(result);
      if(!next)return {result,job};
      if(!options.matches(next,job))throw new Error(options.mismatch);
      failures=0;job=next;delay=Math.min(4000,Math.max(1000,Number(next.retryAfterMs)||2500));
      options.button.textContent=options.label;
    }
    if(options.current())throw new Error(options.timeout);
  }
  function withHostDeadline(call, timeout, message) {
    return new Promise(function(resolve,reject) {
      var timer=setTimeout(function(){reject(new Error(message));},timeout);
      Promise.resolve().then(call).then(
        function(result){clearTimeout(timer);resolve(result);},function(reason){clearTimeout(timer);reject(reason);}
      );
    });
  }
  async function load(input, options) {
    var generation = ++state.generation;
    collapseDrawingPreview();
    state.input = Object.assign({},input); clearError(); showBusy(true);
    if (!(options && (options.append || options.appendFiles))) { state.data = null; node('content').innerHTML = '<div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>'; }
    var slowRead = setTimeout(function(){
      if (generation !== state.generation || disposed) return;
      node('notice').textContent = '仍在读取项目或文件，请稍候。';
      node('notice').className = 'notice';
      node('notice').hidden = false;
    }, hostTimeout);
    try {
      if (!canCall()) throw new Error('当前客户端不支持面板内交互。请在对话中说明要查看的项目或资源。');
      var result = await readWorkspace(input);
      if (generation !== state.generation || disposed) return;
      accept(result,options);
    } catch (e) { if (generation === state.generation && !disposed) invalidate(e.message); }
    finally { clearTimeout(slowRead); if (generation === state.generation && !disposed) showBusy(false); }
  }
  function date(value) { if (!value) return '—'; var parsed = new Date(value); return isNaN(parsed.getTime()) ? '—' : parsed.toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}); }
  function resourceCategory(item) { return /app|application|workshop|cad/.test(item.resourceType || '') ? 'applications' : /data|connection|connector|pipeline|upload|file/.test(item.resourceType || '') ? 'data' : 'platform'; }
  function labelType(type) { return {'free-app':'自由应用','runtime-free-application':'自由应用','workshop':'应用工作台','runtime-workshop':'应用工作台','dataset':'数据集','upload-files':'文件资源','data-connection':'数据连接器','runtime-data-connection':'数据连接器','pipeline':'数据管道','data-pipeline':'数据管道','agent':'Agent','runtime-agent':'Agent','notepad':'笔记','runtime-notepad':'笔记','logic':'函数','runtime-logic':'函数','workflow-lineage':'工作流程','runtime-workflow':'工作流程','runtime-map-layer':'地图图层','runtime-map-template':'地图应用','code-repository':'代码资源'}[type] || type || '资源'; }
  function status(value) { return {active:'可用',published:'已发布',draft:'草稿',ready:'就绪',archived:'已归档'}[value] || value || '—'; }
  function fileSize(value) { var bytes=Number(value);return !Number.isFinite(bytes)||bytes<0?'大小未知':bytes>=1048576?(bytes/1048576).toFixed(1)+' MB':bytes>=1024?(bytes/1024).toFixed(1)+' KB':bytes+' B'; }
  function cadDownloadLink(value) {
    if(!value || value.type!=='resource_link' || typeof value.uri!=='string' || value.uri.length>8192
      || !/^foundry:\/\/cad-downloads\/v1\/[A-Za-z0-9_-]+\/[^?#/]+$/u.test(value.uri)
      || typeof value.name!=='string' || !/\.(dwg|dxf|stp|step)$/iu.test(value.name)
      || !Number.isSafeInteger(value.size) || value.size<1 || typeof value.mimeType!=='string')return null;
    return {type:'resource_link',uri:value.uri,name:value.name,mimeType:value.mimeType,size:value.size};
  }
  function savedCadEditor(value,link) {
    return link && value?.operation==='cedge_open_saved_cad' && value.arguments?.uri===link.uri ? value:null;
  }
  function acceptCadFile(result,drawingPicture) {
    result=drawingPreviewResult(result);
    var compatibilityMeta=window.openai?.toolResponseMetadata || {};
    var meta=Object.assign({},compatibilityMeta,compatibilityMeta.mcp_tool_result?._meta,compatibilityMeta._meta,result?._meta);
    var step=stepResult(result);step=step?.kind==='foundry_cad_step_preview'?step:null;
    var importedDrawing=originalDrawingResult(result);importedDrawing=importedDrawing?.kind==='foundry_cad_drawing_repair'?importedDrawing:null;
    var link=cadDownloadLink(step?.file || importedDrawing?.file || meta['cedge/cadFile'] || result?.content?.find(cadDownloadLink));
    if(result?.isError || !link)throw new Error('CAD 文件不可用');
    var importedImage=step ? stepImage(result,meta):null;
    if(step && (step.uri!==link.uri || !importedImage && !stepImagePin(step) || !/^[a-f0-9]{64}$/u.test(step.stepSha256 || '')
      || !/^[a-f0-9]{64}$/u.test(step.nativeRuntimeSha256 || '')))throw new Error('STEP 预览未能加载，请重试。');
    var repairedImage=importedDrawing?(drawingPicture || originalDrawingImage(result,meta)):null;
    var repairedVector=importedDrawing&&!repairedImage&&meta['cedge/drawingRepairVector']?.encoding==='gzip+base64'
      ?meta['cedge/drawingRepairVector']:null;
    var pendingDrawing=importedDrawing?.previewPending===true && (!importedDrawing.revision || meta['cedge/cadSave']?.uri===link.uri);
    if(importedDrawing&&(importedDrawing.uri!==link.uri||!repairedImage&&!repairedVector&&!pendingDrawing||!/^[a-f0-9]{64}$/u.test(importedDrawing.sourceSha256||'')))
      throw new Error('图纸预览未能加载，请重试。');
    var data=(result.structuredContent || result).result?.data,previousModel=state.cadRevision?.reference,previousDraft=state.draftDrawing;
    var partCount=data?.parameters?.componentCount;
    var assembly=data?.kind==='cad_modeling_preview_receipt'&&data.parameters?.composition==='assembly'
      && Number.isSafeInteger(partCount)&&partCount>0&&partCount<=${CAD_ASSEMBLY_COMPONENT_LIMIT};
    var relatedModel=Boolean(!step && data?.modelId && previousModel?.modelId && (data.modelId===previousModel.modelId
      && data.requestDigest===previousModel.expectedRequestDigest || data.parent?.modelId===previousModel.modelId
      && data.parent.requestDigest===previousModel.expectedRequestDigest));
    var reopenModelViewport=relatedModel&&Boolean(node('cad-model-viewport-panel'));
    var relatedStep=step&&state.importedStep&&(state.importedStep.stepSha256===step.stepSha256
      || state.importedStep.stepSha256===step.revision?.sourceStepSha256);
    if(!relatedStep&&!relatedModel)state.stepCamera=null;
    if(!relatedModel){
      state.modelComponentId='';
      state.replaceCurrentModel=(assembly&&data.revise?.arguments?.replaceOriginal===true)
        || Boolean(data?.replacedModelId&&data.replacedModelId===data.parent?.modelId);
    }
    state.modelComponentIds=[];
    disposeStepViewport();state.importedStep=null;
    if(!importedDrawing||!state.importedDrawing||state.importedDrawing.uri!==importedDrawing.uri
      && state.importedDrawing.sourceSha256!==importedDrawing.revision?.sourceSha256)state.drawingEditorOpen=false;
    retainDrawingLocalRevision(importedDrawing);
    state.importedDrawing=null;
    if(!importedDrawing||state.drawingRepairRegion?.uri!==importedDrawing.uri)state.drawingRepairRegion=null;
    var format=link.mimeType==='image/vnd.dwg'?'DWG':link.mimeType==='image/vnd.dxf'?'DXF':'STEP';
    var savedOrigin=meta['cedge/cadSavedOrigin'], storedLink=cadDownloadLink(savedOrigin?.file);
    var edit=savedCadEditor(savedOrigin?.edit,storedLink);
    state.cadFile=edit?storedLink:link;
    state.savedDrawing=null;
    state.draftDrawing=null;
    var save=meta['cedge/cadSave'];
    state.cadSave=!edit && save?.tool==='cedge_save_cad_export' && save.uri===link.uri?save:null;
    var preview=data?.previewImage;
    state.cadPreview=preview?.arguments?.modelId===data?.modelId && preview?.arguments?.format==='png'
      && (preview.operation==='platform.cad.modeling.result.read.v1' || preview.operation==='platform.cad.modeling.source.result.read.v1') ? preview:null;
    var modelPreview=meta['cedge/cadModelPreview'];
    var modelPreviewInput=modelPreview?.arguments?.input || modelPreview?.arguments;
    state.cadPreviewArguments=state.cadPreview && modelPreview?.operation===preview.operation
      && modelPreviewInput?.modelId===preview.arguments.modelId && modelPreviewInput.format==='png'
      && modelPreviewInput.expectedArtifactSha256===preview.arguments.expectedArtifactSha256 ? modelPreview.arguments:null;
    state.cadModelViewport=modelViewportRequest(data,meta['cedge/cadModelViewport'],state.cadPreview,state.cadPreviewArguments);
    if(state.cadModelViewport?.focusComponentId)state.modelComponentId=state.cadModelViewport.focusComponentId;
    var draftRevision=meta['cedge/cadDraftRevision'], modelRevision=meta['cedge/cadModelRevision'];
    var relatedDraft=previousDraft && (draftRevision?.uri===previousDraft.draftUri
      || draftRevision?.parent?.uri===previousDraft.draftUri&&draftRevision.parent.sourceSha256===previousDraft.sourceSha256);
    if(!relatedDraft){state.draftSelectedEntityId='';state.draftZoomed=false;}
    state.cadRevision=null;
    if(format==='DXF' && draftRevision?.uri===link.uri && draftRevision.inspect?.operation==='cedge_inspect_cad_draft'
      && draftRevision.revise?.operation==='cedge_revise_cad_draft' && draftRevision.inspect.arguments?.uri===link.uri
      && draftRevision.revise.arguments?.uri===link.uri){
      state.cadRevision={label:'图纸',reference:draftRevision};
      if(draftRevision.preview?.operation==='cedge_preview_cad_draft' && draftRevision.preview.arguments?.uri===link.uri
        && /^[a-f0-9]{64}$/u.test(data?.artifact?.sha256 || '')){
        state.draftDrawing={draftUri:link.uri,sourceSha256:data.artifact.sha256,fileName:link.name};
      }
    } else if(format==='STEP' && data?.revise && typeof data.modelId==='string' && /^[a-f0-9]{64}$/u.test(data.requestDigest)) {
      var reference=modelRevision?.modelId===data.modelId && modelRevision?.expectedRequestDigest===data.requestDigest?modelRevision:
        {modelId:data.modelId,expectedRequestDigest:data.requestDigest,scope:state.input.scope,inspect:data.inspect,revise:data.revise};
      state.cadRevision={label:'模型',reference:reference};
    }
    if(edit && state.cadRevision)state.cadRevision.reference={...state.cadRevision.reference,savedEdit:edit};
    clearError();
    node('content').innerHTML=(state.workspaceCad?'<button class="quiet-button cad-file-back" type="button" data-close-cad-detail>返回文件列表</button>':'')
      +'<article class="file-row cad-file-card"><span class="file-kind">'+format+'</span>'
      +'<div class="file-info"><strong class="file-name">'+esc(state.cadFile.name)+'</strong><span class="subtle">'+esc(fileSize(state.cadFile.size))
      +(assembly?' · '+partCount+' 个零件':'')+(assembly&&data.previewSimplified===true?' · 简化预览':'')+'</span></div>'
      +'<div class="file-actions"><button type="button" class="file-preview-button" data-cad-download>下载 '+format+'</button>'
      +(state.cadSave && canCall()?'<button type="button" class="file-preview-button" data-cad-save>保存到项目</button>':'')
      +(state.draftDrawing && canCall()?'<button type="button" class="file-preview-button" data-cad-drawing aria-expanded="false">看图</button>':'')
      +(state.cadPreview && canCall()?'<button type="button" class="file-preview-button" data-cad-preview>看模型</button>':'')
      +(state.cadRevision && canSendToConversation()?'<button type="button" class="file-preview-button" data-cad-revise>继续修改</button>':'')
      +'</div></article>';
    if(step)drawStep(step,importedImage,meta['cedge/stepViewport']);
    if(importedDrawing)drawImportedDrawing(importedDrawing,repairedImage,repairedVector);
    updateControls();notifySize();
    if(state.draftDrawing&&canCall())
      void openDrawingPreview(node('content').querySelector('[data-cad-drawing]'),state.draftDrawing,false);
    if(canCall()&&(assembly&&state.cadPreview || state.cadModelViewport&&(reopenModelViewport||state.cadModelViewport.focusComponentId)))
      void showCadPreview(node('content').querySelector('[data-cad-preview]'));
  }
  function drawingReference(data,file) {
    var scope=data.scope, resource=data.selection && data.selection.resource;
    if(!resource || resource.resourceType!=='upload-files' || !scope.projectId || !scope.resourceId
      || resource.projectId!==scope.projectId || resource.resourceId!==scope.resourceId
      || data.availability?.files===false || !file || typeof file.fileId!=='string' || !file.fileId
      || !/\.(dwg|dxf)$/iu.test(file.fileName) || !/^[a-f0-9]{64}$/u.test(file.sha256))return null;
    return {projectId:scope.projectId,resourceId:scope.resourceId,resourceType:resource.resourceType,
      fileId:file.fileId,sourceSha256:file.sha256,fileName:file.fileName};
  }
  function fileList(data) {
    var selection=data.selection,access=data.availability || {};
    if(!selection) return '<div class="empty">'+svg('folder')+'先选择一个资源，查看其中的文件。<div class="subtle">文件始终按所选资源的当前权限读取。</div></div>';
    if(access.files===false) return '<div class="empty">'+svg('shield')+'当前连接未授权读取此资源的文件。<div class="subtle">这不代表资源中没有文件；请检查连接授权。</div></div>';
    var files=selection.files.items;
    if(!files.length) return '<div class="empty compact-empty">'+svg('file')+'此资源暂无可见文件。<div class="subtle">已读取当前资源，未返回文件。</div></div>';
    return '<div class="file-list" aria-label="资源文件">'+files.map(function(file,index){
      var extension=String(file.fileName || '').split('.').pop(), drawing=drawingReference(data,file);
      var preview=drawing?'<button type="button" class="file-preview-button" data-file-preview="'+index+'" aria-expanded="false" aria-label="在对话中看图 '+esc(drawing.fileName)+'">看图</button>':'';
      if(canCall() && originalDrawingEditor(file.drawingEdit,cadDownloadLink(file.download)))
        preview='<button type="button" class="file-preview-button" data-file-drawing-repair="'+index+'" aria-label="在对话中看图 '+esc(file.fileName)+'">看图</button>';
      var download=cadDownloadLink(file.download)?'<button type="button" class="file-preview-button" data-file-download="'+index+'" aria-label="下载 '+esc(file.fileName)+'">下载</button>':'';
      var edit=canCall() && savedCadEditor(file.edit,cadDownloadLink(file.download))
        ? '<button type="button" class="file-preview-button" data-file-edit="'+index+'" aria-label="继续修改 '+esc(file.fileName)+'">继续修改</button>':'';
      if(!edit && canCall() && importedStepEditor(file.stepEdit,cadDownloadLink(file.download)))
        edit='<button type="button" class="file-preview-button" data-file-step="'+index+'" aria-label="打开 STEP '+esc(file.fileName)+'">打开 STEP</button>';
      var actions=preview||download||edit?'<div class="file-actions">'+preview+edit+download+'</div>':'';
      return '<article class="file-row"><span class="file-kind">'+esc(/^[a-z0-9]{1,6}$/i.test(extension)?extension.toUpperCase():'FILE')+'</span><div class="file-info"><strong class="file-name">'+esc(file.fileName)+'</strong><span class="subtle">'+esc(fileSize(file.sizeBytes))+'</span></div><time class="file-date">'+date(file.createdAt)+'</time>'+actions+'</article>';
    }).join('')+'</div>'+ (selection.files.nextCursor?'<button class="load-more" id="file-more">加载下一页文件</button>':'');
  }
  function resourceRows(items,scope) {
    return '<div class="resource-list">'+items.map(function(item){var category=resourceCategory(item);return '<button class="resource-row" data-resource="'+esc(item.resourceId)+'" data-type="'+esc(item.resourceType)+'" aria-pressed="'+(scope.resourceId===item.resourceId)+'"><span class="resource-icon">'+svg(item.kind==='folder'?'folder':category==='applications'?'grid':item.resourceType==='upload-files'?'file':'data')+'</span><span class="resource-label"><span class="resource-name">'+esc(item.name)+'</span><span class="resource-meta">'+esc(labelType(item.resourceType))+' · '+date(item.updatedAt)+'</span></span><span class="status"><span class="status-dot"></span>'+esc(status(item.status))+'</span>'+svg('chevron','chevron')+'</button>';}).join('')+'</div>';
  }
  function render() {
    if (!state.data) return;
    var data = state.data, scope = data.scope, current = data.project, access = data.availability || {};
    node('objects-tab').hidden=!data.objectView;
    node('objects-tab').setAttribute('aria-selected',String(state.tab==='objects'));
    var projectList = state.projects.slice();
    if (current && !projectList.some(function(item){return item.projectId === current.projectId;})) projectList.push(current);
    node('project').innerHTML = '<option value="">请选择项目</option>' + projectList.map(function(item) { return '<option value="' + esc(item.projectId) + '">' + esc(item.name) + '</option>'; }).join('');
    node('project').value = scope.projectId || '';
    node('project-name').textContent = current ? current.name : '请选择项目';
    node('project').title = (current ? current.name + ' · ' : '') + (scope.projectLocked ? '连接已限定此项目' : '选择当前授权项目');
    node('lock').textContent = scope.projectLocked ? '项目已限定' : '当前授权范围';
    node('lock').title = scope.projectLocked ? '当前连接已限定此项目，项目切换不可用。' : '可在当前身份有权访问的项目之间切换。';
    node('lock').dataset.locked = String(scope.projectLocked);
    node('project-more').hidden = !data.projects.nextCursor; node('project-more').dataset.cursor = data.projects.nextCursor || '';
    node('observed').textContent = '读取于 ' + date(data.generatedAt);
    node('resources-tab').setAttribute('aria-selected',String(state.tab === 'resources'));
    var html = '';
    if (state.tab === 'objects' && data.objectView) {
      node('content').innerHTML=objectsHtml(data.objectView);
      summarizeObjects();updateControls();notifySize();return;
    }
    if (data.selection) {
      var selection=data.selection;
      var singleFile=selection.files.items.length===1 && !selection.files.nextCursor
        && selection.files.items[0].fileName===selection.resource.name;
      var resourceLabel=singleFile?'':'<span class="subtle">'+esc(selection.resource.name)+'</span>';
      html+='<div class="section-head"><div><h2 class="section-title">资源文件</h2>'+resourceLabel+'</div>'
        + (!scope.resourceLocked?'<button class="quiet-button" id="close-detail">返回资源列表</button>':'')+'</div>';
      html+=fileList(data);
    } else {
      html += '<div class="section-head"><h2 class="section-title">项目资源</h2><form class="search" id="search-form">' + svg('search') + '<input id="search" aria-label="搜索项目资源" placeholder="搜索资源，按回车" maxlength="256" value="' + esc(state.input.query || '') + '"' + (!scope.projectId || scope.resourceLocked || access.resourceListing === false ? ' disabled' : '') + '></form></div>';
      html += '<div class="filterbar" aria-label="资源类别">' + [['all','全部'],['applications','应用'],['data','数据'],['platform','其他']].map(function(item){return '<button class="chip" data-filter="' + item[0] + '" aria-pressed="' + (state.filter === item[0]) + '">' + item[1] + '</button>';}).join('') + '</div>';
      var items = access.resourceListing===false && !scope.resourceLocked ? [] : data.resources.items.filter(function(item){return state.filter === 'all' || resourceCategory(item) === state.filter;});
      if (items.length) html += resourceRows(items,scope);
      else html += '<div class="empty">' + svg(scope.projectId ? 'search' : 'folder') + (scope.projectId ? access.resourceListing === false ? '当前连接未授权读取资源列表。' : state.input.query || state.filter!=='all' ? '当前页没有符合筛选条件的资源。' : '此项目当前暂无可见资源。' : '从上方选择一个项目开始。') + '<div class="subtle">'+(access.resourceListing===false?'请检查项目的资源授权。':state.input.query || state.filter!=='all'?'清除搜索或切换分类，查看当前页的其他资源。':'这里只显示当前身份有权访问的项目内容。')+'</div></div>';
      if (data.resources.nextCursor && !scope.resourceId) html += '<button class="load-more" id="resource-more">加载下一页资源</button>';
      if (state.filter !== 'all') html += '<p class="subtle">分类筛选当前页资源。</p>';
    }
    node('content').innerHTML = html;
    updateControls(); notifySize();
  }
  function notifySize() {
    if (channel === 'standard') notify('ui/notifications/size-changed',{height:document.body.scrollHeight,width:document.body.scrollWidth});
    if (window.openai && typeof window.openai.notifyIntrinsicHeight === 'function') window.openai.notifyIntrinsicHeight(document.body.scrollHeight);
  }
  function canSendToConversation() {
    return channel==='standard' ? Boolean(hostCapabilities.message && hostCapabilities.message.text!==false)
      : channel==='compat' && typeof window.openai?.sendFollowUpMessage==='function';
  }
  async function sendToConversation(prompt) {
    if(channel==='standard'){
      var response=await request('ui/message',{role:'user',content:[{type:'text',text:prompt}]});
      if(response?.isError)throw new Error('客户端未接受消息。');
      return;
    }
    await withHostDeadline(function(){return window.openai.sendFollowUpMessage({prompt:prompt});},hostTimeout,'客户端未确认收到消息。');
  }
  function showPreviewHandoff(button,prompt,label) {
    var row=button.closest('.file-row'), previous=node('preview-handoff');
    if(previous)previous.remove();
    var field=document.createElement('label'), input=document.createElement('textarea');
    field.id='preview-handoff';field.className='file-preview-handoff';field.textContent=label;
    input.value=prompt;input.readOnly=true;input.rows=3;field.append(input);row.after(field);
    input.focus();input.select();notifySize();
  }
  function cadDownloadPrompt(link) {
    return '请从这个已授权的 MCP 文件资源读取原始字节，并在当前对话中提供可下载的文件 '+link.name+'。\n'+link.uri;
  }
  function showDownloadStatus(button,message) {
    var row=button.closest('.file-row'), metadata=row?.querySelector('.file-info');
    if(!metadata)return;
    var status=metadata.querySelector('.file-download-status');
    if(!status){
      status=document.createElement('span');status.className='file-download-status';status.setAttribute('role','status');
      metadata.append(status);
    }
    status.textContent=message;
  }
  async function downloadCadFile(button, link) {
    if(!link || state.downloadRequest?.generation===state.generation)return;
    if(link.uri===state.importedDrawing?.uri&&drawingQueuedCommands(state.importedDrawing)?.size){
      error('请先应用或移除暂存修改，再下载文件。');notifySize();return;
    }
    var hostDownload=channel==='standard' && Boolean(hostCapabilities.downloadFile);
    if(!hostDownload && !canSendToConversation()){
      showPreviewHandoff(button,cadDownloadPrompt(link),'复制下载请求到当前对话');return;
    }
    var active={generation:state.generation},caption=button.textContent;
    state.downloadRequest=active;
    node('preview-handoff')?.remove();button.closest('.file-row')?.querySelector('.file-download-status')?.remove();clearError();
    button.textContent='正在准备下载…';button.setAttribute('aria-busy','true');updateControls();
    try {
      if(hostDownload){
        var timeout=Math.min(180000,60000+Math.ceil(link.size/65536)*1000);
        var response=await request('ui/download-file',{contents:[link]},timeout);
        if(response?.isError)throw new Error('客户端未完成下载');
      }else await sendToConversation(cadDownloadPrompt(link));
      if(!disposed && active.generation===state.generation && button.isConnected)
        showDownloadStatus(button,hostDownload?'已发起下载':'已发送下载请求到对话');
    } catch {
      if(!disposed && active.generation===state.generation && button.isConnected){
        if(hostDownload)showDownloadStatus(button,'下载未完成，请重试');
        else showPreviewHandoff(button,cadDownloadPrompt(link),'可复制下载请求到当前对话。');
      }
    } finally {
      if(state.downloadRequest===active)state.downloadRequest=null;
      if(button.isConnected){button.textContent=caption;button.removeAttribute('aria-busy');}
      if(!disposed){updateControls();notifySize();}
    }
  }
  function isCadSaveResult(result) {
    var kind=(result?.structuredContent || result)?.kind;
    return kind==='foundry_cad_export_saved' || kind==='foundry_cad_export_save_failed';
  }
  function isWorkspaceCadAction(result) {
    return (!cadFileView && (result?._meta?.['cedge/cadSavedOrigin'] || result?.structuredContent?.kind==='foundry_cad_reopen_failed'))
      || isCadModelAssetResult(result) || isStepAssetResult(result) || isStepResult(result) && (!cadFileView || state.stepRequest)
      || currentStepJob(result) && (!cadFileView || state.stepRequest || state.reopenRequest)
      || savedModelJob(result) && (!cadFileView || state.reopenRequest)
      || originalDrawingJob(result) && (!cadFileView || state.drawingRepairRequest)
      || pendingModelRevisionResult(result) || pendingDraftRevisionResult(result)
      || isOriginalDrawingPreview(result) || isOriginalDrawingResult(result) && (!cadFileView || state.drawingRepairRequest);
  }
  function savedModelJob(result) {
    var job=stepResult(result);
    return job?.kind==='foundry_cad_saved_model_open_pending'&&job.ok===true&&typeof job.uri==='string'&&job.uri.length<=8192
      && /^foundry:\/\/cad-downloads\/v1\/[A-Za-z0-9_-]+\/[^?#/]+$/u.test(job.uri)
      && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u.test(job.jobId || '')?job:null;
  }
  function resumeSavedModelJob(job) {
    if(state.reopenRequest)return;
    if(!canCall()){error('模型正在恢复，可以在对话中查询进度。');return;}
    var link={uri:job.uri,mimeType:'model/step'},edit={operation:'cedge_open_saved_cad',arguments:{uri:job.uri}};
    var button=document.createElement('button');button.type='button';button.className='file-preview-button';
    button.textContent='重试打开';
    button.addEventListener('click',()=>{void openSavedCad(button,link,edit);});
    if(state.cadFile)node('content').append(button);else node('content').replaceChildren(button);
    void openSavedCad(button,link,edit,job);
  }
  function openSavedCadDetail(button) {
    var file=state.data?.selection?.files.items[Number(button.dataset.fileEdit)], link=cadDownloadLink(file?.download);
    var edit=savedCadEditor(file?.edit,link);
    if(edit)void openSavedCad(button,link,edit);
  }
  async function openSavedCad(button,link,edit,job) {
    if(!canCall() || state.reopenRequest || state.stepRequest || state.saveRequest || !button.isConnected)return;
    var active={generation:state.generation};state.reopenRequest=active;
    button.disabled=true;button.textContent='正在恢复…';button.setAttribute('aria-busy','true');clearError();notifySize();
    try {
      var current=()=>!disposed&&active.generation===state.generation&&button.isConnected;
      var result;
      if(edit.background===true)result=await waitForStepJob(button,{uri:link.uri,reopen:true},current);
      else if(link.mimeType==='model/step'){
        var outcome=await waitForPanelJob({tool:edit.operation,button,current,job,pending:savedModelJob,label:'正在恢复模型…',
          input:previous=>previous?{uri:link.uri,jobId:previous.jobId}:{uri:link.uri,defer:true},
          matches:(next,previous)=>next.uri===link.uri&&(!previous||next.jobId===previous.jobId),
          mismatch:'恢复任务与当前模型不一致。请重试。',timeout:'暂时无法取回模型。请重试打开。'});
        result=outcome?.result;
      }else result=drawingPreviewResult(await callPanelTool(edit.operation,edit.arguments,60000));
      if(!current())return;
      if(result?.isError || result?._meta?.['cedge/cadSavedOrigin']?.file?.uri!==link.uri){
        throw new Error(result?.content?.find(item=>item.type==='text')?.text || '暂未恢复这个版本。请重试。');
      }
      collapseDrawingPreview();
      state.workspaceCad=!cadFileView;
      state.drawingEditorOpen=false;
      active.generation=++state.generation;
      try{acceptCadFile(result);}catch(error){state.workspaceCad=false;throw error;}
      document.documentElement.dataset.view='cad-file';notifySize();
    } catch(e) {
      if(!disposed && active.generation===state.generation && button.isConnected){
        button.disabled=false;button.textContent='重试打开';button.removeAttribute('aria-busy');error(e.message||'暂未恢复这个版本。请重试。');notifySize();
      }
    } finally {if(state.reopenRequest===active)state.reopenRequest=null;}
  }
  function resetSavedCadDetail() {
    collapseDrawingPreview();
    retainDrawingLocalRevision();
    state.workspaceCad=false;state.cadRevision=null;state.cadFile=null;state.savedDrawing=null;state.draftDrawing=null;
    state.draftSelectedEntityId='';state.draftZoomed=false;
    state.cadModelViewport=null;state.modelComponentIds=[];state.modelComponentId='';state.replaceCurrentModel=false;
    disposeStepViewport();state.stepCamera=null;state.importedStep=null;
    state.importedDrawing=null;state.drawingRepairQuery=null;state.drawingRepairRegion=null;state.drawingRepairViewport=null;state.drawingEditorOpen=false;
    document.documentElement.dataset.view='workspace';
  }
  function closeSavedCadDetail() {
    ++state.generation;resetSavedCadDetail();clearError();render();
  }
  async function saveCadFile(button) {
    if(!state.cadSave || state.stepRequest || state.drawingRepairRequest || state.modelRevisionRequest || state.draftRevisionRequest || !button.isConnected || button.disabled)return;
    if(drawingQueuedCommands(state.importedDrawing)?.size){
      error('请先应用或移除暂存修改，再保存到项目。');notifySize();return;
    }
    var save=state.cadSave, active={generation:state.generation};
    state.saveRequest=active;button.disabled=true;button.textContent='正在保存…';clearError();
    try {
      var region=state.drawingRepairRegion?.uri===save.uri?state.drawingRepairRegion.bounds:null;
      var result=drawingPreviewResult(await callPanelTool(save.tool,{uri:save.uri,...(region?{selectionRegion:region}:{})},60000));
      if(disposed || active.generation!==state.generation || !button.isConnected)return;
      var reply=result?.structuredContent || result, saved=reply?.file, download=cadDownloadLink(reply?.download);
      if(result?.isError || reply?.kind!=='foundry_cad_export_saved' || saved?.fileName!==state.cadFile?.name){
        throw new Error(result?.content?.find(item=>item.type==='text')?.text || '暂未确认保存。请重试。');
      }
      if(download)state.cadFile=download;
      if(download && state.importedStep && saved.sha256===state.importedStep.stepSha256)state.importedStep.uri=download.uri;
      if(download && state.importedDrawing && saved.sha256===state.importedDrawing.sourceSha256){
        var drawing=state.importedDrawing,edits=state.drawingQueuedEdits;
        if(drawingLocalRevisionMatches(edits,drawing))edits.uri=download.uri;
        drawing.uri=download.uri;
        retainDrawingLocalRevision(drawing);
      }
      if(download&&region)state.drawingRepairRegion={uri:download.uri,bounds:region};
      var edit=savedCadEditor(reply.edit,download);
      if(edit && state.cadRevision)state.cadRevision.reference={...state.cadRevision.reference,savedEdit:edit};
      state.cadSave=null;
      button.textContent='已保存';button.setAttribute('aria-label','已保存到项目');
      showDownloadStatus(button,'已保存到项目');
      if(download && !state.importedDrawing && /\.dxf$/iu.test(saved.fileName)){
        state.savedDrawing={projectId:saved.projectId,resourceId:saved.resourceId,resourceType:'upload-files',
          fileId:saved.fileId,sourceSha256:saved.sha256,fileName:saved.fileName};
        if(!button.closest('.file-row').querySelector('[data-cad-drawing]')){
          var preview=document.createElement('button');preview.type='button';preview.className='file-preview-button';
          preview.dataset.cadDrawing='';preview.setAttribute('aria-expanded','false');preview.textContent='看图';button.after(preview);
        }
      }
    } catch(e) {
      if(!disposed && active.generation===state.generation && button.isConnected){
        button.textContent='重试保存';button.disabled=false;error(e.message || '暂未确认保存。请重试。');
      }
    } finally {
      if(state.saveRequest===active)state.saveRequest=null;
      if(!disposed)notifySize();
    }
  }
  function openCadRevision() {
    if(!state.cadRevision || state.modelRevisionRequest || state.draftRevisionRequest || !canSendToConversation())return;
    if(!node('cad-revision-form')){
      var form=document.createElement('div');form.id='cad-revision-form';form.className='file-preview-handoff';
      var example=state.cadRevision.label==='图纸'?'例如，把外轮廓右边向外移 1 米':'例如，将二层墙高改为 3.2 米';
      var label=state.cadRevision.reference?.revise?.operation==='platform.cad.modeling.source.result.revise.v1' && state.cadModelViewport && !state.cadModelViewport.sourceEditable
        ? '怎么修改整组源图模型？':'要修改哪里？';
      form.innerHTML='<label for="cad-revision-intent">'+label+'</label><span id="cad-model-revision-target" hidden></span><textarea id="cad-revision-intent" rows="2" maxlength="2000"></textarea><button class="file-preview-button" type="button">发送修改要求</button>';
      form.querySelector('textarea').placeholder=state.cadModelViewport?.assembly?'例如，把选中的零件沿 X 移动 10 毫米':example;
      form.querySelector('button').addEventListener('click',function(){continueCadRevision(form);});
      if(state.cadRevision.label==='模型')form.querySelector('button').before(replaceCadPreviewOption());
      node('content').append(form);notifySize();
    }
    if(state.cadRevision.label==='图纸')setDraftRevisionTarget();else updateModelRevisionTarget();
    node('cad-revision-intent').focus();
  }
  function setDraftRevisionTarget(){
    var target=node('cad-model-revision-target'),id=state.draftSelectedEntityId;
    if(!target||state.cadRevision?.label!=='图纸')return;
    target.hidden=!id;target.textContent=id?'修改图元 '+id:'';
  }
  async function continueCadRevision(form) {
    var intent=node('cad-revision-intent')?.value.trim(), revision=state.cadRevision;
    var submit=form.querySelector('button');
    if(!revision || !submit || submit.disabled || state.modelRevisionRequest || state.draftRevisionRequest || !canSendToConversation())return;
    if(!intent){node('cad-revision-intent').focus();error('请填写要修改的内容。');return;}
    var componentId=selectedModelComponent();
    var reference=componentId?{...revision.reference,selectedComponentId:componentId}:revision.reference;
    if(revision.label==='模型')
      reference={...reference,revise:{...reference.revise,arguments:{...reference.revise.arguments,
        replaceOriginal:state.replaceCurrentModel===true,...(componentId&&reference.revise?.operation==='platform.cad.modeling.source.result.revise.v1'?{componentId}:{})}}};
    else if(state.draftDrawing&&state.draftSelectedEntityId&&reference.inspect?.arguments?.uri===state.draftDrawing.draftUri){
      var entityId=state.draftSelectedEntityId;
      reference={...reference,selectedEntityId:entityId,inspect:{...reference.inspect,arguments:{...reference.inspect.arguments,entityIds:[entityId]}}};
    }
    submit.disabled=true;clearError();
    try {
      await sendToConversation('请继续修改这个'+revision.label+'版本，保留当前版本并生成修订预览。\n'+JSON.stringify(reference)+'\n我的修改要求：'+intent);
      if(form.isConnected)form.remove();
    } catch {
      if(form.isConnected){submit.disabled=false;error('修改要求尚未发到对话，请重试。');}
    } finally {if(!disposed)notifySize();}
  }
  async function showCadPreview(button) {
    var preview=state.cadPreview, generation=state.generation,view=state.cadModelViewport;
    if(!button || !preview || state.previewRequest?.preview===preview)return;
    var panel=node('cad-model-viewport-panel');
    if(panel){panel.scrollIntoView({block:'nearest'});return;}
    var loadedImage=node('cad-preview-image');
    if(loadedImage){loadedImage.scrollIntoView({block:'nearest'});return;}
    var pendingRequest={preview:preview},active=()=>!disposed&&generation===state.generation&&state.cadPreview===preview;
    state.previewRequest=pendingRequest;button.disabled=true;button.textContent='正在读取模型…';clearError();
    var args=state.cadPreviewArguments || (state.input.scope?{scope:state.input.scope,input:preview.arguments}:preview.arguments);
    async function readImage(){
      try{
        var result=await callPanelTool(preview.operation,args,workspaceReadTimeout),data=cadModelAsset(result);
        if(view && data?.kind==='cad_modeling_image' && !isPinnedModelAsset(data,view))return null;
        return !result?.isError ? inlinePng(result):null;
      }catch{return null;}
    }
    try {
      if(view && await renderModelViewport(view,active,readImage).catch(()=>false))return;
      if(!active())return;
      var picture=await readImage();
      if(!active())return;
      if(!picture)throw new Error('模型预览未返回图片');
      node('cad-preview-image')?.remove();
      var image=document.createElement('img');
      image.id='cad-preview-image';image.alt='三维模型预览';image.src='data:image/png;base64,'+picture.data;
      node('content').append(image);
    }catch{if(active())error('模型预览暂未打开。请重试。');}
    finally {
      if(state.previewRequest===pendingRequest)state.previewRequest=null;
      if(button.isConnected){button.textContent='看模型';button.disabled=false;}
      if(!disposed)notifySize();
    }
  }
  async function followUp(item, parameters) {
    if (!state.data || !item || item.callable === false) return;
    var scope = state.data.scope;
    var prompt = '请使用 CEDGE 的 ' + item.name + '（' + item.title + '）' + (scope.projectId ? '，项目 ID：' + scope.projectId : '') + (scope.resourceId ? '，资源 ID：' + scope.resourceId : '') + '。先确认所需参数和适用范围' + (item.readOnly ? '，再读取结果。' : '，说明将要修改的内容并取得确认后再执行。');
    if(parameters)prompt+='\n动作参数草稿 '+JSON.stringify(parameters);
    try {
      if(!canSendToConversation())throw new Error('请直接在对话中说明要做的修改。');
      await sendToConversation(prompt);
      node('notice').textContent = '已发送到对话，可继续补充需求。'; node('notice').className = 'notice'; node('notice').hidden = false;
    } catch(e) { error(e.message || '客户端未接受这条消息。'); }
  }
  window.addEventListener('message', function(event) {
    if (disposed || event.source !== window.parent || event.data == null || event.data.jsonrpc !== '2.0') return;
    if (hostOrigin !== null && event.origin !== hostOrigin) return;
    var message = event.data, awaiting = pending.get(message.id);
    if (awaiting && (Object.prototype.hasOwnProperty.call(message,'result') || message.error)) {
      if (hostOrigin === null && awaiting.method === 'ui/initialize' && !message.error) hostOrigin = event.origin;
      clearTimeout(awaiting.timer); pending.delete(message.id);
      if (message.error) awaiting.reject(new Error(message.error.message || '客户端拒绝了此操作。')); else awaiting.resolve(message.result); return;
    }
    if (!initialized) return;
    if (message.method === 'ping' && message.id !== undefined) window.parent.postMessage({jsonrpc:'2.0',id:message.id,result:{}},hostOrigin === 'null' ? '*' : hostOrigin);
    else if (message.method === 'ui/notifications/tool-input' && !modalSelection && !message.params?.arguments?.drawingPreview && !message.params?.arguments?.viewport && !message.params?.arguments?.previewImage && message.params?.arguments?.operation!=='preview' && !state.saveRequest && !state.reopenRequest && !state.stepRequest && !state.drawingRepairRequest && !state.draftRevisionRequest
      && !['png','viewport'].includes(message.params?.arguments?.input?.format ?? message.params?.arguments?.format)) state.input = Object.assign({},message.params && message.params.arguments || {});
    else if (message.method === 'ui/notifications/tool-result' && !modalSelection && !isDrawingPreview(message.params) && !isCadSaveResult(message.params) && !isWorkspaceCadAction(message.params)) { try { ++state.generation; showBusy(false); accept(message.params); } catch(e) { invalidate(e.message); } }
    else if (message.method === 'ui/notifications/tool-cancelled') invalidate('这次读取已取消。');
    else if (message.method === 'ui/notifications/host-context-changed') theme(message.params);
    else if (message.method === 'ui/resource-teardown') {
      retainDrawingLocalRevision();
      disposed = true; disposeStepViewport();pending.forEach(function(entry){clearTimeout(entry.timer);entry.reject(new Error('面板已关闭。'));});pending.clear();
      if(message.id !== undefined) window.parent.postMessage({jsonrpc:'2.0',id:message.id,result:{}},hostOrigin === 'null' ? '*' : hostOrigin);
    }
  });
  node('project').addEventListener('change',function(){ state.filter = 'all'; load(this.value ? {projectId:this.value} : {}); });
  function refreshWorkspace(){var input=Object.assign({},state.input);delete input.cursor;delete input.fileCursor;delete input.projectCursor;load(input);}
  node('refresh').addEventListener('click',refreshWorkspace);
  node('project-more').addEventListener('click',function(){var input=Object.assign({},state.input,{projectCursor:this.dataset.cursor});load(input);});
  node('resources-tab').addEventListener('click',function(){
    state.tab='resources';state.filter='all';
    delete state.input.view;delete state.input.objectTypeId;delete state.input.objectCursor;
    render();
  });
  node('objects-tab').addEventListener('click',function(){state.tab='objects';if(state.data.objectView)render();else load(Object.assign({},state.input,{view:'objects'}));});
  document.querySelector('.navigation').addEventListener('keydown',function(event){var tabs=['resources-tab','objects-tab'].filter(function(id){return !node(id).hidden;}),index=tabs.indexOf(event.target.id);if(index<0)return;var next=event.key==='ArrowRight'?(index+1)%tabs.length:event.key==='ArrowLeft'?(index+tabs.length-1)%tabs.length:event.key==='Home'?0:event.key==='End'?tabs.length-1:-1;if(next>=0){event.preventDefault();node(tabs[next]).focus();node(tabs[next]).click();}});
  function searchResources(){var input=Object.assign({},state.input);delete input.cursor;delete input.fileCursor;delete input.resourceId;delete input.resourceType;var query=node('search').value.trim();if(query)input.query=query;else delete input.query;load(input);}
  node('content').addEventListener('submit',function(event){
    if(event.target.id === 'search-form'){event.preventDefault();searchResources();}
  });
  node('content').addEventListener('keydown',function(event){if(event.key === 'Enter' && event.target.id === 'search'){event.preventDefault();searchResources();}});
  node('content').addEventListener('click',function(event){
    var button=event.target.closest('button');if(!button || state.busy) return;
    if(button.id === 'retry-read')refreshWorkspace();
    else if(button.dataset.filter){state.filter=button.dataset.filter;render();}
    else if(button.dataset.resource){var input=Object.assign({},state.input,{resourceId:button.dataset.resource,resourceType:button.dataset.type});delete input.cursor;delete input.fileCursor;load(input);}
    else if(button.id === 'close-detail'){var input=Object.assign({},state.input);delete input.resourceId;delete input.resourceType;delete input.cursor;delete input.fileCursor;load(input);}
    else if(button.id === 'file-more' && state.data.selection && state.data.selection.files.nextCursor) load(Object.assign({},state.input,{fileCursor:state.data.selection.files.nextCursor}),{appendFiles:true});
    else if(button.id === 'resource-more') load(Object.assign({},state.input,{cursor:state.data.resources.nextCursor}),{append:true});
    else if(button.dataset.filePreview!==undefined)openFilePreview(button);
    else if(button.dataset.retryDrawingPreview!==undefined && state.drawingPreview)openDrawingPreview(state.drawingPreview.button,state.drawingPreview.drawing,true);
    else if(button.dataset.zoomDrawingPreview!==undefined)zoomDrawingPreview(button);
    else if(button.dataset.fileDownload!==undefined)downloadCadFile(button,cadDownloadLink(state.data?.selection?.files.items[Number(button.dataset.fileDownload)]?.download));
    else if(button.dataset.fileDrawingRepair!==undefined){
      var file=state.data?.selection?.files.items[Number(button.dataset.fileDrawingRepair)];
      var edit=originalDrawingEditor(file?.drawingEdit,cadDownloadLink(file?.download));
      if(edit)openImportedDrawing(button,edit.arguments,true);
    }
    else if(button.dataset.fileStep!==undefined){
      var file=state.data?.selection?.files.items[Number(button.dataset.fileStep)];
      var step=importedStepEditor(file?.stepEdit,cadDownloadLink(file?.download));
      if(step)openImportedStep(button,step.arguments,true);
    }
    else if(button.dataset.fileEdit!==undefined)openSavedCadDetail(button);
    else if(button.dataset.closeCadDetail!==undefined)closeSavedCadDetail();
    else if(button.dataset.cadDownload!==undefined)downloadCadFile(button,state.cadFile);
    else if(button.dataset.cadSave!==undefined)saveCadFile(button);
    else if(button.dataset.cadDrawing!==undefined && (state.savedDrawing || state.draftDrawing)){
      if(state.drawingPreview?.button===button && state.drawingPreview.panel){collapseDrawingPreview();notifySize();}
      else openDrawingPreview(button,state.draftDrawing || state.savedDrawing,false);
    }
    else if(button.dataset.cadPreview!==undefined)showCadPreview(button);
    else if(button.dataset.cadRevise!==undefined)openCadRevision();
  });
  node('expand').addEventListener('click',async function(){try{
    var mode=hostContext.displayMode === 'fullscreen' ? 'inline' : 'fullscreen';
    if(channel === 'standard' && (hostContext.availableDisplayModes || []).indexOf(mode) >= 0){var response=await request('ui/request-display-mode',{mode:mode});theme({displayMode:response.mode});}
    else if(window.openai && typeof window.openai.requestDisplayMode === 'function'){var response=await window.openai.requestDisplayMode({mode:mode});theme({displayMode:response && response.mode || mode});}
  }catch(e){error(e.message || '当前客户端未提供放大视图。');}});
  node('modal').addEventListener('click',async function(){if(window.openai && typeof window.openai.requestModal === 'function')try{var selection=Object.assign({},state.input);delete selection.cursor;delete selection.projectCursor;await window.openai.requestModal({params:{selection:selection,tab:state.tab,filter:state.filter}});}catch(e){error(e.message || '当前客户端未打开弹窗，可使用放大视图。');}});
  function restoreModal(){
    var params=window.openai && window.openai.view && window.openai.view.params;
    if(modalRestored || !params || !params.selection || typeof params.selection !== 'object')return false;
    var selection={};['projectId','resourceId','resourceType','query'].forEach(function(key){if(typeof params.selection[key] === 'string')selection[key]=params.selection[key];});
    if(!selection.projectId)return false;
    modalSelection=selection;modalRestored=true;state.tab='resources';state.filter=['all','applications','data','platform'].indexOf(params.filter)>=0?params.filter:'all';load(selection);return true;
  }
  window.addEventListener('openai:set_globals',function(event){var globals=event.detail && event.detail.globals || {};if(globals.view && window.openai)window.openai.view=globals.view;if(channel !== 'disconnected' && restoreModal())return;if(channel === 'standard')return;if(Object.prototype.hasOwnProperty.call(globals,'toolOutput') && !modalSelection && !isDrawingPreview(globals.toolOutput) && !isCadSaveResult(globals.toolOutput) && !isWorkspaceCadAction(globals.toolOutput))try{++state.generation;showBusy(false);accept(globals.toolOutput);}catch(e){invalidate(e.message);}if(globals.theme)theme({theme:globals.theme});});
  async function connect() {
    updateControls();
    try {
      var init=await request('ui/initialize',{protocolVersion:'2026-01-26',appInfo:{name:'CEDGE Workspace',version:'1.0.0'},appCapabilities:{availableDisplayModes:['inline','fullscreen']}},5000);
      if(!init || init.protocolVersion !== '2026-01-26') throw new Error('客户端不支持此面板协议版本。');
      initialized=true;channel='standard';hostCapabilities=init.hostCapabilities || {};theme(init.hostContext || {});notify('ui/notifications/initialized',{});
      if(cadFileView)return;
      restoreModal();
    } catch(e) {
      if(window.openai && (typeof window.openai.callTool === 'function' || window.openai.toolOutput)) {
        channel='compat';theme({theme:window.openai.theme,displayMode:window.openai.displayMode});
        if(cadFileView && window.openai.toolInput && typeof window.openai.toolInput==='object')state.input=window.openai.toolInput;
        if(!restoreModal()){var initial=window.openai.toolOutput;if(initial)try{accept(initial);}catch(parseError){invalidate(parseError.message);}}
      } else error('此面板需由支持 MCP Apps 的客户端打开。普通 MCP 客户端仍可读取文字结果。');
      updateControls();
    }
  }
  if(typeof ResizeObserver === 'function')new ResizeObserver(function(){notifySize();}).observe(document.body);
  connect();
})();
`;
