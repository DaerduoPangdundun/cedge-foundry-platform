import {cadRunViewportAction} from './cadRunViewportAction';
import {CadTransformHelp} from './CadTransformHelp';
import {cad3dCursorCopy} from '../i18n/cad3dCursorCopy';
import {Cad3dCursorMenu} from './Cad3dCursorMenu';
import type {CadWorkbenchAction} from './CadViewportWorkbench';
import {CAD_TRANSFORM_ORIENTATIONS} from '../modeling/cadTransformOrientation';
import {cadTransformOrientationCopy} from '../i18n/cadTransformOrientationCopy';
import {CAD_OBJECT_GROUP_PIVOT_MODES} from '../modeling/cadObjectGroupTransform';
import {cadTransformPivotCopy} from '../i18n/cadTransformPivotCopy';
import {CadViewerMenuPopover} from './CadViewerMenuPopover';
import {useLayoutEffect,useRef} from 'react';
import {Button,ButtonGroup,Menu,MenuDivider,MenuItem} from "@blueprintjs/core";
import {CadStablePopover as Popover} from './CadStablePopover';
import type {CadWorkspaceCopy} from "../i18n/cadWorkspaceCopy";
import type {CadViewportCopy} from "../i18n/cadViewportCopy";
import type {CadViewportControls} from "./useCadViewportControls";
import {CadStablePopoverButton} from './CadStablePopoverButton';
import {CadViewportNavigationMenu} from './CadViewportNavigationMenu';
import "./CadViewportToolbar.css";

const chromeProperty='--cad-viewport-chrome-bottom';
type ChromeOwners={values:Map<object,number>;baseline:string;priority:string;written?:string};
const chromeOwners=new WeakMap<HTMLElement,ChromeOwners>();
function measureChrome(scope:HTMLElement,owner:object,value:number){
 let entry=chromeOwners.get(scope);if(!entry){entry={values:new Map(),baseline:scope.style.getPropertyValue(chromeProperty),priority:scope.style.getPropertyPriority(chromeProperty)};chromeOwners.set(scope,entry);}
 else if(entry.written!==undefined&&(scope.style.getPropertyValue(chromeProperty)!==entry.written||scope.style.getPropertyPriority(chromeProperty)!=='')){entry.baseline=scope.style.getPropertyValue(chromeProperty);entry.priority=scope.style.getPropertyPriority(chromeProperty);}
 entry.values.set(owner,value);entry.written=`${Math.max(...entry.values.values())}px`;scope.style.setProperty(chromeProperty,entry.written);
}
function releaseChrome(scope:HTMLElement,owner:object){
 const entry=chromeOwners.get(scope);if(!entry||!entry.values.delete(owner))return;const stillOwned=scope.style.getPropertyValue(chromeProperty)===entry.written&&scope.style.getPropertyPriority(chromeProperty)==='';
 if(entry.values.size){if(stillOwned){entry.written=`${Math.max(...entry.values.values())}px`;scope.style.setProperty(chromeProperty,entry.written);}return;}
 if(stillOwned){if(entry.baseline)scope.style.setProperty(chromeProperty,entry.baseline,entry.priority);else scope.style.removeProperty(chromeProperty);}chromeOwners.delete(scope);
}

