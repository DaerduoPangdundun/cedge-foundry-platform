import type {CadTransformKind} from '../modeling/cadObjectTransform';
import type {CadViewportTool} from './cadViewportCamera';

export function cadIsViewportTransformTool(value:unknown):value is CadTransformKind {
  return value==='translate'||value==='rotate'||value==='scale';
}

export function cadViewportToolCanSelect(tool:CadViewportTool|undefined):boolean {
  return tool===undefined||tool==='select'||cadIsViewportTransformTool(tool);
}
