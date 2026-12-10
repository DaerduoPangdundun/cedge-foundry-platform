import {Button,HTMLSelect,InputGroup} from '@blueprintjs/core';
import {useRef,useState} from 'react';
import {cadImportEnvironmentImage} from '../lighting/cadEnvironmentImage';
import {cadCompactWorldGraph,cadLinkWorldGraph,cadNewWorldNode,cadUpdateWorldNode,cadWorldCanAddNode,cadWorldDirectionLimits,
  cadWorldGraphImage,cadWorldPortsFor,cadWorldStrengthLimits,cadWorldValueLimits,
  type CadWorldGraph,type CadWorldNode,type CadWorldNodeKind} from '../lighting/cadWorldGraph';
import {cadShaderMath} from '../materials/cadShaderGraph';
import {CadNodeGraphDialog,type CadGraphEditorModel} from './CadNodeGraphDialog';
import {CadSkyControls} from './CadSkyControls';
import {SceneNumber,ScenePosition} from './CadSceneFields';
import {CadShaderNodeFields,cadShaderNodeNames,cadShaderOperationLabels,cadShaderSocketName} from './CadShaderNodeFields';
import {cadIsWorldVolumeKind} from '../lighting/cadWorldVolume';

const names:Record<CadWorldNodeKind,readonly[string,string]>={
  environment:['环境纹理','Environment Texture'],sky:['天空纹理','Sky Texture'],background:['背景','Background'],
  output:['世界输出','World Output'],direction:['纹理坐标','Texture Coordinate'],mapping:['映射','Mapping'],
  color:['RGB 颜色','RGB'],value:['数值','Value'],math:['数学','Math'],lightPath:['光线路径','Light Path'],
  mixShader:['混合着色器','Mix Shader'],addShader:['相加着色器','Add Shader'],mixColor:['混合颜色','Mix Color'],
  volumeScatter:cadShaderNodeNames.volumeScatter,volumeAbsorption:cadShaderNodeNames.volumeAbsorption,principledVolume:cadShaderNodeNames.principledVolume,
};

const model:CadGraphEditorModel<CadWorldNode,CadWorldGraph>={
  names,kinds:(Object.keys(names) as CadWorldNodeKind[]).filter(kind=>kind!=='output'),
  ports:cadWorldPortsFor,create:cadNewWorldNode,update:cadUpdateWorldNode,link:cadLinkWorldGraph,canAdd:cadWorldCanAddNode,
  socketName:cadShaderSocketName,
};

