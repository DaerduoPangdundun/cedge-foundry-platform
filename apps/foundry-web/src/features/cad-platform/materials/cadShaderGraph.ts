import {cadLightPathSockets} from './cadLightPath';
import {cadThinFilmLimits} from './cadPrincipledMaterial';

export const CAD_SHADER_NODE_LIMIT = 64;
export const CAD_SHADER_LINK_LIMIT = 192;
export const CAD_SHADER_POSITION_LIMIT = 8192;
export const CAD_SHADER_TEXTURE_LIMIT = 8;
export const CAD_SHADER_RAMP_LIMIT = 8;
export const CAD_SHADER_CLOSURE_LIMIT = 8;
export const cadVolumeLimits = {density:[0,1000], anisotropy:[-.99,.99]} as const;

export type CadShaderSocketType = 'value' | 'color' | 'vector' | 'normal' | 'shader' | 'displacement';
export type CadShaderVector = readonly [number, number, number];
export type CadShaderStop = Readonly<{position: number; color: string}>;
export const cadShaderMath = ['add','subtract','multiply','divide','minimum','maximum','less','greater'] as const;
export const cadShaderMix = ['mix','add','multiply'] as const;
export const cadWaveTypes = ['bands','rings'] as const;
export const cadWaveDirections = ['x','y','z','all'] as const;
export const cadWaveProfiles = ['sine','saw','triangle'] as const;
export const cadVoronoiDimensions = ['1d','2d','3d','4d'] as const;
export const cadVoronoiFeatures = ['f1','f2','smoothF1','distanceToEdge','nSphereRadius'] as const;
export const cadVoronoiMetrics = ['euclidean','manhattan','chebyshev','minkowski'] as const;
export const cadVoronoiLimits = {
  w:[-10000,10000], scale:[0,10000], detail:[0,15], roughness:[0,1], lacunarity:[.1,10],
  randomness:[0,1], smoothness:[0,1], exponent:[.5,32],
} as const;
export const cadBumpLimits = {strength:[0,1], distance:[0,10], filterWidth:[.0001,1]} as const;
export const cadDisplacementSpaces = ['world','object'] as const;
export const cadVectorDisplacementSpaces = ['object','tangent','world'] as const;
export const cadImageProjections = ['box','flat'] as const;
export const cadDisplacementLimits = {height:[-10000,10000],midlevel:[-10000,10000],scale:[-1000,1000],
  subdivisions:[0,6], pixels:[1,128], offscreenScale:[1,16]} as const;
export type CadDisplacementDicing = Readonly<{viewportPixels:number;renderPixels:number;offscreenScale:number}>;
export const cadDefaultDisplacementDicing: CadDisplacementDicing = {viewportPixels:12,renderPixels:6,offscreenScale:4};
type SubdivisionSettings = {subdivisions:number;dicing?:CadDisplacementDicing};
export const cadProceduralTextureLimits = {
  scale: [0, 10000],
  distortion: [0, 1000], detail: [0, 4], detailScale: [0, 10000], roughness: [0, 1], phaseOffset: [-10000, 10000],
  mortarSize: [0, 1], mortarSmooth: [0, 1], bias: [-1, 1], brickWidth: [.001, 100], rowHeight: [.001, 100],
  offset: [0, 1], squash: [.01, 10], frequency: [1, 100],
} as const;

