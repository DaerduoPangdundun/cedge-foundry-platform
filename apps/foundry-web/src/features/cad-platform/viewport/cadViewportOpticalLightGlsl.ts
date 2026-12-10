import {cadIesSamplingGlsl} from './cadViewportIes';

/** Shared by surface lighting and the volume ray march. */
export const cadOpticalSamplingGlsl = `
  float cadSourceCap(float sinHalf) {
    float sq = clamp(sinHalf * sinHalf, 0.0, 1.0);
    return sq / (1.0 + sqrt(1.0 - sq));
  }

  vec3 cadSourceTangent(vec3 axis) {
    vec3 reference = abs(axis.z) < 0.99 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
    return normalize(cross(reference, axis));
  }

  float cadOpticalPhase(float depthSeed) {
    uvec2 pixel = uvec2(gl_FragCoord.xy);
    uint seed = pixel.x * 0x9e3779b9u ^ pixel.y * 0x85ebca6bu ^ floatBitsToUint(floor(depthSeed * 48.0));
    seed = (seed ^ (seed >> 16u)) * 0x7feb352du;
    seed = (seed ^ (seed >> 15u)) * 0x846ca68bu;
    return float((seed ^ (seed >> 16u)) >> 8u) * (6.28318531 / 16777216.0);
  }

  vec2 cadOpticalDiscSample(int index, int count, float phase) {
    float angle = float(index) * 2.39996323 + phase;
    float radius = sqrt(float(index) / float(count - 1));
    return vec2(cos(angle), sin(angle)) * radius;
  }

  vec3 cadSourceDirection(vec3 axis, float extent, int index, int count) {
    float sag = extent * ((float(index) + 0.5) / float(count));
    float angle = float(index) * 2.39996323;
    vec3 tangent = cadSourceTangent(axis);
    vec3 radial = cos(angle) * tangent + sin(angle) * cross(axis, tangent);
    return normalize(axis * (1.0 - sag) + radial * sqrt(max(0.0, sag * (2.0 - sag))));
  }
`;

