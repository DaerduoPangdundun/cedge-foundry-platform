import * as THREE from 'three';
import type { CadViewportCamera } from './cadViewportCamera';
import { cadCreateViewportTaskYield } from './cadViewportTaskYield';
export type CadViewportCenterDepthTarget = THREE.Mesh | THREE.LineSegments | THREE.Points;
export interface CadViewportCenterDepthOptions {
    renderer: THREE.WebGLRenderer;
    camera: CadViewportCamera;
    targets: readonly CadViewportCenterDepthTarget[];
    pointerCSS: Readonly<{
        x: number;
        y: number;
        width: number;
        height: number;
    }>;
    signal: AbortSignal;
    assertCurrent: () => void;
    yield?: () => Promise<void>;
    /** Physical depth-window expansion, corresponding to Blender U.pixelsize. */
    pixelScale?: number;
}
const packVertex = `
in vec3 position;
in vec2 uv;
out vec2 sampleUV;
void main(){sampleUV=uv;gl_Position=vec4(position.xy,0.0,1.0);}`;
const packFragment = `
precision highp float;
precision highp int;
uniform sampler2D sourceDepth;
in vec2 sampleUV;
out vec4 packedDepth;
void main(){
  float depth=texture(sourceDepth,sampleUV).r;
  if(depth<=0.0||depth>=1.0){packedDepth=vec4(0.0);return;}
  uint value=uint(floor(depth*16777215.0+0.5));
  packedDepth=vec4(float((value>>16u)&255u),float((value>>8u)&255u),float(value&255u),255.0)/255.0;
}`;
/** Isolated small depth prepass. Callers supply owned base draws and their lease. */
export async function cadViewportCenterDepth(options: CadViewportCenterDepthOptions): Promise<THREE.Vector3 | undefined> {
    const { renderer, camera, targets, pointerCSS, signal } = options;
    const check = () => { signal.throwIfAborted(); options.assertCurrent(); signal.throwIfAborted(); };
    check();
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const scale = options.pixelScale ?? renderer.getPixelRatio();
    if (![size.x, size.y, scale, pointerCSS.x, pointerCSS.y, pointerCSS.width, pointerCSS.height].every(Number.isFinite)
        || !Number.isSafeInteger(size.x) || !Number.isSafeInteger(size.y) || size.x <= 0 || size.y <= 0 || scale <= 0
        || pointerCSS.width <= 0 || pointerCSS.height <= 0 || pointerCSS.x < 0 || pointerCSS.y < 0
        || pointerCSS.x >= pointerCSS.width || pointerCSS.y >= pointerCSS.height)
        throw new Error('Invalid viewport center-depth coordinates.');
    if (renderer.capabilities.logarithmicDepthBuffer || renderer.capabilities.reversedDepthBuffer)
        throw new Error('Viewport center depth requires a conventional depth buffer.');
    const pixelX = Math.floor(pointerCSS.x * size.x / pointerCSS.width);
    const pixelY = size.y - 1 - Math.floor(pointerCSS.y * size.y / pointerCSS.height);
    const margin = Math.trunc(4 * scale), left = Math.max(0, pixelX - margin), bottom = Math.max(0, pixelY - margin);
    const right = Math.min(size.x - 1, pixelX + margin + 1), top = Math.min(size.y - 1, pixelY + margin + 1);
    const width = right - left, height = top - bottom;
    // Blender clamps the half-open rectangle maximum to winx/winy minus one.
    if (width <= 0 || height <= 0)
        return undefined;
    if (width > renderer.capabilities.maxTextureSize || height > renderer.capabilities.maxTextureSize)
        throw new Error('Viewport center-depth patch exceeds the GPU texture limit.');
    camera.updateWorldMatrix(true, false);
    const cameraWorld = camera.matrixWorld.clone(), projection = camera.projectionMatrix.clone();
    if (!cameraWorld.elements.every(Number.isFinite) || !projection.elements.every(Number.isFinite)
        || projection.determinant() === 0)
        throw new Error('Invalid viewport center-depth camera.');
    const crop = new THREE.Matrix4().set(size.x / width, 0, 0, (size.x - 2 * left - width) / width, 0, size.y / height, 0, (size.y - 2 * bottom - height) / height, 0, 0, 1, 0, 0, 0, 0, 1);
    const depthCamera = camera.clone() as CadViewportCamera;
    depthCamera.matrixAutoUpdate = false;
    depthCamera.matrixWorldAutoUpdate = false;
    depthCamera.matrix.copy(cameraWorld);
    depthCamera.matrixWorld.copy(cameraWorld);
    depthCamera.matrixWorldInverse.copy(cameraWorld).invert();
    depthCamera.projectionMatrix.multiplyMatrices(crop, projection);
    depthCamera.projectionMatrixInverse.copy(depthCamera.projectionMatrix).invert();
    const targetSnapshot = [...targets], pixelRatio = renderer.getPixelRatio(), cameraLayers = camera.layers.mask;
    const clippingPlanes = renderer.clippingPlanes?.map(plane => plane.clone()) ?? [], localClipping = renderer.localClippingEnabled;
    const samePlanes = (current: readonly THREE.Plane[] | null | undefined, original: readonly THREE.Plane[]) => (current?.length ?? 0) === original.length && original.every((plane, index) => plane.equals(current![index]));
    const assertFrame = () => {
        camera.updateWorldMatrix(true, false);
        const currentSize = renderer.getDrawingBufferSize(new THREE.Vector2());
        if (!camera.matrixWorld.equals(cameraWorld) || !camera.projectionMatrix.equals(projection)
            || !currentSize.equals(size) || renderer.getPixelRatio() !== pixelRatio || renderer.getRenderTarget() !== originalTarget
            || camera.layers.mask !== cameraLayers || renderer.localClippingEnabled !== localClipping || !samePlanes(renderer.clippingPlanes, clippingPlanes) || targets.length !== targetSnapshot.length || targetSnapshot.some((target, index) => targets[index] !== target))
            throw new Error('Viewport center-depth frame changed.');
    };
    const scene = new THREE.Scene(), materials = new Map<THREE.Material, THREE.Material>();
    const pins: (() => void)[] = [];
    const yieldControl = options.yield ?? cadCreateViewportTaskYield();
    const originalTarget = renderer.getRenderTarget();
    const linePixelRatio = originalTarget === null ? renderer.getPixelRatio() : 1;
    const materialFor = (source: THREE.Material, kind: 'mesh' | 'line' | 'point') => {
        let material = materials.get(source);
        if (material)
            return material;
        if (kind === 'mesh')
            material = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide, depthPacking: THREE.BasicDepthPacking });
        else if (kind === 'line') {
            if (!(source instanceof THREE.LineBasicMaterial))
                throw new Error('Unsupported center-depth line material.');
            material = new THREE.LineBasicMaterial({ linewidth: source.linewidth * linePixelRatio });
        }
        else {
            if (!(source instanceof THREE.PointsMaterial))
                throw new Error('Unsupported center-depth point material.');
            // Three r184 refreshes point size with global renderer DPR/height, including on a render target.
            material = new THREE.PointsMaterial({ size: source.size, sizeAttenuation: source.sizeAttenuation });
        }
        material.visible = source.visible && source.opacity !== 0;
        material.clippingPlanes = source.clippingPlanes?.map(plane => plane.clone()) ?? null;
        material.clipIntersection = source.clipIntersection;
        material.clipShadows = source.clipShadows;
        material.depthWrite = true;
        material.depthTest = true;
        material.transparent = false;
        material.opacity = 1;
        material.blending = THREE.NoBlending;
        material.toneMapped = false;
        materials.set(source, material);
        return material;
    };
    let depthTarget: THREE.WebGLRenderTarget | undefined, packedTarget: THREE.WebGLRenderTarget | undefined;
    let quadGeometry: THREE.PlaneGeometry | undefined, packMaterial: THREE.RawShaderMaterial | undefined;
    let pendingRead: Promise<unknown> | undefined;
    try {
        for (let index = 0; index < targets.length; index++) {
            if (index % 128 === 0) {
                check();
                await yieldControl();
                check();
            }
            const source = targets[index];
            if (!(source instanceof THREE.Mesh || source instanceof THREE.LineSegments || source instanceof THREE.Points))
                throw new Error('Unsupported viewport center-depth target.');
            if (source instanceof THREE.SkinnedMesh || source.geometry.morphAttributes.position?.length)
                throw new Error('Center depth supports static CAD display geometry.');
            source.updateWorldMatrix(true, false);
            const geometry = source.geometry, sourceMaterials = Array.isArray(source.material) ? [...source.material] : [source.material];
            const world = source.matrixWorld.clone(), visible = source.visible, sourceMaterial = source.material, layers = source.layers.mask;
            const drawRange = { ...geometry.drawRange }, groups = geometry.groups.map(group => ({ ...group }));
            const position = geometry.getAttribute('position'), positionVersion = position && ('isInterleavedBufferAttribute' in position ? position.data.version : position.version), indexAttribute = geometry.getIndex(), indexVersion = indexAttribute?.version;
            const materialStates = sourceMaterials.map(material => ({ material, visible: material.visible, opacity: material.opacity,
                linewidth: material instanceof THREE.LineBasicMaterial ? material.linewidth : undefined,
                size: material instanceof THREE.PointsMaterial ? material.size : undefined,
                attenuation: material instanceof THREE.PointsMaterial ? material.sizeAttenuation : undefined,
                clipIntersection: material.clipIntersection, clipShadows: material.clipShadows, planes: material.clippingPlanes?.map(plane => plane.clone()) ?? [] }));
            pins.push(() => {
                source.updateWorldMatrix(true, false);
                if (source.geometry !== geometry || source.material !== sourceMaterial || source.visible !== visible || source.layers.mask !== layers || !source.matrixWorld.equals(world)
                    || geometry.drawRange.start !== drawRange.start || geometry.drawRange.count !== drawRange.count
                    || geometry.groups.length !== groups.length || groups.some((group, index) => { const current = geometry.groups[index]; return current.start !== group.start || current.count !== group.count || current.materialIndex !== group.materialIndex; })
                    || geometry.getAttribute('position') !== position || (position && ('isInterleavedBufferAttribute' in position ? position.data.version : position.version)) !== positionVersion || geometry.getIndex() !== indexAttribute || indexAttribute?.version !== indexVersion
                    || Array.isArray(sourceMaterial) && (sourceMaterial.length !== sourceMaterials.length || sourceMaterial.some((value, i) => value !== sourceMaterials[i]))
                    || materialStates.some(state => state.material.visible !== state.visible || state.material.opacity !== state.opacity || state.material.clipIntersection !== state.clipIntersection || state.material.clipShadows !== state.clipShadows || !samePlanes(state.material.clippingPlanes, state.planes)
                        || state.material instanceof THREE.LineBasicMaterial && state.material.linewidth !== state.linewidth
                        || state.material instanceof THREE.PointsMaterial && (state.material.size !== state.size || state.material.sizeAttenuation !== state.attenuation)))
                    throw new Error('Viewport center-depth geometry changed.');
            });
            if (!visible || !sourceMaterials.some(material => material.visible && material.opacity !== 0))
                continue;
            const kind = source instanceof THREE.Mesh ? 'mesh' : source instanceof THREE.Points ? 'point' : 'line';
            const borrowed = sourceMaterials.map(material => materialFor(material, kind));
            const material = Array.isArray(source.material) ? borrowed : borrowed[0];
            const clone = kind === 'mesh' ? new THREE.Mesh(geometry, material) : kind === 'point' ? new THREE.Points(geometry, material) : new THREE.LineSegments(geometry, material);
            clone.matrixAutoUpdate = false;
            clone.matrixWorldAutoUpdate = false;
            clone.matrix.copy(world);
            clone.matrixWorld.copy(world);
            clone.layers.mask = source.layers.mask;
            clone.frustumCulled = false;
            scene.add(clone);
        }
        check();
        assertFrame();
        for (const pin of pins)
            pin();
        camera.updateWorldMatrix(true, false);
        if (!camera.matrixWorld.equals(cameraWorld) || !camera.projectionMatrix.equals(projection))
            throw new Error('Viewport center-depth camera changed.');
        if (!scene.children.length)
            return;
        depthTarget = new THREE.WebGLRenderTarget(width, height, { depthBuffer: true, stencilBuffer: false });
        depthTarget.depthTexture = new THREE.DepthTexture(width, height, THREE.UnsignedIntType);
        depthTarget.texture.minFilter = depthTarget.texture.magFilter = THREE.NearestFilter;
        packedTarget = new THREE.WebGLRenderTarget(width, height, { depthBuffer: false, stencilBuffer: false });
        packedTarget.texture.minFilter = packedTarget.texture.magFilter = THREE.NearestFilter;
        quadGeometry = new THREE.PlaneGeometry(2, 2);
        packMaterial = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: packVertex, fragmentShader: packFragment,
            uniforms: { sourceDepth: { value: depthTarget.depthTexture } }, depthWrite: false, depthTest: false, blending: THREE.NoBlending, toneMapped: false });
        const quad = new THREE.Mesh(quadGeometry, packMaterial);
        quad.frustumCulled = false;
        const packScene = new THREE.Scene();
        packScene.add(quad);
        const context = renderer.getContext();
        const saved = {
            viewport: renderer.getViewport(new THREE.Vector4()), scissor: renderer.getScissor(new THREE.Vector4()),
            currentViewport: renderer.getCurrentViewport(new THREE.Vector4()),
            currentScissor: new THREE.Vector4().fromArray(context.getParameter(context.SCISSOR_BOX) as Int32Array),
            currentScissorTest: context.isEnabled(context.SCISSOR_TEST),
            target: renderer.getRenderTarget(), face: renderer.getActiveCubeFace(), mip: renderer.getActiveMipmapLevel(),
            clearColor: renderer.getClearColor(new THREE.Color()), clearAlpha: renderer.getClearAlpha(), autoClear: renderer.autoClear,
            xr: renderer.xr.enabled, toneMapping: renderer.toneMapping, outputColorSpace: renderer.outputColorSpace,
            checkShaderErrors: renderer.debug.checkShaderErrors, onShaderError: renderer.debug.onShaderError
        };
        const pixels = new Uint8Array(width * height * 4);
        try {
            check();
            renderer.xr.enabled = false;
            renderer.autoClear = false;
            renderer.debug.checkShaderErrors = true;
            renderer.debug.onShaderError = () => { throw new Error('Viewport center-depth shader compilation failed.'); };
            renderer.toneMapping = THREE.NoToneMapping;
            renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
            renderer.setClearColor(0, 0);
            // RenderTarget owns a physical-pixel viewport. setViewport would apply DPR again.
            renderer.setRenderTarget(depthTarget);
            renderer.clear(true, true, true);
            renderer.render(scene, depthCamera);
            renderer.setRenderTarget(packedTarget);
            renderer.clear(true, false, false);
            renderer.render(packScene, new THREE.Camera());
            const gl = renderer.getContext();
            if (gl.isContextLost() || gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE || gl.getError() !== gl.NO_ERROR)
                throw new Error('Viewport center-depth GPU render failed.');
            pendingRead = renderer.readRenderTargetPixelsAsync(packedTarget, 0, 0, width, height, pixels);
            void pendingRead.catch(() => undefined);
        }
        finally {
            try {
                if (saved.target) {
                    // setRenderTarget copies RT metadata into both Three's current cache and GL.
                    // Preserve custom current viewport/scissor without changing the caller's RT definition.
                    const targetViewport = saved.target.viewport.clone(), targetScissor = saved.target.scissor.clone(), targetScissorTest = saved.target.scissorTest;
                    try {
                        saved.target.viewport.copy(saved.currentViewport);
                        saved.target.scissor.copy(saved.currentScissor);
                        saved.target.scissorTest = saved.currentScissorTest;
                        renderer.setRenderTarget(saved.target, saved.face, saved.mip);
                    }
                    finally {
                        saved.target.viewport.copy(targetViewport);
                        saved.target.scissor.copy(targetScissor);
                        saved.target.scissorTest = targetScissorTest;
                    }
                }
                else {
                    renderer.setRenderTarget(null, saved.face, saved.mip);
                    if (!renderer.getCurrentViewport(new THREE.Vector4()).equals(saved.currentViewport))
                        renderer.setViewport(saved.viewport);
                    const restoredScissor = new THREE.Vector4().fromArray(context.getParameter(context.SCISSOR_BOX) as Int32Array);
                    if (!restoredScissor.equals(saved.currentScissor))
                        renderer.setScissor(saved.scissor);
                    // No logical scissor/test mutation is made during the depth pass.
                }
                renderer.setClearColor(saved.clearColor, saved.clearAlpha);
            }
            finally {
                renderer.autoClear = saved.autoClear;
                renderer.xr.enabled = saved.xr;
                renderer.toneMapping = saved.toneMapping;
                renderer.outputColorSpace = saved.outputColorSpace;
                renderer.debug.checkShaderErrors = saved.checkShaderErrors;
                renderer.debug.onShaderError = saved.onShaderError;
            }
        }
        const readback = await pendingRead;
        if (readback !== pixels || renderer.getContext().isContextLost())
            throw new Error('Viewport center-depth GPU readback failed.');
        check();
        assertFrame();
        for (const pin of pins)
            pin();
        for (const expansion of [0, 2, 4]) {
            const radius = Math.trunc(expansion * scale);
            const minX = Math.max(0, pixelX - radius), maxX = Math.min(size.x - 1, pixelX + (radius === 0 ? 1 : radius));
            const minY = Math.max(0, pixelY - radius), maxY = Math.min(size.y - 1, pixelY + (radius === 0 ? 1 : radius));
            let closest = 1;
            for (let y = minY; y < maxY; y++)
                for (let x = minX; x < maxX; x++) {
                    const offset = ((y - bottom) * width + x - left) * 4;
                    if (pixels[offset + 3] === 0)
                        continue;
                    const depth = (pixels[offset] * 65536 + pixels[offset + 1] * 256 + pixels[offset + 2]) / 16777215;
                    if (depth > 0 && depth < closest)
                        closest = depth;
                }
            if (closest < 1) {
                const result = new THREE.Vector3(2 * (pixelX + .5) / size.x - 1, 2 * (pixelY + .5) / size.y - 1, 2 * closest - 1)
                    .applyMatrix4(projection.clone().invert()).applyMatrix4(cameraWorld);
                if (!result.toArray().every(Number.isFinite))
                    throw new Error('Invalid viewport center-depth result.');
                check();
                return result;
            }
        }
        return undefined;
    }
    finally {
        // Native PBO readback retains its resources even after the caller revokes authority.
        if (pendingRead)
            await pendingRead.catch(() => undefined);
        scene.clear();
        for (const material of materials.values())
            material.dispose();
        quadGeometry?.dispose();
        packMaterial?.dispose();
        depthTarget?.dispose();
        packedTarget?.dispose();
    }
}
