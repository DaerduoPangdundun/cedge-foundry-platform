import {CAD_SHADER_CLOSURE_LIMIT,CAD_SHADER_TEXTURE_LIMIT,cadShaderPortsFor,cadShaderSurfaceSockets,cadShaderVolumeSockets,
  cadVoronoiDimensions,cadVoronoiFeatures,cadVoronoiMetrics,cadWaveDirections,cadWaveProfiles,cadWaveTypes,
  type CadDisplacementDicing,type CadShaderGraph,type CadShaderNode,type CadShaderSurfaceSocket,type CadShaderVolumeSocket} from './cadShaderGraph';
import {cadLightPathIndex,type CadLightPathSocket} from './cadLightPath';

// The register codes, output slots and closure kinds match cad_shader_graph.h.
export const CadShaderOp = {
  constant:0, coordinate:1, image:2, alpha:3, luminance:4,
  add:5, subtract:6, multiply:7, divide:8, minimum:9, maximum:10, less:11, greater:12,
  mix:13, ramp:14, noise:15, rotate:16, normal:17, saturate:18, fresnel:19,
  combine:20, component:21, checker:22, wave:23, brick:24,
  voronoi:25, voronoiOutput:26, bumpCoordinate:27, bump:28, surfaceUV:29, lightPath:30,
} as const;
export const CAD_SHADER_OP_LIMIT = 256;
export const CAD_SHADER_ABSENT = 0xffffffff;
export const cadShaderOutputOrder = Object.keys(cadShaderSurfaceSockets) as (keyof typeof cadShaderSurfaceSockets)[];
export const cadShaderClosureKinds = {principled:0, diffuse:1, glossy:2, glass:3, emission:4, transparent:5, translucent:6} as const;
export const CAD_SHADER_CLOSURE_STRIDE = cadShaderOutputOrder.length + 2;
export type CadShaderClosure = Readonly<{kind:keyof typeof cadShaderClosureKinds; weight:number; outputs:readonly number[]}>;
export const cadVolumeClosureKinds = {volumeScatter:0,volumeAbsorption:1,principledVolume:2,emission:3} as const;
export const cadVolumeOutputOrder = Object.keys(cadShaderVolumeSockets) as CadShaderVolumeSocket[];
export const CAD_VOLUME_CLOSURE_STRIDE = cadVolumeOutputOrder.length + 2;
export const cadVolumeFlags = {only:1,varying:2,pathDependent:4} as const;
export type CadVolumeClosure = Readonly<{kind:keyof typeof cadVolumeClosureKinds; weight:number; outputs:readonly number[]}>;

export type CadShaderInstruction = readonly [operation: number, a: number, b: number, c: number, x: number, y: number, z: number, w: number];
export type CadShaderTexture = Readonly<{id: string; space: 'srgb' | 'linear'}>;
export type CadShaderProgram = Readonly<{
  instructions: readonly CadShaderInstruction[];
  outputs: readonly number[];
  textures: readonly CadShaderTexture[];
  closures?: readonly CadShaderClosure[];
  volume?: Readonly<{closures:readonly CadVolumeClosure[]; flags:number}>;
}>;
export type CadDisplacementProgram = Readonly<Pick<CadShaderProgram,'instructions'|'textures'> & {
  offset:number;subdivisions:number;dicing?:CadDisplacementDicing;
} & (
  {kind:'height'; normal:number; space:'world'|'object'}|{kind:'vector';space:'world'|'object'|'tangent'}
)>;