// Estimate the distance to the blocker from depth comparisons. Reusing the viewport's
// hardware depth maps keeps the linked casters and the shadow projection identical.
export const cadOpticalPenumbraGlsl = (blockers = 9, filter = 13, refinements = 7) => `
  const int cadBlockerSamples = ${blockers};
  const int cadFilterSamples = ${filter};
  const int cadBlockerRefinements = ${refinements};

  float cadOpticalProjectDepth(float z, vec2 planes, bool orthographic) {
    float extent = planes.y - planes.x;
    return orthographic ? (z - planes.x) / extent : planes.y * (z - planes.x) / (z * extent);
  }

  float cadOpticalLinearDepth(float depth, vec2 planes, bool orthographic) {
    return orthographic ? mix(planes.x, planes.y, depth) : planes.x * planes.y / mix(planes.y, planes.x, depth);
  }

  bool cadInsideShadowUv(vec2 uv) {
    return all(greaterThanEqual(uv, vec2(0.0))) && all(lessThanEqual(uv, vec2(1.0)));
  }

  vec3 cadPointReceiver(vec3 position) {
    vec3 plane = cross(dFdx(position), dFdy(position));
    return dot(plane, plane) > 1e-24 ? normalize(plane) : vec3(0.0);
  }

  vec3 cadPlanarReceiver(vec4 coordinate) {
    return cadPointReceiver(coordinate.xyz / max(1e-12, coordinate.w));
  }

  float cadReceiverDepth(vec3 center, vec2 uv, vec3 receiverPlane) {
    if (abs(receiverPlane.z) < 0.001) return center.z;
    return center.z - dot(receiverPlane.xy, uv - center.xy) / receiverPlane.z;
  }

  vec2 cadShadowTexel(vec2 uv, vec2 mapSize) {
    return (clamp(floor(uv * mapSize), vec2(0.0), mapSize - 1.0) + 0.5) / mapSize;
  }

  float cadPlanarTap(highp sampler2DShadow map, vec2 uv, vec3 receiver, vec3 plane, float bias) {
    float depth = cadReceiverDepth(receiver, uv, plane) + bias;
    return cadInsideShadowUv(uv) && depth > 0.0 && depth < 1.0 ? texture(map, vec3(uv, depth)) : 1.0;
  }

  float cadPlanarContact(highp sampler2DShadow map, vec2 mapSize, vec3 uvz, vec3 plane, float bias) {
    vec2 pixel = uvz.xy * mapSize - 0.5;
    vec2 base = floor(pixel);
    vec2 blend = fract(pixel);
    float a = cadPlanarTap(map, (base + vec2(0.5, 0.5)) / mapSize, uvz, plane, bias);
    float b = cadPlanarTap(map, (base + vec2(1.5, 0.5)) / mapSize, uvz, plane, bias);
    float c = cadPlanarTap(map, (base + vec2(0.5, 1.5)) / mapSize, uvz, plane, bias);
    float d = cadPlanarTap(map, (base + vec2(1.5, 1.5)) / mapSize, uvz, plane, bias);
    return mix(mix(a, b, blend.x), mix(c, d, blend.x), blend.y);
  }

  float cadPlanarPenumbra(highp sampler2DShadow map, vec2 mapSize, float strength, float bias,
    vec4 coordinate, vec4 profile, bool orthographic, vec3 receiverPlane) {
    if (coordinate.w <= 0.0) return 1.0;
    vec3 uvz = coordinate.xyz / coordinate.w;
    if (!cadInsideShadowUv(uvz.xy) || uvz.z <= 0.0 || uvz.z >= 1.0) return 1.0;
    float receiver = cadOpticalLinearDepth(uvz.z, profile.yz, orthographic);
    float phase = cadOpticalPhase(dot(receiverPlane, receiverPlane) > 0.5 ? 0.0 : receiver);
    float compareDepth = uvz.z + bias;
    float size = profile.x;
    if (orthographic) size /= sqrt(max(0.0001, 1.0 - size * size));
    float pixel = 1.0 / mapSize.x;
    float search = orthographic ? size * (receiver - profile.y) * profile.w * 0.6
      : 1.7 * size * profile.w / receiver;
    search = clamp(search, pixel, 0.26);
    float depthSum = 0.0;
    float blockers = 0.0;
    for (int sampleIndex = 0; sampleIndex < cadBlockerSamples; ++sampleIndex) {
      vec2 uv = uvz.xy + search * cadOpticalDiscSample(sampleIndex, cadBlockerSamples, phase);
      if (!cadInsideShadowUv(uv)) continue;
      uv = cadShadowTexel(uv, mapSize);
      float sampleDepth = cadReceiverDepth(uvz, uv, receiverPlane) + bias;
      if (sampleDepth <= 0.0 || sampleDepth >= 1.0 || texture(map, vec3(uv, sampleDepth)) >= 0.5) continue;
      // The offset must contain an occluder nearer than the original receiver.
      if (texture(map, vec3(uv, compareDepth)) >= 0.5) continue;
      float low = profile.y, high = receiver;
      for (int pass = 0; pass < cadBlockerRefinements; ++pass) {
        float middle = (low + high) * 0.5;
        if (texture(map, vec3(uv, cadOpticalProjectDepth(middle, profile.yz, orthographic))) < 0.5) high = middle;
        else low = middle;
      }
      depthSum += (low + high) * 0.5;
      blockers += 1.0;
    }
    if (blockers < 0.5) return mix(1.0, cadPlanarContact(map, mapSize, uvz, receiverPlane, bias), strength);
    float blocker = depthSum / blockers;
    float radius = size * max(0.0, receiver - blocker) * profile.w;
    if (!orthographic) radius /= max(1e-8, receiver * blocker);
    radius = clamp(radius, pixel, 0.42);
    float visibility = 0.0;
    for (int sampleIndex = 0; sampleIndex < cadFilterSamples; ++sampleIndex) {
      vec2 uv = uvz.xy + radius * cadOpticalDiscSample(sampleIndex, cadFilterSamples, phase);
      visibility += cadInsideShadowUv(uv) ? cadPlanarTap(map, cadShadowTexel(uv,mapSize), uvz, receiverPlane, bias) : 1.0;
    }
    return mix(1.0, visibility / float(cadFilterSamples), strength);
  }

  float cadCubeProjection(vec3 direction) {
    vec3 spans = abs(direction);
    return max(spans.x, max(spans.y, spans.z));
  }

  vec3 cadNearestCubeDirection(vec3 direction, float mapSize) {
    vec3 n = direction / cadCubeProjection(direction);
    vec3 snapped = (floor((0.5 + 0.5 * n) * mapSize) + 0.5) * (2.0 / mapSize) - 1.0;
    return normalize(mix(snapped, n, greaterThanEqual(abs(n), vec3(0.999999))));
  }

  float cadReceiverRadial(vec3 fromLamp, vec3 direction, vec3 receiverPlane) {
    float facing = dot(receiverPlane, direction);
    float originDistance = dot(receiverPlane, fromLamp);
    if (abs(facing) < 0.001 || originDistance * facing <= 0.0) return length(fromLamp);
    return originDistance / facing;
  }

  float cadPointPenumbra(highp samplerCubeShadow map, float mapSize, float strength, float bias,
    vec3 toReceiver, vec4 profile, vec3 receiverPlane) {
    float receiver = length(toReceiver);
    if (receiver <= 0.000001) return 1.0;
    float phase = cadOpticalPhase(dot(receiverPlane, receiverPlane) > 0.5 ? 0.0 : receiver);
    vec3 axis = toReceiver / receiver;
    float forwardDepth = receiver * cadCubeProjection(axis);
    if (forwardDepth <= profile.y || forwardDepth >= profile.z) return 1.0;
    vec3 x = cadSourceTangent(axis), y = cross(axis, x);
    float minimum = 1.0 / mapSize;
    float search = clamp(1.7 * profile.x / receiver, minimum, 1.1);
    float depthSum = 0.0;
    float blockers = 0.0;
    for (int sampleIndex = 0; sampleIndex < cadBlockerSamples; ++sampleIndex) {
      vec2 offset = search * cadOpticalDiscSample(sampleIndex, cadBlockerSamples, phase);
      vec3 direction = cadNearestCubeDirection(axis + x * offset.x + y * offset.y, mapSize);
      float scale = cadCubeProjection(direction);
      float surface = min(receiver, cadReceiverRadial(toReceiver, direction, receiverPlane));
      float depth = surface * scale;
      if (depth <= profile.y || depth >= profile.z) continue;
      float compareDepth = cadOpticalProjectDepth(depth, profile.yz, false) + bias;
      if (texture(map, vec4(direction, compareDepth)) >= 0.5) continue;
      float low = profile.y / scale, high = surface;
      for (int pass = 0; pass < cadBlockerRefinements; ++pass) {
        float middle = (low + high) * 0.5;
        if (texture(map, vec4(direction, cadOpticalProjectDepth(middle * scale, profile.yz, false))) < 0.5) high = middle;
        else low = middle;
      }
      depthSum += (low + high) * 0.5;
      blockers += 1.0;
    }
    if (blockers < 0.5) return mix(1.0, texture(map, vec4(axis, cadOpticalProjectDepth(forwardDepth, profile.yz, false) + bias)), strength);
    float blocker = depthSum / blockers;
    float radius = clamp(profile.x * max(0.0, receiver - blocker) / (receiver * max(blocker, 0.000001)), minimum, 1.5);
    float visibility = 0.0;
    for (int sampleIndex = 0; sampleIndex < cadFilterSamples; ++sampleIndex) {
      vec2 offset = radius * cadOpticalDiscSample(sampleIndex, cadFilterSamples, phase);
      vec3 direction = cadNearestCubeDirection(axis + x * offset.x + y * offset.y, mapSize);
      float depth = cadReceiverRadial(toReceiver, direction, receiverPlane) * cadCubeProjection(direction);
      visibility += (depth <= profile.y || depth >= profile.z) ? 1.0
        : texture(map, vec4(direction, cadOpticalProjectDepth(depth, profile.yz, false) + bias));
    }
    return mix(1.0, visibility / float(cadFilterSamples), strength);
  }
`;