export function CadViewportToolbar({controls:c,copy,legacy,hasModel,transformOptions=false,locale='en-US',cursorActions,compactHeader=false}:{
  controls:CadViewportControls;copy:CadViewportCopy;legacy:CadWorkspaceCopy;hasModel:boolean;selectedId:string;
  transformOptions?:boolean;locale?:string;cursorActions?:readonly CadWorkbenchAction[];compactHeader?:boolean;
}){
  const toolbar=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const element=toolbar.current,scope=element?.closest<HTMLElement>('.cad-native-model-stage,.cad-live-stage');if(!element||!scope)return;const owner={};let active=true;
    const measure=()=>{if(!active)return;const box=element.getBoundingClientRect(),parent=scope.getBoundingClientRect(),bottom=box.bottom-parent.top;if([box.width,box.height,parent.width,parent.height,bottom].every(value=>Number.isFinite(value)&&value>0))measureChrome(scope,owner,bottom);};
    measure();const observer=typeof ResizeObserver==='undefined'?undefined:new ResizeObserver(measure);observer?.observe(element);observer?.observe(scope);window.addEventListener('resize',measure);
    return ()=>{active=false;observer?.disconnect();window.removeEventListener('resize',measure);releaseChrome(scope,owner);};
  },[]);
  const popoverClassName=`cad-viewport-popover${c.appearance==="dark"?" bp6-dark":""}`;
  const pivot=cadTransformPivotCopy(locale),orientation=cadTransformOrientationCopy(locale);
  return <div ref={toolbar} className={`cad-viewport-toolbar${compactHeader?' cad-viewport-toolbar--compact':''}`} role="toolbar" aria-label={copy.toolbar}>
    <ButtonGroup minimal>
      <Button small className="cad-viewport-quick" aria-label={legacy.fit} icon="zoom-to-fit" text={legacy.fit} title={`${legacy.fit} · Home`} disabled={!hasModel} onClick={event=>{cadRunViewportAction(c,event.currentTarget,()=>c.send("fit"));}}/>
      {!compactHeader ? <>
        <Button small className="cad-viewport-quick" icon="cube" aria-label={legacy.iso} text={legacy.iso} title={legacy.iso} active={c.activeView==="isometric"} onClick={event=>{cadRunViewportAction(c,event.currentTarget,()=>c.changeView("isometric"));}}/>
        <Button small className="cad-viewport-quick" icon="alignment-top" aria-label={legacy.top} text={legacy.top} title={`${legacy.top} · Numpad 7`} active={c.activeView==="top"} onClick={event=>{cadRunViewportAction(c,event.currentTarget,()=>c.changeView("top"));}}/>
      </> : null}
      <CadViewerMenuPopover captureFocusLease={c.captureFocusLease} isFocusOwnerCurrent={c.isFocusOwnerCurrent}
        placement="bottom-start" popoverClassName={popoverClassName}
        renderTarget={targetProps=><CadStablePopoverButton targetProps={targetProps} buttonProps={{small:true,
          className:'cad-viewport-views',icon:compactHeader?'eye-open':'more',
          text:compactHeader?copy.views:undefined,rightIcon:compactHeader?'caret-down':undefined,
          title:copy.views,'aria-label':copy.views,'aria-haspopup':'menu'}}/>}
        renderContent={run=><Menu>
          {(["isometric","top","front","right","back","left","bottom"] as const).map(view=>
            <MenuItem key={view} text={view==="isometric"?copy.iso:copy[view]} active={c.activeView===view}
              onClick={()=>run({run:()=>c.changeView(view),focusAfterClose:true})}/>)}
          {compactHeader?<><MenuDivider/>
            <MenuItem text={copy.frameSelected} label="Numpad ." disabled={!c.canFrame}
              onClick={()=>run({run:()=>c.send("frame-selected"),focusAfterClose:true,disabled:!c.canFrame})}/>
            <MenuItem text={copy[c.projection==='perspective'?'orthographic':'perspective']} label="Numpad 5"
              onClick={()=>run({run:c.toggleProjection,focusAfterClose:true})}/>
          </>:null}
        </Menu>}/>
    </ButtonGroup>
    {transformOptions?<CadViewerMenuPopover captureFocusLease={c.captureFocusLease} isFocusOwnerCurrent={c.isFocusOwnerCurrent} placement="bottom-start" isOpen={c.orientationOpen} onInteraction={c.setOrientationOpen} popoverClassName={popoverClassName} renderTarget={targetProps=><CadStablePopoverButton targetProps={targetProps} buttonProps={{small:true,minimal:true,className:'cad-viewport-orientation',icon:'globe',rightIcon:'caret-down',title:`${orientation.label}: ${orientation[c.transformOrientation]} · ,`,'aria-label':orientation.label,'aria-haspopup':'menu',text:orientation[c.transformOrientation]}}/>} renderContent={run=><Menu>{CAD_TRANSFORM_ORIENTATIONS.filter(value=>value!=='cursor'||c.cursorEnabled).map(value=><MenuItem key={value} text={orientation[value]} role="menuitemradio" aria-checked={c.transformOrientation===value} active={c.transformOrientation===value} icon={c.transformOrientation===value?'tick':'blank'} onClick={()=>run({run:()=>{c.setTransformOrientation(value);c.setOrientationOpen(false);},focusAfterClose:true})}/>)}</Menu>}/>:null}
    {transformOptions ? <CadViewerMenuPopover
      captureFocusLease={c.captureFocusLease} isFocusOwnerCurrent={c.isFocusOwnerCurrent}
      placement="bottom-start" popoverClassName={popoverClassName}
      isOpen={c.pivotOpen} onInteraction={c.setPivotOpen}
      renderTarget={targetProps => <CadStablePopoverButton targetProps={targetProps} buttonProps={{
        small:true, minimal:true, className:'cad-viewport-pivot', icon:'locate', rightIcon:'caret-down',
        title:`${pivot.label}: ${pivot[c.transformPivot]} · .`, 'aria-label':pivot.label,
        'aria-haspopup':'menu', text:compactHeader?undefined:pivot[c.transformPivot],
      }}/>}
      renderContent={run => <Menu>{CAD_OBJECT_GROUP_PIVOT_MODES.map(value => <MenuItem
        key={value} text={pivot[value]} role="menuitemradio" aria-checked={c.transformPivot===value}
        active={c.transformPivot===value} icon={c.transformPivot===value?'tick':'blank'}
        onClick={() => run({run:() => {c.setTransformPivot(value);c.setPivotOpen(false);},focusAfterClose:true})}
      />)}</Menu>}
    /> : null}
    {transformOptions&&cursorActions?<Cad3dCursorMenu controls={c} locale={locale} actions={cursorActions}/>:null}
    {compactHeader ? <span className="cad-viewport-header-spacer" aria-hidden="true"/> : <>
      <Button small minimal className="cad-viewport-projection" icon="camera" text={copy[c.projection]} title={`${copy.projection} · Numpad 5`} aria-label={copy.projection} aria-pressed={c.projection==="orthographic"} onClick={event=>{cadRunViewportAction(c,event.currentTarget,c.toggleProjection);}}/>
      <ButtonGroup minimal>
        <Button small icon="locate" title={`${copy.frameSelected} · Numpad .`} aria-label={copy.frameSelected} disabled={!c.canFrame} onClick={event=>{cadRunViewportAction(c,event.currentTarget,()=>c.send("frame-selected"));}}/>
      </ButtonGroup>
    </>}
    <CadViewerMenuPopover captureFocusLease={c.captureFocusLease} isFocusOwnerCurrent={c.isFocusOwnerCurrent} placement="bottom-end" popoverClassName={popoverClassName} renderTarget={targetProps=><CadStablePopoverButton targetProps={targetProps} buttonProps={{small:true,minimal:true,icon:'layers',title:copy.overlays,'aria-label':copy.overlays,'aria-haspopup':'menu'}}/>} renderContent={run=><Menu>
      <MenuItem text={copy.grid} role="menuitemcheckbox" aria-checked={c.showGrid} icon={c.showGrid?"tick":"blank"} onClick={()=>run({run:()=>c.setShowGrid(value=>!value),focusAfterClose:true})}/>
      <MenuItem text={copy.axes} role="menuitemcheckbox" aria-checked={c.showAxes} icon={c.showAxes?"tick":"blank"} onClick={()=>run({run:()=>c.setShowAxes(value=>!value),focusAfterClose:true})}/>
      <MenuItem text={copy.meshEdges} role="menuitemcheckbox" aria-checked={c.showMeshEdges} icon={c.showMeshEdges?'tick':'blank'} disabled={c.wireframe} title={c.wireframe?copy.wireMeshEdgesHint:undefined} onClick={()=>run({run:()=>c.setShowMeshEdges(value=>!value),focusAfterClose:true,disabled:c.wireframe})}/>
      <MenuItem text={copy.solid} active={!c.wireframe} onClick={()=>run({run:()=>c.setWireframe(false),focusAfterClose:true})}/>
      <MenuItem text={copy.wire} active={c.wireframe} onClick={()=>run({run:()=>c.setWireframe(true),focusAfterClose:true})}/>
      <MenuItem text={c.localView?copy.exitLocal:copy.isolate} active={Boolean(c.localView)} disabled={!c.canFrame&&!c.localView} onClick={()=>run({run:c.toggleIsolation,focusAfterClose:true,disabled:!c.canFrame&&!c.localView})}/>
      {c.visibilityActions?<>
        <MenuItem text={copy.hideSelected} label="H" icon="eye-off" disabled={!hasModel||!c.visibilityActions.canHideSelected} onClick={()=>run({run:()=>c.visibilityActions?.hideSelected(),focusAfterClose:true,disabled:!hasModel||!c.visibilityActions?.canHideSelected})}/>
        <MenuItem text={copy.hideUnselected} label="Shift H" icon="eye-off" disabled={!hasModel||!c.visibilityActions.canHideUnselected} onClick={()=>run({run:()=>c.visibilityActions?.hideUnselected(),focusAfterClose:true,disabled:!hasModel||!c.visibilityActions?.canHideUnselected})}/>
        <MenuItem text={copy.showHidden} label="Alt H" icon="eye-open" disabled={!hasModel||!c.visibilityActions.canShowAll} onClick={()=>run({run:()=>c.visibilityActions?.showAll(),focusAfterClose:true,disabled:!hasModel||!c.visibilityActions?.canShowAll})}/>
      </>:null}
    </Menu>}/>
    {!compactHeader?<Button small minimal className="cad-viewport-theme" icon={c.appearance==="light"?"lightbulb":"moon"} text={c.appearance==="light"?copy.day:copy.night} title={copy.cadTheme} aria-label={copy.cadTheme} aria-pressed={c.appearance==="dark"} onClick={event=>{cadRunViewportAction(c,event.currentTarget,()=>c.setAppearance(value=>value==="light"?"dark":"light"));}}/>:null}
    <CadViewerMenuPopover captureFocusLease={c.captureFocusLease} isFocusOwnerCurrent={c.isFocusOwnerCurrent}
      placement="bottom-end" isOpen={c.shadingOpen} onInteraction={c.setShadingOpen} popoverClassName={popoverClassName}
      renderTarget={targetProps=><CadStablePopoverButton targetProps={targetProps} buttonProps={{
        small:true,minimal:true,icon:'cube',title:'Z / Shift Z','aria-label':copy.wire+' / '+copy.solid,'aria-haspopup':'menu',
      }}/>}
      renderContent={run=><Menu>
        <MenuItem text={copy.toggleWireframe} label="Shift Z" onClick={()=>run({run:c.toggleWireframe,focusAfterClose:true})}/>
        <MenuItem text={copy.solid} active={!c.wireframe} onClick={()=>run({run:()=>{c.setWireframe(false);c.setShadingOpen(false);},focusAfterClose:true})}/>
        <MenuItem text={copy.wire} active={c.wireframe} onClick={()=>run({run:()=>{c.setWireframe(true);c.setShadingOpen(false);},focusAfterClose:true})}/>
        {compactHeader?<><MenuDivider title={copy.cadTheme}/>
          {(['light','dark'] as const).map(value=><MenuItem key={value} text={value==='light'?copy.day:copy.night}
            role="menuitemradio" aria-checked={c.appearance===value} active={c.appearance===value}
            onClick={()=>run({run:()=>{c.setAppearance(value);c.setShadingOpen(false);},focusAfterClose:true})}/>)}
        </>:null}
      </Menu>}/>
    <CadViewportNavigationMenu locale={locale} preferences={c.navigationPreferences} onChange={c.setNavigationPreferences} beginFocusLease={c.captureFocusLease} isFocusOwnerCurrent={c.isFocusOwnerCurrent} popoverClassName={popoverClassName}/>
    <Popover placement="bottom-end" popoverClassName={popoverClassName} renderTarget={targetProps=><CadStablePopoverButton targetProps={targetProps} buttonProps={{small:true,minimal:true,icon:'help',title:copy.help,'aria-label':copy.help}}/>} content={<div className="cad-viewport-help-content"><p className="cad-viewport-help">{copy.shortcuts}</p>{transformOptions?<CadTransformHelp locale={locale}/>:null}{c.cursorEnabled?<p className="cad-viewport-help" data-testid="cad-cursor-placement-help">{cad3dCursorCopy(locale).placementHint}</p>:null}</div>}/>
  </div>;
}
