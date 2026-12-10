import {Color,Euler,Quaternion} from 'three';
import type {CadShaderVector} from '../materials/cadShaderGraph';
import type {CadWorldGraph,CadWorldNode} from './cadWorldGraph';
import {cadWorldStrengthLimits} from './cadWorldGraph';
import {cadWorldRays,cadWorldRaySocket,type CadWorldRay} from './cadWorldRays';

type Radiance={constant:CadShaderVector;sources:ReadonlyMap<string,number>};
type SourceNode=Extract<CadWorldNode,{kind:'sky'|'environment'}>;
const empty:Radiance={constant:[0,0,0],sources:new Map()};
const radians=Math.PI/180;
const clamp=(number:number,limit:number)=>Math.max(0,Math.min(number,limit));
function rgb(value:string):Radiance {
  const {r,g,b}=new Color(value);
  return {constant:[r,g,b],sources:empty.sources};
}

function combine(a:Radiance,gainA:number,b:Radiance,gainB:number):Radiance {
  if(!gainA&&!gainB)return empty;
  const sources=new Map<string,number>();
  if(gainA)for(const [id,weight] of a.sources)sources.set(id,weight*gainA);
  if(gainB)for(const [id,weight] of b.sources)sources.set(id,(sources.get(id)??0)+weight*gainB);
  return {constant:[a.constant[0]*gainA+b.constant[0]*gainB,a.constant[1]*gainA+b.constant[1]*gainB,
    a.constant[2]*gainA+b.constant[2]*gainB],sources};
}

export function cadCompileWorld(graph:CadWorldGraph) {
  const nodes=new Map(graph.nodes.map(node=>[node.id,node]));
  const input=new Map(graph.links.map(({from,to})=>[`${to.node}:${to.socket}`,{node:nodes.get(from.node)!,socket:from.socket}]));
  const from=(node:CadWorldNode,socket:string)=>input.get(`${node.id}:${socket}`);
  const rotations=new Map<string,Quaternion>();
  function direction(node:CadWorldNode|undefined):Quaternion {
    if(node?.kind!=='mapping')return new Quaternion();
    const cached=rotations.get(node.id);
    if(cached)return cached;
    const [x,y,z]=node.settings.rotation;
    // A positive rotation turns the environment itself, so sampling uses its inverse.
    const next=new Quaternion().setFromEuler(new Euler(x*radians,y*radians,z*radians,'ZYX'))
      .invert().multiply(direction(from(node,'vector')?.node));
    rotations.set(node.id,next);
    return next;
  }
  const root=graph.nodes.find(node=>node.kind==='output');

  function program(ray:CadWorldRay) {
    const values=new Map<string,number>(),colors=new Map<string,Radiance>();
    const scalar=(node:CadWorldNode,socket:string,fallback:number)=>{
      const link=from(node,socket);
      return link?value(link.node,link.socket):fallback;
    };
    function value(node:CadWorldNode,socket:string):number {
      if(node.kind==='lightPath')return cadWorldRaySocket(socket,ray);
      const cached=values.get(node.id);
      if(cached!==undefined)return cached;
      let result=0;
      if(node.kind==='value')result=node.settings.value;
      if(node.kind==='math'){
        const a=scalar(node,'a',node.settings.a),b=scalar(node,'b',node.settings.b);
        switch(node.settings.operation){
          case 'add':result=a+b;break;
          case 'subtract':result=a-b;break;
          case 'multiply':result=a*b;break;
          case 'divide':result=b===0?0:a/b;break;
          case 'minimum':result=Math.min(a,b);break;
          case 'maximum':result=Math.max(a,b);break;
          case 'less':result=Number(a<b);break;
          case 'greater':result=Number(a>b);break;
        }
        result=Math.min(1e6,Math.max(-1e6,result));
      }
      values.set(node.id,result);
      return result;
    }
    function connected(node:CadWorldNode,socket:string,fallback?:string) {
      const link=from(node,socket);
      return link?radiance(link.node,link.socket):fallback?rgb(fallback):empty;
    }
    function radiance(node:CadWorldNode,socket=''):Radiance {
      const key=node.kind==='lightPath'?`${node.id}:${socket}`:node.id;
      const cached=colors.get(key);
      if(cached)return cached;
      let result=empty;
      switch(node.kind){
        case 'output':result=connected(node,'surface');break;
        case 'background':
          result=combine(connected(node,'color',node.settings.color),
            clamp(scalar(node,'strength',node.settings.strength),cadWorldStrengthLimits[1]),empty,0);
          break;
        case 'addShader':result=combine(connected(node,'a'),1,connected(node,'b'),1);break;
        case 'mixShader': {
          const mix=clamp(scalar(node,'factor',node.settings.factor),1);
          result=combine(connected(node,'a'),1-mix,connected(node,'b'),mix);
          break;
        }
        case 'mixColor': {
          const mix=clamp(scalar(node,'factor',node.settings.factor),1);
          result=combine(connected(node,'a',node.settings.a),1-mix,connected(node,'b',node.settings.b),mix);
          break;
        }
        case 'color':result=rgb(node.settings.color);break;
        case 'value':case 'math':case 'lightPath':{
          const gray=Math.max(0,value(node,socket));
          result={constant:[gray,gray,gray],sources:empty.sources};
          break;
        }
        case 'sky':case 'environment':
          if(node.kind==='sky'||node.settings.image)result={constant:empty.constant,sources:new Map([[node.id,1]])};
          break;
      }
      colors.set(key,result);
      return result;
    }
    return root?radiance(root):empty;
  }

  const programs:Radiance[]=[],signatures=new Map<string,number>();
  const byRay=Object.fromEntries(cadWorldRays.map(ray=>{
    const next=program(ray);
    const signature=JSON.stringify([next.constant,[...next.sources].sort(([a],[b])=>a.localeCompare(b))]);
    let slot=signatures.get(signature);
    if(slot===undefined){
      slot=programs.length;
      programs.push(next);
      signatures.set(signature,slot);
    }
    return [ray,slot];
  })) as Record<CadWorldRay,number>;
  const ids=new Set(programs.flatMap(({sources})=>[...sources.keys()]));
  const sources=[...ids].map(id=>{
    const node=nodes.get(id) as SourceNode;
    return {node,sampling:direction(from(node,'vector')?.node),gains:programs.map(({sources})=>sources.get(id)??0)};
  });
  return {constants:programs.map(({constant})=>constant),byRay,sources};
}