const lightKinds = [
  {name:'Point', define:'NUM_POINT_LIGHTS', shadowMap:'pointShadowMap', shadowCall:'getPointShadow', local:'pointLight'},
  {name:'Spot', define:'NUM_SPOT_LIGHTS', shadowMap:'spotShadowMap', shadowCall:'getShadow', local:'spotLight'},
  {name:'Sun', define:'NUM_DIR_LIGHTS', shadowMap:'directionalShadowMap', shadowCall:'getShadow', local:'directionalLight'},
] as const;

const profiles = lightKinds.map(({name,define}) => `
  #if ${define} > 0
    uniform vec4 cadOptical${name}[${define}];
    ${name === 'Sun' ? '' : `uniform int cadIes${name}[${define}]; uniform vec4 cadIes${name}Rotation[${define}];`}
  #endif
`).join('\n');

export const cadOpticalMaterialGlsl = `
  ${profiles}
  ${cadOpticalSamplingGlsl}
  #if NUM_POINT_LIGHTS > 0 || NUM_SPOT_LIGHTS > 0
    ${cadIesSamplingGlsl}
  #endif
  #if defined(USE_SHADOWMAP) && defined(SHADOWMAP_TYPE_PCF)
    ${cadOpticalPenumbraGlsl()}
    float CAD_SUN_SHADOW(sampler2DShadow map, vec4 profile, vec2 size, float intensity, float bias, float radius, vec4 coord) {
      vec3 plane = cadPlanarReceiver(coord);
      if (profile.x > 0.000001) return cadPlanarPenumbra(map, size, intensity, bias, coord, profile, true, plane);
      vec3 uvz = coord.xyz / coord.w;
      if (coord.w <= 0.0 || !cadInsideShadowUv(uvz.xy)) return 1.0;
      return mix(1.0, cadPlanarContact(map, size, uvz, plane, bias), intensity);
    }
    float CAD_SPOT_SHADOW(sampler2DShadow map, vec4 profile, vec2 size, float intensity, float bias, float radius, vec4 coord) {
      if (profile.x > 0.000001) return cadPlanarPenumbra(map, size, intensity, bias, coord, profile, false, cadPlanarReceiver(coord));
      return getShadow(map, size, intensity, bias, radius, coord);
    }
    #if NUM_POINT_LIGHT_SHADOWS > 0
    float CAD_POINT_SHADOW(samplerCubeShadow map, vec4 profile, vec2 size, float intensity, float bias, float radius, vec4 coord, float nearPlane, float farPlane) {
      if (profile.x > 0.000001) return cadPointPenumbra(map, size.x, intensity, bias, coord.xyz, profile, cadPointReceiver(coord.xyz));
      return getPointShadow(map, size, intensity, bias, radius, coord, nearPlane, farPlane);
    }
    #endif
  #else
    #define CAD_SUN_SHADOW(map, profile, size, intensity, bias, radius, coord) getShadow(map, size, intensity, bias, radius, coord)
    #define CAD_SPOT_SHADOW(map, profile, size, intensity, bias, radius, coord) getShadow(map, size, intensity, bias, radius, coord)
    #define CAD_POINT_SHADOW(map, profile, size, intensity, bias, radius, coord, near, far) getPointShadow(map, size, intensity, bias, radius, coord, near, far)
  #endif
`;

