import { cadDxfAffinePlacement, type CadDxfAffinePlacement } from '#shared/cad-dxf-affine';
import { cadRegionTopology, type CadRegionGeometry } from '#shared/cad-region';
import type { CadDxfPair } from '#shared/cad-text-dxf-writer';
import {cadDrawingAppendAffineDxf} from './cadDrawingAffineDxf';
import type {CadDrawingAffineDxfWriter,CadDrawingAffineDxfBlock,CadDrawingAffineDxfInsert} from './cadDrawingAffineDxf';
export type CadDrawingRegionDxfWriter=CadDrawingAffineDxfWriter;
export type CadDrawingRegionDxfBlock=CadDrawingAffineDxfBlock;
export type CadDrawingRegionDxfInsert=CadDrawingAffineDxfInsert;
export type CadDrawingRegionDxfPlan = {
    rootHandle: string;
    hatchHandle: string;
    blocks: readonly CadDrawingRegionDxfBlock[];
    inserts: readonly CadDrawingRegionDxfInsert[];
    physicalHandles: readonly string[];
    placement: CadDxfAffinePlacement;
    derivedSolid: true;
    sourcePatternName?: string;
};
const pair = (code: number, value: number | string): CadDxfPair => [code, String(Object.is(value, -0) ? 0 : value)];
const position = (point: readonly [
    number,
    number
], z = 0): CadDxfPair[] => [pair(10, point[0]), pair(20, point[1]), pair(30, z)];
/** Append a derived SOLID HATCH without flattening its source-local coordinates.
 * Block bases retain origin and INSERTs carry the complete certified frame. */
export function cadDrawingAppendRegionDxf(region: CadRegionGeometry, layer: string, writer: CadDrawingRegionDxfWriter, metadata: {
    sourcePatternName?: string;
} = {}): CadDrawingRegionDxfPlan {
    const placement = cadDxfAffinePlacement(region.frame.xAxis, region.frame.yAxis);
    const topology = cadRegionTopology(region.loops), depths = new Map(topology.contours.map(contour => [contour.loopId, contour.depth]));
    if (![0, 1, 2].includes(region.hatchStyle) || region.loops.some(loop => !depths.has(loop.id)))
        throw Error('Region DXF requires complete original loop roles');
    if (metadata.sourcePatternName !== undefined && (typeof metadata.sourcePatternName !== 'string' || /[\x00-\x1f\x7f]/u.test(metadata.sourcePatternName)))
        throw Error('Region source pattern metadata is invalid');
    const plan=cadDrawingAppendAffineDxf(region.frame,layer,writer,'HATCH',header=>{
        const paths = region.loops.flatMap(loop => {
            const depth = depths.get(loop.id)!, flags = 2 | (depth === 0 ? 1 : depth === 1 ? 16 : 0), hasBulges = loop.bulges.some(value => value !== 0);
            return [pair(92, flags), pair(72, hasBulges ? 1 : 0), pair(73, 1), pair(93, loop.points.length), ...loop.points.flatMap((point, index) => [pair(10, point[0]), pair(20, point[1]), ...(hasBulges ? [pair(42, loop.bulges[index]!)] : [])]), pair(97, 0)];
        });
        return [...header, pair(100, 'AcDbHatch'), ...position([0, 0]), pair(210, 0), pair(220, 0), pair(230, 1), pair(2, 'SOLID'), pair(70, 1), pair(71, 0), pair(91, region.loops.length), ...paths, pair(75, region.hatchStyle), pair(76, 1), pair(98, 0)];
    },{blockPrefix:'CEDGE_REGION_',label:'Region',placement});
    return {rootHandle:plan.rootHandle,hatchHandle:plan.leafHandle,blocks:plan.blocks,inserts:plan.inserts,physicalHandles:plan.physicalHandles,placement,derivedSolid:true,...(metadata.sourcePatternName!==undefined?{sourcePatternName:metadata.sourcePatternName}:{})};
}
