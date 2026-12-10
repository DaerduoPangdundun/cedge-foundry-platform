import {cadNewShaderNode,cadNodeGraphLinks,cadReadGraphNodePosition,cadReadNodeGraph,cadReadShaderNode,cadShaderMath,cadShaderPortsFor,
  type CadShaderNode,
  type CadGraphNode,type CadNodeGraph,type CadShaderLink,type CadShaderSocketType,type CadShaderVector} from '../materials/cadShaderGraph';
import {cadReadEnvironmentImage,type CadEnvironmentImage} from './cadEnvironmentImageModel';
import {cadDefaultSky,cadReadSky,type CadSkySettings} from './cadSkySettings';
import {cadWorldRaySockets} from './cadWorldRays';
import {cadCompileWorldVolume,cadIsWorldVolumeKind,type CadWorldVolumeKind} from './cadWorldVolume';

export const CAD_WORLD_SKY_LIMIT=4;
const imageLimit=4, totalImageCharacters=12_000_000;
export const cadWorldStrengthLimits=[0,64] as const;
export const cadWorldDirectionLimits=[-3600,3600] as const;
export const cadWorldValueLimits=[-1e6,1e6] as const;

type Settings = {
  output:null;
  background:{color:string;strength:number};
  environment:{image:string|null};
  sky:CadSkySettings;
  direction:null;
  mapping:{rotation:CadShaderVector};
  color:{color:string};
  value:{value:number};
  math:{operation:typeof cadShaderMath[number];a:number;b:number};
  lightPath:null;
  mixShader:{factor:number};
  addShader:null;
  mixColor:{factor:number;a:string;b:string};
} & {[Kind in CadWorldVolumeKind]:Extract<CadShaderNode,{kind:Kind}>['settings']};
export type CadWorldNodeKind=keyof Settings;
export type CadWorldNode={[Kind in CadWorldNodeKind]:CadGraphNode&Readonly<{kind:Kind;settings:Readonly<Settings[Kind]>}>}[CadWorldNodeKind];
export type CadWorldGraph=CadNodeGraph<CadWorldNode>&Readonly<{images:Readonly<Record<string,CadEnvironmentImage>>}>;
type Ports=Readonly<Record<string,CadShaderSocketType>>;
const ports:Record<Exclude<CadWorldNodeKind,CadWorldVolumeKind>,{input:Ports;output:Ports}>={
  output:{input:{surface:'shader',volume:'shader'},output:{}},
  background:{input:{color:'color',strength:'value'},output:{shader:'shader'}},
  environment:{input:{vector:'vector'},output:{color:'color'}},
  sky:{input:{vector:'vector'},output:{color:'color'}},
  direction:{input:{},output:{vector:'vector'}},
  mapping:{input:{vector:'vector'},output:{vector:'vector'}},
  color:{input:{},output:{color:'color'}},
  value:{input:{},output:{value:'value'}},
  math:{input:{a:'value',b:'value'},output:{value:'value'}},
  lightPath:{input:{},output:cadWorldRaySockets},
  mixShader:{input:{factor:'value',a:'shader',b:'shader'},output:{shader:'shader'}},
  addShader:{input:{a:'shader',b:'shader'},output:{shader:'shader'}},
  mixColor:{input:{factor:'value',a:'color',b:'color'},output:{color:'color'}},
};
const defaults:Omit<Settings,CadWorldVolumeKind>={
  output:null,background:{color:'#404040',strength:1},environment:{image:null},sky:cadDefaultSky,
  direction:null,mapping:{rotation:[0,0,0]},color:{color:'#808080'},value:{value:1},
  math:{operation:'multiply',a:1,b:1},lightPath:null,mixShader:{factor:.5},addShader:null,mixColor:{factor:.5,a:'#000000',b:'#ffffff'},
};
const record=(value:unknown):value is Record<string,unknown>=>Boolean(value&&typeof value==='object'&&!Array.isArray(value));
const number=(value:unknown,[lo,hi]:readonly[number,number]):value is number=>typeof value==='number'&&value>=lo&&value<=hi;
const color=(value:unknown):value is string=>typeof value==='string'&&/^#[0-9a-f]{6}$/iu.test(value);
const imageId=(value:unknown):value is string=>typeof value==='string'&&/^[0-9a-z][0-9a-z-]{0,63}$/u.test(value);

