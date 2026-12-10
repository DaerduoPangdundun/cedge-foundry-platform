export const localDrawingPreviewScript=String.raw`
  function validDrawingViewportRegion(region) {
    return validDrawingRepairRegion(region)&&region[2]-region[0]>=1e-4&&region[3]-region[1]>=1e-4;
  }
  function drawingPreviewNeighborhood(region) {
    var [left,bottom,right,top]=region;
    var padX=(right-left)/4,padY=(top-bottom)/4;
    return [Math.max(-1e12,left-padX),Math.max(-1e12,bottom-padY),
      Math.min(1e12,right+padX),Math.min(1e12,top+padY)];
  }
  function drawingVectorTile(image,shape) {
    if(!image?.svg || !validDrawingRepairRegion(shape?.viewRegion))return null;
    var frame=shape.frame;
    if(!frame || ![frame.left,frame.bottom,frame.right,frame.top].every(Number.isFinite)
      || frame.left>=frame.right || frame.bottom>=frame.top)return null;
    var root=/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="(\d+)" height="(\d+)">/u.exec(image.svg);
    if(!root || Number(root[1])!==1120 || Number(root[2])!==840)return null;
    return {uri:shape.uri,sourceSha256:shape.sourceSha256,frame,svg:image.svg,header:root[0],
      shape:{sceneSha256:shape.sceneSha256,imageSha256:shape.imageSha256,previewComplete:shape.previewComplete}};
  }
  function cropDrawingVector(tile,region) {
    if(!tile || !validDrawingViewportRegion(region))return null;
    var [left,bottom,right,top]=region;
    var width=right-left,height=top-bottom;
    var padX=Math.max(0,(height*4/3-width)/2),padY=Math.max(0,(width*3/4-height)/2);
    var frame={left:left-padX,bottom:bottom-padY,right:right+padX,top:top+padY},base=tile.frame;
    var tolerance=Math.max(base.right-base.left,base.top-base.bottom)*1e-9;
    if(frame.left<base.left-tolerance || frame.bottom<base.bottom-tolerance
      || frame.right>base.right+tolerance || frame.top>base.top+tolerance)return null;
    // A closer view needs a fresh vector packet for its text and hatch detail.
    if((base.right-base.left)/(frame.right-frame.left)>4)return null;
    var sx=1120/(base.right-base.left),sy=840/(base.top-base.bottom);
    var viewBox=[(frame.left-base.left)*sx,(base.top-frame.top)*sy,
      (frame.right-frame.left)*sx,(frame.top-frame.bottom)*sy].join(' ');
    var svg=tile.header.slice(0,-1)+' viewBox="'+viewBox+'">'+tile.svg.slice(tile.header.length);
    return {src:'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg),frame};
  }
  function drawingLocalRevisionMatches(local,data) {
    return Boolean(data&&local&&local.uri===data.uri&&local.sourceSha256===data.sourceSha256);
  }
  function retainDrawingLocalRevision(data) {
    if(!drawingLocalRevisionMatches(state.drawingPreviewTile,data))state.drawingPreviewTile=null;
    if(!drawingLocalRevisionMatches(state.drawingQueuedEdits,data))state.drawingQueuedEdits=null;
  }
  function drawingQueuedCommands(data) {
    return drawingLocalRevisionMatches(state.drawingQueuedEdits,data)?state.drawingQueuedEdits.entries:null;
  }
  function stageDrawingCommand(queue,data,command,entity) {
    var handle=command.handle.toUpperCase(),prior=queue.get(handle)?.command;
    if(!prior&&queue.size>=40)throw new Error('一次最多应用 40 项修改。请先应用已暂存的修改。');
    if(prior&&prior.fingerprint!==command.fingerprint)throw new Error('图元已变化，请移除暂存修改后重新选择。');
    if(command.operation==='move-vertex' && data.format==='DWG'
      && (prior?.operation==='move-vertex'||prior?.operation==='move-vertices')){
      var vertices=prior.operation==='move-vertices'?prior.vertices.slice():[
        {vertexIndex:prior.vertexIndex,deltaDrawingUnits:prior.deltaDrawingUnits}];
      var next={vertexIndex:command.vertexIndex,deltaDrawingUnits:command.deltaDrawingUnits};
      var index=vertices.findIndex(vertex=>vertex.vertexIndex===next.vertexIndex);
      if(index<0)vertices.push(next);else vertices[index]=next;
      command={operation:'move-vertices',handle:command.handle,fingerprint:command.fingerprint,vertices};
    }else if(prior&&(prior.operation!==command.operation||prior.operation==='move-vertex'&&prior.vertexIndex!==command.vertexIndex)){
      throw new Error('该图元已有待应用修改，请先应用或移除它。');
    }
    queue.delete(handle);
    queue.set(handle,{command,bounds:entity.bounds.slice(),closed:entity.closed===true,
      points:Array.isArray(entity.vertices)&&entity.vertices.length<=256?entity.vertices:[]});
  }
`;
