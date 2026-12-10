import { gunzipSync } from 'node:zlib';
import type { CadDxfTextPlan } from '@foundry-platform/shared/cad-text-dxf-writer';
import { PlatformOperationError } from '../../operations/platform_operation_registry.js';
import type { CadEnginePort } from '../cad_contract.js';
import { CAD_DRAFTING_LIMITS } from './cad_drafting_contract.js';
export type CadDraftingTextSceneRoot = {
    handle: string;
    entityType: string;
    layer: string;
    containerType?: string;
    containerName?: string;
};
export type CadDraftingTextSceneInput = {
    sourceSha256: string;
    roots: readonly CadDraftingTextSceneRoot[];
    textPlans: readonly CadDxfTextPlan[];
    scene: Awaited<ReturnType<CadEnginePort['scene']>>;
};
type XYZ = [
    number,
    number,
    number
];
type Entity = {
    handle: string;
    type: string;
    layer: string;
    primitive: unknown[];
};
const fail = (message: string): never => {
    throw new PlatformOperationError('cad_drafting_unavailable', 'Native text scene verification failed: ' + message, 422);
};
function object(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        return fail('expected a scene object');
    return value as Record<string, unknown>;
}
function array(value: unknown, length?: number): unknown[] {
    if (!Array.isArray(value) || length !== undefined && value.length !== length)
        return fail('unexpected scene tuple');
    return value;
}
function handle(value: unknown): string {
    if (typeof value !== 'string' || !/^[A-Fa-f0-9]{1,16}$/u.test(value))
        return fail('invalid entity handle');
    return value.toUpperCase();
}
function vector(value: unknown): XYZ {
    const v = array(value, 3);
    if (!v.every(value => typeof value === 'number' && Number.isFinite(value)))
        return fail('nonfinite spatial vector');
    return v as XYZ;
}
const bits = new DataView(new ArrayBuffer(8));
function ulp(value: number) {
    bits.setFloat64(0, Math.abs(value), false);
    const exponent = (bits.getUint32(0, false) >>> 20) & 2047;
    return exponent === 0 ? Number.MIN_VALUE : 2 ** (exponent - 1075);
}
function close(actual: unknown, expected: number): boolean {
    if (typeof actual !== 'number' || !Number.isFinite(actual) || !Number.isFinite(expected))
        return false;
    if (actual === expected)
        return true;
    if (actual === 0 || expected === 0 || Math.sign(actual) !== Math.sign(expected))
        return false;
    // A ULP allowance alone could accept a large relative error in a subnormal
    // height. Preserve zero, sign and relative scale as well as native roundoff.
    const difference = Math.abs(actual - expected);
    return difference <= 64 * (ulp(actual) + ulp(expected))
        && difference / Math.max(Math.abs(actual), Math.abs(expected)) <= 128 * Number.EPSILON;
}
function sameVector(actual: unknown, expected: XYZ) {
    return vector(actual).every((value, index) => close(value, expected[index]!));
}
function equalNumber(actual: unknown, expected: number, label: string) {
    if (!close(actual, expected))
        fail(label + ' changed');
}
function sameOrientation(actualX: unknown, actualY: unknown, expectedX: XYZ, expectedY: XYZ): boolean {
    const determinant = (x: XYZ, y: XYZ) => {
        const xMaximum = Math.max(Math.abs(x[0]), Math.abs(x[1])), yMaximum = Math.max(Math.abs(y[0]), Math.abs(y[1]));
        return xMaximum > 0 && yMaximum > 0 ? (x[0] / xMaximum) * (y[1] / yMaximum) - (x[1] / xMaximum) * (y[0] / yMaximum) : 0;
    };
    const actual = determinant(vector(actualX), vector(actualY)), expected = determinant(expectedX, expectedY);
    return actual !== 0 && expected !== 0 && close(actual, expected);
}
/** Verify only the bounded, compiler-owned text graph. Existing entities-table
 * validation remains responsible for authored line and curve coordinates. */
