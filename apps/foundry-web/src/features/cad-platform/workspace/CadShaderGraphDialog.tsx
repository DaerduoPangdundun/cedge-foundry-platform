import {useState} from 'react';
import {cadLinkShaderGraph,cadNewShaderGraph,cadNewShaderNode,cadShaderPortsFor,cadUpdateShaderGraphNode,
  type CadShaderGraph,type CadShaderKind,type CadShaderNode} from '../materials/cadShaderGraph';
import {cadCompileDisplacementGraph,cadCompileShaderGraph,type CadShaderProgram} from '../materials/cadShaderProgram';
import type {CadMaterialChannelsOf,CadMaterialImage,CadMaterialSurface} from '../materials/cadMaterialLibrary';
import {CadMaterialPreview} from '../materials/CadMaterialPreview';
import {cadShaderNodeNames,cadShaderSocketName,CadShaderNodeFields} from './CadShaderNodeFields';
import {CadNodeGraphDialog,type CadGraphEditorModel} from './CadNodeGraphDialog';

const model:CadGraphEditorModel<CadShaderNode,CadShaderGraph>={
  names:cadShaderNodeNames,kinds:(Object.keys(cadShaderNodeNames) as CadShaderKind[]).filter(kind=>kind!=='output'),
  ports:cadShaderPortsFor,socketName:cadShaderSocketName,create:cadNewShaderNode,update:cadUpdateShaderGraphNode,link:cadLinkShaderGraph,
};

export function CadShaderGraphDialog({initial,surface,images,mappedImages,zh,onUse,onClose,onImport}:{
  initial?:CadShaderGraph;surface:CadMaterialSurface;images:Readonly<Record<string,CadMaterialImage>>;zh:boolean;
  mappedImages:CadMaterialChannelsOf<CadMaterialImage>;
  onUse:(graph:CadShaderGraph)=>void;onClose:()=>void;onImport:(file:File)=>Promise<CadMaterialImage>;
}) {
  const [start]=useState(()=>initial??cadNewShaderGraph());
  const local=(cn:string,en:string)=>zh?cn:en;
  function inspect(graph:CadShaderGraph) {
    let program:CadShaderProgram|undefined,error:string|undefined;
    try{cadCompileDisplacementGraph(graph);program=cadCompileShaderGraph(graph);}
    catch{error=local('节点图的运算、贴图或着色器超过上限。','This graph exceeds the limit for operations, textures, or shaders.');}
    return {error,preview:<>
      <CadMaterialPreview active={!error} surface={surface} images={mappedImages} graph={program}
        graphImages={program?.textures.map(texture=>images[texture.id])??[]} zh={zh}/>
      {program?.volume&&<p className="cad-shader-note cad-shader-volume-note">
        {local('使用路径追踪渲染查看场景中的体积打光。','Use path-traced rendering to see how scene lights scatter inside the volume.')}
      </p>}
    </>};
  }
  return <CadNodeGraphDialog initial={start} model={model} zh={zh} title={local('材质节点编辑器','Shader Editor')}
    useLabel={local('使用节点图','Use shader graph')} onUse={onUse} onClose={onClose} inspect={inspect}
    fields={(node,_graph,actions,connected)=><CadShaderNodeFields node={node} zh={zh} images={images}
      update={actions.update} connected={connected} importImage={async(file,id)=>{
        try {
          const image=await onImport(file);
          actions.edit(graph=>{
            const current=graph.nodes.find(item=>item.id===id);
            if(current?.kind!=='image')return null;
            const next:CadShaderNode={...current,settings:{...current.settings,image:image.id,space:image.mime==='image/x-exr'?'linear':current.settings.space}};
            return {...graph,nodes:graph.nodes.map(item=>item.id===id?next:item)};
          });
          actions.error('');
        }catch{actions.error(local('无法导入贴图。OpenEXR 支持单层扫描线文件及无压缩、RLE、ZIPS、ZIP 编码。',
          'Unable to import the texture. OpenEXR supports single-layer scanline files with no compression, RLE, ZIPS or ZIP.'));}
      }}/>}/>;
}