type NodeSettings = {
  coordinate: null;
  value: {value: number};
  color: {color: string};
  image: {image: string | null; space: 'srgb' | 'linear'; projection?: typeof cadImageProjections[number]};
  combineXYZ: {x:number; y:number; z:number};
  separateXYZ: {vector:CadShaderVector};
  mapping: {offset: CadShaderVector; rotation: CadShaderVector; scale: CadShaderVector};
  noise: {scale: number; detail: number; roughness: number};
  checker: {scale: number; color1: string; color2: string};
  wave: {type: typeof cadWaveTypes[number]; direction: typeof cadWaveDirections[number]; profile: typeof cadWaveProfiles[number];
    scale: number; distortion: number; detail: number; detailScale: number; roughness: number; phaseOffset: number};
  brick: {scale: number; color1: string; color2: string; mortar: string; mortarSize: number; mortarSmooth: number;
    bias: number; brickWidth: number; rowHeight: number; offset: number; offsetFrequency: number; squash: number; squashFrequency: number};
  voronoi: {dimensions: typeof cadVoronoiDimensions[number]; feature: typeof cadVoronoiFeatures[number];
    metric: typeof cadVoronoiMetrics[number]; normalize: boolean; w: number; scale: number; detail: number;
    roughness: number; lacunarity: number; randomness: number; smoothness: number; exponent: number};
  math: {operation: typeof cadShaderMath[number]; a: number; b: number};
  mix: {operation: typeof cadShaderMix[number]; factor: number; a: string; b: string};
  ramp: {factor: number; stops: readonly CadShaderStop[]};
  normal: {strength: number};
  bump: {strength: number; distance: number; filterWidth: number; invert: boolean};
  displacement: SubdivisionSettings & {height:number;midlevel:number;scale:number;space:typeof cadDisplacementSpaces[number]};
  vectorDisplacement: SubdivisionSettings & {vector:CadShaderVector;midlevel:number;scale:number;space:typeof cadVectorDisplacementSpaces[number]};
  fresnel: {ior: number};
  lightPath: null;
  principled: null;
  diffuse: {color: string; roughness: number};
  glossy: {color: string; roughness: number};
  glass: {color: string; roughness: number; ior: number; filmThickness?:number; filmIor?:number};
  emission: {color: string; strength: number};
  transparent: {color: string};
  translucent: {color: string};
  volumeScatter: {color:string; density:number; anisotropy:number};
  volumeAbsorption: {color:string; density:number};
  principledVolume: {color:string; density:number; anisotropy:number; absorptionColor:string; emissionColor:string; emissionStrength:number};
  mixShader: {factor: number};
  addShader: null;
  output: null;
};

export type CadShaderKind = keyof NodeSettings;
export type CadShaderNode = {[Kind in CadShaderKind]: Readonly<{
  id: string; kind: Kind; x: number; y: number; settings: Readonly<NodeSettings[Kind]>;
}>}[CadShaderKind];
export type CadShaderEndpoint = Readonly<{node: string; socket: string}>;
export type CadShaderLink = Readonly<{from: CadShaderEndpoint; to: CadShaderEndpoint}>;
export type CadGraphNode = Readonly<{id:string;kind:string;x:number;y:number}>;
export type CadNodeGraph<Node extends CadGraphNode> = Readonly<{nodes:readonly Node[];links:readonly CadShaderLink[]}>;
export type CadShaderGraph = CadNodeGraph<CadShaderNode>;

// Socket order is the output order of the native shader-graph program.
export const cadShaderSurfaceSockets = {
  baseColor:'color', roughness:'value', metallic:'value', opacity:'value', normal:'normal',
  emissionColor:'color', emissionStrength:'value', transmission:'value', thickness:'value',
  coat:'value', coatRoughness:'value', sheen:'value', sheenColor:'color', sheenRoughness:'value', ior:'value',
  anisotropy:'value', anisotropyRotation:'value', tangent:'vector',
  filmThickness:'value',filmIor:'value',
} as const;
export type CadShaderSurfaceSocket = keyof typeof cadShaderSurfaceSockets;
export const cadShaderVolumeSockets = {
  color:'color', density:'value', anisotropy:'value', absorptionColor:'color', emissionColor:'color', emissionStrength:'value',
} as const;
export type CadShaderVolumeSocket = keyof typeof cadShaderVolumeSockets;

