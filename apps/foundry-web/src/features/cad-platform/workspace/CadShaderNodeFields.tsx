import {Button,Checkbox,HTMLSelect,InputGroup} from '@blueprintjs/core';
import "../../../styles/vendor/blueprint-deferred-forms.scss";
import {useRef,useState} from 'react';
import {CAD_SHADER_RAMP_LIMIT,cadBumpLimits,cadDefaultDisplacementDicing,cadDisplacementLimits,cadDisplacementSpaces,cadImageProjections,cadProceduralTextureLimits,cadShaderMath,cadShaderMix,cadShaderPortsFor,cadVectorDisplacementSpaces,
  cadVoronoiDimensions,cadVoronoiFeatures,cadVoronoiLimits,cadVoronoiMetrics,cadVolumeLimits,
  cadWaveDirections,cadWaveProfiles,cadWaveTypes,type CadDisplacementDicing,type CadShaderKind,type CadShaderNode,type CadShaderStop,type CadShaderVector} from '../materials/cadShaderGraph';
import type {CadMaterialImage} from '../materials/cadMaterialLibrary';
import {cadLightPathSocketName} from '../materials/cadLightPath';
import {cadThinFilmLimits} from '../materials/cadPrincipledMaterial';
import {CAD_MATERIAL_IMAGE_ACCEPT} from '../materials/cadMaterialImageFormat';
import {SceneNumber,ScenePosition} from './CadSceneFields';

export const cadShaderNodeNames:Record<CadShaderKind,readonly [string,string]>={
  volumeScatter:['体积散射','Volume Scatter'],volumeAbsorption:['体积吸收','Volume Absorption'],principledVolume:['原理化体积','Principled Volume'],
  diffuse:['漫反射 BSDF','Diffuse BSDF'],glossy:['光泽 BSDF','Glossy BSDF'],glass:['玻璃 BSDF','Glass BSDF'],
  emission:['自发光','Emission'],transparent:['透明 BSDF','Transparent BSDF'],
  translucent:['半透明 BSDF','Translucent BSDF'],
  mixShader:['混合着色器','Mix Shader'],addShader:['相加着色器','Add Shader'],fresnel:['菲涅耳','Fresnel'],lightPath:['光线路径','Light Path'],
  coordinate:['纹理坐标','Texture Coordinate'],value:['数值','Value'],color:['RGB 颜色','RGB Color'],image:['图像纹理','Image Texture'],
  mapping:['映射','Mapping'],noise:['噪波纹理','Noise Texture'],checker:['棋盘格纹理','Checker Texture'],
  wave:['波纹纹理','Wave Texture'],brick:['砖块纹理','Brick Texture'],voronoi:['Voronoi 纹理','Voronoi Texture'],
  math:['数学','Math'],mix:['混合颜色','Mix Color'],ramp:['颜色渐变','Color Ramp'],normal:['法线贴图','Normal Map'],bump:['凹凸','Bump'],
  displacement:['置换','Displacement'],vectorDisplacement:['向量置换','Vector Displacement'],
  combineXYZ:['合并 XYZ','Combine XYZ'],separateXYZ:['分离 XYZ','Separate XYZ'],
  principled:['Principled BSDF','Principled BSDF'],output:['材质输出','Material Output'],
};

