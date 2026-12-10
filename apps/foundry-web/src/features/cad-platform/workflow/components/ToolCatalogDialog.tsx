import {CadButton} from "../../native/NativeCadControls";
import {comparisonLauncherCopy} from "../copy";
import { Glyph } from "./Glyph";

import type { CadWorkspaceModel } from '../hooks/useCadWorkspace';

type Props = { onCompare?:()=>void; workspace: Pick<CadWorkspaceModel, "locale" | "toolsDialogRef" | "setToolsOpen" | "copy" | "homeTools" | "priceRun" | "busy" | "launchHomeTool"> };

export function ToolCatalogDialog({ workspace,onCompare }: Props) {
  const comparisonCopy=comparisonLauncherCopy(workspace.locale);
  const { toolsDialogRef, setToolsOpen, copy, homeTools, priceRun, busy, launchHomeTool } = workspace;
  return (<dialog ref={toolsDialogRef} className="cad-task-dialog cad-tools-dialog" onCancel={event => {event.preventDefault(); setToolsOpen(false);}}><div className="cad-dialog-body">
      <header className="cad-dialog-heading"><div><span className="cad-eyebrow">{copy.myTools}</span><h2>{copy.allTools}</h2><p>{copy.toolCatalogIntro}</p></div><CadButton className="cad-icon-button" aria-label={copy.close} onClick={() => setToolsOpen(false)}><Glyph name="close" /></CadButton></header>
      <div className="cad-tool-catalog">{homeTools.map(tool => <article key={tool.id}><span className="cad-catalog-icon"><Glyph name={tool.icon} size={26} /></span><div><h3>{tool.title}</h3><p>{tool.description}</p>{tool.id === "pricing" && !priceRun ? <small>{copy.priceNeedsRun}</small> : null}</div>
        <CadButton className="cad-button secondary small" disabled={busy} onClick={() => void launchHomeTool(tool.id)}>{tool.action}<Glyph name="arrow" size={14} /></CadButton></article>)}{onCompare?<article><span className="cad-catalog-icon"><Glyph name="compare" size={26}/></span><div><h3>{comparisonCopy.title}</h3><p>{comparisonCopy.description}</p></div><CadButton className="cad-button secondary small" disabled={busy} onClick={onCompare}>{comparisonCopy.start}<Glyph name="arrow" size={14}/></CadButton></article>:null}</div>
    </div></dialog>);
}
