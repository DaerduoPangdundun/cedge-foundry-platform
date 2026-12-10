import type { CadWorkspaceCopy } from "../i18n/cadWorkspaceCopy";
export function CadBlankDrawing({ copy }: { copy: CadWorkspaceCopy }) {
  return <div className="cad-native-blank-drawing" data-testid="cad-blank-drawing" aria-label={copy.drawingView}>
    <span className="cad-native-blank-caption">{copy.drawingView} · WCS</span>
    <div className="cad-native-ucs" aria-hidden="true"><i /><b /><span>X</span><em>Y</em></div>
  </div>;
}
