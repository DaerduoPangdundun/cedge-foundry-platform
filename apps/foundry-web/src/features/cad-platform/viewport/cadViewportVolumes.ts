import * as THREE from 'three';
import type {CadViewportIes} from './cadViewportIes';
import {cadViewportRenderGeometry} from './cadViewportDisplacedGeometry';
import type {CadEnvironmentPixels} from '../lighting/cadEnvironmentImage';
import type {CadWorldGraph} from '../lighting/cadWorldGraph';
import {cadCompileWorldVolume} from '../lighting/cadWorldVolume';
import {cadEmptyLightMask,type CadLightMask} from '../lighting/cadLightLinks';
import {cadVolumeFlags} from '../materials/cadShaderProgram';
import type {createCadAreaShadowUniforms} from './cadViewportAreaShadowShader';
import type {CadViewportCamera} from './cadViewportCamera';
import {cadViewportVolumeMaterial, type CadViewportVolumeMaterial} from './cadViewportNamedMaterial';
import {cadViewportVolumeGraph} from './cadViewportVolumeGraph';
import {cadViewportVolumeLights} from './cadViewportVolumeLights';
import {cadVolumeBoundaryFragment, cadVolumeBoundaryVertex, cadVolumeCompositeFragment, cadVolumeIntegrateFragment,
  cadVolumeScreenVertex} from './cadViewportVolumeShaders';

type Volume = {mesh: THREE.Mesh; boundary: THREE.Material; medium: CadViewportVolumeMaterial};
type AreaUniforms = ReturnType<typeof createCadAreaShadowUniforms>;
const intersectionCount = 4;
const volumeLimit = 24;
const noVolumes: readonly Volume[] = [];
const targetOptions = {minFilter:THREE.NearestFilter, magFilter:THREE.NearestFilter, generateMipmaps:false} as const;
const noBlending = {blending:THREE.NoBlending, toneMapped:false} as const;
const screenOptions = {...noBlending, depthTest:false, depthWrite:false, vertexShader:cadVolumeScreenVertex};