export function cadShaderOperandRegisters([op,a,b,c,x]: CadShaderInstruction): readonly number[] {
  switch (op) {
    case CadShaderOp.constant: case CadShaderOp.coordinate: case CadShaderOp.bumpCoordinate: case CadShaderOp.lightPath: return [];
    case CadShaderOp.image: case CadShaderOp.alpha: case CadShaderOp.luminance:
    case CadShaderOp.rotate: case CadShaderOp.saturate: case CadShaderOp.component: case CadShaderOp.voronoiOutput: case CadShaderOp.surfaceUV: return [a];
    case CadShaderOp.mix: case CadShaderOp.ramp: case CadShaderOp.combine:
    case CadShaderOp.wave: case CadShaderOp.brick: case CadShaderOp.bump: return [a,b,c];
    case CadShaderOp.voronoi: return [a,b,c,x];
    case CadShaderOp.fresnel: return b === CAD_SHADER_ABSENT ? [a] : [a,b];
    default: return [a,b];
  }
}

type CadBumpSampleOffset = readonly [tangentMetres:number,bitangentMetres:number];
const origin:CadBumpSampleOffset=[0,0];

function linearColor(value: string): readonly [number,number,number] {
  const rgb=Number.parseInt(value.slice(1),16);
  const linear=(byte:number)=>{
    const channel=byte/255;
    return channel<=.04045?channel/12.92:((channel+.055)/1.055)**2.4;
  };
  return [linear((rgb>>16)&255),linear((rgb>>8)&255),linear(rgb&255)];
}

export function cadCompileShaderGraph(graph?: CadShaderGraph): CadShaderProgram | undefined {
  return compile(graph,'surface');
}

export function cadCompileDisplacementGraph(graph?: CadShaderGraph): CadDisplacementProgram | undefined {
  return compile(graph,'displacement');
}

