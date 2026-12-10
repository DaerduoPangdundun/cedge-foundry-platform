import {cadDrawingAppendEllipseDxf} from './cadDrawingEllipseDxf';
import {cadDrawingAppendSplineDxf} from './cadDrawingSplineDxf';
import {cadDrawingAppendPointDxf} from './cadDrawingPointDxf';
import {cadDrawingAppendRegionDxf} from './cadDrawingRegionDxf';
import {cadAppendDxfText,type CadDxfTextWriter} from '#shared/cad-text-dxf-writer';
import {cadDrawingRadialDimensionLayout} from './cadDrawingRadialDimensionLayout';
import {cadDrawingToleranceSuffix,type CadDrawingDimensionTolerance} from './cadDrawingDimensionTolerance';
import { cadValidateDrawingDocument, type CadDrawingDocument, type CadDrawingPoint } from './cadDrawingDocument';
import {cadDrawingArcSweepDimensionGeometry,cadDrawingArcSweepDimensionText} from './cadDrawingArcSweepDimension';
import {cadDrawingArcLengthDimensionGeometry} from './cadDrawingArcLengthDimension';
import {cadDrawingAngularDimensionGeometry} from './cadDrawingAngularDimension';
import { cadDrawingDimensionGeometry } from './cadDrawingGeometry';
import { cadDrawingNormalizeAngle } from './cadDrawingArc';
import {cadDrawingProjectedDimensionLayout} from './cadDrawingProjectedDimension';

type Pair = [number, string];
type Section = { name: string; pairs: Pair[] };
const p = (code: number, value: number | string): Pair => [code, String(Object.is(value, -0) ? 0 : value)];
const xy = (code: number, point: CadDrawingPoint, elevation = 0): Pair[] => [p(code, point[0]), p(code + 10, point[1]), p(code + 20, elevation)];
function parseBase(source: string): Section[] {
  if (source.length > 30_000_000) throw Error('Base DXF exceeds supported size');
  const lines = source.replace(/^\uFEFF/u, '').replace(/\r\n/gu, '\n').trimEnd().split('\n');
  if (lines.length % 2) throw Error('Malformed base DXF pairs');
  const pairs: Pair[] = [];
  for (let i = 0; i < lines.length; i += 2) {
    if (!/^\s*\d+\s*$/u.test(lines[i]!)) throw Error('Malformed base DXF group code');
    pairs.push([Number(lines[i]), lines[i + 1]!]);
  }
  const sections: Section[] = []; let current: Section | undefined; let eof = false;
  for (let i = 0; i < pairs.length; i++) {
    const pair = pairs[i]!;
    if (pair[0] === 0 && pair[1].trim() === 'SECTION') {
      if (current || pairs[i + 1]?.[0] !== 2 || eof) throw Error('Malformed base DXF section');
      const name = pairs[++i]![1].trim();
      if (sections.some(section => section.name === name)) throw Error('Duplicate base DXF section');
      current = { name, pairs: [] }; sections.push(current);
    } else if (pair[0] === 0 && pair[1].trim() === 'ENDSEC') {
      if (!current) throw Error('Malformed base DXF section end'); current = undefined;
    } else if (pair[0] === 0 && pair[1].trim() === 'EOF') {
      if (current || eof || i !== pairs.length - 1) throw Error('Malformed base DXF EOF'); eof = true;
    } else if (current) current.pairs.push(pair);
    else if (pair[0] !== 999) throw Error('Malformed base DXF structure');
  }
  if (current || !eof || !sections.some(section => section.name === 'ENTITIES')) throw Error('Base DXF requires ENTITIES and EOF');
  return sections;
}
/** Real 2D DXF entities, with linked dimensions recomputed at export time.
 * Existing native DXF sections are retained; new handles and layer/block symbols cannot collide.
 */
