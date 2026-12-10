export const cadVolumeScreenVertex = `
  varying vec2 vCadUv;
  void main() {
    vCadUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position, 1.0);
  }`;

export const cadVolumeBoundaryVertex = `
  void main() {
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

export const cadVolumeBoundaryFragment = `
  uniform bool cadPeel;
  uniform sampler2D cadDepthPrevious;
  uniform vec2 cadPeelOffset;
  void main() {
    if (cadPeel) {
      vec2 previous = texelFetch(cadDepthPrevious, ivec2(gl_FragCoord.xy + cadPeelOffset), 0).rg;
      if (previous.y == 0.0 || gl_FragCoord.z <= previous.x + 0.00000012) discard;
    }
    gl_FragColor = vec4(gl_FragCoord.z, gl_FrontFacing ? 1.0 : -1.0, 0.0, 1.0);
  }`;

export function cadVolumeIntegrateFragment(volumes: number, world: boolean, lights: string, materials: string) {
  return `
    varying vec2 vCadUv;
    layout(location = 0) out vec4 cadScatter;
    layout(location = 1) out vec4 cadTransmit;
    uniform sampler2D cadSceneDepth;
    #define CAD_OBJECT_VOLUMES ${volumes}
    #if CAD_OBJECT_VOLUMES > 0
    uniform sampler2D cadBoundaryEven, cadBoundaryOdd;
    uniform ivec2 cadFogSize;
    uniform int cadAtlasColumns;
    uniform int cadVolumeMaterials[CAD_OBJECT_VOLUMES];
    uniform highp uvec2 cadVolumeReceivers[CAD_OBJECT_VOLUMES];
    #endif
    uniform mat4 cadInverseProjection, cadViewToWorld;
    ${world ? 'uniform float cadWorldDepthScale;' : ''}
    vec3 cadWorldDistantTransmission = vec3(1.0);
    vec3 cadWorldShadowExtinction = vec3(0.0);
    vec3 cadWorldLampTransmission(float distanceMetres) {
      return exp(-min(cadWorldShadowExtinction * distanceMetres, vec3(80.0)));
    }
    ${lights}
    ${materials}

    vec3 cadUnproject(vec2 xy, float z) {
      vec4 view = cadInverseProjection * vec4(xy, z, 1.0);
      return view.xyz / view.w;
    }
    float cadRayDistance(float depth, float nearZ, float toRay) {
      float z = depth * 2.0 - 1.0;
      float distanceZ = -(cadInverseProjection[2].z*z + cadInverseProjection[3].z)
                        / max(1e-8, cadInverseProjection[2].w*z + cadInverseProjection[3].w);
      return max(0.0, (distanceZ + nearZ) * toRay);
    }
    #if CAD_OBJECT_VOLUMES > 0
    ivec2 cadTile(int slot) {
      return ivec2(slot % cadAtlasColumns, slot / cadAtlasColumns) * cadFogSize;
    }
    #endif

    void main() {
      cadScatter = vec4(0.0);
      cadTransmit = vec4(1.0);
      vec2 screen = vCadUv * 2.0 - 1.0;
      vec3 nearPoint = cadUnproject(screen, -1.0);
      vec3 viewDirection = normalize(cadUnproject(screen, 0.0) - nearPoint);
      vec3 direction = normalize(mat3(cadViewToWorld) * viewDirection);
      ${world ? `
        // A world medium starts at the camera, including the distance before the near clip plane.
        nearPoint = cadInverseProjection[2].w == 0.0 ? vec3(nearPoint.xy, 0.0) : vec3(0.0);
      ` : ''}
      vec3 origin = (cadViewToWorld * vec4(nearPoint, 1.0)).xyz;
      float toRay = 1.0 / max(0.00001, -viewDirection.z);
      float sceneDepth = texture(cadSceneDepth, vCadUv).r;
      float limit = cadRayDistance(sceneDepth, nearPoint.z, toRay);
      float start = ${world ? '0.0' : 'limit'}, last = ${world ? 'limit' : '0.0'}, span = 0.0;
      #if CAD_OBJECT_VOLUMES > 0
      vec4 intervals[CAD_OBJECT_VOLUMES];
      ivec2 pixel = ivec2(gl_FragCoord.xy);
      for (int volume = 0; volume < CAD_OBJECT_VOLUMES; ++volume) {
        ivec2 tile = cadTile(volume * 2) + pixel;
        vec2 first = texelFetch(cadBoundaryEven, tile, 0).rg;
        vec4 range = vec4(limit);
        if (first.y != 0.0) {
          vec2 second = texelFetch(cadBoundaryOdd, tile, 0).rg;
          ivec2 nextTile = cadTile(volume * 2 + 1) + pixel;
          vec2 third = texelFetch(cadBoundaryEven, nextTile, 0).rg;
          vec2 fourth = texelFetch(cadBoundaryOdd, nextTile, 0).rg;
          float a = min(limit, cadRayDistance(first.x, nearPoint.z, toRay));
          float b = second.y == 0.0 ? limit : min(limit, cadRayDistance(second.x, nearPoint.z, toRay));
          float c = third.y == 0.0 ? limit : min(limit, cadRayDistance(third.x, nearPoint.z, toRay));
          float d = fourth.y == 0.0 ? limit : min(limit, cadRayDistance(fourth.x, nearPoint.z, toRay));
          range = first.y < 0.0 ? vec4(0.0, a, b, c) : vec4(a, b, c, d);
          if (range.y > range.x) {
            start = min(start, range.x);
            last = max(last, range.y);
            span += range.y - range.x;
          }
          if (range.w > range.z) {
            start = min(start, range.z);
            last = max(last, range.w);
            span += range.w - range.z;
          }
        }
        intervals[volume] = range;
      }
      #endif
      if (last <= start) return;

      // Land on the actual boundary of each interval, even when a thin part lies far from other volumes.
      float distanceAlong = start;
      ${world ? `
        vec3 discardedEmission = vec3(0.0);
        cadVolumeMaterial_0(origin, direction, uvec2(0u), false, false, cadWorldShadowExtinction, discardedEmission);
        cadWorldDistantTransmission = vec3(lessThanEqual(cadWorldShadowExtinction, vec3(0.0)));
        float scale = max(cadWorldDepthScale, 0.0001);
        float stepGrowth = exp(log(1.0 + limit / scale) / 48.0) - 1.0;
      ` : 'float typicalStep = min(span, last - start) / 40.0;'}
      float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      vec3 transmittance = vec3(1.0), accumulated = vec3(0.0);
      for (int stepIndex = 0; stepIndex < ${50 + 14 * volumes}; ++stepIndex) {
        if (distanceAlong >= last || max(transmittance.r, max(transmittance.g, transmittance.b)) < 0.0001) break;
        float boundary = last, stepLength = ${world ? '(distanceAlong + scale) * stepGrowth' : 'typicalStep'};
        bool occupied = ${world ? 'true' : 'false'};
        #if CAD_OBJECT_VOLUMES > 0
        for (int volume = 0; volume < CAD_OBJECT_VOLUMES; ++volume) {
          vec4 ranges = intervals[volume];
          for (int side = 0; side < 4; side += 2) {
            float entry = ranges[side], exit = ranges[side + 1];
            if (exit <= entry) continue;
            if (distanceAlong < entry) boundary = min(boundary, entry);
            else if (distanceAlong < exit) {
              occupied = true;
              boundary = min(boundary, exit);
              stepLength = min(stepLength, (exit - entry) / 5.0);
            }
          }
        }
        #endif
        if (!occupied) {
          distanceAlong = boundary;
          continue;
        }
        float stepEnd = min(boundary, distanceAlong + max(0.00001, stepLength));
        if (stepEnd <= distanceAlong) break;
        float midpoint = mix(distanceAlong, stepEnd, mix(0.24, 0.76, jitter));
        vec3 point = origin + direction * midpoint;
        vec3 extinction = vec3(0.0), radiance = vec3(0.0);
        ${world ? 'cadVolumeMaterial_0(point, direction, uvec2(0u), true, true, extinction, radiance);' : ''}
        #if CAD_OBJECT_VOLUMES > 0
        for (int volume = 0; volume < CAD_OBJECT_VOLUMES; ++volume) {
          vec4 ranges = intervals[volume];
          if ((midpoint >= ranges.x && midpoint < ranges.y) || (midpoint >= ranges.z && midpoint < ranges.w)) {
            cadOpticalProperties(cadVolumeMaterials[volume], point, direction, cadVolumeReceivers[volume], extinction, radiance);
          }
        }
        #endif
        float lengthMetres = stepEnd - distanceAlong;
        vec3 depth = extinction * lengthMetres;
        vec3 throughput = exp(-min(depth, 80.0));
        vec3 integral = mix((1.0 - throughput) / max(extinction, 0.0000001),
          lengthMetres * (1.0 - depth * 0.5 + depth * depth / 6.0), lessThan(depth, vec3(0.001)));
        accumulated += transmittance * radiance * integral;
        transmittance *= throughput;
        distanceAlong = stepEnd;
      }
      ${world ? `
        // Depth one is the background, beyond the finite frustum where local lamps are integrated.
        if (sceneDepth >= 1.0) {
          vec3 extinction = vec3(0.0), emission = vec3(0.0);
          cadVolumeMaterial_0(origin + direction * limit, direction, uvec2(0u), true, false, extinction, emission);
          vec3 clear = vec3(lessThanEqual(extinction, vec3(0.0)));
          vec3 tail = min(emission / max(extinction, vec3(1e-30)), vec3(65504.0));
          accumulated += transmittance * tail;
          transmittance *= clear;
        }
      ` : ''}
      cadScatter = vec4(min(accumulated, vec3(65504.0)), 1.0);
      cadTransmit = vec4(transmittance, 1.0);
    }
  `;
}

export const cadVolumeCompositeFragment = `
  varying vec2 vCadUv;
  uniform sampler2D cadSceneColor, cadSceneDepth, cadScatterMap, cadTransmitMap;
  uniform vec2 cadFogResolution;
  uniform mat4 cadInverseProjection;
  float cadViewDepth(float depth) {
    float z = depth * 2.0 - 1.0;
    return -(cadInverseProjection[2].z*z + cadInverseProjection[3].z) / max(1e-8, cadInverseProjection[2].w*z + cadInverseProjection[3].w);
  }
  void main() {
    vec4 base = texture2D(cadSceneColor, vCadUv);
    float reference = cadViewDepth(texture2D(cadSceneDepth, vCadUv).r);
    vec2 image = vCadUv * cadFogResolution - 0.5;
    vec2 corner = floor(image), fraction = fract(image);
    vec3 light = vec3(0.0), throughput = vec3(0.0);
    float weights = 0.0;
    for (int y = 0; y < 2; ++y) {
      for (int x = 0; x < 2; ++x) {
        vec2 offset = vec2(x, y);
        vec2 weightAxes = mix(1.0 - fraction, fraction, offset);
        vec2 uv = (corner + offset + 0.5) / cadFogResolution;
        float distanceDelta = abs(cadViewDepth(texture2D(cadSceneDepth, uv).r) - reference);
        float weight = weightAxes.x * weightAxes.y * exp(-distanceDelta / max(0.002, reference * 0.006));
        light += weight * texture2D(cadScatterMap, uv).rgb;
        throughput += weight * texture2D(cadTransmitMap, uv).rgb;
        weights += weight;
      }
    }
    if (weights > 0.000001) {
      light /= weights;
      throughput /= weights;
    } else throughput = vec3(1.0);
    float opacity = 1.0 - (1.0 - base.a) * dot(throughput, vec3(0.2126, 0.7152, 0.0722));
    opacity = max(opacity, clamp(max(light.r, max(light.g, light.b)), 0.0, 1.0));
    gl_FragColor = vec4((base.rgb * throughput + light) / max(opacity, 0.000001), opacity);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    gl_FragColor.rgb *= opacity;
  }`;