export function verifyCadDraftingTextScene(input: CadDraftingTextSceneInput): {
    physicalEntityCount: number;
    logicalTextCount: number;
    blockCount: number;
} {
    const { sourceSha256, scene } = input, roots = structuredClone([...input.roots]), plans = structuredClone([...input.textPlans]);
    if (typeof sourceSha256 !== 'string' || !/^[a-f0-9]{64}$/u.test(sourceSha256) || scene.drawingSourceSha256 !== sourceSha256 || scene.version !== 'cad-scene.v2' || scene.complete !== true || scene.partialReasonCode !== undefined || scene.partialReasonSha256 !== undefined
        || !['all_source_entities', 'model_and_all_block_definitions', 'model_and_reachable_blocks'].includes(scene.completenessScope)
        || !Number.isSafeInteger(scene.uncompressedBytes) || scene.uncompressedBytes < 1 || scene.uncompressedBytes > CAD_DRAFTING_LIMITS.sceneBytes
        || !Buffer.isBuffer(scene.payloadBytes) || scene.payloadBytes.length < 2 || scene.payloadBytes.length > CAD_DRAFTING_LIMITS.sceneBytes
        || scene.payloadBytes[0] !== 0x1f || scene.payloadBytes[1] !== 0x8b)
        return fail('source, completeness or byte budget changed');
    if (!Array.isArray(roots) || !roots.length || roots.length > CAD_DRAFTING_LIMITS.entities || !Array.isArray(plans) || plans.length > roots.length)
        return fail('invalid logical entity budget');
    let raw: Buffer;
    try {
        raw = gunzipSync(Buffer.from(scene.payloadBytes), { maxOutputLength: CAD_DRAFTING_LIMITS.sceneBytes });
    }
    catch {
        return fail('invalid or oversized gzip scene');
    }
    if (raw.length !== scene.uncompressedBytes)
        return fail('decompressed scene size changed');
    let document: Record<string, unknown>;
    try {
        document = object(JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw)));
    }
    catch {
        return fail('invalid scene JSON');
    }
    if (document.version !== 'cad-scene.v2' || document.sha256 !== sourceSha256 || document.drawingId !== 'cad-drawing:' + sourceSha256.slice(0, 32))
        return fail('decoded scene source changed');
    const layers = array(document.layers), model = array(document.model), blocks = array(document.blocks);
    if (layers.length < 1 || layers.length > CAD_DRAFTING_LIMITS.layers + 1 || new Set(layers).size !== layers.length || layers.some(layer => typeof layer !== 'string' || !layer.length || layer.length > 255))
        return fail('invalid layer directory');
    if (scene.modelEntityCount !== roots.length || model.length !== roots.length || scene.blockCount !== blocks.length || blocks.length > 2 * plans.length || scene.layerCount !== layers.length)
        return fail('model, block or layer count changed');
    const expectedRoots = new Map<string, CadDraftingTextSceneRoot>();
    for (const root of roots) {
        const key = handle(root.handle);
        if (expectedRoots.has(key) || !['LINE', 'LWPOLYLINE', 'ARC', 'CIRCLE', 'SPLINE', 'TEXT', 'MTEXT', 'INSERT'].includes(root.entityType) || typeof root.layer !== 'string'
            || root.containerType !== undefined && root.containerType !== 'layout' || root.containerName !== undefined && root.containerName !== 'Model')
            return fail('invalid or duplicate logical root');
        expectedRoots.set(key, root);
    }
    const seen = new Set<string>();
    function entity(value: unknown): Entity {
        const tuple = array(value, 5), key = handle(tuple[0]), layerIndex = tuple[2];
        if (seen.has(key) || typeof tuple[1] !== 'string' || !Number.isSafeInteger(layerIndex) || Number(layerIndex) < 0 || Number(layerIndex) >= layers.length || tuple[3] !== 256)
            return fail('duplicate, hidden or malformed physical entity');
        seen.add(key);
        return { handle: key, type: tuple[1], layer: layers[Number(layerIndex)] as string, primitive: array(tuple[4]) };
    }
    const modelByHandle = new Map<string, Entity>();
    for (const value of model) {
        const actual = entity(value), expected = expectedRoots.get(actual.handle);
        if (!expected || actual.type !== expected.entityType || actual.layer !== expected.layer)
            return fail('model root identity changed');
        modelByHandle.set(actual.handle, actual);
    }
    const blockByName = new Map<string, {
        entity: Entity;
    }>();
    for (const value of blocks) {
        const tuple = array(value, 4), name = tuple[1];
        if (typeof name !== 'string' || !name.length || tuple[0] !== name || blockByName.has(name) || !sameVector(tuple[2], [0, 0, 0]))
            return fail('invalid or duplicate block definition');
        const members = array(tuple[3], 1);
        blockByName.set(name, { entity: entity(members[0]) });
    }
    if (seen.size > CAD_DRAFTING_LIMITS.nativeEntities || scene.reachableEntityCount !== seen.size)
        return fail('physical record count changed');
    const usedBlocks = new Set<string>(), usedRoots = new Set<string>(), usedText = new Set<string>(), structuralHandles = new Set<string>();
    function member(plan: CadDxfTextPlan, key: string): Entity {
        const root = modelByHandle.get(key);
        if (root)
            return root;
        const containers = plan.blocks.filter(block => handle(block.entityHandle) === key);
        if (containers.length !== 1)
            return fail('text member has no unique owning block');
        const block = blockByName.get(containers[0]!.name);
        if (!block || block.entity.handle !== key)
            return fail('text block member identity changed');
        return block.entity;
    }
    for (const plan of plans) {
        const rootKey = handle(plan.rootHandle), textKey = handle(plan.textHandle), expected = expectedRoots.get(rootKey);
        if (!expected || usedRoots.has(rootKey) || usedText.has(textKey) || !['TEXT', 'MTEXT'].includes(plan.textEntityType) || typeof plan.encodedText !== 'string' || plan.encodedText.length > CAD_DRAFTING_LIMITS.artifactBytes)
            return fail('invalid or duplicate text plan');
        usedRoots.add(rootKey);
        usedText.add(textKey);
        if (plan.blocks.length !== plan.inserts.length || ![0, 2].includes(plan.blocks.length) || plan.blocks.length === 0 && (rootKey !== textKey || expected.entityType !== plan.textEntityType) || plan.blocks.length === 2 && expected.entityType !== 'INSERT')
            return fail('unexpected authored text graph');
        const physical = new Set([textKey, ...plan.inserts.map(insertion => handle(insertion.handle))]);
        for (const block of plan.blocks) {
            for (const rawHandle of [block.ownerHandle, block.beginHandle, block.endHandle]) {
                const key = handle(rawHandle);
                if (seen.has(key) || structuralHandles.has(key))
                    return fail('expected structural record aliases another record');
                structuralHandles.add(key);
            }
            physical.add(handle(block.beginHandle));
            physical.add(handle(block.endHandle));
        }
        if (plan.physicalHandles.length !== physical.size || new Set(plan.physicalHandles.map(handle)).size !== physical.size || plan.physicalHandles.some(key => !physical.has(handle(key))))
            return fail('expected physical sidecar changed');
        const insertByHandle = new Map(plan.inserts.map(insert => [handle(insert.handle), insert]));
        if (insertByHandle.size !== plan.inserts.length)
            return fail('duplicate text placement');
        const planBlocks = new Map(plan.blocks.map(block => [block.name, block]));
        if (planBlocks.size !== plan.blocks.length)
            return fail('duplicate expected block');
        let current = rootKey;
        for (let depth = 0; depth < plan.inserts.length; depth++) {
            const insertion = insertByHandle.get(current);
            if (!insertion)
                return fail('missing text placement in its root chain');
            const target = planBlocks.get(insertion.blockName), actual = member(plan, current), primitive = array(actual.primitive, 5), frame = object(primitive[2]);
            if (actual.type !== 'INSERT' || actual.layer !== expected.layer || !target || usedBlocks.has(target.name) || handle(target.entityHandle) !== handle(insertion.childHandle)
                || primitive[0] !== 'I3' || primitive[1] !== target.name || primitive[3] !== 1 || primitive[4] !== 1 || frame.contract !== 'insert_block_delta_to_parent_xyz_v1')
                return fail('text INSERT identity, array or containment changed');
            const angle = insertion.rotationDeg * Math.PI / 180, cos = Math.cos(angle), sin = Math.sin(angle);
            if (!sameVector(frame.sourceExtrusion, [0, 0, 1]) || !sameVector(frame.origin, insertion.anchor)
                || !sameVector(frame.xAxis, [cos * insertion.scaleX, sin * insertion.scaleX, 0]) || !sameVector(frame.yAxis, [-sin * insertion.scaleY, cos * insertion.scaleY, 0])
                || !sameOrientation(frame.xAxis, frame.yAxis, [cos * insertion.scaleX, sin * insertion.scaleX, 0], [-sin * insertion.scaleY, cos * insertion.scaleY, 0])
                || !sameVector(frame.zAxis, [0, 0, insertion.scaleZ]) || !sameVector(frame.rowStep, [0, 0, 0]) || !sameVector(frame.columnStep, [0, 0, 0]))
                return fail('text INSERT affine placement changed');
            const actualBlock = blockByName.get(target.name);
            if (!actualBlock || actualBlock.entity.handle !== handle(target.entityHandle))
                return fail('referenced text definition is missing');
            if (depth === 0 && insertion.ownerHandle !== undefined || depth > 0 && insertion.ownerHandle !== plan.blocks.find(block => handle(block.entityHandle) === current)?.ownerHandle)
                return fail('expected text placement ownership changed');
            usedBlocks.add(target.name);
            current = handle(insertion.childHandle);
        }
        if (current !== textKey)
            return fail('text chain did not resolve its one source leaf');
        const actual = member(plan, textKey), primitive = array(actual.primitive, 5), placement = plan.textPlacement;
        if (actual.type !== plan.textEntityType || actual.layer !== expected.layer || primitive[0] !== 'G3' || placement.multiline !== (plan.textEntityType === 'MTEXT'))
            return fail('text source leaf changed');
        const angle = placement.multiline ? 0 : placement.degrees * Math.PI / 180, cos = Math.cos(angle), sin = Math.sin(angle);
        if (!sameVector(primitive[1], placement.anchor) || !sameVector(primitive[2], [cos, sin, 0]) || !sameVector(primitive[3], [-sin, cos, 0]) || !sameOrientation(primitive[2], primitive[3], [cos, sin, 0], [-sin, cos, 0]))
            return fail('native text baseline plane changed');
        const text = array(primitive[4], 11);
        if (text[0] !== 'T' || text[1] !== 0 || text[2] !== 0 || text[5] !== 0 || text[3] !== plan.encodedText || text[6] !== placement.horizontalAlign || text[7] !== placement.verticalAlign)
            return fail('text literal, baseline normalization or alignment changed');
        equalNumber(text[4], placement.height, 'text height');
        equalNumber(text[8], placement.widthFactor, 'text width factor');
        equalNumber(text[9], placement.multiline ? placement.referenceWidth : 0, 'text reference width');
        if (text[10] !== (placement.multiline ? placement.attachment ?? 1 : 0))
            return fail('text attachment changed');
        const textBlock = plan.blocks.find(block => handle(block.entityHandle) === textKey);
        if (placement.owner !== (textBlock?.ownerHandle))
            return fail('expected text leaf ownership changed');
    }
    if (usedBlocks.size !== blocks.length)
        return fail('an unplanned or unused block is present');
    for (const [key, root] of expectedRoots) {
        if (usedRoots.has(key))
            continue;
        if (['TEXT', 'MTEXT', 'INSERT'].includes(root.entityType))
            return fail('an authored annotation has no text plan');
        const primitive = modelByHandle.get(key)!.primitive;
        if (primitive[0] === 'I3' || primitive[0] === 'G3' && array(primitive[4])[0] === 'T')
            return fail('a geometry root contains an unplanned annotation');
    }
    return { physicalEntityCount: seen.size, logicalTextCount: plans.length, blockCount: blocks.length };
}
