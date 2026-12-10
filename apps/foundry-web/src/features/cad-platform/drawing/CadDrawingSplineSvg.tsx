import { useMemo, type SVGProps } from 'react';
import { cadDrawingSplineDisplayPaths } from './cadDrawingSplineDisplay';
import type { CadDrawingEntity, CadDrawingPoint as Point } from './cadDrawingDocument';
type Props = Omit<SVGProps<SVGGElement>, 'color'> & {
    entity: Extract<CadDrawingEntity, {
        kind: 'spline';
    }>;
    screen: (point: Point) => Point;
    zoom: number;
    color: string;
    strokeWidth?: number;
    preview?: boolean;
    locale?: string;
};
export function CadDrawingSplineSvg({ entity, screen, zoom, color, strokeWidth = 1.5, preview, locale = 'en-US', ...attributes }: Props) {
    const display = useMemo(() => cadDrawingSplineDisplayPaths(entity, { tolerance: .25 / zoom, maxSegments: 8192 }), [entity, zoom]);
    const paths = display.paths.map(path => path.points.map((point, index) => {
        const p = screen(point);
        return `${index ? 'L' : 'M'}${p[0]},${p[1]}`;
    }).join(' '));
    return <g {...attributes} data-entity-kind="spline" data-spline-display-complete={display.complete ? 'true' : 'false'}>
  <path d={paths.join(' ')} fill="none" stroke={color} strokeWidth={strokeWidth} strokeDasharray={preview ? '6 3' : undefined} pointerEvents="none"/>
  {!display.complete && <title>{locale.startsWith('zh') ? '样条显示未完全解析' : 'Spline display partially resolved'} ({display.reason})</title>}
 </g>;
}
