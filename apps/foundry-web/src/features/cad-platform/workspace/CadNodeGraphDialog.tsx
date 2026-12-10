import {Button,Callout,Dialog,DialogBody,DialogFooter,Icon,InputGroup,Popover} from '@blueprintjs/core';
import {useEffect,useMemo,useRef,useState,type KeyboardEvent,type PointerEvent,type ReactNode} from 'react';
import {
  CAD_SHADER_NODE_LIMIT,CAD_SHADER_POSITION_LIMIT,cadShaderLinkKey,type CadGraphNode,type CadNodeGraph,
  type CadShaderEndpoint,type CadShaderLink,type CadShaderSocketType,
} from '../materials/cadShaderGraph';
import './CadShaderGraphDialog.css';

type Point={x:number;y:number};
type View=Point&{zoom:number};
type History<Graph>={past:Graph[];present:Graph;future:Graph[]};
type DragBase={pointer:number;start:Point;view:View};
type Drag<Node>=(DragBase&{kind:'pan'})|(DragBase&{kind:'node';node:Node;position:Point})|(DragBase&{kind:'wire';from:CadShaderEndpoint});
type Ports=Readonly<Record<string,CadShaderSocketType>>;
type ReadPorts<Node>=(node:Node)=>{input:Ports;output:Ports};
type Actions<Node,Graph>={
  update:(node:Node)=>void;
  edit:(transform:(graph:Graph)=>Graph|null)=>void;
  error:(message:string)=>void;
};
export type CadGraphEditorModel<Node extends CadGraphNode,Graph extends CadNodeGraph<Node>>={
  names:Readonly<Record<string,readonly[string,string]>>;
  kinds:readonly Node['kind'][];
  socketName:(socket:string,zh:boolean)=>string;
  ports:ReadPorts<Node>;
  create:(kind:Node['kind'],x:number,y:number)=>Node;
  canAdd?:(graph:Graph,kind:Node['kind'])=>boolean;
  update:(graph:Graph,node:Node)=>Graph|null;
  link:(graph:Graph,link:CadShaderLink)=>Graph|null;
};
const nodeWidth=214, headerHeight=34, rowHeight=25;
const minZoom=.015,maxZoom=2;
const placementOffsets=[0,-1,1,-2,2,-3,3,-4,4];
const same=(a:CadShaderEndpoint|undefined,b:CadShaderEndpoint)=>a?.node===b.node&&a.socket===b.socket;
const bound=(value:number,min:number,max:number)=>Math.max(min,Math.min(max,value));
const position=(value:number)=>bound(Math.round(value),-CAD_SHADER_POSITION_LIMIT,CAD_SHADER_POSITION_LIMIT);

function socketPosition<Node extends CadGraphNode>(node:Node,socket:string,side:'input'|'output',at:Point,portsFor:ReadPorts<Node>):Point {
  const ports=portsFor(node);
  const index=Object.keys(ports[side]).indexOf(socket)+(side==='input'?Object.keys(ports.output).length:0);
  return {x:at.x+(side==='output'?nodeWidth:0),y:at.y+headerHeight+rowHeight*(index+.5)};
}
function cable(from:Point,to:Point) {
  const curvature=Math.max(42,Math.abs(to.x-from.x)*.47);
  return `M ${from.x} ${from.y} C ${from.x+curvature} ${from.y}, ${to.x-curvature} ${to.y}, ${to.x} ${to.y}`;
}
function heightFor<Node extends CadGraphNode>(node:Node,portsFor:ReadPorts<Node>){
  const ports=portsFor(node);
  return headerHeight+rowHeight*(Object.keys(ports.input).length+Object.keys(ports.output).length);
}
function placeGraphNode<Node extends CadGraphNode>(newNode:Node,origin:Point,nodes:readonly Node[],portsFor:ReadPorts<Node>):Point {
  const gap=26,height=heightFor(newNode,portsFor);
  for(const row of placementOffsets)for(const column of placementOffsets){
    const x=position(origin.x+column*(nodeWidth+gap)), y=position(origin.y+row*(height+gap));
    if(nodes.every(node=>x+nodeWidth+gap<=node.x||node.x+nodeWidth+gap<=x||y+height+gap<=node.y||node.y+heightFor(node,portsFor)+gap<=y))return {x,y};
  }
  return {x:position(origin.x),y:position(Math.max(...nodes.map(node=>node.y+heightFor(node,portsFor)))+gap)};
}
function fitGraph<Node extends CadGraphNode>(graph:CadNodeGraph<Node>,width:number,height:number,portsFor:ReadPorts<Node>):View {
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  for(const node of graph.nodes){
    left=Math.min(left,node.x);top=Math.min(top,node.y);
    right=Math.max(right,node.x+nodeWidth);
    bottom=Math.max(bottom,node.y+heightFor(node,portsFor));
  }
  const zoom=bound(Math.min((width-72)/(right-left),(height-68)/(bottom-top)),minZoom,1.12);
  return {x:(width-zoom*(right+left))/2,y:(height-zoom*(bottom+top))/2,zoom};
}