function compile(graph:CadShaderGraph|undefined, pass:'surface'):CadShaderProgram|undefined;
function compile(graph:CadShaderGraph|undefined, pass:'displacement'):CadDisplacementProgram|undefined;
function compile(graph:CadShaderGraph|undefined, pass:'surface'|'displacement'):CadShaderProgram|CadDisplacementProgram|undefined {
  if (!graph) return;
  const nodes=new Map(graph.nodes.map(node=>[node.id,node]));
  const ports=new Map(graph.nodes.map(node=>[node.id,cadShaderPortsFor(node)]));
  const links=new Map(graph.links.map(link=>[`${link.to.node}:${link.to.socket}`,link.from]));
  const root=graph.nodes.find(node=>node.kind==='output');
  const shaderInput=(node:CadShaderNode,socket:string)=>nodes.get(links.get(`${node.id}:${socket}`)?.node??'');
  const shader=root&&shaderInput(root,'surface'), volumeRoot=root&&shaderInput(root,'volume');
  const displacement=root&&shaderInput(root,'displacement');
  if (pass==='surface' ? !shader&&!volumeRoot : displacement?.kind!=='displacement'&&displacement?.kind!=='vectorDisplacement') return;

  const instructions:CadShaderInstruction[]=[];
  const textures:CadShaderTexture[]=[];
  const registers=new Map<string,number>();
  const scalars=new Map<number,number>();
  const varying:boolean[]=[];
  const pathDependent:boolean[]=[];

  function append(operation:number,a=0,b=0,c=0,x=0,y=0,z=0,w=1) {
    if(instructions.length>=CAD_SHADER_OP_LIMIT)throw Error('Material graph exceeds the instruction limit.');
    const instruction: CadShaderInstruction = [operation,a,b,c,x,y,z,w];
    instructions.push(instruction);
    const operands=cadShaderOperandRegisters(instruction);
    varying.push(operation===CadShaderOp.coordinate || operation===CadShaderOp.bumpCoordinate
      || operation===CadShaderOp.image || operation===CadShaderOp.fresnel
      || operands.some(index => varying[index]));
    pathDependent.push(operation===CadShaderOp.lightPath||operands.some(index=>pathDependent[index]));
    return instructions.length-1;
  }
  function cached(key:string, make:()=>number) {
    const current=registers.get(key);
    if(current!==undefined)return current;
    const next=make(); registers.set(key,next); return next;
  }
  function constant(x:number,y=x,z=x) {
    const register=cached(`constant:${x}:${y}:${z}`,()=>append(CadShaderOp.constant,0,0,0,x,y,z));
    if(x===y&&x===z)scalars.set(register,x);
    return register;
  }
  const rgb=(hex:string)=>constant(...linearColor(hex));
  function combine(a:number,b:number,c:number) {
    const x=scalars.get(a), y=scalars.get(b), z=scalars.get(c);
    return x!==undefined&&y!==undefined&&z!==undefined ? constant(x,y,z) : append(CadShaderOp.combine,a,b,c);
  }
  const sampleKey=([u,v]:CadBumpSampleOffset)=>`${u}:${v}`;
  const coordinate=(at:CadBumpSampleOffset)=>cached(`position:${sampleKey(at)}`,()=>at[0]||at[1]
    ?append(CadShaderOp.bumpCoordinate,0,0,0,...at)
    :append(CadShaderOp.coordinate));
  const surfaceUV=(at:CadBumpSampleOffset)=>cached(`surfaceUV:${sampleKey(at)}`,()=>append(CadShaderOp.surfaceUV,coordinate(at)));
  function input(node:CadShaderNode,socket:string,fallback:()=>number,at:CadBumpSampleOffset=origin) {
    const from=links.get(`${node.id}:${socket}`);
    if(!from)return fallback();
    const source=nodes.get(from.node)!;
    const value=output(source,from.socket,at);
    return ports.get(node.id)!.input[socket]==='value'&&ports.get(source.id)!.output[from.socket]==='color'
      ?cached(`luminance:${value}`,()=>append(CadShaderOp.luminance,value)):value;
  }
  function sample(node: Extract<CadShaderNode,{kind:'image'}>,at:CadBumpSampleOffset) {
    return cached(`${node.id}:image:${sampleKey(at)}`,()=>{
      const id=node.settings.image,space=node.settings.space;
      if(!id)return constant(1,0,1);
      let index=textures.findIndex(texture=>texture.id===id&&texture.space===space);
      if(index<0){
        if(textures.length>=CAD_SHADER_TEXTURE_LIMIT)throw Error('Material graph uses too many textures.');
        index=textures.length;
        textures.push({id,space});
      }
      const flat=node.settings.projection==='flat';
      return append(CadShaderOp.image,input(node,'vector',()=>flat?surfaceUV(at):coordinate(at),at),index,space==='srgb'?1:0,Number(flat));
    });
  }
  function output(node: CadShaderNode, socket: string, at:CadBumpSampleOffset): number {
    if(node.kind==='lightPath')return pass==='displacement'?constant(0):cached(`lightPath:${socket}`,
      ()=>append(CadShaderOp.lightPath,cadLightPathIndex[socket as CadLightPathSocket]));
    return cached(`${node.id}:${socket}:${sampleKey(at)}`,()=>{
      const read=(name:string,fallback:()=>number)=>input(node,name,fallback,at);
      const numberInput=(name:string,value:number)=>read(name,()=>constant(value));
      const colorInput=(name:string,value:string)=>read(name,()=>rgb(value));
      const coordinates=()=>coordinate(at);
      switch(node.kind){
        case 'coordinate': return socket==='uv'?surfaceUV(at):coordinates();
        case 'value': return constant(node.settings.value);
        case 'color': return rgb(node.settings.color);
        case 'combineXYZ': return combine(numberInput('x',node.settings.x),numberInput('y',node.settings.y),numberInput('z',node.settings.z));
        case 'separateXYZ': return append(CadShaderOp.component,read('vector',()=>constant(...node.settings.vector)),socket==='x'?0:socket==='y'?1:2);
        case 'image': {
          const image=sample(node,at);
          return socket==='alpha'?append(CadShaderOp.alpha,image):image;
        }
        case 'mapping': {
          let vector=read('vector',coordinates);
          const settings=node.settings;
          if(settings.scale.some(value=>value!==1))vector=append(CadShaderOp.multiply,vector,constant(...settings.scale));
          settings.rotation.forEach((degrees,axis)=>{
            if(!degrees)return;
            const radians=degrees*Math.PI/180;
            vector=append(CadShaderOp.rotate,vector,axis,0,Math.cos(radians),Math.sin(radians));
          });
          if(settings.offset.some(Boolean))vector=append(CadShaderOp.add,vector,constant(...settings.offset));
          return vector;
        }
        case 'noise': return append(CadShaderOp.noise,read('vector',coordinates),numberInput('scale',node.settings.scale),node.settings.detail,node.settings.roughness);
        case 'checker': {
          const {scale,color1,color2}=node.settings;
          if (socket==='factor') return append(CadShaderOp.checker,read('vector',coordinates),numberInput('scale',scale));
          return append(CadShaderOp.mix,colorInput('color1',color1),colorInput('color2',color2),output(node,'factor',at));
        }
        case 'wave': {
          if (socket==='color') return output(node,'factor',at);
          const {type,direction,profile,scale,distortion,detail,detailScale,roughness,phaseOffset}=node.settings;
          const controls=combine(numberInput('scale',scale),numberInput('distortion',distortion),numberInput('phaseOffset',phaseOffset));
          const noise=combine(numberInput('detail',detail),numberInput('detailScale',detailScale),numberInput('roughness',roughness));
          return append(CadShaderOp.wave,read('vector',coordinates),controls,noise,
            cadWaveTypes.indexOf(type),cadWaveDirections.indexOf(direction),cadWaveProfiles.indexOf(profile));
        }
        case 'brick': {
          const {scale,color1,color2,mortar,mortarSize,mortarSmooth,bias,brickWidth,rowHeight,
            offset,offsetFrequency,squash,squashFrequency}=node.settings;
          const pattern=cached(`${node.id}:brickPattern:${sampleKey(at)}`,()=>{
            const dimensions=combine(numberInput('scale',scale),numberInput('brickWidth',brickWidth),numberInput('rowHeight',rowHeight));
            const joint=combine(numberInput('mortarSize',mortarSize),numberInput('mortarSmooth',mortarSmooth),numberInput('bias',bias));
            return append(CadShaderOp.brick,read('vector',coordinates),dimensions,joint,offset,offsetFrequency,squash,squashFrequency);
          });
          if (socket==='factor') return append(CadShaderOp.component,pattern,0);
          const tone=append(CadShaderOp.component,pattern,1);
          const brick=append(CadShaderOp.mix,colorInput('color1',color1),colorInput('color2',color2),tone);
          return append(CadShaderOp.mix,brick,colorInput('mortar',mortar),output(node,'factor',at));
        }
        case 'voronoi': {
          const {settings}=node;
          const pattern=cached(`${node.id}:voronoiPattern:${sampleKey(at)}`,()=>{
            const {dimensions,feature,metric,normalize,w,scale,randomness,detail,roughness,lacunarity,smoothness,exponent}=settings;
            const dimension=cadVoronoiDimensions.indexOf(dimensions)+1;
            const domain=combine(numberInput('scale',scale),numberInput('w',w),numberInput('randomness',randomness));
            const fractal=combine(numberInput('detail',detail),numberInput('roughness',roughness),numberInput('lacunarity',lacunarity));
            const shape=combine(numberInput('smoothness',smoothness),numberInput('exponent',exponent),constant(0));
            const position=dimension===1?constant(0):read('vector',coordinates);
            const base=append(CadShaderOp.voronoi,position,domain,fractal,shape,dimension,cadVoronoiFeatures.indexOf(feature),
              cadVoronoiMetrics.indexOf(metric)+(normalize?4:0));
            if (feature!=='distanceToEdge'&&feature!=='nSphereRadius') {
              for (let channel=0;channel<3;channel++) append(CadShaderOp.voronoiOutput,base,channel);
            }
            return base;
          });
          return pattern+1+['color','position','w'].indexOf(socket);
        }
        case 'math': return append(CadShaderOp[node.settings.operation],numberInput('a',node.settings.a),numberInput('b',node.settings.b));
        case 'mix': {
          const a=colorInput('a',node.settings.a), b=colorInput('b',node.settings.b);
          const blend=node.settings.operation==='mix'?b:append(CadShaderOp[node.settings.operation],a,b);
          return append(CadShaderOp.mix,a,blend,numberInput('factor',node.settings.factor));
        }
        case 'ramp': {
          const factor=numberInput('factor',node.settings.factor), stops=node.settings.stops;
          let result=rgb(stops[0].color);
          for(let index=1;index<stops.length;index++){
            const start=stops[index-1].position,end=stops[index].position;
            result=append(CadShaderOp.ramp,result,rgb(stops[index].color),factor,start,Math.max(end-start,1e-7));
          }
          return result;
        }
        case 'normal': return append(CadShaderOp.normal,read('color',()=>constant(.5,.5,1)),numberInput('strength',node.settings.strength));
        case 'bump': {
          const {strength,distance,filterWidth,invert}=node.settings;
          const base=read('normal',()=>CAD_SHADER_ABSENT);
          if (!links.has(`${node.id}:height`)) return base;
          const strengthInput=numberInput('strength',strength), distanceInput=numberInput('distance',distance);
          if (scalars.get(strengthInput)===0||scalars.get(distanceInput)===0) return base;
          const height=()=>constant(0);
          const center=read('height',height);
          if (scalars.has(center)) return base;
          const tangent=input(node,'height',height,[at[0]+filterWidth,at[1]]);
          const bitangent=input(node,'height',height,[at[0],at[1]+filterWidth]);
          const heights=combine(center,tangent,bitangent), controls=combine(strengthInput,distanceInput,constant(0));
          return append(CadShaderOp.bump,heights,base===CAD_SHADER_ABSENT?constant(0):base,controls,filterWidth,Number(invert));
        }
        case 'fresnel': return append(CadShaderOp.fresnel,numberInput('ior',node.settings.ior),read('normal',()=>CAD_SHADER_ABSENT));
        default: throw Error('Invalid shader data socket.');
      }
    });
  }

  const disconnected=()=>CAD_SHADER_ABSENT;
  function multiply(a:number,b:number){
    const x=scalars.get(a),y=scalars.get(b);
    if(x===0||y===0)return constant(0);
    if(x===1)return b;
    if(y===1)return a;
    return x!==undefined&&y!==undefined?constant(Math.min(x*y,1e6)):append(CadShaderOp.multiply,a,b);
  }
  function closureOutputs(node:CadShaderNode):readonly number[]{
    if(node.kind==='principled')return cadShaderOutputOrder.map(socket=>input(node,socket,disconnected));
    const values:Partial<Record<CadShaderSurfaceSocket,number>>={};
    if(node.kind==='diffuse'||node.kind==='glossy'||node.kind==='glass'){
      const {color,roughness}=node.settings;
      values.baseColor=input(node,'color',()=>rgb(color));
      values.roughness=input(node,'roughness',()=>constant(roughness));
      values.normal=input(node,'normal',disconnected);
      if(node.kind==='glass'){
        const {ior,filmThickness,filmIor}=node.settings;
        values.ior=input(node,'ior',()=>constant(ior));
        if(filmThickness!==undefined||links.has(`${node.id}:filmThickness`))values.filmThickness=input(node,'filmThickness',()=>constant(filmThickness??0));
        if(filmIor!==undefined||links.has(`${node.id}:filmIor`))values.filmIor=input(node,'filmIor',()=>constant(filmIor??1.33));
      }
    }else if(node.kind==='emission'){
      const {color,strength}=node.settings;
      values.emissionColor=input(node,'color',()=>rgb(color));
      values.emissionStrength=input(node,'strength',()=>constant(strength));
    }else if(node.kind==='transparent'||node.kind==='translucent'){
      const {color}=node.settings;
      values.baseColor=input(node,'color',()=>rgb(color));
      if(node.kind==='translucent')values.normal=input(node,'normal',disconnected);
    }
    return cadShaderOutputOrder.map(socket=>values[socket]??CAD_SHADER_ABSENT);
  }

  function volumeOutputs(node:CadShaderNode){
    const values:Partial<Record<CadShaderVolumeSocket,number>>={};
    if(node.kind==='volumeScatter'||node.kind==='volumeAbsorption'||node.kind==='principledVolume'){
      const {color,density}=node.settings;
      values.color=input(node,'color',()=>rgb(color));
      values.density=input(node,'density',()=>constant(density));
    }
    if(node.kind==='volumeScatter'||node.kind==='principledVolume'){
      const {anisotropy}=node.settings;
      values.anisotropy=input(node,'anisotropy',()=>constant(anisotropy));
    }
    if(node.kind==='principledVolume'){
      const {absorptionColor,emissionColor,emissionStrength}=node.settings;
      values.absorptionColor=input(node,'absorptionColor',()=>rgb(absorptionColor));
      values.emissionColor=input(node,'emissionColor',()=>rgb(emissionColor));
      values.emissionStrength=input(node,'emissionStrength',()=>constant(emissionStrength));
    }
    if(node.kind==='emission'){
      const {color,strength}=node.settings;
      values.emissionColor=input(node,'color',()=>rgb(color));
      values.emissionStrength=input(node,'strength',()=>constant(strength));
    }
    return cadVolumeOutputOrder.map(socket=>values[socket]??CAD_SHADER_ABSENT);
  }
  // Accumulate one weight per reachable shader, including leaves shared by both mixer inputs.
  function shaderWeights(start:CadShaderNode){
    const ordered:CadShaderNode[]=[], reachable=new Set<string>();
    function visit(node:CadShaderNode|undefined){
      if(!node||reachable.has(node.id))return;
      reachable.add(node.id);
      if(node.kind==='mixShader'||node.kind==='addShader'){
        visit(shaderInput(node,'shaderA'));
        visit(shaderInput(node,'shaderB'));
      }
      ordered.push(node);
    }
    const weights=new Map<string,number>([[start.id,constant(1)]]);
    function distribute(node:CadShaderNode|undefined,weight:number){
      if(!node||scalars.get(weight)===0)return;
      const current=weights.get(node.id);
      if(current===undefined){weights.set(node.id,weight);return;}
      const a=scalars.get(current),b=scalars.get(weight);
      weights.set(node.id,a!==undefined&&b!==undefined?constant(Math.min(a+b,1e6)):append(CadShaderOp.add,current,weight));
    }
    visit(start);
    const leaves:Array<{node:CadShaderNode;weight:number}>=[];
    for(const node of ordered.reverse()){
      const weight=weights.get(node.id);
      if(weight===undefined)continue;
      if(node.kind==='mixShader'){
        const raw=input(node,'factor',()=>constant(node.settings.factor));
        const known=scalars.get(raw);
        const second=known===undefined?append(CadShaderOp.saturate,raw):constant(Math.min(1,Math.max(0,known)));
        const first=known===undefined?append(CadShaderOp.subtract,constant(1),second):constant(1-Math.min(1,Math.max(0,known)));
        distribute(shaderInput(node,'shaderA'),multiply(weight,first));
        distribute(shaderInput(node,'shaderB'),multiply(weight,second));
      }else if(node.kind==='addShader'){
        distribute(shaderInput(node,'shaderA'),weight);
        distribute(shaderInput(node,'shaderB'),weight);
      }else leaves.push({node,weight});
    }
    return leaves;
  }
  if (pass==='displacement'&&displacement?.kind==='displacement') {
    const {height,midlevel,scale,subdivisions,dicing,space}=displacement.settings;
    const delta=append(CadShaderOp.subtract,input(displacement,'height',()=>constant(height)),input(displacement,'midlevel',()=>constant(midlevel)));
    const offset=append(CadShaderOp.multiply,delta,input(displacement,'scale',()=>constant(scale)));
    return {kind:'height',instructions,textures,offset,normal:input(displacement,'normal',disconnected),subdivisions,dicing,space};
  }
  if (pass==='displacement'&&displacement?.kind==='vectorDisplacement') {
    const {vector,midlevel,scale,subdivisions,dicing,space}=displacement.settings;
    const neutral=input(displacement,'midlevel',()=>constant(midlevel));
    const delta=append(CadShaderOp.subtract,input(displacement,'vector',()=>constant(...vector)),neutral);
    const offset=append(CadShaderOp.multiply,delta,input(displacement,'scale',()=>constant(scale)));
    return {kind:'vector',instructions,textures,offset,subdivisions,dicing,space};
  }
  const outputs=cadShaderOutputOrder.map(socket=>shader?.kind==='principled'?input(shader,socket,disconnected):disconnected());
  const closures=shader&&shader.kind!=='principled'?shaderWeights(shader)
    .filter(({node})=>Object.hasOwn(cadShaderClosureKinds,node.kind))
    .map(({node,weight})=>({kind:node.kind as CadShaderClosure['kind'],weight,outputs:closureOutputs(node)})):undefined;
  const volumeClosures=volumeRoot?shaderWeights(volumeRoot).filter(({node})=>Object.hasOwn(cadVolumeClosureKinds,node.kind))
    .map(({node,weight})=>({kind:node.kind as CadVolumeClosure['kind'],weight,outputs:volumeOutputs(node)})):undefined;
  if((closures?.length??0)>CAD_SHADER_CLOSURE_LIMIT||(volumeClosures?.length??0)>CAD_SHADER_CLOSURE_LIMIT)
    throw Error('Material graph uses too many shaders.');
  if(!instructions.length||(!closures&&!volumeClosures&&outputs.every(index=>index===CAD_SHADER_ABSENT)))return;
  const uses=(dependencies:readonly boolean[])=>volumeClosures?.some(closure=>dependencies[closure.weight]||closure.outputs.some(index=>dependencies[index]));
  const flags=(shader?0:cadVolumeFlags.only)|(uses(varying)?cadVolumeFlags.varying:0)|(uses(pathDependent)?cadVolumeFlags.pathDependent:0);
  return {instructions,textures,outputs,...(closures?{closures}:{}),...(volumeClosures?{volume:{closures:volumeClosures,flags}}:{})};
}

