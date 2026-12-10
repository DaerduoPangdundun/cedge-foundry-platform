import * as THREE from 'three';
import {cadPackIesProfiles,type CadIesProfile} from '../lighting/cadIesProfile';

export function createCadViewportIes() {
  let texture: THREE.DataTexture | null = null;
  let sources: readonly string[] = [];
  let offsets = new Map<string,number>();
  let profiles: ReadonlyMap<THREE.Light,CadIesProfile> = new Map();
  return {
    texture: () => texture,
    offset(light: THREE.Light) {
      const profile = profiles.get(light);
      return profile ? offsets.get(profile.source) ?? -1 : -1;
    },
    update(next: ReadonlyMap<THREE.Light,CadIesProfile>) {
      profiles = next;
      const nextSources = [...new Set([...next.values()].map(profile => profile.source))];
      if (sources.length === nextSources.length && nextSources.every((source,index) => source === sources[index])) return;
      sources = nextSources;
      const packet = cadPackIesProfiles(next.values());
      offsets = packet.offsets;
      texture?.dispose();
      texture = null;
      if (!packet.words.length) return;
      const width = Math.min(2048,packet.words.length), height = Math.ceil(packet.words.length / width);
      const data = new Float32Array(width * height);
      data.set(packet.words);
      texture = new THREE.DataTexture(data,width,height,THREE.RedFormat,THREE.FloatType);
      texture.name = 'CAD IES photometry';
      texture.needsUpdate = true;
    },
    dispose() {
      texture?.dispose();
      texture = null;
      offsets.clear();
      sources = [];
      profiles = new Map();
    },
  };
}

export type CadViewportIes = ReturnType<typeof createCadViewportIes>;

// The grid, source-local axes, boundary folds and cell interpolation match cad_trace_ies.h.
export const cadIesSamplingGlsl = `
  uniform highp sampler2D cadIesTexels;

  float cadIesWord(int word) {
    int width = textureSize(cadIesTexels,0).x;
    return texelFetch(cadIesTexels,ivec2(word % width,word / width),0).r;
  }

  ivec2 cadIesInterval(int offset,int count,float angle) {
    int low = 0, high = count - 1;
    for (int step = 0; step < 10; ++step) {
      if (high - low <= 1) break;
      int mid = (low + high) / 2;
      if (cadIesWord(offset + mid) <= angle) low = mid;
      else high = mid;
    }
    return ivec2(low,high);
  }

  float cadIesWeight(int offset,ivec2 interval,float angle) {
    if (interval.x == interval.y) return 0.0;
    float start = cadIesWord(offset + interval.x);
    return clamp((angle - start) / (cadIesWord(offset + interval.y) - start),0.0,1.0);
  }

  float cadIesAngle(float y,float x) {
    return abs(x) > 1e-12 ? degrees(atan(y,x)) : 90.0 * sign(y);
  }

  float cadIesGain(int offset,vec4 inverseRotation,vec3 worldOutgoing) {
    if (offset < 0) return 1.0;
    vec3 chain = 2.0 * cross(inverseRotation.xyz,worldOutgoing);
    vec3 outgoing = worldOutgoing + inverseRotation.w * chain + cross(inverseRotation.xyz,chain);
    float lateral = length(outgoing.xy);
    float polar = cadIesAngle(lateral,-outgoing.z);
    float azimuth = lateral > 1e-7 ? cadIesAngle(outgoing.y,outgoing.x) : 0.0;
    if (azimuth < 0.0) azimuth += 360.0;
    int h = int(cadIesWord(offset)), v = int(cadIesWord(offset + 1));
    int type = int(cadIesWord(offset + 2));
    int horizontal = offset + 3, vertical = horizontal + h, samples = vertical + v;
    float first = cadIesWord(horizontal), last = cadIesWord(horizontal + h - 1);
    float bottom = cadIesWord(vertical), top = cadIesWord(vertical + v - 1);
    float a = azimuth, b = polar;
    if (type == 1) {
      if (first == 90.0 && last == 270.0) {
        if (a < 90.0) a = 180.0 - a;
        if (a > 270.0) a = 540.0 - a;
      } else if (last == 90.0 || last == 180.0) {
        a = min(a,360.0 - a);
        if (last == 90.0) a = min(a,180.0 - a);
      }
    } else if (type == 2) {
      a = polar - 90.0;
      b = azimuth - 90.0;
      if (first == 0.0) a = abs(a);
      if (bottom == 0.0) b = abs(b);
    } else {
      a = 180.0 - azimuth;
      b = polar - 90.0;
      if (first == 0.0) a = abs(a);
    }
    if ((h > 1 && (a < first - 1e-4 || a > last + 1e-4)) || b < bottom - 1e-4 || b > top + 1e-4) return 0.0;
    ivec2 x = cadIesInterval(horizontal,h,a), y = cadIesInterval(vertical,v,b);
    float wy = cadIesWeight(vertical,y,b);
    float left = mix(cadIesWord(samples + x.x * v + y.x),cadIesWord(samples + x.x * v + y.y),wy);
    float right = mix(cadIesWord(samples + x.y * v + y.x),cadIesWord(samples + x.y * v + y.y),wy);
    return mix(left,right,cadIesWeight(horizontal,x,a));
  }
`;
