// Mirrors the Voronoi evaluator in cad_shader_voronoi.cpp.
export const cadShaderVoronoiGlsl = `
  struct CadVoronoiSample { float distance; vec3 color; vec4 position; };
  struct CadVoronoiSite { ivec4 cell; vec4 position; highp uint seed; float score; };

  float cadVoronoiScore(vec4 point, int metric, float exponent) {
    if (metric == 0) return dot(point, point);
    vec4 d = abs(point);
    if (metric == 1) return dot(d, vec4(1.0));
    if (metric == 2) return max(max(d.x,d.y),max(d.z,d.w));
    return dot(pow(d,vec4(exponent)),vec4(1.0));
  }
  float cadVoronoiMetric(float score, int metric, float exponent) {
    if (metric == 0) return sqrt(score);
    if (metric == 3) return pow(score,1.0/exponent);
    return score;
  }
  highp uint cadVoronoiSeed(ivec4 cell) {
    return cadGraphHash(cadGraphCellKey(cell.x)*0x9e3779b9u ^ cadGraphCellKey(cell.y)*0x85ebca6bu
      ^ cadGraphCellKey(cell.z)*0xc2b2ae35u ^ cadGraphCellKey(cell.w)*0x27d4eb2fu);
  }
  float cadVoronoiRandom(highp uint seed) {
    return float(cadGraphHash(seed) >> 8u) * (1.0 / 16777215.0);
  }
  vec3 cadVoronoiColor(highp uint seed) {
    return vec3(cadVoronoiRandom(seed^0xa511e9b3u),cadVoronoiRandom(seed^0x63d83595u),cadVoronoiRandom(seed^0xd8163841u));
  }
  vec4 cadVoronoiPosition(ivec4 cell,ivec4 origin,highp uint seed,int dimensions,float randomness) {
    vec4 offset=vec4(cell-origin);
    if (randomness==0.0) return offset;
    vec4 jitter=vec4(cadVoronoiRandom(seed),dimensions>=2?cadVoronoiRandom(seed^0xb5297a4du):0.0,
      dimensions>=3?cadVoronoiRandom(seed^0x68e31da4u):0.0,dimensions==4?cadVoronoiRandom(seed^0x1b56c4e9u):0.0);
    return offset+jitter*randomness;
  }
  ivec4 cadVoronoiWindow(int dimensions,int radius) {
    return ivec4(radius,dimensions>=2?radius:0,dimensions>=3?radius:0,dimensions==4?radius:0);
  }
  CadVoronoiSample cadVoronoiLattice(vec4 p,float randomness,float smoothing,float exponent,int dimensions,int feature,int metric) {
    ivec4 origin=ivec4(floor(p));
    vec4 offset=vec4(origin), local=p-offset;
    bool smoothFeature=feature==2&&smoothing>1e-6;
    ivec4 limits=cadVoronoiWindow(dimensions,smoothFeature?2:1);
    CadVoronoiSite first=CadVoronoiSite(ivec4(0),vec4(0.0),0u,1e30), second=first;
    CadVoronoiSample blended=CadVoronoiSample(1e30,vec3(0.0),vec4(0.0));
    for (int w=-limits.w;w<=limits.w;++w) for (int z=-limits.z;z<=limits.z;++z)
      for (int y=-limits.y;y<=limits.y;++y) for (int x=-limits.x;x<=limits.x;++x) {
        ivec4 cell=origin+ivec4(x,y,z,w);
        highp uint seed=cadVoronoiSeed(cell);
        vec4 point=cadVoronoiPosition(cell,origin,seed,dimensions,randomness);
        float score=cadVoronoiScore(point-local,metric,exponent);
        if (smoothFeature) {
          float distance=cadVoronoiMetric(score,metric,exponent);
          float a=clamp(0.5+0.5*(blended.distance-distance)/smoothing,0.0,1.0);
          float h=a*a*(3.0-2.0*a);
          if (h==0.0) continue;
          blended.distance=blended.distance*(1.0-h)+distance*h-smoothing*h*(1.0-h);
          blended.color=mix(blended.color,cadVoronoiColor(seed),h);
          blended.position=mix(blended.position,point,h);
        } else if (score<first.score) {
          second=first;
          first=CadVoronoiSite(cell,point,seed,score);
        } else if (score<second.score) {
          second=CadVoronoiSite(cell,point,seed,score);
        }
      }
    if (smoothFeature) return CadVoronoiSample(max(0.0,blended.distance),blended.color,blended.position+offset);
    if (feature==3||feature==4) {
      float result=1e30;
      bool edge=feature==3;
      ivec4 center=edge?origin:first.cell;
      ivec4 nearby=cadVoronoiWindow(dimensions,1);
      for (int w=-nearby.w;w<=nearby.w;++w) for (int z=-nearby.z;z<=nearby.z;++z)
        for (int y=-nearby.y;y<=nearby.y;++y) for (int x=-nearby.x;x<=nearby.x;++x) {
          ivec4 cell=center+ivec4(x,y,z,w);
          vec4 point=cadVoronoiPosition(cell,origin,cadVoronoiSeed(cell),dimensions,randomness);
          vec4 separation=point-first.position;
          float d2=dot(separation,separation);
          if (d2>1e-8) {
            float value=edge?dot((first.position+point)*0.5-local,separation)/sqrt(d2):d2;
            result=min(result,value);
          }
        }
      return CadVoronoiSample(edge?max(0.0,result):0.5*sqrt(result),vec3(0.0),vec4(0.0));
    }
    CadVoronoiSite selected=first;
    if (feature==1) selected=second;
    return CadVoronoiSample(cadVoronoiMetric(selected.score,metric,exponent),cadVoronoiColor(selected.seed),selected.position+offset);
  }
  CadVoronoiSample cadGraphVoronoi(vec3 coordinate,vec3 domain,vec3 fractal,vec3 shape,int dimensions,int feature,int flags) {
    int metric=dimensions==1||feature>=3?0:(flags&3);
    float exponent=clamp(shape.y,0.5,32.0);
    if (metric==3&&exponent==1.0) metric=1;
    if (metric==3&&exponent==2.0) metric=0;
    vec4 p=dimensions==1?vec4(domain.y,0.0,0.0,0.0)
      :vec4(coordinate.xy,dimensions>=3?coordinate.z:0.0,dimensions==4?domain.y:0.0);
    float scale=clamp(domain.x,0.0,10000.0), randomness=clamp(domain.z,0.0,1.0), smoothing=0.5*clamp(shape.x,0.0,1.0);
    float detail=feature==4?0.0:clamp(fractal.x,0.0,15.0), roughness=clamp(fractal.y,0.0,1.0);
    float lacunarity=clamp(fractal.z,0.1,10.0);
    bool edge=feature==3;
    float weightSum=0.0,amplitude=1.0,frequency=1.0;
    CadVoronoiSample result=CadVoronoiSample(0.0,vec3(0.0),vec4(0.0));
    for (int octave=0;octave<=15;++octave) {
      float weight=amplitude*clamp(detail+1.0-float(octave),0.0,1.0);
      if (weight<=0.0) break;
      float factor=scale*frequency;
      CadVoronoiSample level=cadVoronoiLattice(clamp(p*factor,-32760.0,32760.0),randomness,smoothing,exponent,dimensions,feature,metric);
      if (edge) {
        float distance=level.distance/frequency;
        result.distance=octave==0?distance:mix(result.distance,min(result.distance,distance),weight);
      } else {
        result.distance+=level.distance*weight;
        result.color+=level.color*weight;
        if (factor>1e-6) result.position+=level.position*(weight/factor);
      }
      weightSum+=weight;
      amplitude*=roughness;
      frequency*=lacunarity;
    }
    if ((flags&4)!=0&&feature!=4) {
      float reach=0.5+0.5*randomness;
      vec4 extent=vec4(reach,dimensions>=2?reach:0.0,dimensions>=3?reach:0.0,dimensions==4?reach:0.0);
      float span=edge?reach:cadVoronoiMetric(cadVoronoiScore(extent,metric,exponent),metric,exponent)*weightSum;
      result.distance=clamp(result.distance/span,0.0,1.0);
      result.color/=weightSum;
    }
    result.position/=weightSum;
    if (dimensions==1) result.position=vec4(0.0,0.0,0.0,result.position.x);
    return result;
  }
`;