function arrangeGraph<Node extends CadGraphNode,Graph extends CadNodeGraph<Node>>(graph:Graph,portsFor:ReadPorts<Node>):Graph {
  const downstream = new Map<string, string[]>();
  for (const {from, to} of graph.links) {
    const targets = downstream.get(from.node) ?? [];
    targets.push(to.node);
    downstream.set(from.node, targets);
  }
  const stages = new Map<string, number>();
  function stage(id: string): number {
    const known = stages.get(id);
    if (known !== undefined) return known;
    const value = Math.max(0, ...(downstream.get(id) ?? []).map(target => stage(target) + 1));
    stages.set(id, value);
    return value;
  }

  type Column = {nodes:Node[];height:number};
  const rows = new Map<number, Column[]>();
  const spacing = 34;
  for (const node of graph.nodes) {
    const rank = stage(node.id);
    const columns = rows.get(rank) ?? [];
    const height = heightFor(node,portsFor) + spacing;
    let column = columns.at(-1);
    if (!column || column.height + height > 2 * CAD_SHADER_POSITION_LIMIT) {
      column = {nodes: [], height: 0};
      columns.push(column);
    }
    column.nodes.push(node);
    column.height += height;
    rows.set(rank, columns);
  }

  const columns = [...rows.keys()].sort((a, b) => b - a).flatMap(rank => rows.get(rank)!);
  const step = Math.min(nodeWidth + 66, 2 * CAD_SHADER_POSITION_LIMIT / Math.max(1, columns.length - 1));
  const positions = new Map<string, Point>();
  columns.forEach((column, index) => {
    const x = position((index - (columns.length - 1) / 2) * step);
    let y = -(column.height - spacing) / 2;
    for (const node of column.nodes) {
      positions.set(node.id, {x, y: position(y)});
      y += heightFor(node,portsFor) + spacing;
    }
  });
  return {...graph, nodes: graph.nodes.map(node => ({...node, ...positions.get(node.id)!}))};
}