function WorldNodeFields({node,graph,zh,connected,update,upload,uploading}:{
  node:CadWorldNode;graph:CadWorldGraph;zh:boolean;connected:ReadonlySet<string>;update:(node:CadWorldNode)=>void;
  upload:(file:File)=>void;uploading:boolean;
}) {
  const file=useRef<HTMLInputElement>(null);
  const local=(cn:string,en:string)=>zh?cn:en;
  const field=(socket:string,value:number,limits:readonly[number,number],change:(value:number)=>void)=>
    <SceneNumber label={model.socketName(socket,zh)} value={value} limits={limits} disabled={connected.has(socket)} onChange={change}/>;
  const color=(socket:string,value:string,change:(value:string)=>void)=>{
    const label=model.socketName(socket,zh);
    return <label className="cad-scene-field"><span>{label}</span><InputGroup small type="color" aria-label={label} value={value}
      disabled={connected.has(socket)} onChange={event=>change(event.currentTarget.value)}/></label>;
  };
  switch(node.kind){
    case 'volumeScatter':case 'volumeAbsorption':case 'principledVolume':return <>
      <CadShaderNodeFields node={node} zh={zh} images={{}} connected={connected}
        update={next=>{if(cadIsWorldVolumeKind(next.kind))update(next as typeof node);}} importImage={async()=>{}}/>
      <p className="cad-shader-note">{local('世界体积延伸到整个场景之外。材质视口预览相机路径，光追出图计算多次散射。',
        'The world volume extends beyond the scene. The material viewport previews the camera path, and path tracing computes multiple scattering.')}</p>
    </>;
    case 'background':return <>
      {color('color',node.settings.color,value=>update({...node,settings:{...node.settings,color:value}}))}
      {field('strength',node.settings.strength,cadWorldStrengthLimits,strength=>update({...node,settings:{...node.settings,strength}}))}
    </>;
    case 'color':return color('color',node.settings.color,value=>update({...node,settings:{color:value}}));
    case 'value':return field('value',node.settings.value,cadWorldValueLimits,value=>update({...node,settings:{value}}));
    case 'environment':{
      const label=local('HDR 贴图','HDR image');
      return <>
        <label className="cad-scene-field"><span>{label}</span>
          <HTMLSelect fill aria-label={label} value={node.settings.image??''} disabled={uploading}
            options={[{value:'',label:local('选择贴图','Select image')},...Object.entries(graph.images).map(([value,image])=>({value,label:image.name}))]}
            onChange={event=>update({...node,settings:{image:event.currentTarget.value||null}})}/>
        </label>
        <Button small icon="folder-open" text={local('导入 HDR','Import HDR')} loading={uploading} onClick={()=>file.current?.click()}/>
        <input type="file" accept=".hdr" hidden ref={file} onChange={event=>{
          const next=event.currentTarget.files?.[0];event.currentTarget.value='';
          if(next&&!uploading)upload(next);
        }}/>
      </>;
    }
    case 'sky':return <CadSkyControls sky={node.settings} zh={zh} update={settings=>update({...node,settings})}/>;
    case 'lightPath':return <p className="cad-shader-note">
      {local('透射和奇异射线的世界效果可在光追成图中查看。',
        'Use path-traced rendering to see the world branches for transmission and singular rays.')}
    </p>;
    case 'mapping':return <ScenePosition label={local('贴图旋转','Texture rotation')} unit="°" limits={cadWorldDirectionLimits}
      position={node.settings.rotation} onChange={rotation=>update({...node,settings:{rotation}})}/>;
    case 'mixShader':return field('factor',node.settings.factor,[0,1],factor=>update({...node,settings:{factor}}));
    case 'mixColor':return <>
      {field('factor',node.settings.factor,[0,1],factor=>update({...node,settings:{...node.settings,factor}}))}
      {color('a',node.settings.a,a=>update({...node,settings:{...node.settings,a}}))}
      {color('b',node.settings.b,b=>update({...node,settings:{...node.settings,b}}))}
    </>;
    case 'math':{
      const label=local('运算','Operation');
      return <>
        <label className="cad-scene-field"><span>{label}</span>
          <HTMLSelect fill aria-label={label} value={node.settings.operation}
            options={cadShaderMath.map(value=>({value,label:cadShaderOperationLabels[value][zh?0:1]}))}
            onChange={event=>{
              const operation=cadShaderMath.find(value=>value===event.currentTarget.value);
              if(operation)update({...node,settings:{...node.settings,operation}});
            }}/>
        </label>
        {field('a',node.settings.a,cadWorldValueLimits,a=>update({...node,settings:{...node.settings,a}}))}
        {field('b',node.settings.b,cadWorldValueLimits,b=>update({...node,settings:{...node.settings,b}}))}
      </>;
    }
    default:return null;
  }
}

export function CadWorldGraphDialog({initial,zh,onUse,onClose}:{
  initial:CadWorldGraph;zh:boolean;onUse:(graph:CadWorldGraph)=>boolean;onClose:()=>void;
}) {
  const [uploading,setUploading]=useState(false);
  const local=(cn:string,en:string)=>zh?cn:en;
  return <CadNodeGraphDialog initial={initial} model={model} zh={zh} title={local('世界节点编辑器','World Shader Editor')}
    initialSelection={initial.nodes.find(node=>node.kind==='background')?.id}
    useLabel={local('应用世界节点','Apply world nodes')} submitDisabled={uploading}
    onClose={onClose} onUse={graph=>{
      const compact=cadCompactWorldGraph(graph);
      return !uploading&&Boolean(compact&&onUse(compact));
    }}
    fields={(node,graph,actions,connected)=><WorldNodeFields node={node} graph={graph} zh={zh} connected={connected}
      update={actions.update} uploading={uploading} upload={async file=>{
        setUploading(true);
        actions.error('');
        try{
          const image=await cadImportEnvironmentImage(file);
          if(!cadWorldGraphImage(graph,node.id,image)){
            actions.error(local('HDR 贴图超出世界节点的容量。','The HDR image exceeds the world graph capacity.'));
            return;
          }
          actions.edit(current=>cadWorldGraphImage(current,node.id,image));
        }catch{actions.error(local('请选择不超过 6 MB、4096 × 2048 的 Radiance HDR 文件。',
          'Choose a Radiance HDR file up to 6 MB and 4096 × 2048.'));}
        finally{setUploading(false);}
      }}/>}/>;
}