type Ports = Readonly<Record<string, CadShaderSocketType>>;
const cadShaderPorts: Record<Exclude<CadShaderKind,'voronoi'>, {input: Ports; output: Ports}> = {
  coordinate:{input:{},output:{vector:'vector',uv:'vector'}},
  value:{input:{},output:{value:'value'}},
  color:{input:{},output:{color:'color'}},
  image:{input:{vector:'vector'},output:{color:'color',alpha:'value'}},
  combineXYZ:{input:{x:'value',y:'value',z:'value'},output:{vector:'vector'}},
  separateXYZ:{input:{vector:'vector'},output:{x:'value',y:'value',z:'value'}},
  mapping:{input:{vector:'vector'},output:{vector:'vector'}},
  noise:{input:{vector:'vector',scale:'value'},output:{factor:'value'}},
  checker:{input:{vector:'vector',color1:'color',color2:'color',scale:'value'},output:{color:'color',factor:'value'}},
  wave:{input:{vector:'vector',scale:'value',distortion:'value',detail:'value',detailScale:'value',roughness:'value',phaseOffset:'value'},
    output:{color:'color',factor:'value'}},
  brick:{input:{vector:'vector',color1:'color',color2:'color',mortar:'color',scale:'value',mortarSize:'value',
    mortarSmooth:'value',bias:'value',brickWidth:'value',rowHeight:'value'},output:{color:'color',factor:'value'}},
  math:{input:{a:'value',b:'value'},output:{value:'value'}},
  mix:{input:{factor:'value',a:'color',b:'color'},output:{color:'color'}},
  ramp:{input:{factor:'value'},output:{color:'color'}},
  normal:{input:{color:'color',strength:'value'},output:{normal:'normal'}},
  bump:{input:{height:'value',normal:'normal',strength:'value',distance:'value'},output:{normal:'normal'}},
  displacement:{input:{height:'value',midlevel:'value',scale:'value',normal:'normal'},output:{displacement:'displacement'}},
  vectorDisplacement:{input:{vector:'vector',midlevel:'value',scale:'value'},output:{displacement:'displacement'}},
  fresnel:{input:{ior:'value',normal:'normal'},output:{factor:'value'}},
  lightPath:{input:{},output:cadLightPathSockets},
  principled:{input:cadShaderSurfaceSockets,output:{bsdf:'shader'}},
  diffuse:{input:{color:'color',roughness:'value',normal:'normal'},output:{bsdf:'shader'}},
  glossy:{input:{color:'color',roughness:'value',normal:'normal'},output:{bsdf:'shader'}},
  glass:{input:{color:'color',roughness:'value',ior:'value',normal:'normal',filmThickness:'value',filmIor:'value'},output:{bsdf:'shader'}},
  emission:{input:{color:'color',strength:'value'},output:{shader:'shader'}},
  transparent:{input:{color:'color'},output:{bsdf:'shader'}},
  translucent:{input:{color:'color',normal:'normal'},output:{bsdf:'shader'}},
  volumeScatter:{input:{color:'color',density:'value',anisotropy:'value'},output:{volume:'shader'}},
  volumeAbsorption:{input:{color:'color',density:'value'},output:{volume:'shader'}},
  principledVolume:{input:cadShaderVolumeSockets,output:{volume:'shader'}},
  mixShader:{input:{factor:'value',shaderA:'shader',shaderB:'shader'},output:{shader:'shader'}},
  addShader:{input:{shaderA:'shader',shaderB:'shader'},output:{shader:'shader'}},
  output:{input:{surface:'shader',volume:'shader',displacement:'displacement'},output:{}},
};

export function cadShaderPortsFor(node:CadShaderNode): {input: Ports; output: Ports} {
  if (node.kind!=='voronoi') return cadShaderPorts[node.kind];
  const {dimensions,feature,metric}=node.settings;
  const one=dimensions==='1d', hasW=one||dimensions==='4d';
  const cell=feature!=='distanceToEdge'&&feature!=='nSphereRadius';
  const input:Record<string,CadShaderSocketType>={};
  if (!one) input.vector='vector';
  if (hasW) input.w='value';
  input.scale='value';
  if (feature!=='nSphereRadius') Object.assign(input,{detail:'value',roughness:'value',lacunarity:'value'});
  if (feature==='smoothF1') input.smoothness='value';
  if (cell&&!one&&metric==='minkowski') input.exponent='value';
  input.randomness='value';
  if (!cell) return {input,output:feature==='distanceToEdge'?{distance:'value'}:{radius:'value'}};
  const output:Record<string,CadShaderSocketType>={distance:'value',color:'color'};
  if (!one) output.position='vector';
  if (hasW) output.w='value';
  return {input,output};
}