export function CadNodeGraphDialog<Node extends CadGraphNode, Graph extends CadNodeGraph<Node>>({
  initial,model,zh,title,useLabel,initialSelection,submitDisabled,inspect,fields,onUse,onClose,
}: {
  initial:Graph;model:CadGraphEditorModel<Node,Graph>;zh:boolean;title:string;useLabel:string;
  initialSelection?:string;submitDisabled?:boolean;
  inspect?:(graph:Graph)=>{preview?:ReactNode;error?:string};
  fields:(node:Node,graph:Graph,actions:Actions<Node,Graph>,connected:ReadonlySet<string>)=>ReactNode;
  onUse:(graph:Graph)=>void|boolean;onClose:()=>void;
}) {
  const local=(cn:string,en:string)=>zh?cn:en;
  const lang=zh?0:1;
  const [history,setHistory]=useState<History<Graph>>(()=>({past:[],present:initial,future:[]}));
  const {names,ports:portsFor,socketName}=model;
  const graph=history.present;
  const [selected,select]=useState(initialSelection);
  const [view,setView]=useState<View>({x:-310,y:-33,zoom:1});
  const [pose,setPose]=useState<{id:string;at:Point}>();
  const [pending,setPending]=useState<CadShaderEndpoint>();
  const [wireEnd,setWireEnd]=useState<Point>();
  const [addOpen,setAddOpen]=useState(false);
  const [query,setQuery]=useState('');
  const [error,setError]=useState('');
  const [canvas,setCanvas]=useState<HTMLDivElement|null>(null);
  const drag=useRef<Drag<Node>>();
  const alive=useRef(false);
  const fitted=useRef(false);
  const selectedNode=graph.nodes.find(node=>node.id===selected);
  const byId=useMemo(()=>new Map(graph.nodes.map(node=>[node.id,node])),[graph]);
  const inspection=useMemo(()=>inspect?.(graph),[graph,inspect]);
  const alert=error||inspection?.error;

  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  useEffect(()=>{
    if(!canvas||fitted.current)return;
    const observer=new ResizeObserver(()=>{
      if(fitted.current||canvas.clientWidth<1||canvas.clientHeight<1)return;
      fitted.current=true;
      setView(fitGraph(graph,canvas.clientWidth,canvas.clientHeight,portsFor));
      observer.disconnect();
    });
    observer.observe(canvas);
    return()=>observer.disconnect();
  },[canvas,graph,portsFor]);

  function edit(change:(current:Graph)=>Graph|null) {
    if(!alive.current)return;
    setHistory(previous=>{
      const next=change(previous.present);
      return next&&next!==previous.present?{past:[...previous.past,previous.present].slice(-50),present:next,future:[]}:previous;
    });
  }
  function apply(next:Graph){setError('');edit(()=>next);}
  function report(message:string){if(alive.current)setError(message);}
  function historyStep(back:boolean) {
    setPending(undefined);setWireEnd(undefined);setError('');
    setHistory(previous=>{
      const {past,present,future}=previous;
      return back&&past.length?{past:past.slice(0,-1),present:past.at(-1)!,future:[present,...future]}:
        !back&&future.length?{past:[...past,present],present:future[0],future:future.slice(1)}:previous;
    });
  }
  function update(node:Node) {
    const next=model.update(graph,node);
    if(!next)return;
    if(pending?.node===node.id&&!Object.hasOwn(portsFor(node).output,pending.socket)) {
      setPending(undefined);
      setWireEnd(undefined);
    }
    apply(next);
  }
  const canAdd=(kind:Node['kind'])=>graph.nodes.length<CAD_SHADER_NODE_LIMIT&&(model.canAdd?.(graph,kind)??true);
  function add(kind:Node['kind']) {
    if(!canvas||!canAdd(kind))return;
    const origin=world({x:54,y:54},view), fresh=model.create(kind,0,0);
    const at=placeGraphNode(fresh,origin,graph.nodes,portsFor), node={...fresh,...at};
    const next={...graph,nodes:[...graph.nodes,node]};
    apply(next);select(node.id);setAddOpen(false);setQuery('');
    const left=view.x+node.x*view.zoom, top=view.y+node.y*view.zoom;
    if(left<12||top<12||left+nodeWidth*view.zoom>canvas.clientWidth-12||top+heightFor(node,portsFor)*view.zoom>canvas.clientHeight-12){
      setView(fitGraph(next,canvas.clientWidth,canvas.clientHeight,portsFor));
    }
  }
  function remove() {
    if(!selectedNode||selectedNode.kind==='output')return;
    apply({...graph,nodes:graph.nodes.filter(node=>node.id!==selected),links:graph.links.filter(link=>link.from.node!==selected&&link.to.node!==selected)});
    if(pending?.node===selected)setPending(undefined);
    select(undefined);
  }
  function duplicate() {
    if(!selectedNode||selectedNode.kind==='output'||!canAdd(selectedNode.kind))return;
    const node={...selectedNode,id:crypto.randomUUID(),x:position(selectedNode.x+36),y:position(selectedNode.y+36)};
    apply({...graph,nodes:[...graph.nodes,node]});select(node.id);
  }
  function link(from:CadShaderEndpoint,to:CadShaderEndpoint) {
    const next=model.link(graph,{from,to});
    if(!next){setError(local('插口类型不匹配，或连接会形成循环。','These sockets are incompatible or would form a cycle.'));return;}
    apply(next);setPending(undefined);setWireEnd(undefined);
  }
  function cut(to:CadShaderEndpoint) {
    apply({...graph,links:graph.links.filter(item=>!same(item.to,to))});
  }
  function currentPosition(node:Node) {return pose?.id===node.id?pose.at:node;}
  function point(event:{clientX:number;clientY:number}) {
    const bounds=canvas!.getBoundingClientRect();
    return {x:event.clientX-bounds.left,y:event.clientY-bounds.top};
  }
  function world(p:Point,v:View) {return {x:(p.x-v.x)/v.zoom,y:(p.y-v.y)/v.zoom};}
  function capture(event:PointerEvent<HTMLElement>,intent:Drag<Node>) {
    if(drag.current)return;
    drag.current=intent;
    canvas?.setPointerCapture(event.pointerId);
  }
  function startNode(event:PointerEvent<HTMLButtonElement>,node:Node) {
    if(event.button!==0)return;
    event.stopPropagation();event.preventDefault();select(node.id);
    capture(event,{kind:'node',pointer:event.pointerId,start:point(event),view,node,position:node});
  }
  function startWire(event:PointerEvent<HTMLButtonElement>,from:CadShaderEndpoint) {
    if(event.button!==0)return;
    event.stopPropagation();event.preventDefault();setError('');setPending(from);setWireEnd(world(point(event),view));
    capture(event,{kind:'wire',pointer:event.pointerId,start:point(event),view,from});
  }
  function startPan(event:PointerEvent<HTMLDivElement>) {
    if(event.button!==0&&event.button!==1)return;
    if(event.button===0&&(event.target as Element).closest('.cad-shader-node-block'))return;
    event.preventDefault();
    if(event.button===0){setPending(undefined);setWireEnd(undefined);select(undefined);}
    canvas?.focus({preventScroll:true});
    capture(event,{kind:'pan',pointer:event.pointerId,start:point(event),view});
  }
  function move(event:PointerEvent<HTMLDivElement>) {
    const active=drag.current;
    const p=point(event);
    if(!active){if(pending)setWireEnd(world(p,view));return;}
    if(active.pointer!==event.pointerId)return;
    const dx=p.x-active.start.x,dy=p.y-active.start.y;
    if(active.kind==='pan')setView({...active.view,x:active.view.x+dx,y:active.view.y+dy});
    else if(active.kind==='wire')setWireEnd(world(p,active.view));
    else {
      active.position={x:position(active.node.x+dx/active.view.zoom),y:position(active.node.y+dy/active.view.zoom)};
      setPose({id:active.node.id,at:active.position});
    }
  }
  function finish(event:PointerEvent<HTMLDivElement>,accepted:boolean) {
    const active=drag.current;
    if(!active||active.pointer!==event.pointerId)return;
    drag.current=undefined;setPose(undefined);
    if(active.kind==='node'&&accepted&&(active.position.x!==active.node.x||active.position.y!==active.node.y))update({...active.node,...active.position});
    if(active.kind==='wire'){
      if(!accepted){setPending(undefined);setWireEnd(undefined);return;}
      const target=document.elementFromPoint(event.clientX,event.clientY)?.closest<HTMLElement>('[data-cad-input-socket]');
      if(target?.dataset.cadNodeId&&target.dataset.cadInputSocket&&canvas?.contains(target))link(active.from,{node:target.dataset.cadNodeId,socket:target.dataset.cadInputSocket});
    }
  }
  function zoomAt(anchor:Point,delta:number) {
    setView(previous=>{
      const zoom=bound(previous.zoom*delta,minZoom,maxZoom), focus=world(anchor,previous);
      return {zoom,x:anchor.x-focus.x*zoom,y:anchor.y-focus.y*zoom};
    });
  }
  useEffect(()=>{
    if(!canvas)return;
    const scale=(event:WheelEvent)=>{
      if((event.target as Element).closest('input,select'))return;
      event.preventDefault();zoomAt(point(event),Math.exp(-bound(event.deltaY,-150,150)*.002));
    };
    canvas.addEventListener('wheel',scale,{passive:false});
    return()=>canvas.removeEventListener('wheel',scale);
  },[canvas]);
  function frameAll(){if(canvas)setView(fitGraph(graph,canvas.clientWidth,canvas.clientHeight,portsFor));}
  function arrange() {
    if (!canvas) return;
    const next = arrangeGraph(graph,portsFor);
    if (next.nodes.some((node, index) => node.x !== graph.nodes[index].x || node.y !== graph.nodes[index].y)) apply(next);
    setView(fitGraph(next,canvas.clientWidth,canvas.clientHeight,portsFor));
  }
  function zoomCenter(delta:number){if(canvas)zoomAt({x:canvas.clientWidth/2,y:canvas.clientHeight/2},delta);}
  function keydown(event:KeyboardEvent<HTMLDivElement>) {
    const target=event.target as HTMLElement;
    if(target.closest('input,textarea,select,[contenteditable=true]'))return;
    if(event.key==='Escape'&&pending){setPending(undefined);setWireEnd(undefined);}
    else if((event.ctrlKey||event.metaKey)&&event.code==='KeyZ')historyStep(!event.shiftKey);
    else if(event.code==='Delete'||event.code==='Backspace')remove();
    else if(event.shiftKey&&event.code==='KeyD')duplicate();
    else if(event.shiftKey&&event.code==='KeyA')setAddOpen(true);
    else if(event.code==='Home')frameAll();
    else return;
    event.preventDefault();event.stopPropagation();
  }

  return <Dialog isOpen title={title} icon="diagram-tree" className="cad-shader-dialog bp6-dark" canOutsideClickClose={false} onClose={onClose}>
    <DialogBody className="cad-shader-body" onKeyDown={keydown}>
      <div className="cad-shader-toolbar">
        <Popover minimal isOpen={addOpen} onInteraction={setAddOpen} placement="bottom-start" usePortal={false}
          content={<div className="cad-shader-add-menu">
            <InputGroup small leftIcon="search" aria-label={local('搜索节点','Search nodes')} placeholder={local('搜索节点','Search nodes')}
              value={query} onChange={event=>setQuery(event.currentTarget.value)}/>
            <div>{model.kinds.filter(kind=>names[kind].some(name=>name.toLowerCase().includes(query.trim().toLowerCase()))).map(kind=>
              <Button key={kind} fill small minimal alignText="left" text={names[kind][lang]} disabled={!canAdd(kind)} onClick={()=>add(kind)}/>)}</div>
          </div>}>
          <Button small icon="add" text={local('添加节点','Add node')} disabled={graph.nodes.length>=CAD_SHADER_NODE_LIMIT} title="Shift+A"/>
        </Popover>
        <Button small minimal icon="undo" aria-label={local('撤销节点编辑','Undo node edit')} disabled={!history.past.length} onClick={()=>historyStep(true)}/>
        <Button small minimal icon="redo" aria-label={local('重做节点编辑','Redo node edit')} disabled={!history.future.length} onClick={()=>historyStep(false)}/>
        <Button small minimal icon="duplicate" aria-label={local('复制节点','Duplicate node')} disabled={!selectedNode||selectedNode.kind==='output'||!canAdd(selectedNode.kind)} onClick={duplicate}/>
        <Button small minimal icon="trash" aria-label={local('删除节点','Delete node')} disabled={!selectedNode||selectedNode.kind==='output'} onClick={remove}/>
        <Button small minimal icon="layout-auto" text={local('排列节点','Arrange nodes')} onClick={arrange}/>
        <span className="cad-shader-toolbar-spacer"/>
        <Button small minimal icon="minus" aria-label={local('缩小节点图','Zoom out graph')} onClick={()=>zoomCenter(1/1.2)}/>
        <span className="cad-shader-zoom">{Math.round(view.zoom*100)}%</span>
        <Button small minimal icon="plus" aria-label={local('放大节点图','Zoom in graph')} onClick={()=>zoomCenter(1.2)}/>
        <Button small minimal icon="maximize" text={local('显示全部','Frame all')} onClick={frameAll}/>
      </div>
      {alert&&<Callout className="cad-shader-alert cad-model-error" intent="warning" role="alert">{alert}</Callout>}
      <div className="cad-shader-layout">
        <div ref={setCanvas} className="cad-shader-canvas" tabIndex={0} aria-label={local('节点画布','Shader graph canvas')}
          onPointerDown={startPan} onPointerMove={move} onPointerUp={event=>finish(event,true)} onPointerCancel={event=>finish(event,false)}
          onLostPointerCapture={event=>finish(event,false)} style={{backgroundSize:`${24*view.zoom}px ${24*view.zoom}px`,backgroundPosition:`${view.x}px ${view.y}px`}}>
          <div className="cad-shader-world" style={{transform:`translate(${view.x}px,${view.y}px) scale(${view.zoom})`}}>
            <svg className="cad-shader-wires" aria-hidden="true">
              {graph.links.map(item=>{
                const from=byId.get(item.from.node)!,to=byId.get(item.to.node)!;
                const kind=portsFor(from).output[item.from.socket];
                return <path key={cadShaderLinkKey(item)} data-socket-type={kind} d={cable(socketPosition(from,item.from.socket,'output',currentPosition(from),portsFor),socketPosition(to,item.to.socket,'input',currentPosition(to),portsFor))}/>;
              })}
              {pending&&wireEnd&&byId.has(pending.node)&&<path className="cad-shader-pending-wire" d={cable(socketPosition(byId.get(pending.node)!,pending.socket,'output',currentPosition(byId.get(pending.node)!),portsFor),wireEnd)}/>}
            </svg>
            {graph.nodes.map(node=>{
              const label=names[node.kind][lang], at=currentPosition(node), ports=portsFor(node);
              return <section key={node.id} className="cad-shader-node-block" data-selected={selected===node.id} data-kind={node.kind} data-shader-node={node.id}
                aria-label={label} style={{left:at.x,top:at.y,width:nodeWidth}}>
                <button type="button" className="cad-shader-node-title" onPointerDown={event=>startNode(event,node)} onClick={()=>select(node.id)}>{label}</button>
                {(['output','input'] as const).map(side=>Object.entries(ports[side]).map(([socket,kind])=>{
                  const endpoint={node:node.id,socket}, output=side==='output';
                  const connected=graph.links.some(item=>same(item[output?'from':'to'],endpoint));
                  const highlighted=output&&same(pending,endpoint);
                  const name=socketName(socket,zh);
                  return <div key={`${side}:${socket}`} className={`cad-shader-port cad-shader-port-${side}`}>
                    <span>{name}</span><button type="button" className="cad-shader-socket" data-socket-type={kind} data-connected={connected}
                      data-cad-node-id={node.id} data-cad-input-socket={output?undefined:socket} aria-pressed={highlighted||undefined}
                      aria-label={`${label} ${name} ${output?local('输出','output'):local('输入','input')}`}
                      title={`${label} · ${name}`} onPointerDown={output?event=>startWire(event,endpoint):undefined}
                      onClick={()=>{if(output){setPending(endpoint);select(node.id);}else if(pending)link(pending,endpoint);else select(node.id);}}/>
                  </div>;
                }))}
              </section>;
            })}
          </div>
        </div>
        <aside className="cad-shader-inspector" data-preview={Boolean(inspection?.preview)} aria-label={local('节点属性','Node properties')}>
          {inspection?.preview}
          {selectedNode&&<section className="cad-shader-node-fields" key={selectedNode.id}>
            <h3>{names[selectedNode.kind][lang]}</h3>
            {fields(selectedNode,graph,{update,edit,error:report},new Set(graph.links.filter(item=>item.to.node===selectedNode.id).map(item=>item.to.socket)))}
            {graph.links.filter(item=>item.to.node===selectedNode.id).map(item=><div className="cad-shader-link-field" key={cadShaderLinkKey(item)}>
              <Icon icon="link" size={12}/><span>{socketName(item.to.socket,zh)}</span>
              <Button small minimal icon="cross" aria-label={`${local('断开','Disconnect')} ${socketName(item.to.socket,zh)}`} onClick={()=>cut(item.to)}/>
            </div>)}
          </section>}
        </aside>
      </div>
    </DialogBody>
    <DialogFooter actions={<><Button small text={local('取消','Cancel')} onClick={onClose}/><Button small intent="primary"
      text={useLabel} disabled={submitDisabled||Boolean(inspection?.error)} onClick={()=>{
        if(onUse(graph)===false)setError(local('场景已发生变化。请重新打开节点编辑器。','The scene changed. Reopen the node editor.'));
      }}/></>}/>
  </Dialog>;
}