export function cadShaderHasOutput(program: CadShaderProgram | undefined, socket: keyof typeof cadShaderSurfaceSockets) {
  return Boolean(program&&program.outputs[cadShaderOutputOrder.indexOf(socket)]!==CAD_SHADER_ABSENT);
}

export function cadWriteShaderInstructions(program:Pick<CadShaderProgram,'instructions'>,integers:Uint32Array,scalars:Float32Array,firstInstruction=0){
  program.instructions.forEach(([op,a,b,c,x,y,z,w],index)=>{
    const offset=(firstInstruction+index)*8;
    integers.set([op,a,b,c],offset);
    scalars.set([x,y,z,w],offset+4);
  });
}

export function cadWriteShaderClosures(closures:readonly CadShaderClosure[],words:Uint32Array,start=0){
  closures.forEach((closure,index)=>{
    const offset=start+index*CAD_SHADER_CLOSURE_STRIDE;
    words.set([cadShaderClosureKinds[closure.kind],closure.weight],offset);
    words.set(closure.outputs,offset+2);
  });
}

export function cadWriteVolumeClosures(closures:readonly CadVolumeClosure[],words:Uint32Array,start=0){
  closures.forEach((closure,index)=>{
    const offset=start+index*CAD_VOLUME_CLOSURE_STRIDE;
    words.set([cadVolumeClosureKinds[closure.kind],closure.weight],offset);
    words.set(closure.outputs,offset+2);
  });
}
