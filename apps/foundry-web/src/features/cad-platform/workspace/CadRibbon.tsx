import { Button, Icon, Menu, MenuDivider, MenuItem, Popover, type IconName } from "@blueprintjs/core";
import type { CadModelingController } from "../modeling/useCadModeling";
import type { CadWorkspaceCopy } from "../i18n/cadWorkspaceCopy";
import type { CadWorkspaceModel } from "../workflow/hooks/useCadWorkspace";

export type CadRibbonTab = "common" | "modeling" | "parse" | "takeoff" | "view";
function Tool({ icon, text, onClick, disabled = false, primary = false, active = false }: { icon: IconName; text: string; onClick: () => void; disabled?: boolean; primary?: boolean; active?: boolean }) {
  return <Button className="cad-native-ribbon-tool" minimal={!primary} intent={primary ? "primary" : "none"} active={active} disabled={disabled} onClick={onClick}>
    <Icon icon={icon} size={21} /><span>{text}</span>
  </Button>;
}
type CadRibbonProps = {
  tab: CadRibbonTab; setTab: (tab: CadRibbonTab) => void; copy: CadWorkspaceCopy; model: CadModelingController;
  workflow: CadWorkspaceModel | null; mode: "drawing" | "model"; onRoom: () => void; onSource: () => void;
  onUpload: () => void; onOpen: () => void; onExport: (format: "step" | "obj" | "parameters") => void;
  onView: (view: "isometric" | "top" | "front" | "fit") => void; showGrid: boolean; setShowGrid: (show: boolean) => void;
  wireframe: boolean; setWireframe: (show: boolean) => void; clean: boolean; setClean: (clean: boolean) => void; canEdit: boolean; onDrawingMode: () => void; onModelMode: () => void;
  onCompare?: () => void; onHistory: () => void;
};
export function CadRibbon(props: CadRibbonProps) {
  const { tab, setTab, copy, model, workflow, mode, onRoom, onSource, onUpload, onOpen, onExport, onView,
    showGrid, setShowGrid, wireframe, setWireframe, clean, setClean, canEdit, onDrawingMode, onModelMode, onCompare, onHistory } = props;
  const locked = model.busy || !canEdit, sourceBound = Boolean(model.source), exportDisabled = !model.result || model.dirty || model.busy;
  const start = (kind: "wall" | "slab" | "profile_extrusion") => { onModelMode(); model.addComponent(kind); };
  function addOpening(kind: "door" | "window") {
    const component = model.selectedComponent; if (component?.kind !== "wall") return;
    model.updateComponent({ ...component, openings: [...(component.openings ?? []), { kind, offset: .5, width: 1, sill: kind === "window" ? 1 : 0, height: kind === "window" ? 1 : 2 }] });
  }
  const analyze = (task: "candidates" | "measurements" | "evidence") => { onDrawingMode(); void workflow?.launchHomeTool(task); };
  const regenerate = () => { onModelMode(); void model.generate(); };
  const activeRun = workflow?.screen === "workspace" ? workflow.run : undefined;
  const pdfReady = activeRun?.inspection.result.kind === "drawing_document";
  return <div className="cad-native-ribbon">
    <div className="cad-native-ribbon-tabs" role="tablist" aria-label={copy.title}>
      <Popover minimal placement="bottom-start" usePortal={false} content={<Menu>
        <MenuItem icon="folder-open" text={copy.open} onClick={onOpen} /><MenuItem icon="upload" text={copy.upload} disabled={!canEdit || workflow?.busy} onClick={onUpload} />
        <MenuDivider /><MenuItem icon="export" text="STEP" disabled={exportDisabled} onClick={() => onExport("step")} /><MenuItem icon="export" text="OBJ" disabled={exportDisabled} onClick={() => onExport("obj")} />
        <MenuItem icon="document" text={`${copy.export} ${copy.parameters}`} disabled={!model.parameters || model.busy} onClick={() => onExport("parameters")} />
        <MenuDivider /><MenuItem icon="history" text={copy.history} disabled={!workflow} onClick={onHistory} /><MenuItem icon="share" text={copy.share} disabled={!activeRun || !workflow?.visibleMarks.length || workflow.busy} onClick={() => void workflow?.openSharing()} />
      </Menu>}><Button className="cad-native-file-menu" minimal text={copy.file} rightIcon="caret-down" /></Popover>
      <Popover minimal placement="bottom-start" usePortal={false} content={<Menu>
        <MenuItem icon="undo" text={copy.undo} label="Ctrl+Z" disabled={locked || !model.canUndo || mode !== "model"} onClick={model.undo} />
        <MenuItem icon="redo" text={copy.redo} label="Ctrl+Shift+Z" disabled={locked || !model.canRedo || mode !== "model"} onClick={model.redo} />
        <MenuDivider /><MenuItem icon="trash" text={copy.remove} disabled={locked || sourceBound || !model.selectedId || (model.parameters?.components.length ?? 0) < 2} onClick={() => model.removeComponent(model.selectedId)} />
      </Menu>}><Button minimal text={copy.edit} rightIcon="caret-down" /></Popover>
      {(["common", "modeling", "parse", "takeoff", "view"] as const).map(item => <Button key={item} minimal role="tab" aria-selected={tab === item} active={tab === item} onClick={() => setTab(item)} text={copy[item]} />)}
      <div className="cad-native-ribbon-quick">
        <Button minimal small icon="undo" aria-label={copy.undo} title={copy.undo} disabled={locked || !model.canUndo || mode !== "model"} onClick={model.undo} />
        <Button minimal small icon="redo" aria-label={copy.redo} title={copy.redo} disabled={locked || !model.canRedo || mode !== "model"} onClick={model.redo} />
      </div>
    </div>
    <div className="cad-native-ribbon-groups">
      {tab === "common" ? <>
        <div className="cad-native-ribbon-group"><div><Tool icon="folder-open" text={copy.open} onClick={onOpen} /><Tool icon="upload" text={copy.upload} disabled={!canEdit || workflow?.busy} onClick={onUpload} /></div><span>{copy.files}</span></div>
        <div className="cad-native-ribbon-group"><div><Tool icon="cube-add" text={copy.newModel} disabled={locked} onClick={onRoom} /><Tool icon="link" text={copy.fromSource} disabled={locked} onClick={onSource} /></div><span>{copy.modeling}</span></div>
        <div className="cad-native-ribbon-group"><div><Tool icon="build" text={copy.wall} disabled={locked || sourceBound} onClick={() => start("wall")} /><Tool icon="layers" text={copy.slab} disabled={locked || sourceBound} onClick={() => start("slab")} /></div><span>{copy.components}</span></div>
        <div className="cad-native-ribbon-group"><div><Tool icon="refresh" text={copy.generate} primary disabled={locked || !model.parameters || model.capabilities?.ready !== true} onClick={regenerate} /><Tool icon="zoom-to-fit" text={copy.fit} onClick={() => onView("fit")} /></div><span>{copy.view}</span></div>
        <div className="cad-native-ribbon-group"><div><Tool icon="export" text="STEP" disabled={exportDisabled} onClick={() => onExport("step")} /><Tool icon="document" text={copy.parameters} disabled={!model.parameters || model.busy} onClick={() => onExport("parameters")} /></div><span>{copy.export}</span></div>
      </> : tab === "modeling" ? <>
        <div className="cad-native-ribbon-group"><div><Tool icon="cube-add" text={copy.newModel} disabled={locked} onClick={onRoom} /><Tool icon="build" text={copy.wall} disabled={locked || sourceBound} onClick={() => start("wall")} /><Tool icon="layers" text={copy.slab} disabled={locked || sourceBound} onClick={() => start("slab")} /><Tool icon="polygon-filter" text={copy.profile} disabled={locked || sourceBound} onClick={() => start("profile_extrusion")} /></div><span>{copy.components}</span></div>
        <div className="cad-native-ribbon-group"><div><Tool icon="ungroup-objects" text={copy.door} disabled={locked || sourceBound || model.selectedComponent?.kind !== "wall"} onClick={() => addOpening("door")} /><Tool icon="widget" text={copy.window} disabled={locked || sourceBound || model.selectedComponent?.kind !== "wall"} onClick={() => addOpening("window")} /></div><span>{copy.properties}</span></div>
        <div className="cad-native-ribbon-group"><div><Tool icon="link" text={copy.fromSource} disabled={locked} onClick={onSource} /><Tool icon="refresh" text={copy.generate} primary disabled={locked || !model.parameters || model.capabilities?.ready !== true} onClick={regenerate} /></div><span>{copy.modeling}</span></div>
      </> : tab === "parse" ? <>
        <div className="cad-native-ribbon-group"><div><Tool icon="search" text={copy.evidence} disabled={!workflow || workflow.busy} onClick={() => analyze("evidence")} /><Tool icon="draw" text={copy.measurements} disabled={!workflow || workflow.busy} onClick={() => analyze("measurements")} /></div><span>{copy.parse}</span></div>
        <div className="cad-native-ribbon-group"><div><Tool icon="font" text={copy.ocr} disabled={!pdfReady || workflow?.busy} onClick={() => { onDrawingMode(); workflow?.setDrawer("ocr"); }} /><Tool icon="properties" text={copy.pdfIndex} disabled={!pdfReady || workflow?.busy} onClick={() => { onDrawingMode(); workflow?.setDrawer("pdf"); }} /><Tool icon="comparison" text={copy.compare} disabled={!onCompare || workflow?.busy} onClick={() => { onDrawingMode(); onCompare?.(); }} /></div><span>PDF</span></div>
        <div className="cad-native-ribbon-group"><div><Tool icon="wrench" text={copy.analyze} disabled={!workflow || workflow.busy} onClick={() => workflow?.setToolsOpen(true)} /></div><span>{copy.analyze}</span></div>
      </> : tab === "takeoff" ? <>
        <div className="cad-native-ribbon-group"><div><Tool icon="search-around" text={copy.takeoff} disabled={!workflow || workflow.busy} onClick={() => analyze("candidates")} /><Tool icon="flash" text={copy.electrical} disabled={!workflow || workflow.busy} onClick={() => { onDrawingMode(); void workflow?.launchHomeTool("electrical"); }} /><Tool icon="draw" text={copy.measurements} disabled={!workflow || workflow.busy} onClick={() => analyze("measurements")} /></div><span>{copy.takeoff}</span></div>
        <div className="cad-native-ribbon-group"><div><Tool icon="th" text={copy.showResults} disabled={!activeRun || workflow?.busy} onClick={() => { onDrawingMode(); workflow?.setDrawer("results"); }} /><Tool icon="history" text={copy.history} disabled={!workflow} onClick={onHistory} /><Tool icon="share" text={copy.share} disabled={!activeRun || !workflow?.visibleMarks.length || workflow.busy} onClick={() => void workflow?.openSharing()} /></div><span>{copy.results}</span></div>
      </> : <>
        <div className="cad-native-ribbon-group"><div><Tool icon="zoom-to-fit" text={copy.fit} onClick={() => onView("fit")} /><Tool icon="cube" text={copy.iso} onClick={() => onView("isometric")} /><Tool icon="square" text={copy.top} onClick={() => onView("top")} /><Tool icon="panel-stats" text={copy.front} onClick={() => onView("front")} /></div><span>{copy.view}</span></div>
        <div className="cad-native-ribbon-group"><div><Tool icon="grid" text={copy.grid} active={showGrid} onClick={() => setShowGrid(!showGrid)} /><Tool icon="cube" text={copy.wire} active={wireframe} onClick={() => setWireframe(!wireframe)} /><Tool icon="fullscreen" text={copy.clean} active={clean} onClick={() => setClean(!clean)} /></div><span>{copy.view}</span></div>
        <div className="cad-native-ribbon-group"><div><Tool icon="export" text="STEP" disabled={exportDisabled} onClick={() => onExport("step")} /><Tool icon="export" text="OBJ" disabled={exportDisabled} onClick={() => onExport("obj")} /></div><span>{copy.export}</span></div>
      </>}
    </div>
  </div>;
}