const defaults: NodeSettings = {
  coordinate:null, lightPath:null, value:{value:.5}, color:{color:'#b9c4ca'}, image:{image:null,space:'srgb'},
  mapping:{offset:[0,0,0],rotation:[0,0,0],scale:[1,1,1]}, noise:{scale:5,detail:2,roughness:.5},
  checker:{scale:5,color1:'#252525',color2:'#cccccc'},
  wave:{type:'bands',direction:'x',profile:'sine',scale:5,distortion:0,detail:2,detailScale:1,roughness:.5,phaseOffset:0},
  brick:{scale:5,color1:'#925847',color2:'#c18566',mortar:'#72716c',mortarSize:.02,mortarSmooth:.1,
    bias:0,brickWidth:.5,rowHeight:.25,offset:.5,offsetFrequency:2,squash:1,squashFrequency:2},
  voronoi:{dimensions:'3d',feature:'f1',metric:'euclidean',normalize:false,w:0,scale:5,detail:0,roughness:.5,
    lacunarity:2,randomness:1,smoothness:.5,exponent:2},
  math:{operation:'multiply',a:.5,b:2}, mix:{operation:'mix',factor:.5,a:'#4064ad',b:'#d68b58'},
  ramp:{factor:.5,stops:[{position:0,color:'#111923'},{position:1,color:'#ece7dd'}]}, normal:{strength:1}, fresnel:{ior:1.5},
  bump:{strength:1,distance:.02,filterWidth:.005,invert:false},
  displacement:{height:0,midlevel:.5,scale:.04,subdivisions:4,space:'world'},
  vectorDisplacement:{vector:[0,0,0],midlevel:0,scale:.04,subdivisions:4,space:'object'},
  combineXYZ:{x:0,y:0,z:0},separateXYZ:{vector:[0,0,0]},
  principled:null, diffuse:{color:'#cccccc',roughness:0}, glossy:{color:'#ffffff',roughness:.2}, glass:{color:'#ffffff',roughness:0,ior:1.45},
  emission:{color:'#ffffff',strength:1}, transparent:{color:'#ffffff'}, translucent:{color:'#ffffff'}, mixShader:{factor:.5}, addShader:null, output:null,
  volumeScatter:{color:'#ffffff',density:.3,anisotropy:0}, volumeAbsorption:{color:'#b9d6ed',density:1},
  principledVolume:{color:'#ffffff',density:.3,anisotropy:0,absorptionColor:'#ffffff',emissionColor:'#ffffff',emissionStrength:0},
};

const nodeId = /^[0-9a-z][0-9a-z_-]{0,63}$/u;
const imageId = /^[0-9a-f]{64}$/u;
const hexColor = /^#[0-9a-f]{6}$/iu;
const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const finite = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && value >= min && value <= max;

function readSubdivision(settings: Record<string, unknown>): SubdivisionSettings | undefined {
  const {subdivisions, dicing}=settings;
  if (!finite(subdivisions,...cadDisplacementLimits.subdivisions)||!Number.isInteger(subdivisions)) return;
  if (dicing===undefined) return {subdivisions};
  if (record(dicing)&&finite(dicing.viewportPixels,...cadDisplacementLimits.pixels)
    &&finite(dicing.renderPixels,...cadDisplacementLimits.pixels)&&finite(dicing.offscreenScale,...cadDisplacementLimits.offscreenScale)) {
    return {subdivisions,dicing:{viewportPixels:dicing.viewportPixels,renderPixels:dicing.renderPixels,offscreenScale:dicing.offscreenScale}};
  }
}
const color = (value: unknown): value is string => typeof value === 'string' && hexColor.test(value);
const has = (ports: Ports, name: string) => Object.hasOwn(ports, name);