export const cadWorldPortsFor=(node:CadWorldNode)=>cadIsWorldVolumeKind(node.kind)
  ?{input:cadShaderPortsFor(node as CadShaderNode).input,output:{shader:'shader' as const}}
  :ports[node.kind];

function cadReadWorldNode(value:unknown):CadWorldNode|undefined {
  if(!record(value))return;
  const at=cadReadGraphNodePosition(value),{kind,settings}=value;
  if(!at)return;
  if(typeof kind==='string'&&cadIsWorldVolumeKind(kind))return cadReadShaderNode(value) as Extract<CadWorldNode,{kind:CadWorldVolumeKind}>|undefined;
  if(kind==='output'||kind==='direction'||kind==='lightPath'||kind==='addShader')return settings===null?{...at,kind,settings}:undefined;
  if(!record(settings))return;
  switch(kind){
    case 'sky': {
      const parsed=cadReadSky(settings);
      if(parsed)return {...at,kind,settings:parsed};
      break;
    }
    case 'environment':
      if(settings.image===null||imageId(settings.image))return {...at,kind,settings:{image:settings.image}};
      break;
    case 'mapping': {
      if(!Array.isArray(settings.rotation)||settings.rotation.length!==3)break;
      const [x,y,z]=settings.rotation;
      if(number(x,cadWorldDirectionLimits)&&number(y,cadWorldDirectionLimits)&&number(z,cadWorldDirectionLimits))
        return {...at,kind,settings:{rotation:[x,y,z]}};
      break;
    }
    case 'background':
      if(color(settings.color)&&number(settings.strength,cadWorldStrengthLimits))
        return {...at,kind,settings:{color:settings.color.toLowerCase(),strength:settings.strength}};
      break;
    case 'color':
      if(color(settings.color))return {...at,kind,settings:{color:settings.color.toLowerCase()}};
      break;
    case 'value':
      if(number(settings.value,cadWorldValueLimits))return {...at,kind,settings:{value:settings.value}};
      break;
    case 'math': {
      const operation=cadShaderMath.find(op=>op===settings.operation);
      if(operation&&number(settings.a,cadWorldValueLimits)&&number(settings.b,cadWorldValueLimits))
        return {...at,kind,settings:{operation,a:settings.a,b:settings.b}};
      break;
    }
    case 'mixShader':
      if(number(settings.factor,[0,1]))return {...at,kind,settings:{factor:settings.factor}};
      break;
    case 'mixColor':
      if(number(settings.factor,[0,1])&&color(settings.a)&&color(settings.b))
        return {...at,kind,settings:{factor:settings.factor,a:settings.a.toLowerCase(),b:settings.b.toLowerCase()}};
  }
}

function readTopology(value:unknown) {
  const parsed=cadReadNodeGraph(value,cadReadWorldNode,cadWorldPortsFor,(from,to)=>from===to||from==='value'&&to==='color');
  if(!parsed||parsed.nodes.filter(node=>node.kind==='sky').length>CAD_WORLD_SKY_LIMIT
    ||parsed.nodes.filter(node=>node.kind==='environment').length>imageLimit)return null;
  const volumeIds=new Set(parsed.nodes.filter(node=>cadIsWorldVolumeKind(node.kind)).map(node=>node.id));
  const surface=parsed.links.find(link=>link.to.socket==='surface');
  if(surface&&volumeIds.size){
    const seen=new Set<string>();
    const pending=[surface.from.node];
    while(pending.length){
      const id=pending.pop()!;
      if(volumeIds.has(id))return null;
      if(seen.has(id))continue;
      seen.add(id);
      for(const link of parsed.links)if(link.to.node===id)pending.push(link.from.node);
    }
  }
  try{cadCompileWorldVolume(parsed);}catch{return null;}
  return parsed;
}