export function cadDrawingDxf(input: CadDrawingDocument, options: { baseDxf?: string } = {}): string {
  const document = cadValidateDrawingDocument(input);
  const origin: [number,number,number] = document.originMetres ?? [0, 0, 0];
  const worldNumber = (value: number, axis: number) => { const result = value + origin[axis]!; if (!Number.isFinite(result)) throw Error('Drawing world coordinates overflow'); return result; };
  const world = (code: number, point: CadDrawingPoint) => xy(code, [worldNumber(point[0], 0), worldNumber(point[1], 1)], origin[2]);
  const sections = options.baseDxf ? parseBase(options.baseDxf) : [];
  const section = (name: string) => {
    let found = sections.find(section => section.name === name);
    if (!found) { found = { name, pairs: [] }; sections.push(found); }
    return found.pairs;
  };
  const header = section('HEADER');
  const units = header.findIndex(([code, value]) => code === 9 && value.trim() === '$INSUNITS');
  if (units >= 0 && (header[units + 1]?.[0] !== 70 || Number(header[units + 1]?.[1]) !== 6)) throw Error('Base DXF must use metres');
  if (units < 0) header.push(p(9, '$INSUNITS'), p(70, 6));
  if (!header.some(([code, value]) => code === 9 && value === '$ACADVER')) header.unshift(p(9, '$ACADVER'), p(1, 'AC1021'));
  let highest = 0x100n;
  for (const { pairs } of sections) for (const [code, value] of pairs) if (code === 5 || code === 105) {
    if (!/^[0-9a-f]{1,16}$/iu.test(value.trim())) throw Error('Malformed base DXF handle');
    const handle = BigInt('0x' + value.trim()); if (handle >= highest) highest = handle + 1n;
  }
  const handle = () => (highest++).toString(16).toUpperCase();
  const tables = section('TABLES'), entities = section('ENTITIES');
  const symbols = new Set(sections.flatMap(section => section.pairs.filter(([code]) => code === 2).map(([, value]) => value.toUpperCase())));
  function table(name: string, records: Pair[][], tableHandle?: string): string {
    const index = tables.findIndex(([code, value], i) => code === 0 && value === 'TABLE' && tables[i + 1]?.[1] === name);
    if (index < 0) {
      const owner = tableHandle ?? handle();
      tables.push(p(0, 'TABLE'), p(2, name), p(5, owner), p(100, 'AcDbSymbolTable'), p(70, records.length), ...(name === 'DIMSTYLE' ? [p(100, 'AcDbDimStyleTable')] : []), ...records.flat(), p(0, 'ENDTAB'));
      return owner;
    }
    const end = tables.findIndex(([code, value], i) => i > index && code === 0 && value === 'ENDTAB');
    if (end < 0) throw Error('Malformed base DXF symbol table');
    let owner = tables.slice(index, end).find(([code]) => code === 5)?.[1];
    if (!owner) { owner = tableHandle ?? handle(); tables.splice(index + 2, 0, p(5, owner)); }
    const newEnd = tables.findIndex(([code, value], i) => i > index && code === 0 && value === 'ENDTAB');
    const count = tables.findIndex(([code], i) => i > index && i < newEnd && code === 70);
    if (count >= 0) tables[count] = p(70, Number(tables[count]![1]) + records.length);
    tables.splice(newEnd, 0, ...records.flat()); return owner;
  }
  const layerOwner = table('LAYER', []), layerNames = new Map<string, string>();
  const layerRecords: Pair[][] = [];
  document.layers.forEach(layer => {
    // IDs, rather than user names, retain identity even when two layer labels match.
    const stem = 'CEDGE_2D_' + layer.name.replace(/[<>/\\":;?*|=]/gu, '_').slice(0, 220); let name = stem, suffix = 1;
    while (symbols.has(name.toUpperCase())) name = stem + '_' + suffix++;
    symbols.add(name.toUpperCase()); layerNames.set(layer.id, name);
    layerRecords.push([p(0, 'LAYER'), p(5, handle()), p(330, layerOwner), p(100, 'AcDbSymbolTableRecord'), p(100, 'AcDbLayerTableRecord'), p(2, name), p(70, layer.locked ? 4 : 0), p(62, layer.visible ? 7 : -7), p(6, 'CONTINUOUS')]);
  });
  table('LAYER', layerRecords);
  if (!symbols.has('CONTINUOUS')) {
    const owner = table('LTYPE', []);
    table('LTYPE', [[p(0, 'LTYPE'), p(5, handle()), p(330, owner), p(100, 'AcDbSymbolTableRecord'), p(100, 'AcDbLinetypeTableRecord'), p(2, 'CONTINUOUS'), p(70, 0), p(3, 'Solid line'), p(72, 65), p(73, 0), p(40, 0)]]);
  }
  const common = (kind: string, layer: string, id = handle(), owner?: string): Pair[] => [p(0, kind), p(5, id), ...(owner ? [p(330, owner)] : []), p(100, 'AcDbEntity'), p(8, layer)];
  let textStyleName:string|undefined;
  function textStyle():string {
    if(textStyleName)return textStyleName;
    let name='CEDGE_TEXT',suffix=1;
    while(symbols.has(name.toUpperCase()))name='CEDGE_TEXT_'+suffix++;
    symbols.add(name.toUpperCase());
    const owner=table('STYLE',[]);
    table('STYLE',[[p(0,'STYLE'),p(5,handle()),p(330,owner),p(100,'AcDbSymbolTableRecord'),p(100,'AcDbTextStyleTableRecord'),p(2,name),p(70,0),p(40,0),p(41,1),p(50,0),p(71,0),p(42,.2),p(3,'arial.ttf'),p(4,'')]]);
    textStyleName=name;return name;
  }
  const textWriter:CadDxfTextWriter={
    entities,origin,worldNumber,handle,common,textStyle,table,section,
    allocateBlockName:stem=>{
      let name=stem,suffix=1;
      while(symbols.has(name.toUpperCase()))name=stem+'_'+suffix++;
      symbols.add(name.toUpperCase());return name;
    }
  };

  for (const entity of document.entities) {
    // Local coordinates may be valid while translation to WCS erases an edge.
    // Reject only complete loss of a real edge; do not impose a new world tolerance.
    if (entity.kind === 'line' || entity.kind === 'polyline' || entity.kind === 'path') {
      const localPoints = entity.kind === 'line' ? [entity.start, entity.end] : entity.points;
      const worldPoints = localPoints.map(point => [worldNumber(point[0], 0), worldNumber(point[1], 1)] as CadDrawingPoint);
      const edgeCount = entity.kind === 'line' || !entity.closed ? worldPoints.length - 1 : worldPoints.length;
      for (let index = 0; index < edgeCount; index++) {
        const start = worldPoints[index]!, end = worldPoints[(index + 1) % worldPoints.length]!;
        if (end[0] === start[0] && end[1] === start[1]) throw Error('Cannot export DXF: world-coordinate precision collapses a drawing edge; the retained world origin cannot represent this geometry');
      }
    }
    const layer = layerNames.get(entity.layerId)!;
    if (entity.kind === 'spline') {cadDrawingAppendSplineDxf(entity, layer, textWriter); continue;}
    if (entity.kind === 'ellipse') {cadDrawingAppendEllipseDxf(entity, layer, textWriter); continue;}
    if(entity.kind==='region'){cadDrawingAppendRegionDxf(entity,layer,textWriter,{sourcePatternName:entity.sourcePattern?.name});continue;}
    if(entity.kind==='text'){cadAppendDxfText(entity,layer,textWriter);continue;}
    if (entity.kind === 'point') cadDrawingAppendPointDxf(entity,layer,textWriter);
    else if (entity.kind === 'line') entities.push(...common('LINE', layer), p(100, 'AcDbLine'), ...world(10, entity.start), ...world(11, entity.end));
    else if (entity.kind === 'circle') entities.push(...common('CIRCLE', layer), p(100, 'AcDbCircle'), ...world(10, entity.center), p(40, entity.radius));
    // Autodesk ARC DXF uses AcDbCircle + AcDbArc and CCW angles in degrees.
    // https://help.autodesk.com/cloudhelp/2026/ENU/AutoCAD-DXF/files/GUID-0B14D8F1-0EBA-44BF-9108-57D8CE614BC8.htm
    else if (entity.kind === 'arc') entities.push(...common('ARC', layer), p(100, 'AcDbCircle'), ...world(10, entity.center), p(40, entity.radius), p(100, 'AcDbArc'),
      p(50, cadDrawingNormalizeAngle(entity.startAngle + (entity.sweepAngle < 0 ? entity.sweepAngle : 0)) * 180 / Math.PI),
      p(51, cadDrawingNormalizeAngle(entity.startAngle + (entity.sweepAngle > 0 ? entity.sweepAngle : 0)) * 180 / Math.PI));
    // Autodesk LWPOLYLINE group 42 stores each directed edge's analytic bulge.
    // https://help.autodesk.com/cloudhelp/2026/ENU/AutoCAD-DXF/files/GUID-748FC305-F3F2-4F74-825A-61F04D757A50.htm
    else entities.push(...common('LWPOLYLINE', layer), p(100, 'AcDbPolyline'), p(90, entity.points.length), p(70, entity.closed ? 1 : 0), p(38, origin[2]!), ...(entity.kind === 'path' && entity.constantWidth !== undefined ? [p(43, entity.constantWidth)] : []), ...entity.points.flatMap((point,index) => [p(10, worldNumber(point[0], 0)), p(20, worldNumber(point[1], 1)), ...(entity.kind==='path'?[p(42,entity.bulges[index]??0)]:[])]));
  }
  if (document.dimensions.length) {
    const blocks = section('BLOCKS'), blockOwner = table('BLOCK_RECORD', []), records: Pair[][] = [];
    const multiplier = document.displayUnit === 'mm' ? 1000 : document.displayUnit === 'cm' ? 100 : 1;
    // DIMENSION group 1 is computed text, not a numeric source-unit override.
    // DIMLFAC/DIMPOST retain display units independently of metre geometry.
    // Autodesk: Common Dimension group 1/3; DIMSTYLE group 144/3.
    const dimensionStyles = new Map<string, string>();
    const dimensionStyle = (angular: boolean, tolerance?: CadDrawingDimensionTolerance): string => {
      const key = tolerance ? `${tolerance.plus}/${tolerance.minus}` : angular ? 'angle' : 'length';
      const existing = dimensionStyles.get(key); if (existing) return existing;
      const stem = angular ? 'CEDGE_DIM_ANGLE' : 'CEDGE_DIM_' + (document.displayUnit ?? 'm').toUpperCase() + (tolerance ? '_TOL' : '');
      let name = stem, suffix = 1; while (symbols.has(name.toUpperCase())) name = stem + '_' + suffix++;
      symbols.add(name.toUpperCase());
      const owner = table('DIMSTYLE', []);
      table('DIMSTYLE', [[p(0, 'DIMSTYLE'), p(105, handle()), p(330, owner), p(100, 'AcDbSymbolTableRecord'), p(100, 'AcDbDimStyleTableRecord'),
        p(2, name), p(70, 0), p(3, angular ? '' : '<>' + (document.displayUnit ?? 'm')), p(144, angular ? 1 : multiplier),
        p(277, 2), p(271, 8), p(278, 46), p(78, 8), p(275, 0), p(179, 8),
        // DIMLFAC scales measured geometry. DIMTP and DIMTM are already in display units.
        ...(tolerance ? [p(71, 1), p(47, tolerance.plus * multiplier), p(48, tolerance.minus * multiplier), p(272, 8), p(284, 8), p(146, .8)] : [])]]);
      dimensionStyles.set(key, name); return name;
    }
    const entityMap = new Map(document.entities.map(entity => [entity.id, entity]));
    for (const dimension of document.dimensions) {
      const entity = entityMap.get(dimension.entityId)!;
      const layer = layerNames.get(entity.layerId)!;
      if(dimension.kind==='arc-sweep'){
        const layout=cadDrawingArcSweepDimensionGeometry(entity,dimension),label='Arc sweep = '+cadDrawingArcSweepDimensionText(layout,'en-US',true);
        // Presentation-only TEXT + leader: directed major/CW sweeps are not
        // misrepresented as a native minor angular DIMENSION or external link.
        entities.push(...common('LEADER',layer),p(100,'AcDbLeader'),p(3,dimensionStyle(false)),
          p(71,0),p(72,0),p(73,3),p(75,0),p(76,2),...world(10,layout.anchor),...world(10,layout.labelPoint),
          ...common('TEXT',layer),p(100,'AcDbText'),...world(10,layout.labelPoint),p(40,Math.min(Math.abs(layout.offset)/4,.25)),p(1,label),p(50,0));
        continue;
      }
      if(dimension.kind==='arc-length'){
        const layout=cadDrawingArcLengthDimensionGeometry(entity,dimension),label='Arc length = '+Number((layout.value*multiplier).toPrecision(12))+' '+(document.displayUnit??'m');
        // Honest presentation-only TEXT + leader. No native DIMENSION claim or
        // downstream associative semantics are attached to this exported text.
        entities.push(...common('LEADER',layer),p(100,'AcDbLeader'),p(3,dimensionStyle(false)),
          p(71,0),p(72,0),p(73,3),p(75,0),p(76,2),...world(10,layout.anchor),...world(10,layout.labelPoint),
          ...common('TEXT',layer),p(100,'AcDbText'),...world(10,layout.labelPoint),p(40,Math.min(Math.abs(layout.offset)/4,.25)),p(1,label),p(50,0));
        continue;
      }
      const owner = handle();
      let name = '*DCD' + owner; while (symbols.has(name.toUpperCase())) name += '_'; symbols.add(name.toUpperCase());
      records.push([p(0, 'BLOCK_RECORD'), p(5, owner), p(330, blockOwner), p(100, 'AcDbSymbolTableRecord'), p(100, 'AcDbBlockTableRecord'), p(2, name)]);
      if (dimension.kind === 'angle') {
        const angular = cadDrawingAngularDimensionGeometry({ ...document, entities: [entity] }, dimension);
        // Autodesk 3-point angular DXF: type 5, center=15, rays=13/14,
        // dimension arc placement=10 and text midpoint=11 (default XY OCS=WCS).
        // DXF rays 13 -> 14 describe the selected CCW sweep, so reverse
        // the source rays when our local annotation has a negative sweep.
        // https://help.autodesk.com/cloudhelp/2024/ENU/AutoCAD-DXF/files/GUID-09821B78-9F8E-43BA-82F2-8C931485EDC9.htm
        // https://help.autodesk.com/cloudhelp/2024/ENU/AutoCAD-DXF/files/GUID-EDD54EAC-A339-4EBA-AEA6-EC8066505E2B.htm
        const label = (Number(angular.valueDegrees.toPrecision(12))===360&&angular.valueDegrees<360?angular.valueDegrees:Number(angular.valueDegrees.toPrecision(12))) + '\\U+00B0';
        const line = (a: CadDrawingPoint, b: CadDrawingPoint) => [...common('LINE', layer, handle(), owner), p(100, 'AcDbLine'), ...world(10, a), ...world(11, b)];
        const first = cadDrawingNormalizeAngle(angular.startAngle + (angular.sweepAngle < 0 ? angular.sweepAngle : 0)) * 180 / Math.PI;
        const last = cadDrawingNormalizeAngle(angular.startAngle + (angular.sweepAngle > 0 ? angular.sweepAngle : 0)) * 180 / Math.PI;
        blocks.push(...common('BLOCK', layer, handle(), owner), p(100, 'AcDbBlockBegin'), p(2, name), p(70, 1), ...xy(10, [0, 0]), p(3, name), p(1, ''),
          ...line(angular.center, angular.arcStart), ...line(angular.center, angular.arcEnd),
          ...common('ARC', layer, handle(), owner), p(100, 'AcDbCircle'), ...world(10, angular.center), p(40, angular.radius), p(100, 'AcDbArc'), p(50, first), p(51, last),
          ...common('TEXT', layer, handle(), owner), p(100, 'AcDbText'), ...world(10, angular.labelPoint), p(40, Math.min(angular.radius / 5, .25)), p(1, label), p(50, 0),
          ...common('ENDBLK', layer, handle(), owner), p(100, 'AcDbBlockEnd'));
        entities.push(...common('DIMENSION', layer), p(100, 'AcDbDimension'), p(2, name), ...world(10, angular.labelPoint), ...world(11, angular.labelPoint), p(70, 32 + 5), p(1, '<>'), p(3, dimensionStyle(true)), p(42, angular.valueRad),
          p(100, 'AcDb3PointAngularDimension'), ...world(13, angular.sweepAngle<0?angular.rayEnd:angular.rayStart), ...world(14, angular.sweepAngle<0?angular.rayStart:angular.rayEnd), ...world(15, angular.center));
        continue;
      }
      const { start, end, value, offset } = cadDrawingDimensionGeometry({ ...document, entities: [entity] }, dimension);
      const toleranceText = cadDrawingToleranceSuffix(dimension.tolerance, metres => String(Number((metres * multiplier).toPrecision(12))))
        .replace('\u00b1', '%%p');
      if (dimension.kind === 'aligned' && dimension.axis !== undefined) {
        const layout = cadDrawingProjectedDimensionLayout(start, end, offset, dimension.axis);
        const projectedAxis = dimension.axis === 'x' ? 0 : 1;
        const worldProjection = Math.abs(worldNumber(end[projectedAxis], projectedAxis) - worldNumber(start[projectedAxis], projectedAxis));
        if (!Number.isFinite(worldProjection) || layout.value > 0 && worldProjection === 0) throw Error('Projected dimension loses precision in world coordinates');
        const label = Number((layout.value * multiplier).toPrecision(12)) + toleranceText + (toleranceText ? ' ' : '') + (document.displayUnit ?? 'm');
        const line = (from: CadDrawingPoint, to: CadDrawingPoint) => [...common('LINE', layer, handle(), owner), p(100, 'AcDbLine'), ...world(10, from), ...world(11, to)];
        blocks.push(...common('BLOCK', layer, handle(), owner), p(100, 'AcDbBlockBegin'), p(2, name), p(70, 1), ...xy(10, [0, 0]), p(3, name), p(1, ''),
          ...line(layout.a, layout.b), ...line(start, layout.a), ...line(end, layout.b),
          ...common('TEXT', layer, handle(), owner), p(100, 'AcDbText'), ...world(10, layout.textPoint), p(40, layout.height), p(1, label), p(50, layout.angle), p(72, 1), ...world(11, layout.textPoint), p(100, 'AcDbText'), p(73, 2),
          ...common('ENDBLK', layer, handle(), owner), p(100, 'AcDbBlockEnd'));
        // Autodesk rotated linear dimensions use type 0, actual WCS definition
        // points, and both aligned and rotated subclasses (not aligned type 1).
        // https://help.autodesk.com/cloudhelp/2024/ENU/AutoCAD-DXF/files/GUID-F0004556-493C-48D5-8619-61D6ADF05C04.htm
        entities.push(...common('DIMENSION', layer), p(100, 'AcDbDimension'), p(2, name), ...world(10, layout.b), ...world(11, layout.textPoint), p(70, 32), p(1, '<>'), p(3, dimensionStyle(false, dimension.tolerance)), p(42, layout.value),
          p(100, 'AcDbAlignedDimension'), ...world(13, start), ...world(14, end), p(50, layout.angle), p(100, 'AcDbRotatedDimension'));
        continue;
      }
      const dx = end[0] - start[0], dy = end[1] - start[1], length = Math.hypot(dx, dy);
      const radial = dimension.kind !== 'aligned', radialLayout = radial ? cadDrawingRadialDimensionLayout(start, end, offset, dimension.textOffset) : null;
      const normal: CadDrawingPoint = [-dy / length * offset, dx / length * offset];
      const a: CadDrawingPoint = radial ? start : [start[0] + normal[0], start[1] + normal[1]];
      const b: CadDrawingPoint = radial ? end : [end[0] + normal[0], end[1] + normal[1]];
      const textPoint: CadDrawingPoint = radialLayout
        ? radialLayout.textPoint
        : [a[0] + (b[0] - a[0]) / 2, a[1] + (b[1] - a[1]) / 2 + Math.min(Math.abs(offset) / 8, length / 10)];
      const explicitRadialText=radial&&dimension.textOffset!==undefined;
      if(explicitRadialText&&dimension.textOffset!==0){const midpoint:CadDrawingPoint=[start[0]+dx/2,start[1]+dy/2];if(worldNumber(textPoint[0],0)===worldNumber(midpoint[0],0)&&worldNumber(textPoint[1],1)===worldNumber(midpoint[1],1))throw Error('Radial text offset loses precision in world coordinates');}
      const label = (dimension.kind === 'radius' ? 'R' : dimension.kind === 'diameter' ? '%%c' : '') + Number((value * multiplier).toPrecision(12)) + toleranceText + (toleranceText ? ' ' : '') + (document.displayUnit ?? 'm');
      const line = (from: CadDrawingPoint, to: CadDrawingPoint) => [...common('LINE', layer, handle(), owner), p(100, 'AcDbLine'), ...world(10, from), ...world(11, to)];
      blocks.push(...common('BLOCK', layer, handle(), owner), p(100, 'AcDbBlockBegin'), p(2, name), p(70, 1), ...xy(10, [0, 0]), p(3, name), p(1, ''),
        ...line(a, b), ...(!radial ? [...line(start, a), ...line(end, b)] : []),
        ...common('TEXT', layer, handle(), owner), p(100, 'AcDbText'), ...world(10, textPoint), p(40, radialLayout ? radialLayout.textHeight : Math.min(Math.abs(offset) / 4, length / 8, .25)), p(1, label), p(50, Math.atan2(dy, dx) * 180 / Math.PI), ...(explicitRadialText?[p(72,1),...world(11,textPoint),p(100,'AcDbText'),p(73,2)]:[]),
        ...common('ENDBLK', layer, handle(), owner), p(100, 'AcDbBlockEnd'));
      entities.push(...common('DIMENSION', layer), p(100, 'AcDbDimension'), p(2, name), ...world(10, dimension.kind === 'radius' ? start : b), ...world(11, textPoint), p(70, 32 + (dimension.kind === 'aligned' ? 1 : dimension.kind === 'diameter' ? 3 : 4) + (explicitRadialText?128:0)), p(1, '<>'), p(3, dimensionStyle(false, dimension.tolerance)), p(42, value),
        ...(radial ? [p(100, dimension.kind === 'radius' ? 'AcDbRadialDimension' : 'AcDbDiametricDimension'), ...world(15, dimension.kind === 'radius' ? end : start), p(40, radialLayout!.leaderLength)]
          : [p(100, 'AcDbAlignedDimension'), ...world(13, start), ...world(14, end)]));
    }
    table('BLOCK_RECORD', records);
  }
  const seed = header.findIndex(([code, value]) => code === 9 && value === '$HANDSEED');
  if (seed >= 0) header.splice(seed + 1, 1, p(5, highest.toString(16).toUpperCase()));
  else header.push(p(9, '$HANDSEED'), p(5, highest.toString(16).toUpperCase()));
  // Standard section order also covers bases which did not contain TABLES/BLOCKS.
  const rank = ['HEADER', 'CLASSES', 'TABLES', 'BLOCKS', 'ENTITIES', 'OBJECTS', 'THUMBNAILIMAGE'];
  sections.sort((a, b) => (rank.includes(a.name) ? rank.indexOf(a.name) : rank.length) - (rank.includes(b.name) ? rank.indexOf(b.name) : rank.length));
  return [...sections.flatMap(section => [p(0, 'SECTION'), p(2, section.name), ...section.pairs, p(0, 'ENDSEC')]), p(0, 'EOF')].map(([code, value]) => `${code}\n${value}\n`).join('');
}
