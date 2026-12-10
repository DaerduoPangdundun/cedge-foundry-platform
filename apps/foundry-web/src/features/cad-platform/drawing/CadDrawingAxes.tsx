import type { CadDrawingPoint } from './cadDrawingDocument';

export function CadDrawingAxes({origin, width, height}: {origin: CadDrawingPoint; width: number; height: number}) {
  const [x, y] = origin;
  return <g aria-hidden="true" pointerEvents="none">
    <path d={`M0 ${y} H${width}`} stroke="var(--cad-draft-datum-x)" fill="none"/>
    <path d={`M${x} 0 V${height}`} stroke="var(--cad-draft-datum-y)" fill="none"/>
  </g>;
}

export function CadDrawingAxisIndicator({height}: {height: number}) {
  return <g className="cad-draft-orientation" transform={`translate(22 ${Math.max(26, height - 21)})`} aria-hidden="true" pointerEvents="none">
    <path d="M0 0 H23 M19 -3 L23 0 L19 3" stroke="var(--cad-draft-axis-x)" fill="none"/>
    <path d="M0 0 V-23 M-3 -19 L0 -23 L3 -19" stroke="var(--cad-draft-axis-y)" fill="none"/>
    <rect x={-2} y={-2} width={4} height={4} fill="var(--cad-draft-muted)"/>
    <text x={28} y={3} fill="var(--cad-draft-axis-x)">X</text>
    <text x={-3} y={-28} fill="var(--cad-draft-axis-y)">Y</text>
  </g>;
}
