import {CAD_SHADER_ABSENT,CadShaderOp,cadShaderOutputOrder,type CadShaderProgram} from '../materials/cadShaderProgram';
import type {CadShaderSurfaceSocket} from '../materials/cadShaderGraph';
import {cadLightPathIndex} from '../materials/cadLightPath';
import {cadShaderVoronoiGlsl} from './cadShaderVoronoiGlsl';

// These expressions mirror the native register evaluator. Only validated instructions generate GLSL.
const helpers = (sample: string) => `
  vec4 cadGraphSample(sampler2D image, vec3 p, vec3 weights) {
    return ${sample}(image,p.yz)*weights.x + ${sample}(image,p.xz)*weights.y + ${sample}(image,p.xy)*weights.z;
  }
  vec4 cadGraphFlatSample(sampler2D image, vec2 uv) { return ${sample}(image,uv); }
  vec2 cadGraphSurfaceUV(vec3 p, vec3 normal) {
    vec3 n = abs(normal);
    if (n.x >= n.y && n.x >= n.z) return p.yz;
    return n.y >= n.z ? p.xz : p.xy;
  }
  int cadGraphCell(int value) { int r = abs(value) % 61; return value < 0 && r != 0 ? 61 - r : r; }
  float cadGraphLattice(ivec3 p) {
    int index = cadGraphCell(p.x) + 61*cadGraphCell(p.y) + 3721*cadGraphCell(p.z);
    int seed = (index*97 + 29) % 251;
    return float((seed*seed*19 + 17) % 251)/250.0;
  }
  float cadGraphValueNoise(vec3 position) {
    ivec3 i = ivec3(floor(position));
    vec3 f = fract(position);
    f = f*f*(3.0-2.0*f);
    float z0 = mix(mix(cadGraphLattice(i),cadGraphLattice(i+ivec3(1,0,0)),f.x),
      mix(cadGraphLattice(i+ivec3(0,1,0)),cadGraphLattice(i+ivec3(1,1,0)),f.x),f.y);
    float z1 = mix(mix(cadGraphLattice(i+ivec3(0,0,1)),cadGraphLattice(i+ivec3(1,0,1)),f.x),
      mix(cadGraphLattice(i+ivec3(0,1,1)),cadGraphLattice(i+ivec3(1,1,1)),f.x),f.y);
    return mix(z0,z1,f.z);
  }
  vec3 cadGraphScaledPosition(vec3 position, float scale) {
    return clamp(position * clamp(scale, 0.0, 10000.0), -32760.0, 32760.0);
  }
  float cadGraphNoise(vec3 position,float scale,float detail,float roughness) {
    vec3 p=cadGraphScaledPosition(position, scale);
    float amplitude=1.0, sum=0.0, weight=0.0;
    for(int octave=0;octave<=4;++octave){
      float blend=clamp(detail+1.0-float(octave),0.0,1.0);
      if(blend==0.0)break;
      float contribution=amplitude*blend;
      sum+=cadGraphValueNoise(p)*contribution;
      weight+=contribution;
      p=p*2.0+vec3(11.5,17.25,5.75);
      amplitude*=roughness;
    }
    return sum/weight;
  }
  float cadGraphChecker(vec3 position, float scale) {
    // Keep a planar CAD face on the same side of a cell boundary despite interpolation error.
    vec3 cells = floor(cadGraphScaledPosition(position, scale) + 1e-5);
    return mod(cells.x + cells.y + cells.z, 2.0);
  }
  float cadGraphWave(vec3 position, vec3 controls, vec3 noiseControls, int type, int direction, int profile) {
    vec3 p = cadGraphScaledPosition(position, controls.x);
    float distance = p[min(direction, 2)];
    if (type == 1) {
      vec3 radial = vec3(direction == 0 ? 0.0 : p.x, direction == 1 ? 0.0 : p.y, direction == 2 ? 0.0 : p.z);
      distance = length(radial);
    } else if (direction == 3) {
      distance = (p.x + p.y + p.z) * 0.5773502691896258;
    }
    float phase = distance * 20.0 + clamp(controls.z,-10000.0,10000.0);
    float distortion = clamp(controls.y,0.0,1000.0);
    if (distortion > 0.0) {
      float modulation = cadGraphNoise(p, noiseControls.y, clamp(noiseControls.x,0.0,4.0), clamp(noiseControls.z,0.0,1.0));
      phase += distortion * (2.0 * modulation - 1.0);
    }
    float cycle = fract(phase * 0.15915494309189535);
    if (profile == 1) return cycle;
    if (profile == 2) return 1.0 - abs(2.0 * cycle - 1.0);
    return clamp(0.5 - 0.5 * cos(cycle * 6.283185307179586), 0.0, 1.0);
  }
  highp uint cadGraphCellKey(int value) {
    return uint(abs(value)) * 2u + (value < 0 ? 1u : 0u);
  }
  highp uint cadGraphHash(highp uint value) {
    value ^= value >> 16u;
    value *= 0x7feb352du;
    value ^= value >> 15u;
    value *= 0x846ca68bu;
    return value ^ (value >> 16u);
  }
  vec4 cadGraphBrick(vec3 position, vec3 dimensions, vec3 joint, float offset, int offsetFrequency, float squash, int squashFrequency) {
    vec3 p = cadGraphScaledPosition(position, dimensions.x);
    float height = clamp(dimensions.z, 0.001, 100.0);
    float y = p.y / height;
    int row = int(floor(y));
    float width = max(0.001, clamp(dimensions.y, 0.001, 100.0) * (abs(row) % squashFrequency == 0 ? squash : 1.0));
    float x = p.x / width + (abs(row) % offsetFrequency == 0 ? offset : 0.0);
    int column = int(floor(x));
    vec2 local = fract(vec2(x,y));
    float edge = min(min(local.x,1.0-local.x)*width, min(local.y,1.0-local.y)*height);
    float size = clamp(joint.x,0.0,1.0);
    float softness = size * clamp(joint.y,0.0,1.0);
    float blend = clamp(1.0 + (edge - size) / max(softness, 1e-8), 0.0, 1.0);
    float mortar = softness > 1e-8 ? 1.0 - blend*blend*(3.0-2.0*blend) : (edge < size ? 1.0 : 0.0);
    highp uint seed = cadGraphCellKey(column) * 0x9e3779b9u ^ cadGraphCellKey(row) * 0x85ebca6bu;
    float variation = float(cadGraphHash(seed) >> 8u) * (1.0 / 16777215.0);
    return vec4(mortar, clamp(variation + clamp(joint.z,-1.0,1.0),0.0,1.0), 0.0, 1.0);
  }
  vec3 cadGraphRotate(vec3 p,int axis,float cosine,float sine){
    if(axis==0)return vec3(p.x,cosine*p.y-sine*p.z,sine*p.y+cosine*p.z);
    if(axis==1)return vec3(cosine*p.x+sine*p.z,p.y,-sine*p.x+cosine*p.z);
    return vec3(cosine*p.x-sine*p.y,sine*p.x+cosine*p.y,p.z);
  }
  vec3 cadGraphNormal(vec3 encoded,float strength,vec3 weights){
    vec3 n=encoded*2.0-1.0;
    vec2 slope=n.xy*clamp(strength,0.0,4.0)/max(n.z,0.2);
    return vec3(slope.x*(weights.y+weights.z),slope.x*weights.x+slope.y*weights.z,slope.y*(weights.x+weights.y));
  }
  vec4 cadGraphBound(vec4 value){return clamp(value,vec4(-1000000.0,-1000000.0,-1000000.0,0.0),vec4(1000000.0,1000000.0,1000000.0,1.0));}
  vec3 cadGraphPerturb(vec3 normal, vec3 slope) {
    return normalize(normal+slope-normal*dot(normal,slope));
  }
  mat3 cadGraphBumpBasis(vec3 normal) {
    vec3 axis=abs(normal.z)<0.99?vec3(0.0,0.0,1.0):vec3(1.0,0.0,0.0);
    vec3 tangent=normalize(cross(axis,normal));
    return mat3(tangent,cross(normal,tangent),normal);
  }
  vec4 cadGraphBump(vec3 heights,vec3 base,vec3 controls,mat3 basis,float filterWidth,bool invert) {
    float strength=clamp(controls.x,0.0,1.0),distance=clamp(controls.y,0.0,10.0);
    if (strength==0.0||distance==0.0||(heights.x==heights.y&&heights.x==heights.z)) return vec4(base,0.0);
    float factor=(invert?distance:-distance)/filterWidth;
    vec3 normal=basis[2],tangent=base-normal*dot(normal,base);
    vec3 relief=basis*vec3((heights.yz-heights.xx)*factor,0.0);
    if (strength==1.0) return vec4(tangent+relief,0.0);
    vec3 blended=mix(normalize(normal+tangent),normalize(normal+tangent+relief),strength);
    return vec4(blended/max(1e-6,dot(normal,blended))-normal,0.0);
  }
  float cadGraphFresnel(vec3 viewNormal, vec3 view, float ior, bool front) {
    float cosine=clamp(dot(viewNormal,view),0.0,1.0);
    ior=clamp(ior,1.0,4.0);
    float eta=front?1.0/ior:ior;
    if (eta==1.0) return 0.0;
    float sinTransmitted=eta*eta*(1.0-cosine*cosine);
    if (sinTransmitted>=1.0) return 1.0;
    float transmitted=sqrt(1.0-sinTransmitted);
    float rs=(eta*cosine-transmitted)/max(1e-7,eta*cosine+transmitted);
    float rp=(cosine-eta*transmitted)/max(1e-7,cosine+eta*transmitted);
    return 0.5*(rs*rs+rp*rp);
  }
`;

