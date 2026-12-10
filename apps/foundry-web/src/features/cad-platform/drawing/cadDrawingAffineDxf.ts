import { cadDxfAffinePlacement, type CadDxfAffinePlacement } from '#shared/cad-dxf-affine';
import type {CadRegionFrame} from '#shared/cad-region';
import type { CadDxfPair, CadDxfTextWriter } from '#shared/cad-text-dxf-writer';
export type CadDrawingAffineDxfWriter = Pick<CadDxfTextWriter, 'entities' | 'origin' | 'worldNumber' | 'handle' | 'common' | 'table' | 'section' | 'allocateBlockName'>;
export type CadDrawingAffineDxfBlock = {
    name: string;
    ownerHandle: string;
    beginHandle: string;
    endHandle: string;
    entityHandle: string;
    base: readonly [
        number,
        number,
        number
    ];
};
export type CadDrawingAffineDxfInsert = {
    handle: string;
    ownerHandle?: string;
    blockName: string;
    childHandle: string;
    anchor: readonly [
        number,
        number,
        number
    ];
    scaleX: number;
    scaleY: number;
    rotationDeg: number;
};
export type CadDrawingAffineDxfPlan = {
    rootHandle:string; leafHandle:string; blocks:readonly CadDrawingAffineDxfBlock[];
    inserts:readonly CadDrawingAffineDxfInsert[]; physicalHandles:readonly string[];
    placement:CadDxfAffinePlacement;
};
const pair = (code: number, value: number | string): CadDxfPair => [code, String(Object.is(value, -0) ? 0 : value)];
const position = (point: readonly [
    number,
    number
], z = 0): CadDxfPair[] => [pair(10, point[0]), pair(20, point[1]), pair(30, z)];
/** Error-free TwoSum certificate. Overflow also requires separate translations. */
function translationNeedsLayer(first: number, second: number): boolean {
    const sum = first + second;
    if (!Number.isFinite(sum))
        return true;
    const secondPart = sum - first;
    const residual = (first - (sum - secondPart)) + (second - secondPart);
    return residual !== 0;
}
export function cadDrawingAppendAffineDxf(
    frame:CadRegionFrame, layer:string, writer:CadDrawingAffineDxfWriter,
    leafKind:string, leafPairs:(header:CadDxfPair[])=>CadDxfPair[],
    options:{blockPrefix:string;label:string;placement?:CadDxfAffinePlacement;phase?:{center:readonly[number,number];placement:CadDxfAffinePlacement}},
):CadDrawingAffineDxfPlan {
    const placement=options.placement??cadDxfAffinePlacement(frame.xAxis,frame.yAxis);
    const blockPrefix=options.blockPrefix,label=options.label;
    const blockBase = frame.origin;
    if ([...blockBase, ...frame.anchor, ...writer.origin].some(value => !Number.isFinite(value)))
        throw Error(label + ' DXF coordinates must be finite');
    const layeredTranslation = translationNeedsLayer(writer.origin[0], frame.anchor[0]) || translationNeedsLayer(writer.origin[1], frame.anchor[1]);
    const anchor: [
        number,
        number,
        number
    ] = layeredTranslation ? [frame.anchor[0], frame.anchor[1], 0] : [writer.worldNumber(frame.anchor[0], 0), writer.worldNumber(frame.anchor[1], 1), writer.origin[2]];
    if (!anchor.every(Number.isFinite))
        throw Error(label + ' DXF anchor cannot be represented');
    const blockPairs = writer.section('BLOCKS'), recordOwner = writer.table('BLOCK_RECORD', []), blocks: CadDrawingAffineDxfBlock[] = [], inserts: CadDrawingAffineDxfInsert[] = [], physical: string[] = [];
    function common(kind: string, owner?: string): CadDxfPair[] {
        const id = writer.handle(), pairs = writer.common(kind, layer, id, owner);
        if (pairs.find(([code]) => code === 5)?.[1] !== id)
            throw Error(label + ' DXF writer returned an inconsistent handle');
        physical.push(id);
        return pairs;
    }
    let leafHandle='';
    function leaf(owner:string):CadDxfPair[]{
        const header=common(leafKind,owner);
        leafHandle=physical[physical.length-1]!;
        return leafPairs(header);
    }
    function block(base: readonly [
        number,
        number
    ], content: (owner: string) => CadDxfPair[]): CadDrawingAffineDxfBlock {
        const owner = writer.handle(), name = writer.allocateBlockName(blockPrefix + owner);
        writer.table('BLOCK_RECORD', [[pair(0, 'BLOCK_RECORD'), pair(5, owner), pair(330, recordOwner), pair(100, 'AcDbSymbolTableRecord'), pair(100, 'AcDbBlockTableRecord'), pair(2, name)]]);
        const begin = common('BLOCK', owner), beginHandle = physical[physical.length - 1]!, body = content(owner), entityHandle = body.find(([code]) => code === 5)![1], end = common('ENDBLK', owner), endHandle = physical[physical.length - 1]!;
        blockPairs.push(...begin, pair(100, 'AcDbBlockBegin'), pair(2, name), pair(70, 0), ...position(base), pair(3, name), pair(1, ''), ...body, ...end, pair(100, 'AcDbBlockEnd'));
        const result = { name, ownerHandle: owner, beginHandle, endHandle, entityHandle, base: [base[0], base[1], 0] as const };
        blocks.push(result);
        return result;
    }
    function insert(target: CadDrawingAffineDxfBlock, at: readonly [
        number,
        number,
        number
    ], scaleX: number, scaleY: number, rotation: number, owner?: string): CadDxfPair[] {
        const header = common('INSERT', owner), handle = physical[physical.length - 1]!;
        inserts.push({ handle, ...(owner ? { ownerHandle: owner } : {}), blockName: target.name, childHandle: target.entityHandle, anchor: [...at], scaleX, scaleY, rotationDeg: rotation });
        return [...header, pair(100, 'AcDbBlockReference'), pair(2, target.name), ...position([at[0], at[1]], at[2]), pair(41, scaleX), pair(42, scaleY), pair(43, 1), pair(50, rotation)];
    }
    const phase = options.phase;
    const leafBlock = block(phase ? phase.center : blockBase, leaf);
    const phaseTarget = phase && !phase.placement.singleInsert ? block([0, 0], owner => insert(leafBlock, [0, 0, 0], 1, 1, phase.placement.innerDegrees, owner)) : leafBlock;
    const inner = phase ? block(blockBase, owner => insert(phaseTarget, [phase.center[0], phase.center[1], 0], phase.placement.scaleX, phase.placement.scaleY, phase.placement.outerDegrees, owner)) : leafBlock;
    const target = placement.singleInsert ? inner : block([0, 0], owner => insert(inner, [0, 0, 0], 1, 1, placement.innerDegrees, owner));
    if (layeredTranslation) {
        const translated = block([0, 0], owner => insert(target, anchor, placement.scaleX, placement.scaleY, placement.outerDegrees, owner));
        writer.entities.push(...insert(translated, writer.origin, 1, 1, 0));
    }
    else {
        writer.entities.push(...insert(target, anchor, placement.scaleX, placement.scaleY, placement.outerDegrees));
    }
    return {rootHandle:inserts[inserts.length-1]!.handle,leafHandle,blocks,inserts,physicalHandles:physical,placement};
}