function vector(value: unknown, limit: number): CadShaderVector | undefined {
  if (!Array.isArray(value) || value.length !== 3) return;
  const [x,y,z] = value;
  if (finite(x,-limit,limit)&&finite(y,-limit,limit)&&finite(z,-limit,limit)) return [x,y,z];
}

function rampStops(value: unknown): CadShaderStop[] | undefined {
  if (!Array.isArray(value) || value.length<2 || value.length>CAD_SHADER_RAMP_LIMIT) return;
  const result: CadShaderStop[]=[];
  for (const stop of value) {
    if (!record(stop) || !finite(stop.position,0,1) || !color(stop.color)
      || stop.position<=(result.at(-1)?.position??-1)) return;
    result.push({position:stop.position,color:stop.color.toLowerCase()});
  }
  return result;
}

export function cadReadGraphNodePosition(value: Record<string,unknown>) {
  const {id,x,y}=value;
  if (typeof id!=='string'||!nodeId.test(id)||!finite(x,-CAD_SHADER_POSITION_LIMIT,CAD_SHADER_POSITION_LIMIT)||!finite(y,-CAD_SHADER_POSITION_LIMIT,CAD_SHADER_POSITION_LIMIT)) return;
  return {id,x,y};
}

export function cadReadShaderNode(value: unknown): CadShaderNode | undefined {
  if (!record(value)) return;
  const base=cadReadGraphNodePosition(value);
  if(!base)return;
  const {kind,settings:s}=value;
  if (kind==='coordinate'||kind==='lightPath'||kind==='principled'||kind==='addShader'||kind==='output') return s===null?{...base,kind,settings:null}:undefined;
  if (!record(s)) return;
  switch(kind){
    case 'value': if(finite(s.value,-1e6,1e6))return {...base,kind,settings:{value:s.value}}; break;
    case 'color': if(color(s.color))return {...base,kind,settings:{color:s.color.toLowerCase()}}; break;
    case 'image': {
      const {image,space,projection}=s;
      if ((image===null||typeof image==='string'&&imageId.test(image))&&(space==='srgb'||space==='linear')
        &&(projection===undefined||projection==='flat'||projection==='box')) {
        return {...base,kind,settings:{image,space,...(projection?{projection}:{})}};
      }
      break;
    }
    case 'combineXYZ': {
      const {x,y,z}=s;
      if(finite(x,-1e6,1e6)&&finite(y,-1e6,1e6)&&finite(z,-1e6,1e6))return {...base,kind,settings:{x,y,z}};
      break;
    }
    case 'separateXYZ': {
      const values=vector(s.vector,1e6);
      if(values)return {...base,kind,settings:{vector:values}};
      break;
    }
    case 'mapping': {
      const offset=vector(s.offset,10000), rotation=vector(s.rotation,3600), scale=vector(s.scale,10000);
      if(offset&&rotation&&scale)return {...base,kind,settings:{offset,rotation,scale}};
      break;
    }
    case 'noise': if(finite(s.scale,0,10000)&&finite(s.detail,0,4)&&Number.isInteger(s.detail)&&finite(s.roughness,0,1))return {...base,kind,settings:{scale:s.scale,detail:s.detail,roughness:s.roughness}}; break;
    case 'checker':
      if (finite(s.scale,...cadProceduralTextureLimits.scale) && color(s.color1) && color(s.color2)) {
        return {...base,kind,settings:{scale:s.scale,color1:s.color1.toLowerCase(),color2:s.color2.toLowerCase()}};
      }
      break;
    case 'wave': {
      const type = cadWaveTypes.find(option => option === s.type);
      const direction = cadWaveDirections.find(option => option === s.direction);
      const profile = cadWaveProfiles.find(option => option === s.profile);
      const {scale,distortion,detail,detailScale,roughness,phaseOffset} = s;
      const limits = cadProceduralTextureLimits;
      if (type && direction && profile && finite(scale,...limits.scale) && finite(distortion,...limits.distortion)
        && finite(detail,...limits.detail) && finite(detailScale,...limits.detailScale) && finite(roughness,...limits.roughness)
        && finite(phaseOffset,...limits.phaseOffset)) {
        return {...base,kind,settings:{type,direction,profile,scale,distortion,detail,detailScale,roughness,phaseOffset}};
      }
      break;
    }
    case 'brick': {
      const {scale,color1,color2,mortar,mortarSize,mortarSmooth,bias,brickWidth,rowHeight,offset,offsetFrequency,squash,squashFrequency} = s;
      const limits = cadProceduralTextureLimits;
      if (finite(scale,...limits.scale) && color(color1) && color(color2) && color(mortar)
        && finite(mortarSize,...limits.mortarSize) && finite(mortarSmooth,...limits.mortarSmooth) && finite(bias,...limits.bias)
        && finite(brickWidth,...limits.brickWidth) && finite(rowHeight,...limits.rowHeight) && finite(offset,...limits.offset)
        && finite(offsetFrequency,...limits.frequency) && Number.isInteger(offsetFrequency)
        && finite(squash,...limits.squash) && finite(squashFrequency,...limits.frequency) && Number.isInteger(squashFrequency)) {
        return {...base,kind,settings:{scale,color1:color1.toLowerCase(),color2:color2.toLowerCase(),mortar:mortar.toLowerCase(),
          mortarSize,mortarSmooth,bias,brickWidth,rowHeight,offset,offsetFrequency,squash,squashFrequency}};
      }
      break;
    }
    case 'voronoi': {
      const dimensions=cadVoronoiDimensions.find(option=>option===s.dimensions);
      const feature=cadVoronoiFeatures.find(option=>option===s.feature);
      const metric=cadVoronoiMetrics.find(option=>option===s.metric);
      const {normalize,w,scale,detail,roughness,lacunarity,randomness,smoothness,exponent}=s;
      const limits=cadVoronoiLimits;
      if (dimensions&&feature&&metric&&typeof normalize==='boolean'&&finite(w,...limits.w)&&finite(scale,...limits.scale)
        &&finite(detail,...limits.detail)&&finite(roughness,...limits.roughness)&&finite(lacunarity,...limits.lacunarity)
        &&finite(randomness,...limits.randomness)&&finite(smoothness,...limits.smoothness)&&finite(exponent,...limits.exponent)) {
        return {...base,kind,settings:{dimensions,feature,metric,normalize,w,scale,detail,roughness,lacunarity,randomness,smoothness,exponent}};
      }
      break;
    }
    case 'math': {
      const operation=cadShaderMath.find(option=>option===s.operation);
      if(operation&&finite(s.a,-1e6,1e6)&&finite(s.b,-1e6,1e6))return {...base,kind,settings:{operation,a:s.a,b:s.b}};
      break;
    }
    case 'mix': {
      const operation=cadShaderMix.find(option=>option===s.operation);
      if(operation&&finite(s.factor,0,1)&&color(s.a)&&color(s.b))return {...base,kind,settings:{operation,factor:s.factor,a:s.a.toLowerCase(),b:s.b.toLowerCase()}};
      break;
    }
    case 'ramp': {
      const stops=rampStops(s.stops);
      if(stops&&finite(s.factor,0,1))return {...base,kind,settings:{factor:s.factor,stops}};
      break;
    }
    case 'normal': if(finite(s.strength,0,4))return {...base,kind,settings:{strength:s.strength}}; break;
    case 'bump': {
      const {strength,distance,filterWidth,invert}=s;
      if (finite(strength,...cadBumpLimits.strength)&&finite(distance,...cadBumpLimits.distance)
        &&finite(filterWidth,...cadBumpLimits.filterWidth)&&typeof invert==='boolean') {
        return {...base,kind,settings:{strength,distance,filterWidth,invert}};
      }
      break;
    }
    case 'displacement': {
      const {height,midlevel,scale,space}=s, subdivision=readSubdivision(s);
      if (subdivision&&finite(height,...cadDisplacementLimits.height)&&finite(midlevel,...cadDisplacementLimits.midlevel)
        &&finite(scale,...cadDisplacementLimits.scale)&&(space==='world'||space==='object')) {
        return {...base,kind,settings:{height,midlevel,scale,...subdivision,space}};
      }
      break;
    }
    case 'vectorDisplacement': {
      const {midlevel,scale,space}=s, subdivision=readSubdivision(s);
      const values=vector(s.vector,1e6);
      if (values&&subdivision&&finite(midlevel,...cadDisplacementLimits.midlevel)&&finite(scale,...cadDisplacementLimits.scale)
        &&(space==='object'||space==='tangent'||space==='world')) {
        return {...base,kind,settings:{vector:values,midlevel,scale,...subdivision,space}};
      }
      break;
    }
    case 'fresnel': if(finite(s.ior,1,4))return {...base,kind,settings:{ior:s.ior}}; break;
    case 'diffuse': case 'glossy':
      if(color(s.color)&&finite(s.roughness,0,1))return {...base,kind,settings:{color:s.color.toLowerCase(),roughness:s.roughness}};
      break;
    case 'glass': {
      const {filmThickness,filmIor}=s;
      if(color(s.color)&&finite(s.roughness,0,1)&&finite(s.ior,1,4)
        &&(filmThickness===undefined||finite(filmThickness,...cadThinFilmLimits.filmThickness))
        &&(filmIor===undefined||finite(filmIor,...cadThinFilmLimits.filmIor)))return {...base,kind,settings:{color:s.color.toLowerCase(),
        roughness:s.roughness,ior:s.ior,...(filmThickness===undefined?{}:{filmThickness}),...(filmIor===undefined?{}:{filmIor})}};
      break;
    }
    case 'emission':
      if(color(s.color)&&finite(s.strength,0,50))return {...base,kind,settings:{color:s.color.toLowerCase(),strength:s.strength}};
      break;
    case 'transparent': case 'translucent': if(color(s.color))return {...base,kind,settings:{color:s.color.toLowerCase()}}; break;
    case 'volumeScatter':
      if(color(s.color)&&finite(s.density,...cadVolumeLimits.density)&&finite(s.anisotropy,...cadVolumeLimits.anisotropy))
        return {...base,kind,settings:{color:s.color.toLowerCase(),density:s.density,anisotropy:s.anisotropy}};
      break;
    case 'volumeAbsorption':
      if(color(s.color)&&finite(s.density,...cadVolumeLimits.density))
        return {...base,kind,settings:{color:s.color.toLowerCase(),density:s.density}};
      break;
    case 'principledVolume':
      if(color(s.color)&&finite(s.density,...cadVolumeLimits.density)&&finite(s.anisotropy,...cadVolumeLimits.anisotropy)
        &&color(s.absorptionColor)&&color(s.emissionColor)&&finite(s.emissionStrength,0,50))
        return {...base,kind,settings:{color:s.color.toLowerCase(),density:s.density,anisotropy:s.anisotropy,
          absorptionColor:s.absorptionColor.toLowerCase(),emissionColor:s.emissionColor.toLowerCase(),emissionStrength:s.emissionStrength}};
      break;
    case 'mixShader': if(finite(s.factor,0,1))return {...base,kind,settings:{factor:s.factor}}; break;
  }
}

