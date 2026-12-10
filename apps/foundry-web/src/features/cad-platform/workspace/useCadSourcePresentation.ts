import {useLayoutEffect, useMemo, useRef, useState} from "react";
import {cadProjectDrawingIdentity} from "../modeling/cadProjectDrawingIdentity";
import {cadSourceDrawingMatches} from "../source/cadSourceDrawingIdentity";
import type {CadSourceFocus} from "./CadProjectDrawingPreview";
import type {CadDrawingPreviewController} from "./useCadDrawingPreview";

export interface CadReadonlySourceView {
  readonly kind: "readonly-source-3d";
  readonly key: string;
  readonly projectId: string;
  readonly resourceId: string;
  readonly fileId: string;
  readonly sourceSha256: string;
}
const sourceCommands = new Set(["create-source-copy", "open", "upload", "maximize", "fit-drawing", "theme", "mcp-source-quantities"]);
/** Source navigation/read operations do not inherit authority over the retained parameter document. */
export function cadSourceViewAllowsCommand(id: string): boolean {return sourceCommands.has(id);}

/** One presentation owner serves both the displayed source and the surrounding command shell. */
export function useCadSourcePresentation(drawing: CadDrawingPreviewController, focus?: CadSourceFocus | null) {
  const source = drawing.drawing;
  const owner = useMemo(() => ({}), [source]);
  const committedOwner = useRef<object | null>(null);
  useLayoutEffect(() => {
    committedOwner.current = owner;
    return () => {if (committedOwner.current === owner) committedOwner.current = null;};
  }, [owner]);
  const [intent, setIntent] = useState<{owner: object | null; mode: "2d" | "3d"; focusSequence?: number}>({owner: null, mode: "2d"});
  const binding = source?.sourceDisplay?.kind === "ready" ? source.sourceDisplay.binding : null;
  const preview = source?.preview;
  const completeScene = preview?.kind === 'cad_scene' && preview.complete === true;
  const partialScene = preview?.kind === 'cad_partial_scene' && preview.complete === false
    && preview.displayOnly === true && preview.quantityEligible === false
    && preview.partialReasonCode === 'incomplete_source_geometry'
    && typeof preview.partialReasonSha256 === 'string' && /^[a-f0-9]{64}$/u.test(preview.partialReasonSha256);
  const canView3D = !drawing.busy && !!source && (completeScene || partialScene) && !!binding && cadSourceDrawingMatches({...source, binding});
  const visibleFocus = source && focus && focus.fileKey === cadProjectDrawingIdentity(source.file) && focus.sourceSha256 === source.file.sha256 && focus.sourceSha256 === source.preview.drawingSourceSha256 ? focus : null;
  const mode = canView3D && intent.owner === owner && (!visibleFocus || intent.focusSequence === visibleFocus.sequence) ? intent.mode : "2d";
  const readonlyContext: CadReadonlySourceView | null = mode === "3d" && source && binding ? {
    kind: "readonly-source-3d", projectId: source.projectId, resourceId: source.file.resourceId, fileId: source.file.fileId, sourceSha256: source.file.sha256,
    key: JSON.stringify([source.projectId, source.file.resourceId, source.file.fileId, source.file.sha256, source.resultId, binding.catalogSha256, binding.unitPolicySha256, binding.engineRevision, binding.payloadSha256, binding.metadataSnapshotId])
  } : null;
  return {mode, canView3D, readonlyContext, select(next: "2d" | "3d") {
    if (committedOwner.current !== owner || next === "3d" && !canView3D) return;
    setIntent({owner, mode: next, focusSequence: visibleFocus?.sequence});
  }};
}
export type CadSourcePresentation = ReturnType<typeof useCadSourcePresentation>;