const socketNames:Record<string,readonly [string,string]>={
  volume:['体积','Volume'],density:['密度','Density'],anisotropy:['各向异性','Anisotropy'],absorptionColor:['吸收颜色','Absorption Color'],
  anisotropyRotation:['各向异性旋转','Anisotropic Rotation'],tangent:['切线','Tangent'],
  filmThickness:['薄膜厚度（nm）','Thin Film Thickness (nm)'],filmIor:['薄膜折射率','Thin Film IOR'],
  ior:['折射率','IOR'],shader:['着色器','Shader'],shaderA:['着色器 A','Shader A'],shaderB:['着色器 B','Shader B'],
  vector:['矢量','Vector'],value:['数值','Value'],color:['颜色','Color'],alpha:['Alpha','Alpha'],scale:['缩放','Scale'],factor:['系数','Factor'],
  color1:['颜色 1','Color 1'],color2:['颜色 2','Color 2'],mortar:['灰缝颜色','Mortar Color'],
  distortion:['扭曲','Distortion'],detail:['细节','Detail'],detailScale:['细节缩放','Detail Scale'],phaseOffset:['相位偏移','Phase Offset'],
  mortarSize:['灰缝宽度','Mortar Size'],mortarSmooth:['灰缝平滑度','Mortar Smoothness'],bias:['颜色偏向','Color Bias'],
  brickWidth:['砖宽','Brick Width'],rowHeight:['行高','Row Height'],offset:['错缝偏移','Offset'],squash:['压缩倍率','Squash'],
  w:['W','W'],distance:['距离','Distance'],radius:['半径','Radius'],position:['位置','Position'],
  lacunarity:['频率倍率','Lacunarity'],randomness:['随机性','Randomness'],smoothness:['平滑度','Smoothness'],exponent:['指数','Exponent'],
  height:['高度','Height'],midlevel:['中间值','Midlevel'],displacement:['置换','Displacement'],
  uv:['CAD 曲面 UV','CAD Surface UV'],x:['X','X'],y:['Y','Y'],z:['Z','Z'],
  a:['A','A'],b:['B','B'],strength:['强度','Strength'],normal:['法线','Normal'],bsdf:['BSDF','BSDF'],surface:['表面','Surface'],
  baseColor:['基础色','Base Color'],roughness:['粗糙度','Roughness'],metallic:['金属度','Metallic'],opacity:['不透明度','Opacity'],
  emissionColor:['发光颜色','Emission Color'],emissionStrength:['发光强度','Emission Strength'],transmission:['透射','Transmission'],thickness:['厚度','Thickness'],
  coat:['清漆','Coat'],coatRoughness:['清漆粗糙度','Coat Roughness'],sheen:['绒面','Sheen'],sheenColor:['绒面颜色','Sheen Color'],sheenRoughness:['绒面粗糙度','Sheen Roughness'],
};
export const cadShaderSocketName=(socket:string,zh:boolean)=>socketNames[socket]?.[zh?0:1]??cadLightPathSocketName(socket,zh)??socket;

export const cadShaderOperationLabels:Record<string,readonly [string,string]>={
  add:['相加','Add'],subtract:['相减','Subtract'],multiply:['相乘','Multiply'],divide:['相除','Divide'],minimum:['最小值','Minimum'],maximum:['最大值','Maximum'],
  less:['小于','Less Than'],greater:['大于','Greater Than'],mix:['插值混合','Mix'],
};

function stopAfter(stops:readonly CadShaderStop[]) {
  if(stops.length>=CAD_SHADER_RAMP_LIMIT)return;
  let largest=-1, at=1;
  for(let i=1;i<stops.length;i++){
    const gap=stops[i].position-stops[i-1].position;
    if(gap>largest){largest=gap;at=i;}
  }
  const before=stops[at-1],after=stops[at];
  const position=(before.position+after.position)/2;
  if(position<=before.position||position>=after.position)return;
  return [...stops.slice(0,at),{position,color:before.color},...stops.slice(at)];
}