function graphWithImages(graph:CadNodeGraph<CadWorldNode>,images:CadWorldGraph['images']):CadWorldGraph|null {
  const entries=new Map<string,CadEnvironmentImage>();
  for(const node of graph.nodes){
    if(node.kind!=='environment'||!node.settings.image)continue;
    const id=node.settings.image;
    if(!Object.hasOwn(images,id))return null;
    entries.set(id,images[id]);
  }
  const bytes=[...entries.values()].reduce((size,image)=>size+image.data.length,0);
  return bytes<=totalImageCharacters?{...graph,images:Object.fromEntries(entries)}:null;
}

export function cadReadWorldGraph(value:unknown,previous?:CadWorldGraph):CadWorldGraph|null {
  if(!record(value)||!record(value.images)||Object.keys(value.images).length>imageLimit)return null;
  const graph=readTopology(value);
  if(!graph)return null;
  const images=new Map<string,CadEnvironmentImage>();
  for(const [id,image] of Object.entries(value.images)){
    const prior=previous?.images[id];
    const parsed=image===prior?prior:cadReadEnvironmentImage(image);
    if(!imageId(id)||!parsed)return null;
    images.set(id,parsed);
  }
  return graphWithImages(graph,Object.fromEntries(images));
}

export function cadNewWorldNode(kind:CadWorldNodeKind,x:number,y:number):CadWorldNode {
  if(cadIsWorldVolumeKind(kind))return cadNewShaderNode(kind,x,y) as Extract<CadWorldNode,{kind:CadWorldVolumeKind}>;
  const node=cadReadWorldNode({id:crypto.randomUUID(),kind,x,y,settings:defaults[kind]});
  if(!node)throw Error('Invalid world shader node.');
  return node;
}

export function cadWorldCanAddNode(graph:CadWorldGraph,kind:CadWorldNodeKind) {
  const limit=kind==='sky'?CAD_WORLD_SKY_LIMIT:kind==='environment'?imageLimit:Infinity;
  return graph.nodes.filter(node=>node.kind===kind).length<limit;
}

export function cadNewWorldGraph(world?:{image?:CadEnvironmentImage;sky?:CadSkySettings}|null):CadWorldGraph {
  const background=cadNewWorldNode('background',-45,0),output=cadNewWorldNode('output',245,0);
  const to=(node:CadWorldNode,socket:string)=>({node:node.id,socket});
  const links:CadShaderLink[]=[{from:to(background,'shader'),to:to(output,'surface')}];
  const nodes=[background,output], images:Record<string,CadEnvironmentImage>={};
  const source=world?.sky||world?.image;
  if(source){
    const left=cadNewWorldNode(world.sky?'sky':'environment',-335,0);
    const node:CadWorldNode=left.kind==='sky'&&world.sky?{...left,settings:world.sky}
      :left.kind==='environment'&&world.image?{...left,settings:{image:left.id}}:left;
    if(world.image)images[left.id]=world.image;
    nodes.unshift(node);
    links.unshift({from:to(node,'color'),to:to(background,'color')});
  }
  return {nodes,links,images};
}

export function cadLinkWorldGraph(graph:CadWorldGraph,link:CadShaderLink) {
  const parsed=readTopology({...graph,links:cadNodeGraphLinks(graph.links,link)});
  return parsed&&{...parsed,images:graph.images};
}

export function cadUpdateWorldNode(graph:CadWorldGraph,node:CadWorldNode) {
  const parsed=readTopology({...graph,nodes:graph.nodes.map(candidate=>candidate.id===node.id?node:candidate)});
  return parsed&&graphWithImages(parsed,graph.images);
}

export function cadWorldGraphImage(graph:CadWorldGraph,nodeId:string,image:CadEnvironmentImage) {
  const node=graph.nodes.find(item=>item.id===nodeId);
  if(node?.kind!=='environment')return null;
  const id=Object.entries(graph.images).find(([,item])=>item.data===image.data)?.[0]??crypto.randomUUID();
  return cadUpdateWorldNode({...graph,images:{...graph.images,[id]:image}},{...node,settings:{image:id}});
}

export function cadCompactWorldGraph(graph:CadWorldGraph) {
  return graphWithImages(graph,graph.images);
}