const register=(index:number)=>`cadGraph_${index}`;
const voronoi=(index:number)=>`cadVoronoi_${index}`;
const float=(value:number)=>Math.fround(value).toPrecision(9);
const scalar=(value:string)=>`vec4(vec3(${value}),1.0)`;
const fresnelInputs=`
  vec3 cadGraphView=isOrthographic?vec3(0.0,0.0,1.0):normalize(vViewPosition);
  #ifdef FLAT_SHADED
    vec3 cadGraphGeomNormal=normalize(cross(dFdx(vViewPosition),dFdy(vViewPosition)));
  #else
    vec3 cadGraphGeomNormal=normalize(vNormal)*(gl_FrontFacing?1.0:-1.0);
  #endif
`;

export type CadShaderGlslValues = Partial<Record<CadShaderSurfaceSocket,string>>;
const outputValues=(outputs:readonly number[])=>Object.fromEntries(cadShaderOutputOrder.flatMap((socket,index)=>
  outputs[index]===CAD_SHADER_ABSENT?[]:[[socket,register(outputs[index])]],
)) as CadShaderGlslValues;

export function cadShaderGraphGlsl(program: CadShaderProgram, present: readonly boolean[],
  volume?: {registers: ReadonlySet<number>; samplers: readonly (string | undefined)[]; needsVoronoi:boolean}) {
  const uniforms=volume?'':program.textures.map((_,index)=>present[index]?`uniform sampler2D cadGraphImage_${index};`:'').join('\n');
  const normal=volume?'cadGraphGeomNormal':'normalize(transpose(mat3(viewMatrix))*cadGraphGeomNormal)';
  const declarations=program.instructions.map(([op,a,b,c,x,y,z,w],index)=>{
    if(volume&&!volume.registers.has(index))return '';
    const A=register(a),B=register(b),C=register(c);
    let expression:string;
    switch(op){
      case CadShaderOp.constant: expression=`vec4(${float(x)},${float(y)},${float(z)},${float(w)})`;break;
      case CadShaderOp.coordinate: expression='vec4(cadPosition,0.0)';break;
      case CadShaderOp.lightPath: {
        if(a===cadLightPathIndex.rayLength&&!volume)expression=scalar('isOrthographic?vViewPosition.z:length(vViewPosition)');
        else expression=scalar(a===cadLightPathIndex.isCamera?(volume?'float(cadCameraPath)':'1.0'):'0.0');
        break;
      }
      case CadShaderOp.image: {
        const sampler=volume?.samplers[b]??`cadGraphImage_${b}`;
        expression=present[b]?(x===1?`cadGraphFlatSample(${sampler},${A}.xy)`:`cadGraphSample(${sampler},${A}.xyz,cadWeights)`):'vec4(1.0,0.0,1.0,1.0)';
        break;
      }
      case CadShaderOp.surfaceUV: expression=`vec4(cadGraphSurfaceUV(${A}.xyz,${normal}),0.0,0.0)`;break;
      case CadShaderOp.alpha: expression=scalar(`${A}.w`);break;
      case CadShaderOp.luminance: expression=scalar(`dot(${A}.rgb,vec3(0.2126,0.7152,0.0722))`);break;
      case CadShaderOp.add: expression=`vec4(${A}.xyz+${B}.xyz,1.0)`;break;
      case CadShaderOp.subtract: expression=`vec4(${A}.xyz-${B}.xyz,1.0)`;break;
      case CadShaderOp.multiply: expression=`vec4(${A}.xyz*${B}.xyz,1.0)`;break;
      case CadShaderOp.divide: expression=scalar(`abs(${B}.x)<0.000001?0.0:${A}.x/${B}.x`);break;
      case CadShaderOp.minimum: expression=scalar(`min(${A}.x,${B}.x)`);break;
      case CadShaderOp.maximum: expression=scalar(`max(${A}.x,${B}.x)`);break;
      case CadShaderOp.less: expression=scalar(`${A}.x<${B}.x?1.0:0.0`);break;
      case CadShaderOp.greater: expression=scalar(`${A}.x>${B}.x?1.0:0.0`);break;
      case CadShaderOp.mix: expression=`mix(${A},${B},clamp(${C}.x,0.0,1.0))`;break;
      case CadShaderOp.ramp: expression=`mix(${A},${B},clamp((${C}.x-${float(x)})/${float(y)},0.0,1.0))`;break;
      case CadShaderOp.noise: expression=scalar(`cadGraphNoise(${A}.xyz,${B}.x,${float(c)},${float(x)})`);break;
      case CadShaderOp.rotate: expression=`vec4(cadGraphRotate(${A}.xyz,${b},${float(x)},${float(y)}),${A}.w)`;break;
      case CadShaderOp.normal: expression=`vec4(cadGraphNormal(${A}.rgb,${B}.x,cadWeights),0.0)`;break;
      case CadShaderOp.saturate: expression=scalar(`clamp(${A}.x,0.0,1.0)`);break;
      case CadShaderOp.combine: expression=`vec4(${A}.x,${B}.x,${C}.x,1.0)`;break;
      case CadShaderOp.component: expression=scalar(`${A}[${b}]`);break;
      case CadShaderOp.checker: expression=scalar(`cadGraphChecker(${A}.xyz,${B}.x)`);break;
      case CadShaderOp.wave: expression=scalar(`cadGraphWave(${A}.xyz,${B}.xyz,${C}.xyz,${x},${y},${z})`);break;
      case CadShaderOp.brick: expression=`cadGraphBrick(${A}.xyz,${B}.xyz,${C}.xyz,${float(x)},${y},${float(z)},${w})`;break;
      case CadShaderOp.voronoi: {
        const result=voronoi(index);
        const argumentsList=`${A}.xyz,${B}.xyz,${C}.xyz,${register(x)}.xyz,${y},${z},${w}`;
        return `CadVoronoiSample ${result}=cadGraphVoronoi(${argumentsList});
          vec4 ${register(index)}=cadGraphBound(${scalar(`${result}.distance`)});`;
      }
      case CadShaderOp.voronoiOutput: {
        const result=voronoi(a);
        expression=b===0?`vec4(${result}.color,1.0)`:b===1?`vec4(${result}.position.xyz,0.0)`:scalar(`${result}.position.w`);
        break;
      }
      case CadShaderOp.bumpCoordinate:
        expression=`vec4(cadPosition+cadGraphBasis*vec3(${float(x)},${float(y)},0.0)/cadRepeat,0.0)`;break;
      case CadShaderOp.bump:
        expression=`cadGraphBump(${A}.xyz,${B}.xyz,${C}.xyz,cadGraphBasis,${float(x)},${y===1?'true':'false'})`;break;
      case CadShaderOp.fresnel: {
        const normal=b===CAD_SHADER_ABSENT?'cadGraphGeomNormal':`cadGraphPerturb(cadGraphGeomNormal,${volume?'':'mat3(viewMatrix)*'}${B}.xyz)`;
        expression=scalar(`cadGraphFresnel(${normal},cadGraphView,${A}.x,${volume?'true':'gl_FrontFacing'})`);break;
      }
      default: throw Error('Unsupported material shader instruction.');
    }
    return `vec4 ${register(index)}=cadGraphBound(${expression});`;
  }).join('\n');
  const uses=(operation:number)=>program.instructions.some(([op],index)=>op===operation&&(!volume||volume.registers.has(index)));
  const needsBasis=uses(CadShaderOp.bump)||uses(CadShaderOp.bumpCoordinate);
  const setup=!volume&&(needsBasis||uses(CadShaderOp.fresnel)||uses(CadShaderOp.surfaceUV))?fresnelInputs:'';
  const basis=needsBasis?`mat3 cadGraphBasis=cadGraphBumpBasis(${normal});`:'';
  const closures=program.closures?.map(({kind,weight,outputs})=>({kind,weight:`${register(weight)}.x`,values:outputValues(outputs)}));
  // Volume samples can diverge between neighboring fragments during the ray march.
  const sampling=volume?'cadGraphTexel':'texture2D';
  const explicitLod=volume?'vec4 cadGraphTexel(sampler2D image,vec2 uv){return textureLod(image,uv,0.0);}':'';
  const cellNoise=(volume?.needsVoronoi??uses(CadShaderOp.voronoi))?cadShaderVoronoiGlsl:'';
  return {declarations:`${setup}\n${basis}\n${declarations}`, common:`${uniforms}\n${explicitLod}\n${helpers(sampling)}\n${cellNoise}`,
    values:outputValues(program.outputs), closures};
}