export function cadOpticalShadowCalls(fragment: string) {
  for (const {name, shadowMap, shadowCall} of lightKinds) {
    fragment = fragment.replace(`${shadowCall}( ${shadowMap}[ i ],`,
      `CAD_${name.toUpperCase()}_SHADOW( ${shadowMap}[ i ], cadOptical${name}[ UNROLLED_LOOP_INDEX ],`);
  }
  return fragment;
}

export function cadOpticalDirectCalls(fragment: string) {
  const apply = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
  for (const {name,define,local} of lightKinds) {
    const start = fragment.indexOf(`#if ( ${define} > 0 ) && defined( RE_Direct )`);
    const call = fragment.indexOf(apply,start);
    if (start < 0 || call < 0) continue;
    const shape = name === 'Sun' ? `
      float cadExtent = cadSourceCap(cadSize);
      float cadWeight = 1.0 / (1.0 - 0.5 * cadExtent);
      vec3 cadAxis = directLight.direction;` : `
      vec3 cadRayToLamp = ${local}.position - geometryPosition;
      float cadDistanceSquared = dot(cadRayToLamp, cadRayToLamp);
      bool cadInside = cadDistanceSquared < cadSize * cadSize;
      float cadExtent = cadInside ? 2.0 : cadSourceCap(cadSize / sqrt(max(cadDistanceSquared, 1e-20)));
      float cadWeight = cadInside ? 4.0 * max(cadDistanceSquared, 0.01) / (cadSize * cadSize) : 1.0 / (1.0 - 0.5 * cadExtent);
      vec3 cadAxis = cadDistanceSquared > 1e-20 ? normalize(cadRayToLamp) : vec3(0.0, 0.0, 1.0);`;
    const spot = name === 'Spot'
      ? 'cadSample.color *= getSpotAttenuation(spotLight.coneCos, spotLight.penumbraCos, dot(cadSample.direction, spotLight.direction));' : '';
    const ies = (ray: string) => name === 'Sun' ? '' : `
      if (cadIes${name}[ i ] >= 0 && ${ray}.visible) {
        ${ray}.color *= cadIesGain(cadIes${name}[ i ], cadIes${name}Rotation[ i ],
          inverseTransformDirection(-${ray}.direction,viewMatrix));
      }`;
    const optical = `{
      float cadSize = cadOptical${name}[ i ].x;
      if (cadSize > 0.000001 && directLight.visible) {
        ${shape}
        const int cadSamples = 13;
        for (int cadSampleIndex = 0; cadSampleIndex < cadSamples; ++cadSampleIndex) {
          IncidentLight cadSample = directLight;
          cadSample.direction = cadSourceDirection(cadAxis, cadExtent, cadSampleIndex, cadSamples);
          cadSample.color *= cadWeight / float(cadSamples);
          ${spot}
          ${ies('cadSample')}
          ${apply.replace(' directLight,', ' cadSample,')}
        }
      } else {
        ${ies('directLight')}
        ${apply}
      }
    }`;
    fragment = fragment.slice(0, call) + optical + fragment.slice(call + apply.length);
  }

  // The cone weights are evaluated for each sampled direction of a finite spot source.
  fragment = fragment.replace('getSpotLightInfo( spotLight, geometryPosition, directLight );', `
    getSpotLightInfo( spotLight, geometryPosition, directLight );
    if (cadOpticalSpot[ i ].x > 0.000001) {
      directLight.color = spotLight.color * getDistanceAttenuation(length(spotLight.position - geometryPosition), spotLight.distance, spotLight.decay);
      directLight.visible = any(notEqual(directLight.color, vec3(0.0)));
    }`);
  return cadOpticalShadowCalls(fragment);
}
