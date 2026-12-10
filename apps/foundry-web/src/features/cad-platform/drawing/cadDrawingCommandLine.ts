import {cadDraftCommandAliases} from '../drafting/cadDraftCommandAliases';
import type {CadDrawingPoint} from './cadDrawingDocument';
import type {CadDrawingShape} from './cadDrawingGeometry';

export type CadDrawingCommandTool = 'line' | 'polyline' | 'select';
export type CadDrawingCommandLine = {
  active: CadDrawingCommandTool | null;
  start(tool: CadDrawingCommandTool): boolean;
  finish(): void;
  setSnap(enabled: boolean): void;
  createLines(shapes: readonly CadDrawingShape[]): boolean;
};

type Command = {kind: 'tool'; tool: CadDrawingCommandTool} | {kind: 'snap'; enabled?: boolean};
const toolsByAlias = new Map<string, CadDrawingCommandTool>([
  ...(cadDraftCommandAliases('draft-line') ?? []).map(alias => [alias, 'line'] as const),
  ...(cadDraftCommandAliases('draft-polyline') ?? []).map(alias => [alias, 'polyline'] as const),
  ['SELECT', 'select'], ['SEL', 'select'],
]);

export const cadDrawingCommandToken = (value: string) => value.normalize('NFKC').trim().toUpperCase();

export function cadParseDrawingCommand(value: string): Command | undefined {
  const word = cadDrawingCommandToken(value);
  const tool = toolsByAlias.get(word);
  if (tool) return {kind: 'tool', tool};
  if (word === 'OSNAP') return {kind: 'snap'};
  const snap = /^OSNAP\s+(ON|OFF)$/.exec(word);
  if (snap) return {kind: 'snap', enabled: snap[1] === 'ON'};
  return undefined;
}

export const cadDrawingCommandNames = {line: 'LINE', polyline: 'PLINE', select: 'SELECT'} as const;

export function cadDrawingCommandPrompt(tool: CadDrawingCommandTool, points: number, selected: number, zh: boolean): string {
  if (tool === 'select') return zh ? `点选或框选 · ALL 全选 · 已选 ${selected} · Enter 完成`
    : `Pick or window · ALL · ${selected} selected · Enter to finish`;
  if (!points) return zh ? '指定第一点' : 'Specify first point';
  return zh ? '指定下一点 · U 撤销 · C 闭合 · Enter 结束'
    : 'Specify next point · U Undo · C Close · Enter to finish';
}

export function cadDrawingLineSeries(points: readonly CadDrawingPoint[], closed: boolean): CadDrawingShape[] {
  const shapes: CadDrawingShape[] = [];
  for (let index = 1; index < points.length; index++) {
    shapes.push({kind: 'line', points: [points[index - 1]!, points[index]!]});
  }
  const first = points[0], last = points.at(-1);
  if (closed && first && last && (first[0] !== last[0] || first[1] !== last[1])) {
    shapes.push({kind: 'line', points: [last, first]});
  }
  return shapes;
}
