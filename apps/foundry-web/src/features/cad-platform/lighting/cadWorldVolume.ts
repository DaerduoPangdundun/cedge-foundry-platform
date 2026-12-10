import {cadCompileShaderGraph} from '../materials/cadShaderProgram';
import type {CadNodeGraph,CadShaderNode} from '../materials/cadShaderGraph';
import type {CadWorldNode} from './cadWorldGraph';

export const cadWorldVolumeKinds=['volumeScatter','volumeAbsorption','principledVolume'] as const;
export type CadWorldVolumeKind=typeof cadWorldVolumeKinds[number];
export const cadIsWorldVolumeKind=(kind:string):kind is CadWorldVolumeKind=>cadWorldVolumeKinds.some(option=>option===kind);

export function cadCompileWorldVolume(graph:CadNodeGraph<CadWorldNode>|undefined) {
  if(!graph)return;
  const {links:connections}=graph;
  const output=graph.nodes.find(node=>node.kind==='output');
  const root=connections.find(link=>link.to.node===output?.id&&link.to.socket==='volume');
  if(!output||!root)return;
  const byId=new Map(graph.nodes.map(node=>[node.id,node]));
  const nodes:CadShaderNode[]=[output];
  const links=[{...root,from:{...root.from,socket:cadIsWorldVolumeKind(byId.get(root.from.node)!.kind)?'volume':'shader'}}];
  const seen=new Set<string>();
  function visit(id:string,expectsShader:boolean) {
    const node=byId.get(id)!;
    const medium=cadIsWorldVolumeKind(node.kind);
    const composition=node.kind==='mixShader'||node.kind==='addShader';
    const scalar=node.kind==='value'||node.kind==='math'||node.kind==='lightPath'||node.kind==='color'||node.kind==='mixColor';
    if(expectsShader?!(medium||composition):!scalar)throw Error('Invalid world volume input.');
    if(seen.has(id))return;
    seen.add(id);
    if(node.kind==='mixColor')nodes.push({...node,kind:'mix',settings:{...node.settings,operation:'mix'}});
    else nodes.push(node as CadShaderNode);
    for(const link of connections)if(link.to.node===id){
      const shader=composition&&(link.to.socket==='a'||link.to.socket==='b');
      const socket=shader?(link.to.socket==='a'?'shaderA':'shaderB'):link.to.socket;
      const from=cadIsWorldVolumeKind(byId.get(link.from.node)!.kind)?{...link.from,socket:'volume'}:link.from;
      links.push({from,to:{node:id,socket}});
      visit(link.from.node,shader);
    }
  }
  visit(root.from.node,true);
  return cadCompileShaderGraph({nodes,links});
}