export function cadShaderSocketCompatible(from: CadShaderSocketType, to: CadShaderSocketType) {
  return from===to||from==='value'&&to==='color'||from==='color'&&(to==='value'||to==='vector')||from==='vector'&&to==='color';
}

const endpointKey = ({node,socket}: CadShaderEndpoint) => `${node}:${socket}`;
export const cadShaderLinkKey = (link: CadShaderLink) => `${endpointKey(link.from)}>${endpointKey(link.to)}`;

function endpoint(value: unknown): CadShaderEndpoint | undefined {
  if (record(value)&&typeof value.node==='string'&&typeof value.socket==='string')return {node:value.node,socket:value.socket};
}

export function cadReadNodeGraph<Node extends CadGraphNode>(value: unknown, readNode:(value:unknown)=>Node|undefined,
  portsFor:(node:Node)=>{input:Ports;output:Ports},
  accepts:(from:CadShaderSocketType,to:CadShaderSocketType,source:Node,target:Node,link:CadShaderLink)=>boolean): CadNodeGraph<Node> | null {
  if (!record(value)||!Array.isArray(value.nodes)||!Array.isArray(value.links)||value.nodes.length>CAD_SHADER_NODE_LIMIT||value.links.length>CAD_SHADER_LINK_LIMIT) return null;
  const nodes=new Map<string,Node>();
  for (const item of value.nodes) {
    const node=readNode(item);
    if (!node||nodes.has(node.id))return null;
    nodes.set(node.id,node);
  }
  if ([...nodes.values()].filter(node=>node.kind==='output').length!==1)return null;
  const ports=new Map([...nodes].map(([id,node])=>[id,portsFor(node)]));
  const links: CadShaderLink[]=[];
  const targets=new Set<string>(), edges=new Map<string,string[]>();
  for (const item of value.links) {
    if (!record(item))return null;
    const from=endpoint(item.from), to=endpoint(item.to);
    const source=from&&nodes.get(from.node), target=to&&nodes.get(to.node);
    if (!from||!to||!source||!target||targets.has(endpointKey(to)))return null;
    const outputs=ports.get(source.id)!.output, inputs=ports.get(target.id)!.input;
    if(!has(outputs,from.socket)||!has(inputs,to.socket)||!accepts(outputs[from.socket],inputs[to.socket],source,target,{from,to}))return null;
    targets.add(endpointKey(to));
    const list=edges.get(from.node)??[];
    list.push(to.node);
    edges.set(from.node,list);
    links.push({from,to});
  }
  const visiting=new Set<string>(), settled=new Set<string>();
  function acyclic(id:string):boolean {
    if(settled.has(id))return true;
    if(visiting.has(id))return false;
    visiting.add(id);
    if((edges.get(id)??[]).some(next=>!acyclic(next)))return false;
    visiting.delete(id);
    settled.add(id);
    return true;
  }
  if (![...nodes.keys()].every(acyclic))return null;
  return {nodes:[...nodes.values()],links};
}

