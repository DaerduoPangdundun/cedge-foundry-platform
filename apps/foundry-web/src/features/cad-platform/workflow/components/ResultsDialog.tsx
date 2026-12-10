import {CadButton} from "../../native/NativeCadControls";
import {schematicCopy} from "../copy";
import { electricalBomCopy } from "../copy";
import {record,text} from "../domain/value";
import type { ComponentProps } from 'react';
import { Glyph } from "./Glyph";
import { ResultsPanel } from "./ResultsPanel";
import type { CadWorkspaceModel } from '../hooks/useCadWorkspace';

type Props = { workspace: Pick<CadWorkspaceModel, "resultsOpen" | "run" | "resultsDialogRef" | "busy" | "setDrawer" | "copy" | "loadedCount" | "resultTotal"> & ComponentProps<typeof ResultsPanel>["workspace"] };

export function ResultsDialog({ workspace }: Props) {
  const { resultsOpen, run, resultsDialogRef, busy, setDrawer, copy, loadedCount, resultTotal } = workspace;
  const bom=electricalBomCopy(workspace.locale);
  return (resultsOpen && run ? <dialog ref={resultsDialogRef} className="cad-results-dialog" aria-labelledby="cad-results-heading" onCancel={event => {event.preventDefault();if (!busy) setDrawer(null);}}>
      <div className="cad-results-dialog-heading"><div><h2 id="cad-results-heading">{run.draft.scope==="electrical_schematic"?schematicCopy(workspace.locale).title:run.draft.scope==="electrical_parts_list"?bom.title:run.draft.scope==="document_page"?workspace.workCopy.documentReview:copy.resultsDrawer}</h2><p>{run.draft.scope==="document_page"?<>{run.drawing.name}<span> · </span>{workspace.workCopy.page} {text(record(run.inspection.result.page).pageNumber)}</>:run.name}<span> · </span>{run.draft.scope==="document_page"?<>{workspace.workCopy.documentText} {run.sourceRows.length}</>:<>{run.draft.scope==="electrical_parts_list"?bom.loadedRows:copy.loaded} {loadedCount} / {resultTotal}</>}</p></div>
        <CadButton className="cad-icon-button" disabled={busy} aria-label={copy.close} onClick={() => setDrawer(null)}><Glyph name="close" size={20} /></CadButton></div>
      {<ResultsPanel workspace={workspace} />}
    </dialog> : null);
}
