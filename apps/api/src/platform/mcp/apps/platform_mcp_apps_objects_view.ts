/** Object fields and action inputs come from the current authorized catalog. */
export const objectViewStyles = String.raw`
.object-table-wrap{overflow:auto}.object-table{width:100%;border-collapse:collapse;font-size:12px}
.object-table th,.object-table td{padding:10px 8px;border-bottom:1px solid var(--border,#dfe5ec);text-align:left;max-width:240px;overflow-wrap:anywhere}
.object-table th{white-space:nowrap;font-weight:500;color:var(--muted,#64748b)}
.object-editor{margin-top:18px;padding:16px;border:1px solid var(--border,#dfe5ec);border-radius:8px}
.object-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin:12px 0}
.object-fields label{display:grid;gap:5px;font-size:12px}.object-fields input,.object-fields textarea,.object-fields select,.object-select{padding:8px;border:1px solid var(--border,#cbd5e1);border-radius:5px;color:inherit;background:transparent;font:inherit;max-width:100%;box-sizing:border-box}
.object-fields input:invalid{border-color:#b42318}.object-actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.object-summary{margin:14px 0;font-size:12px}
`;

export const objectViewScript = String.raw`
  function objectLabel(value){return typeof value==='string'?value:value && value.default || '';}
  function objectText(value){return value==null?'':typeof value==='object'?JSON.stringify(value):String(value);}
  function objectsHtml(view){
    var selected=view.type,records=view.records || {},items=records.items || [],properties=selected && selected.properties || [];
    var html='<div class="section-head"><h2 class="section-title">业务对象</h2><select class="object-select" id="object-type" aria-label="对象类型"><option value="">选择对象类型</option>'+
      (view.types.items || []).map(function(type){return '<option value="'+esc(type.objectTypeId)+'"'+(selected && selected.objectTypeId===type.objectTypeId?' selected':'')+'>'+esc(type.name || type.objectTypeId)+'</option>';}).join('')+'</select></div>';
    if(view.types.page && view.types.page.nextCursor)html+='<p class="subtle">对象类型目录还有后续页面，可在对话中指定对象类型 ID 打开。</p>';
    if(!selected)return html+'<div class="empty">选择对象类型，读取当前项目中的记录。</div>';
    html+='<p class="subtle">'+esc(selected.description || '')+'</p><div class="object-table-wrap"><table class="object-table"><thead><tr>'+properties.map(function(property){return '<th>'+esc(property.name || property.propertyId)+'</th>';}).join('')+'<th>操作</th></tr></thead><tbody>';
    html+=items.map(function(item,index){return '<tr>'+properties.map(function(property){return '<td>'+esc(objectText(item.properties[property.propertyId]))+'</td>';}).join('')+'<td><button class="quiet-button" data-object-row="'+index+'">调整</button></td></tr>';}).join('');
    html+='</tbody></table></div><p class="subtle">当前页 '+items.length+' 条，查询范围内共 '+esc(records.total)+' 条。</p>';
    if(records.page && records.page.nextCursor)html+='<button class="quiet-button" id="object-more">下一页</button>';
    var numeric=properties.filter(function(property){return ['number','double','decimal','float','integer','long','short','byte'].indexOf(property.type)>=0;});
    if(numeric.length)html+='<div class="object-summary"><label>本页汇总字段 <select id="object-summary-field" class="object-select">'+numeric.map(function(property){return '<option value="'+esc(property.propertyId)+'">'+esc(property.name || property.propertyId)+'</option>';}).join('')+'</select></label> <output id="object-summary-value"></output></div>';
    html+='<div class="object-actions"><button class="quiet-button" id="object-create">创建记录</button></div><div id="object-editor"></div>';
    return html;
  }
  function summarizeObjects(){
    if(!node('object-summary-field'))return;
    var field=node('object-summary-field').value,values=state.data.objectView.records.items.map(function(item){return item.properties[field];});
    node('object-summary-value').textContent=values.every(function(value){return typeof value==='number' && Number.isFinite(value);})
      ?new Intl.NumberFormat('zh-CN',{maximumFractionDigits:6}).format(values.reduce(function(total,value){return total+value;},0)):'有空值或非数值，待核对';
  }
  function showObjectEditor(index){
    var view=state.data.objectView,record=index===null?null:view.records.items[index];
    state.objectEditor={record:record,action:null};
    node('object-editor').innerHTML='<section class="object-editor"><label>操作 <select id="object-action" class="object-select" aria-label="对象动作"><option value="">选择可用动作</option>'+(view.actions || []).map(function(action,index){return '<option value="'+index+'">'+esc(action.title || action.name)+'</option>';}).join('')+'</select></label><div id="object-action-fields"></div></section>';
  }
  function showObjectAction(index){
    var action=state.data.objectView.actions[index],record=state.objectEditor.record;
    state.objectEditor.action=action;
    if(!action){node('object-action-fields').innerHTML='';return;}
    node('object-action-fields').innerHTML='<form id="object-action-form"><div class="object-fields">'+action.inputs.map(function(parameter,index){
      var value=record && record.properties[parameter.id];
      if(value===undefined && record && parameter.id==='objectId')value=record.objectId;
      var numeric=['number','double','float','integer','decimal','long','short','byte'].indexOf(parameter.type)>=0;
      var attributes=' data-object-input="'+index+'" aria-label="'+esc(objectLabel(parameter.label) || parameter.id)+'"'+(parameter.required?' required':'');
      var control=parameter.enumValues && parameter.enumValues.length?'<select'+attributes+'>'+[''].concat(parameter.enumValues).map(function(option){return '<option'+(option===value?' selected':'')+'>'+esc(option)+'</option>';}).join('')+'</select>'
        :parameter.type==='boolean'?'<select'+attributes+'><option value=""></option><option value="true"'+(value===true?' selected':'')+'>是</option><option value="false"'+(value===false?' selected':'')+'>否</option></select>'
        :['object','array','struct','json'].indexOf(parameter.type)>=0?'<textarea'+attributes+'>'+esc(objectText(value))+'</textarea>'
        :'<input'+attributes+' type="'+(numeric?'number':'text')+'"'+(numeric?' step="any"':' maxlength="10000"')+' value="'+esc(objectText(value))+'">';
      return '<label>'+esc(objectLabel(parameter.label) || parameter.id)+control+'</label>';
    }).join('')+'</div><p class="subtle">'+(action.requiresConfirmation?'此动作沿用平台审批流程。':'')+'</p><button class="quiet-button" type="submit">将调整提交到对话</button></form>';
  }
  node('content').addEventListener('change',function(event){
    if(event.target.id==='object-type'){
      var input=Object.assign({},state.input,{view:'objects'});delete input.objectCursor;
      if(event.target.value)input.objectTypeId=event.target.value;else delete input.objectTypeId;
      load(input);
    }else if(event.target.id==='object-summary-field')summarizeObjects();
    else if(event.target.id==='object-action')showObjectAction(event.target.value);
  });
  node('content').addEventListener('click',function(event){
    if(event.target.dataset.objectRow!==undefined)showObjectEditor(Number(event.target.dataset.objectRow));
    else if(event.target.id==='object-create')showObjectEditor(null);
    else if(event.target.id==='object-more')load(Object.assign({},state.input,{objectCursor:state.data.objectView.records.page.nextCursor}));
  });
  node('content').addEventListener('submit',function(event){
    if(event.target.id!=='object-action-form')return;
    event.preventDefault();
    var action=state.objectEditor.action,parameters={};
    try{
      node('object-action-fields').querySelectorAll('[data-object-input]').forEach(function(control){
        var parameter=action.inputs[Number(control.dataset.objectInput)];
        if(control.value==='')return;
        if(['number','double','float','integer','decimal','long','short','byte'].indexOf(parameter.type)>=0)parameters[parameter.id]=Number(control.value);
        else if(parameter.type==='boolean')parameters[parameter.id]=control.value==='true';
        else if(['object','array','struct','json'].indexOf(parameter.type)>=0)parameters[parameter.id]=JSON.parse(control.value);
        else parameters[parameter.id]=control.value;
      });
      followUp(action,{actionTypeId:action.actionTypeId,actionTypeVersion:action.actionTypeVersion,definitionSha256:action.definitionSha256,parameters:parameters,
        ...(state.objectEditor.record?{target:state.objectEditor.record.objectId}:{})});
    }catch(e){error('请检查对象或数组参数的 JSON 格式。');}
  });
`;