export function cadReadShaderGraph(value: unknown): CadShaderGraph | null {
  return cadReadNodeGraph(value,cadReadShaderNode,cadShaderPortsFor,(from,to,source,target,link)=>
    cadShaderSocketCompatible(from,to)&&(target.kind!=='output'||source.kind==='mixShader'||source.kind==='addShader'||source.kind==='emission'
      ||(link.from.socket==='volume')===(link.to.socket==='volume')));
}

export function cadShaderGraphAssets(graph?: CadShaderGraph) {
  return new Set(graph?.nodes.flatMap(node=>node.kind==='image'&&node.settings.image?[node.settings.image]:[])??[]);
}

export function cadNewShaderNode(kind: CadShaderKind, x: number, y: number): CadShaderNode {
  const node=cadReadShaderNode({id:crypto.randomUUID(),kind,x,y,settings:defaults[kind]});
  if(!node)throw Error('Invalid shader node.');
  return node;
}

export function cadNewShaderGraph(): CadShaderGraph {
  const shader=cadNewShaderNode('principled',480,100), output=cadNewShaderNode('output',790,100);
  return {nodes:[shader,output],links:[{from:{node:shader.id,socket:'bsdf'},to:{node:output.id,socket:'surface'}}]};
}

export function cadNodeGraphLinks(links:readonly CadShaderLink[],link:CadShaderLink) {
  return [...links.filter(item=>endpointKey(item.to)!==endpointKey(link.to)),link];
}

export function cadLinkShaderGraph(graph: CadShaderGraph, link: CadShaderLink) {
  return cadReadShaderGraph({...graph,links:cadNodeGraphLinks(graph.links,link)});
}
export function cadUpdateShaderGraphNode(graph:CadShaderGraph,node:CadShaderNode) {
  const ports=cadShaderPortsFor(node);
  const links=graph.links.filter(({from,to})=>(from.node!==node.id||has(ports.output,from.socket))
    &&(to.node!==node.id||has(ports.input,to.socket)));
  return cadReadShaderGraph({nodes:graph.nodes.map(item=>item.id===node.id?node:item),links});
}