function sameList<T>(a: readonly T[], b: readonly T[]) {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

function updateUniforms(material: THREE.ShaderMaterial, uniforms: Record<string, THREE.IUniform>) {
  for (const [name, uniform] of Object.entries(uniforms)) {
    const existing = material.uniforms[name];
    if (existing) existing.value = uniform.value;
    else material.uniforms[name] = uniform;
  }
  material.uniformsNeedUpdate = true;
}

export function createCadViewportVolumes(renderer: THREE.WebGLRenderer, area: AreaUniforms) {
  if (!renderer.extensions?.has('EXT_color_buffer_float')) return undefined;

  const size = new THREE.Vector2(), fogResolution = new THREE.Vector2();
  const clearColor = new THREE.Color(), frustum = new THREE.Frustum(), projection = new THREE.Matrix4();
  const sphere = new THREE.Sphere();
  const worldToClip = new THREE.Matrix4();
  const cameraMatrix = new THREE.Matrix4();
  const cachedWorldMatrices: THREE.Matrix4[] = [];
  let lastMeshes: readonly THREE.Mesh[] = [];
  let lastPeelWidth = 0, lastPeelHeight = 0;
  let sceneTarget: THREE.WebGLRenderTarget | undefined, lightingTarget: THREE.WebGLRenderTarget | undefined;
  let even: THREE.WebGLRenderTarget | undefined, odd: THREE.WebGLRenderTarget | undefined;
  let revision = -1, generation = -1;
  let volumes = noVolumes;
  let previousWorld: CadWorldGraph | undefined;
  let worldMedium: CadViewportVolumeMaterial | undefined;
  let graphMaterials: readonly CadViewportVolumeMaterial[] = [];
  let graph: ReturnType<typeof cadViewportVolumeGraph> | undefined;
  let lampStamp: readonly unknown[] = [];
  let lamps: ReturnType<typeof cadViewportVolumeLights> | undefined;
  let integratorKey = '';
  let integrateMaterial: THREE.ShaderMaterial | undefined;

  const meshGeometry = new THREE.BufferGeometry();
  meshGeometry.setAttribute('position', new THREE.Float32BufferAttribute([-1,-1,0, 3,-1,0, -1,3,0], 3));
  const compositeMaterial = new THREE.ShaderMaterial({...screenOptions, toneMapped:true, fragmentShader:cadVolumeCompositeFragment});
  const quad = new THREE.Mesh(meshGeometry, compositeMaterial);
  quad.frustumCulled = false;
  const screen = new THREE.Scene();
  screen.add(quad);
  const fixedCamera = new THREE.Camera();
  const boundary = new THREE.ShaderMaterial({...noBlending, side:THREE.DoubleSide,
    vertexShader:cadVolumeBoundaryVertex, fragmentShader:cadVolumeBoundaryFragment,
    uniforms:{cadPeel:{value:false},cadDepthPrevious:{value:null},cadPeelOffset:{value:new THREE.Vector2()}}});
  const depthScene = new THREE.Scene();
  const proxy = new THREE.Mesh(meshGeometry, boundary);
  proxy.matrixAutoUpdate = false;
  depthScene.add(proxy);

  function releaseTargets() {
    sceneTarget?.dispose();
    lightingTarget?.dispose();
    even?.dispose();
    odd?.dispose();
    sceneTarget = lightingTarget = even = odd = undefined;
    lastPeelWidth = lastPeelHeight = 0;
  }

  function deactivate() {
    if (!sceneTarget) return;
    releaseTargets();
    revision = -1;
    volumes = noVolumes;
    lastMeshes = [];
    cachedWorldMatrices.length = 0;
    graphMaterials = [];
    graph = undefined;
    lampStamp = [];
    lamps = undefined;
    integrateMaterial?.dispose();
    integrateMaterial = undefined;
    quad.material = compositeMaterial;
    for (const name of ['cadSceneColor', 'cadSceneDepth', 'cadScatterMap', 'cadTransmitMap']) {
      const uniform = compositeMaterial.uniforms[name];
      if (uniform) uniform.value = null;
    }
    boundary.uniforms.cadDepthPrevious.value = null;
  }

  function peel(targets: readonly Volume[], camera: CadViewportCamera, columns: number, a: THREE.WebGLRenderTarget, b: THREE.WebGLRenderTarget) {
    const {x:width, y:height} = fogResolution;
    const meshes = targets.map(({mesh}) => mesh);
    if (cameraMatrix.equals(worldToClip) && sameList(lastMeshes, meshes) && lastPeelWidth === width && lastPeelHeight === height
      && meshes.every((mesh, index) => mesh.matrixWorld.equals(cachedWorldMatrices[index]))) return;

    cameraMatrix.copy(worldToClip);
    lastMeshes = meshes;
    lastPeelWidth = width;
    lastPeelHeight = height;
    meshes.forEach((mesh, index) => (cachedWorldMatrices[index] ??= new THREE.Matrix4()).copy(mesh.matrixWorld));
    cachedWorldMatrices.length = meshes.length;
    a.scissorTest = b.scissorTest = true;
    proxy.layers.mask = camera.layers.mask;
    renderer.setClearColor(0, 0);
    for (const [index, mesh] of meshes.entries()) {
      proxy.geometry = cadViewportRenderGeometry(mesh);
      proxy.matrix.copy(mesh.matrixWorld);
      proxy.matrixWorldNeedsUpdate = true;
      let previousX = 0, previousY = 0;
      for (let pass = 0; pass < intersectionCount; ++pass) {
        const previous = pass % 2 ? a : b;
        const target = pass % 2 ? b : a;
        const slot = 2 * index + Math.floor(pass / 2);
        const x = (slot % columns) * width, y = Math.floor(slot / columns) * height;
        boundary.uniforms.cadPeel.value = pass > 0;
        // Bind the opposite framebuffer, including on the first pass.
        boundary.uniforms.cadDepthPrevious.value = previous.texture;
        boundary.uniforms.cadPeelOffset.value.set(previousX - x, previousY - y);
        boundary.uniformsNeedUpdate = true;
        target.viewport.set(x, y, width, height);
        target.scissor.copy(target.viewport);
        renderer.setRenderTarget(target);
        renderer.clear(true, true, false);
        renderer.render(depthScene, camera);
        previousX = x;
        previousY = y;
      }
    }
    proxy.geometry = meshGeometry;
  }

  return {
    render(scene: THREE.Scene, camera: CadViewportCamera, readTargets: () => readonly THREE.Mesh[],
      nextGeneration: number, nextRevision: number, bits: ReadonlyMap<THREE.Light,CadLightMask>, lightState: unknown,
      pixels?: CadEnvironmentPixels, photometry?: CadViewportIes, world?: CadWorldGraph) {
      if (previousWorld !== world) {
        previousWorld = world;
        const program = cadCompileWorldVolume(world);
        worldMedium = program && {program, textures:[], repeatMetres:1};
      }
      if (generation !== nextGeneration || revision !== nextRevision) {
        generation = nextGeneration;
        revision = nextRevision;
        volumes = readTargets().flatMap(mesh => {
          if (Array.isArray(mesh.material)) return [];
          const medium = cadViewportVolumeMaterial(mesh.material);
          return medium ? [{mesh, boundary:mesh.material, medium}] : [];
        });
      }
      if (!volumes.length && !worldMedium) {
        deactivate();
        return false;
      }

      camera.updateMatrixWorld();
      worldToClip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(worldToClip);
      const targets = volumes.filter(({mesh}) => {
        mesh.updateWorldMatrix(true, false);
        const geometry=cadViewportRenderGeometry(mesh);
        if (!geometry.boundingSphere) geometry.computeBoundingSphere();
        const bounds = geometry.boundingSphere;
        return bounds && frustum.intersectsSphere(sphere.copy(bounds).applyMatrix4(mesh.matrixWorld));
      });
      if ((!targets.length && !worldMedium) || targets.length > volumeLimit) return false;

      const materials = Array.from(new Set(targets.map(({medium}) => medium)));
      if (worldMedium) materials.unshift(worldMedium);
      if (!sameList(graphMaterials, materials)) {
        graphMaterials = materials;
        graph = cadViewportVolumeGraph(materials);
      }
      const depthSamplers = targets.length ? 3 : 1;
      if (!graph || graph.samplers + depthSamplers > renderer.capabilities.maxTextures) return false;

      renderer.getDrawingBufferSize(size);
      const fogScale = Math.min(.5, 480 / Math.max(size.x, size.y));
      const fogWidth = Math.max(1, Math.floor(size.x * fogScale));
      const fogHeight = Math.max(1, Math.floor(size.y * fogScale));
      fogResolution.set(fogWidth, fogHeight);
      const columns = Math.max(1, Math.ceil(Math.sqrt(2 * targets.length * fogHeight / fogWidth)));
      const rows = Math.max(1, Math.ceil(2 * targets.length / columns));
      const atlasWidth = fogWidth * columns, atlasHeight = fogHeight * rows;
      if (Math.max(atlasWidth, atlasHeight) > renderer.capabilities.maxTextureSize) return false;

      if (!sceneTarget) {
        const depthTexture = new THREE.DepthTexture(size.x, size.y, THREE.UnsignedIntType);
        depthTexture.name = 'CAD volume scene depth';
        sceneTarget = new THREE.WebGLRenderTarget(size.x, size.y, {...targetOptions, depthTexture, type:THREE.HalfFloatType});
        lightingTarget = new THREE.WebGLRenderTarget(fogWidth, fogHeight,
          {...targetOptions, type:THREE.HalfFloatType, count:2, depthBuffer:false});
      }
      if (targets.length && !even) {
        even = new THREE.WebGLRenderTarget(atlasWidth, atlasHeight,
          {...targetOptions, type:THREE.FloatType, format:THREE.RGFormat});
        odd = even.clone();
      }
      const base = sceneTarget, lightMap = lightingTarget!;
      const a = targets.length ? even : undefined, b = targets.length ? odd : undefined;
      base.setSize(size.x, size.y);
      lightMap.setSize(fogWidth, fogHeight);
      if (a && b) {
        if (a.width !== atlasWidth || a.height !== atlasHeight) lastPeelWidth = 0;
        a.setSize(atlasWidth, atlasHeight);
        b.setSize(atlasWidth, atlasHeight);
      }

      const oldTarget = renderer.getRenderTarget(), oldClear = renderer.autoClear, oldAlpha = renderer.getClearAlpha();
      renderer.getClearColor(clearColor);
      const shells = new Set(volumes.filter(({boundary, medium}) => boundary.visible && (medium.program.volume!.flags & cadVolumeFlags.only))
        .map(({boundary}) => boundary));
      try {
        for (const material of shells) material.visible = false;
        renderer.setRenderTarget(base);
        renderer.render(scene, camera);

        const nextLampStamp = [bits, lightState, camera.layers.mask, nextGeneration, nextRevision, pixels,photometry?.texture(),
          area.cadAreaShadowAtlas.value, scene.environment, scene.environmentIntensity, scene.environmentRotation.z, renderer.shadowMap.enabled];
        if (!lamps || !sameList(lampStamp, nextLampStamp)) {
          lampStamp = nextLampStamp;
          lamps = cadViewportVolumeLights(scene, camera, bits, area, pixels,photometry);
        }
        if (lamps.samplers + graph.samplers + depthSamplers > renderer.capabilities.maxTextures) return false;

        projection.copy(camera.projectionMatrixInverse);
        renderer.autoClear = false;
        if (a && b) peel(targets, camera, columns, a, b);
        const key = `${targets.length},${Boolean(worldMedium)},${lamps.key},${graph.source}`;
        if (!integrateMaterial || key !== integratorKey) {
          integrateMaterial?.dispose();
          integratorKey = key;
          integrateMaterial = new THREE.ShaderMaterial({...screenOptions, glslVersion:THREE.GLSL3,
            fragmentShader:cadVolumeIntegrateFragment(targets.length, Boolean(worldMedium), lamps.source, graph.source)});
        }
        updateUniforms(integrateMaterial, {
          ...lamps.uniforms, ...graph.uniforms, cadInverseProjection:{value:projection}, cadViewToWorld:{value:camera.matrixWorld},
          cadSceneDepth:{value:base.depthTexture}, cadBoundaryEven:{value:a?.texture??null}, cadBoundaryOdd:{value:b?.texture??null},
          cadWorldDepthScale:{value:camera.near},
          cadFogSize:{value:fogResolution}, cadAtlasColumns:{value:columns},
          cadVolumeMaterials:{value:Int32Array.from(targets, ({medium}) => materials.indexOf(medium))},
          cadVolumeReceivers:{value:new Uint32Array(targets.flatMap(({mesh}) => mesh.userData.cadLightReceiverMask??cadEmptyLightMask))},
        });
        quad.material = integrateMaterial;
        renderer.setRenderTarget(lightMap);
        renderer.render(screen, fixedCamera);

        updateUniforms(compositeMaterial, {
          cadSceneColor:{value:base.texture}, cadSceneDepth:{value:base.depthTexture}, cadInverseProjection:{value:projection},
          cadScatterMap:{value:lightMap.textures[0]}, cadTransmitMap:{value:lightMap.textures[1]}, cadFogResolution:{value:fogResolution},
        });
        quad.material = compositeMaterial;
        renderer.setRenderTarget(oldTarget);
        renderer.render(screen, fixedCamera);
        return true;
      } finally {
        proxy.geometry = meshGeometry;
        renderer.setRenderTarget(oldTarget);
        renderer.setClearColor(clearColor, oldAlpha);
        renderer.autoClear = oldClear;
        for (const material of shells) material.visible = true;
      }
    },
    deactivate,
    dispose() {
      deactivate();
      meshGeometry.dispose();
      boundary.dispose();
      compositeMaterial.dispose();
    },
  };
}