export function CadShaderNodeFields({node,zh,images,connected,update,importImage}: {
  node:CadShaderNode;zh:boolean;images:Readonly<Record<string,CadMaterialImage>>;
  connected:ReadonlySet<string>;
  update:(node:CadShaderNode)=>void;importImage:(file:File,nodeId:string)=>Promise<void>;
}) {
  const fileInput=useRef<HTMLInputElement>(null);
  const [loading,setLoading]=useState(false);
  const local=(cn:string,en:string)=>zh?cn:en;
  const number=(label:string,value:number,limits:readonly [number,number],onChange:(value:number)=>void,disabled=false)=>
    <SceneNumber label={label} value={value} limits={limits} onChange={onChange} disabled={disabled}/>;
  const color=(label:string,value:string,onChange:(value:string)=>void,disabled=false)=><label className="cad-scene-field"><span>{label}</span>
    <InputGroup small type="color" aria-label={label} value={value} disabled={disabled} onChange={event=>onChange(event.currentTarget.value)}/>
  </label>;
  const textureNumber=(socket:keyof typeof cadProceduralTextureLimits,value:number,onChange:(value:number)=>void)=>
    number(cadShaderSocketName(socket,zh),value,cadProceduralTextureLimits[socket],onChange,connected.has(socket));
  const textureColor=(socket:string,value:string,onChange:(value:string)=>void)=>
    color(cadShaderSocketName(socket,zh),value,onChange,connected.has(socket));
  function choice<T extends string>(label:string,value:T,options:readonly T[],name:(option:T)=>string,onChange:(value:T)=>void) {
    return <label className="cad-scene-field"><span>{label}</span><HTMLSelect fill aria-label={label} value={value}
      options={options.map(option=>({value:option,label:name(option)}))}
      onChange={event=>onChange(event.currentTarget.value as T)}/></label>;
  }
  function vectorInputs(vector:CadShaderVector,onChange:(next:CadShaderVector)=>void) {
    return <div className="cad-scene-position">{vector.map((value,index)=><div key={index}>
      {number(['X','Y','Z'][index]!,value,[-1e6,1e6],next=>{
        const edited:[number,number,number]=[...vector];edited[index]=next;onChange(edited);
      },connected.has('vector'))}
    </div>)}</div>;
  }
  function subdivisionFields(subdivisions:number,dicing:CadDisplacementDicing|undefined,
    change:(subdivisions:number,dicing?:CadDisplacementDicing)=>void) {
    return <>
      {choice(local('细分方式','Subdivision mode'),dicing?'adaptive':'fixed',['fixed','adaptive'],
        value=>value==='adaptive'?local('自适应','Adaptive'):local('固定','Fixed'),
        value=>change(subdivisions,value==='adaptive'?cadDefaultDisplacementDicing:undefined))}
      {number(dicing?local('最高细分级别','Maximum Subdivision Level'):local('细分级别','Subdivision Level'),
        subdivisions,cadDisplacementLimits.subdivisions,value=>change(Math.round(value),dicing))}
      {dicing&&<>
        {number(local('视口目标边长 (px)','Viewport Edge Length (px)'),dicing.viewportPixels,cadDisplacementLimits.pixels,
          viewportPixels=>change(subdivisions,{...dicing,viewportPixels}))}
        {number(local('成图目标边长 (px)','Render Edge Length (px)'),dicing.renderPixels,cadDisplacementLimits.pixels,
          renderPixels=>change(subdivisions,{...dicing,renderPixels}))}
        {number(local('画面外细分倍率','Offscreen Scale'),dicing.offscreenScale,cadDisplacementLimits.offscreenScale,
          offscreenScale=>change(subdivisions,{...dicing,offscreenScale}))}
      </>}
    </>;
  }
  switch(node.kind){
    case 'coordinate': return <p className="cad-shader-note">{local('平铺尺寸以米为单位。CAD 曲面 UV 使用曲面法线生成平面投影。','Tile size is in metres. CAD Surface UV uses the surface normal to generate a planar projection.')}</p>;
    case 'value': return number(local('数值','Value'),node.settings.value,[-1e6,1e6],value=>update({...node,settings:{value}}));
    case 'color': return color(local('颜色','Color'),node.settings.color,value=>update({...node,settings:{color:value}}));
    case 'image': {
      const floating=images[node.settings.image??'']?.mime==='image/x-exr';
      return <>
      <label className="cad-scene-field"><span>{local('图像','Texture image')}</span><HTMLSelect fill aria-label={local('图像','Texture image')} value={node.settings.image??''}
        options={[{value:'',label:local('选择图像','Select image')},...Object.values(images).map(image=>({value:image.id,label:image.name}))]}
        onChange={event=>{
          const image=event.currentTarget.value||null;
          update({...node,settings:{...node.settings,image,space:images[image??'']?.mime==='image/x-exr'?'linear':node.settings.space}});
        }}/></label>
      <Button small icon="folder-open" disabled={loading} loading={loading} text={local('导入贴图','Import texture')} onClick={()=>fileInput.current?.click()}/>
      <input type="file" accept={CAD_MATERIAL_IMAGE_ACCEPT} hidden ref={fileInput} onChange={event=>{
        const file=event.currentTarget.files?.[0];event.currentTarget.value='';
        if(file){setLoading(true);void importImage(file,node.id).finally(()=>setLoading(false));}
      }}/>
      <label className="cad-scene-field"><span>{local('色彩空间','Color space')}</span><HTMLSelect fill aria-label={local('色彩空间','Color space')} value={floating?'linear':node.settings.space} disabled={floating}
        options={[{value:'srgb',label:'sRGB'},{value:'linear',label:local('线性数据','Linear data')}]}
        onChange={event=>update({...node,settings:{...node.settings,space:event.currentTarget.value as 'srgb'|'linear'}})}/></label>
      {choice(local('投影','Projection'),node.settings.projection??'box',cadImageProjections,
        projection=>projection==='box'?local('三平面','Box'):local('平面','Flat'),projection=>update({...node,settings:{...node.settings,projection}}))}
      </>;
    }
    case 'combineXYZ': return <div className="cad-scene-position">{(['x','y','z'] as const).map(axis=><div key={axis}>
      {number(axis.toUpperCase(),node.settings[axis],[-1e6,1e6],value=>update({...node,settings:{...node.settings,[axis]:value}}),connected.has(axis))}
    </div>)}</div>;
    case 'separateXYZ': return vectorInputs(node.settings.vector,vector=>update({...node,settings:{vector}}));
    case 'mapping': return <>{(['offset','rotation','scale'] as const).map(field=>{
      const label=field==='offset'?local('平移','Offset'):field==='rotation'?local('旋转','Rotation'):local('缩放','Scale');
      return <section key={field} className="cad-scene-field"><span>{label}</span><ScenePosition label={label} position={node.settings[field]}
        unit={field==='rotation'?'°':field==='offset'?local('平铺','tiles'):'×'} limits={field==='rotation'?[-3600,3600]:[-10000,10000]}
        onChange={value=>update({...node,settings:{...node.settings,[field]:value}})}/></section>;
    })}</>;
    case 'noise': return <>
      {number(local('噪波缩放','Noise scale'),node.settings.scale,[0,10000],scale=>update({...node,settings:{...node.settings,scale}}))}
      {number(local('细节层数','Detail'),node.settings.detail,[0,4],detail=>update({...node,settings:{...node.settings,detail:Math.round(detail)}}))}
      {number(local('噪波粗糙度','Noise roughness'),node.settings.roughness,[0,1],roughness=>update({...node,settings:{...node.settings,roughness}}))}
    </>;
    case 'checker': {
      const settings=node.settings;
      return <>
        {textureColor('color1',settings.color1,color1=>update({...node,settings:{...settings,color1}}))}
        {textureColor('color2',settings.color2,color2=>update({...node,settings:{...settings,color2}}))}
        {textureNumber('scale',settings.scale,scale=>update({...node,settings:{...settings,scale}}))}
      </>;
    }
    case 'wave': {
      const settings=node.settings;
      return <>
        {choice(local('波纹类型','Wave Type'),settings.type,cadWaveTypes,value=>value==='bands'?local('条带','Bands'):local('环纹','Rings'),
          type=>update({...node,settings:{...settings,type}}))}
        {choice(local('方向','Direction'),settings.direction,cadWaveDirections,value=>{
          if(value!=='all')return value.toUpperCase();
          return settings.type==='bands'?local('对角线','Diagonal'):local('球形','Spherical');
        },direction=>update({...node,settings:{...settings,direction}}))}
        {choice(local('波形','Wave Profile'),settings.profile,cadWaveProfiles,value=>({
          sine:local('正弦','Sine'),saw:local('锯齿','Saw'),triangle:local('三角','Triangle'),
        })[value],profile=>update({...node,settings:{...settings,profile}}))}
        {(['scale','distortion','detail','detailScale','roughness','phaseOffset'] as const).map(socket=>
          <div key={socket}>{textureNumber(socket,settings[socket],value=>update({...node,settings:{...settings,[socket]:value}}))}</div>)}
      </>;
    }
    case 'brick': {
      const settings=node.settings;
      return <>
        {(['color1','color2','mortar'] as const).map(socket=>
          <div key={socket}>{textureColor(socket,settings[socket],value=>update({...node,settings:{...settings,[socket]:value}}))}</div>)}
        {(['scale','brickWidth','rowHeight','mortarSize','mortarSmooth','bias','offset','squash'] as const).map(socket=>
          <div key={socket}>{textureNumber(socket,settings[socket],value=>update({...node,settings:{...settings,[socket]:value}}))}</div>)}
        {number(local('错缝频率','Offset Frequency'),settings.offsetFrequency,cadProceduralTextureLimits.frequency,
          value=>update({...node,settings:{...settings,offsetFrequency:Math.round(value)}}))}
        {number(local('压缩频率','Squash Frequency'),settings.squashFrequency,cadProceduralTextureLimits.frequency,
          value=>update({...node,settings:{...settings,squashFrequency:Math.round(value)}}))}
      </>;
    }
    case 'voronoi': {
      const settings=node.settings;
      const cell=settings.feature!=='distanceToEdge'&&settings.feature!=='nSphereRadius';
      const inputs=cadShaderPortsFor(node).input;
      const features={f1:'F1',f2:'F2',smoothF1:local('平滑 F1','Smooth F1'),
        distanceToEdge:local('到边缘的距离','Distance to Edge'),nSphereRadius:local('内切球半径','N-Sphere Radius')};
      const metrics={euclidean:local('欧氏距离','Euclidean'),manhattan:local('曼哈顿距离','Manhattan'),
        chebyshev:local('切比雪夫距离','Chebyshev'),minkowski:local('闵可夫斯基距离','Minkowski')};
      return <>
        {choice(local('维度','Dimensions'),settings.dimensions,cadVoronoiDimensions,value=>value.toUpperCase(),
          dimensions=>update({...node,settings:{...settings,dimensions}}))}
        {choice(local('特征','Feature'),settings.feature,cadVoronoiFeatures,value=>features[value],
          feature=>update({...node,settings:{...settings,feature}}))}
        {cell&&settings.dimensions!=='1d'&&choice(local('距离度量','Distance Metric'),settings.metric,cadVoronoiMetrics,
          value=>metrics[value],metric=>update({...node,settings:{...settings,metric}}))}
        {settings.feature!=='nSphereRadius'&&<Checkbox checked={settings.normalize} label={local('归一化','Normalize')}
          onChange={event=>update({...node,settings:{...settings,normalize:event.currentTarget.checked}})}/>}
        {(Object.keys(cadVoronoiLimits) as (keyof typeof cadVoronoiLimits)[]).filter(socket=>Object.hasOwn(inputs,socket)).map(socket=>
          <div key={socket}>{number(cadShaderSocketName(socket,zh),settings[socket],cadVoronoiLimits[socket],
            value=>update({...node,settings:{...settings,[socket]:value}}),connected.has(socket))}</div>)}
      </>;
    }
    case 'bump': {
      const settings=node.settings;
      return <>
        <Checkbox checked={settings.invert} label={local('反转','Invert')}
          onChange={event=>update({...node,settings:{...settings,invert:event.currentTarget.checked}})}/>
        {number(local('强度','Strength'),settings.strength,cadBumpLimits.strength,
          strength=>update({...node,settings:{...settings,strength}}),connected.has('strength'))}
        {number(local('距离 (m)','Distance (m)'),settings.distance,cadBumpLimits.distance,
          distance=>update({...node,settings:{...settings,distance}}),connected.has('distance'))}
        {number(local('滤波宽度 (m)','Filter Width (m)'),settings.filterWidth,cadBumpLimits.filterWidth,
          filterWidth=>update({...node,settings:{...settings,filterWidth}}))}
        {!connected.has('height')&&<p className="cad-shader-note">{local('连接一个纹理输出来驱动高度。','Connect a texture output to drive the height.')}</p>}
      </>;
    }
    case 'displacement': {
      const settings=node.settings;
      return <>
        {number(local('高度','Height'),settings.height,cadDisplacementLimits.height,
          height=>update({...node,settings:{...settings,height}}),connected.has('height'))}
        {number(local('中间值','Midlevel'),settings.midlevel,cadDisplacementLimits.midlevel,
          midlevel=>update({...node,settings:{...settings,midlevel}}),connected.has('midlevel'))}
        {number(local('置换幅度 (m)','Displacement Scale (m)'),settings.scale,cadDisplacementLimits.scale,
          scale=>update({...node,settings:{...settings,scale}}),connected.has('scale'))}
        {choice(local('空间','Space'),settings.space,cadDisplacementSpaces,option=>option==='world'?local('世界空间','World space'):local('物体空间','Object space'),
          space=>update({...node,settings:{...settings,space}}))}
        {subdivisionFields(settings.subdivisions,settings.dicing,(subdivisions,dicing)=>update({...node,settings:{...settings,subdivisions,dicing}}))}
      </>;
    }
    case 'vectorDisplacement': {
      const settings=node.settings;
      return <>
        {vectorInputs(settings.vector,vector=>update({...node,settings:{...settings,vector}}))}
        {number(local('中间值','Midlevel'),settings.midlevel,cadDisplacementLimits.midlevel,
          midlevel=>update({...node,settings:{...settings,midlevel}}),connected.has('midlevel'))}
        {number(local('置换幅度 (m)','Displacement Scale (m)'),settings.scale,cadDisplacementLimits.scale,
          scale=>update({...node,settings:{...settings,scale}}),connected.has('scale'))}
        {choice(local('空间','Space'),settings.space,cadVectorDisplacementSpaces,option=>({
          object:local('物体空间','Object space'),tangent:local('切线空间','Tangent space'),world:local('世界空间','World space'),
        })[option],space=>update({...node,settings:{...settings,space}}))}
        {settings.space==='tangent'&&<p className="cad-shader-note">{local('R、G、B 分别沿 CAD 曲面 UV 的切线、法线和副切线移动顶点。',
          'R, G and B move vertices along the CAD surface UV tangent, normal and bitangent.')}</p>}
        {subdivisionFields(settings.subdivisions,settings.dicing,(subdivisions,dicing)=>update({...node,settings:{...settings,subdivisions,dicing}}))}
      </>;
    }
    case 'math': return <>
      <label className="cad-scene-field"><span>{local('数学运算','Math operation')}</span><HTMLSelect fill aria-label={local('数学运算','Math operation')} value={node.settings.operation}
        options={cadShaderMath.map(value=>({value,label:cadShaderOperationLabels[value][zh?0:1]}))}
        onChange={event=>update({...node,settings:{...node.settings,operation:event.currentTarget.value as typeof node.settings.operation}})}/></label>
      {number('A',node.settings.a,[-1e6,1e6],a=>update({...node,settings:{...node.settings,a}}))}
      {number('B',node.settings.b,[-1e6,1e6],b=>update({...node,settings:{...node.settings,b}}))}
    </>;
    case 'mix': return <>
      <label className="cad-scene-field"><span>{local('混合模式','Blend mode')}</span><HTMLSelect fill aria-label={local('混合模式','Blend mode')} value={node.settings.operation}
        options={cadShaderMix.map(value=>({value,label:cadShaderOperationLabels[value][zh?0:1]}))}
        onChange={event=>update({...node,settings:{...node.settings,operation:event.currentTarget.value as typeof node.settings.operation}})}/></label>
      {number(local('混合系数','Mix factor'),node.settings.factor,[0,1],factor=>update({...node,settings:{...node.settings,factor}}))}
      {color(local('颜色 A','Color A'),node.settings.a,a=>update({...node,settings:{...node.settings,a}}))}
      {color(local('颜色 B','Color B'),node.settings.b,b=>update({...node,settings:{...node.settings,b}}))}
    </>;
    case 'ramp': {
      const stops=node.settings.stops;
      const setStops=(next:readonly CadShaderStop[])=>update({...node,settings:{...node.settings,stops:next}});
      const replace=(index:number,value:CadShaderStop)=>setStops(stops.map((stop,at)=>at===index?value:stop));
      return <>
        {number(local('渐变系数','Ramp factor'),node.settings.factor,[0,1],factor=>update({...node,settings:{...node.settings,factor}}))}
        <div className="cad-shader-ramp-preview" style={{background:`linear-gradient(90deg,${stops.map(stop=>`${stop.color} ${stop.position*100}%`).join(',')})`}}/>
        {stops.map((stop,index)=><div className="cad-shader-ramp-stop" key={index}>
          {number(`${local('位置','Position')} ${index+1}`,stop.position,[index?stops[index-1].position+1e-6:0,index+1<stops.length?stops[index+1].position-1e-6:1],position=>replace(index,{...stop,position}))}
          {color(`${local('色标','Stop color')} ${index+1}`,stop.color,color=>replace(index,{...stop,color}))}
          <Button small minimal icon="trash" aria-label={`${local('删除色标','Remove stop')} ${index+1}`} disabled={stops.length<=2}
            onClick={()=>setStops(stops.filter((_,at)=>at!==index))}/>
        </div>)}
        <Button small icon="add" text={local('添加色标','Add stop')} disabled={stops.length>=CAD_SHADER_RAMP_LIMIT} onClick={()=>{const next=stopAfter(stops);if(next)setStops(next);}}/>
      </>;
    }
    case 'normal': return number(local('法线强度','Normal strength'),node.settings.strength,[0,4],strength=>update({...node,settings:{strength}}));
    case 'principled': return <p className="cad-shader-note">{local('未连接的插口使用材质面板中的属性和贴图。','Unlinked sockets use the values and textures in Material Properties.')}</p>;
    case 'diffuse': case 'glossy': case 'glass': return <>
      {color(local('颜色','Color'),node.settings.color,value=>update({...node,settings:{...node.settings,color:value}} as CadShaderNode))}
      {number(local('粗糙度','Roughness'),node.settings.roughness,[0,1],value=>update({...node,settings:{...node.settings,roughness:value}} as CadShaderNode))}
      {node.kind==='glass'&&number(local('折射率','IOR'),node.settings.ior,[1,4],ior=>update({...node,settings:{...node.settings,ior}}))}
      {node.kind==='glass'&&number(cadShaderSocketName('filmThickness',zh),node.settings.filmThickness??0,cadThinFilmLimits.filmThickness,
        filmThickness=>update({...node,settings:{...node.settings,filmThickness}}),connected.has('filmThickness'))}
      {node.kind==='glass'&&number(cadShaderSocketName('filmIor',zh),node.settings.filmIor??1.33,cadThinFilmLimits.filmIor,
        filmIor=>update({...node,settings:{...node.settings,filmIor}}),connected.has('filmIor'))}
    </>;
    case 'transparent': case 'translucent': return color(local('透射颜色','Transmission color'),node.settings.color,color=>update({...node,settings:{color}}));
    case 'emission': return <>
      {color(local('颜色','Color'),node.settings.color,color=>update({...node,settings:{...node.settings,color}}))}
      {number(local('强度','Strength'),node.settings.strength,[0,50],strength=>update({...node,settings:{...node.settings,strength}}))}
    </>;
    case 'mixShader': return number(local('混合系数','Mix factor'),node.settings.factor,[0,1],factor=>update({...node,settings:{factor}}));
    case 'fresnel': return number(local('折射率','IOR'),node.settings.ior,[1,4],ior=>update({...node,settings:{ior}}));
    case 'lightPath': return <p>{local('实时视口使用相机路径。阴影、反弹类型和深度可在光追出图中查看。',
      'The real-time viewport uses the camera path. Render with path tracing to see shadow branches, bounce types and depths.')}</p>;
    case 'volumeScatter': case 'volumeAbsorption': case 'principledVolume': return <>
      {color(local('颜色','Color'),node.settings.color,color=>update({...node,settings:{...node.settings,color}} as CadShaderNode))}
      {number(local('密度 (m⁻¹)','Density (m⁻¹)'),node.settings.density,cadVolumeLimits.density,density=>update({...node,settings:{...node.settings,density}} as CadShaderNode))}
      {node.kind!=='volumeAbsorption'&&number(local('各向异性','Anisotropy'),node.settings.anisotropy,cadVolumeLimits.anisotropy,
        anisotropy=>update({...node,settings:{...node.settings,anisotropy}} as CadShaderNode))}
      {node.kind==='principledVolume'&&<>
        {color(local('吸收颜色','Absorption Color'),node.settings.absorptionColor,absorptionColor=>update({...node,settings:{...node.settings,absorptionColor}}))}
        {color(local('自发光颜色','Emission Color'),node.settings.emissionColor,emissionColor=>update({...node,settings:{...node.settings,emissionColor}}))}
        {number(local('自发光强度','Emission Strength'),node.settings.emissionStrength,[0,50],emissionStrength=>update({...node,settings:{...node.settings,emissionStrength}}))}
      </>}
    </>;
    case 'addShader': case 'output': return null;
  }
}
