import {cadViewportToolCanSelect} from './cadViewportTransformTools';
import * as THREE from "three";
import { cadViewportAllSelection, cadViewportClickSelection, cadViewportInvertSelection } from "./cadViewportSelection";
import type { CadViewportCamera } from "./cadViewportCamera";
import type { CadModelViewportProps } from "./cadViewportContracts";
import type {CadViewportTarget} from "./cadViewportMeshes";
import type {CadViewportMeshHit} from './cadViewportDisplayBundle';
import {cadFaceAtTriangle,type CadFaceLayout} from '#shared/cad-model-preview';
import {cadPickViewportLines,type CadViewportLinePointer} from "./cadViewportLinePicking";
import {createCadViewportPointerQuery,type CadViewportPointerDiagnostic} from './cadViewportPointerQuery';
export type CadViewportSelectionAction = 'select-all'|'deselect-all'|'invert-selection';

type SelectionProps = Pick<CadModelViewportProps, "selectedId" | "selectedIds" | "onSelect" | "onSelectionChange" | "tool" | "onVisibilityAction"
    |"faceSelection"|"onFacePick"|"onFaceSelectionAction"|"onExitFaceSelection">;
interface SelectionInputOptions {
    canvas: HTMLCanvasElement;
    scene: THREE.Scene;
    readCamera: () => CadViewportCamera;
    targets: () => CadViewportTarget[];
    meshTargets?: () => THREE.Mesh[];
    linePick?: (camera:THREE.Camera,ray:THREE.Ray,pointer:CadViewportLinePointer)=>THREE.Intersection<THREE.LineSegments>|undefined;
    pointPick?: (camera:THREE.Camera,ray:THREE.Ray,pointer:CadViewportLinePointer)=>{id:string;distance:number}|undefined;
    /** Current-context selectable identities. */
    availableIds?: () => readonly string[];
    /** Full admitted Base domain, including identities outside Local View. */
    knownIds?: () => readonly string[];
    readProps: () => SelectionProps;
    transforming: () => boolean;
    enabled?:()=>boolean;
    pickAsync?: (camera:THREE.Camera,ray:THREE.Ray,pointer:CadViewportLinePointer,signal:AbortSignal)=>Promise<CadViewportMeshHit|undefined>;
    context?:()=>readonly unknown[];
    preparePick?:()=>void;
    onError?:(cause:unknown)=>void;
    onDiagnostic?:(event:CadViewportPointerDiagnostic)=>void;
}
/** Owns selection listeners only. Selection never edits accepted geometry. */
export function createCadViewportSelectionInput({ canvas, scene, readCamera, targets, meshTargets, linePick, pointPick, availableIds, knownIds, readProps, transforming, enabled=()=>true, pickAsync, context, preparePick, onError, onDiagnostic }: SelectionInputOptions) {
    let disposed = false;
    const pending=createCadViewportPointerQuery<CadViewportMeshHit|undefined>({canvas,error:onError,diagnostic:onDiagnostic,context:()=>{
        const owner=readProps(),camera=readCamera();camera.updateWorldMatrix(true,false);
        return [owner.selectedId,JSON.stringify(owner.selectedIds??[]),owner.faceSelection,owner.tool,camera,camera.matrixWorld.elements.join(','),camera.projectionMatrix.elements.join(','),transforming(),enabled(),...(context?.()??[])];
    }});
    let down: {
        x: number;
        y: number;
        id: number;
    } | null = null;
    const pointerDown = (event: PointerEvent) => { pending.cancel('canvas-pointer-down');down=null;if(event.defaultPrevented)return;canvas.focus({ preventScroll: true });if(transforming()||event.button!==0||!cadViewportToolCanSelect(readProps().tool))return;down = { x: event.clientX, y: event.clientY, id: event.pointerId }; };
    const clearPending=(reason='external-clear')=>{down=null;pending.cancel(reason);};
    const pointerCancel=()=>clearPending('pointer-cancel');
    const available=()=>availableIds?availableIds():targets().map(target=>String(target.userData.componentId));
    const known=()=>knownIds?knownIds():available();
    /** One synchronous command route for native keys and Runtime/menu commands. */
    const action = (kind: CadViewportSelectionAction): boolean => {
        if (disposed || !enabled() || transforming()) return false;
        const owner = readProps(), publish = owner.onSelectionChange;
        if(owner.faceSelection){
            if(!owner.onFaceSelectionAction)return false;
            clearPending('face-selection-action');
            owner.onFaceSelectionAction(kind);
            return true;
        }
        if (!publish || !['select-all','deselect-all','invert-selection'].includes(kind)) return false;
        const selectedId = owner.selectedId, selectedIds = owner.selectedIds, tool = owner.tool;
        const base = [...(selectedIds ?? (selectedId ? [selectedId] : []))];
        const before = context?.()?.slice();
        const same = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length
            && a.every((value,index) => Object.is(value,b[index]));
        const current = () => {
            if (disposed || !enabled() || transforming()) return false;
            const latest = readProps();
            if (latest.onSelectionChange !== publish || latest.selectedId !== selectedId
                || latest.selectedIds !== selectedIds || latest.tool !== tool
                || !same(latest.selectedIds ?? (latest.selectedId ? [latest.selectedId] : []), base)) return false;
            const after = context?.();
            return before === undefined ? after === undefined : after !== undefined
                && before.length === after.length && before.every((value,index) => Object.is(value,after[index]));
        };
        clearPending('selection-action');
        if (!current()) return false;
        const availableSource = available(), ids = [...availableSource],knownSource=known(),knownSnapshot=[...knownSource];
        if (!current() || !same(availableSource, ids)||!same(knownSource,knownSnapshot)) return false;
        const selection = kind === 'invert-selection'
            ? cadViewportInvertSelection(base, ids, selectedId,knownSnapshot)
            : cadViewportAllSelection(ids, selectedId, kind === 'deselect-all',base,knownSnapshot);
        if (!current() || !same(availableSource, ids)||!same(knownSource,knownSnapshot)) return false;
        publish(selection.ids, selection.activeId);
        return true;
    };
    const select = (id: string, extend = false) => { const owner = readProps(); if (!owner.onSelectionChange) {
        owner.onSelect(id);
        return;
    } const selection = cadViewportClickSelection(owner.selectedIds ?? (owner.selectedId ? [owner.selectedId] : []), id, extend, available(), owner.selectedId,known()); owner.onSelectionChange(selection.ids, selection.activeId); };
    const clickAt = (clientX:number,clientY:number,extend=false) => { if(transforming()||!enabled())return;const rect = canvas.getBoundingClientRect(); if (!rect.width || !rect.height)
        return; preparePick?.();const camera = readCamera(); camera.updateMatrixWorld(true); const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2((clientX - rect.left) / rect.width * 2 - 1, -(clientY - rect.top) / rect.height * 2 + 1), camera);
        if(pickAsync){
            // Store membership and Base independently. A hidden or unselected Base
            // remains owned by the caller's full object domain, outside hit availability.
            const owner=readProps(),base=[...(owner.selectedIds??(owner.selectedId?[owner.selectedId]:[]))],activeId=owner.selectedId;
            const pointer={x:clientX-rect.left,y:clientY-rect.top,width:rect.width,height:rect.height};
            pending.start(signal=>pickAsync(camera,ray.ray,pointer,signal),hit=>{
                const latest=readProps(),id=hit?.id??'';
                if(latest.faceSelection){latest.onFacePick?.(hit?.face,extend);return;}
                if(!latest.onSelectionChange){latest.onSelect(id);return;}
                const selection=cadViewportClickSelection(base,id,extend,available(),activeId,known());latest.onSelectionChange(selection.ids,selection.activeId);
            });return;
        }
        scene.updateMatrixWorld(true);
        const candidates=meshTargets&&linePick?undefined:targets(),meshHit=ray.intersectObjects(meshTargets?meshTargets():candidates!.filter((target):target is THREE.Mesh=>target instanceof THREE.Mesh),false)[0];
        const owner=readProps();
        if(owner.faceSelection){
            const layout=meshHit?.object.userData.cadFaceLayout as CadFaceLayout|undefined;
            const ordinal=layout&&meshHit?.faceIndex!=null?cadFaceAtTriangle(layout,meshHit.faceIndex):undefined;
            owner.onFacePick?.(layout&&ordinal!==undefined?{id:String(meshHit!.object.userData.componentId),stamp:layout.stamp,face:ordinal}:undefined,extend);
            return;
        }
        const pointer={x:clientX-rect.left,y:clientY-rect.top,width:rect.width,height:rect.height};
        const lineHit=linePick?linePick(camera,ray.ray,pointer):cadPickViewportLines(candidates!.filter((target):target is THREE.LineSegments=>target instanceof THREE.LineSegments),camera,ray.ray,pointer);
        const hit=!meshHit?lineHit:!lineHit?meshHit:lineHit.distance<meshHit.distance?lineHit:meshHit;
        const pointHit=pointPick?.(camera,ray.ray,pointer);
        select(pointHit&&(!hit||pointHit.distance<hit.distance)?pointHit.id:hit?String(hit.object.userData.componentId):"", extend); };
    const pointerUp = (event: PointerEvent) => { const start=down;down=null;if(event.defaultPrevented||transforming()||!start||start.id!==event.pointerId||event.button!==0||!cadViewportToolCanSelect(readProps().tool)||Math.hypot(event.clientX-start.x,event.clientY-start.y)>4)return;clickAt(event.clientX,event.clientY,event.shiftKey); };
    const selectionKey = (event: KeyboardEvent) => {
        const owner = readProps();
        if (event.target !== canvas || event.defaultPrevented || event.isComposing || transforming() || !enabled()) return;
        if(owner.faceSelection&&event.code==='Escape'&&owner.onExitFaceSelection){
            event.preventDefault();event.stopImmediatePropagation();clearPending('leave-face-selection');owner.onExitFaceSelection();return;
        }
        if (event.code === 'KeyH' && !owner.faceSelection && owner.onVisibilityAction && !event.ctrlKey && !event.metaKey
            && !(event.altKey && event.shiftKey)) {
            event.preventDefault();
            event.stopPropagation();
            event.stopImmediatePropagation();
            if (!event.repeat) owner.onVisibilityAction(
                event.altKey ? 'show-all' : event.shiftKey ? 'hide-unselected' : 'hide-selected',
            );
            return;
        }
        let kind: CadViewportSelectionAction;
        if (event.code === 'KeyA' && !event.ctrlKey && !event.metaKey && !event.shiftKey)
            kind = event.altKey ? 'deselect-all' : 'select-all';
        else if (event.code === 'KeyI' && event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey)
            kind = 'invert-selection';
        else return;
        if (owner.faceSelection?!owner.onFaceSelectionAction:!owner.onSelectionChange) return;
        event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation();
        if (!event.repeat) action(kind);
    };
    canvas.addEventListener("pointerdown", pointerDown, true);
    canvas.addEventListener("pointerup", pointerUp);
    canvas.addEventListener("pointercancel", pointerCancel);
    canvas.addEventListener("keydown", selectionKey, true);
    // Window capture precedes transform/Box canvas handlers, so a command consumes
    // committed selection only after the old pointer intent has been canceled.
    const intentKey=(event:KeyboardEvent)=>{if(event.target!==canvas)return;const ownSelection=!event.isComposing&&Boolean(readProps().onSelectionChange)&&((event.code==='KeyA'&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey)||(event.code==='KeyI'&&event.ctrlKey&&!event.metaKey&&!event.shiftKey&&!event.altKey));if(ownSelection)return;if(!['ShiftLeft','ShiftRight','ControlLeft','ControlRight','AltLeft','AltRight','MetaLeft','MetaRight'].includes(event.code))clearPending('key');};
    const outsideDown=()=>{if(pending.active())clearPending('window-pointer-down');};
    const windowBlur=()=>clearPending('window-blur'),canvasBlur=()=>clearPending('canvas-blur'),wheel=()=>clearPending('wheel'),contextMenu=()=>clearPending('context-menu');
    window.addEventListener('keydown',intentKey,true);window.addEventListener('pointerdown',outsideDown,true);window.addEventListener('blur',windowBlur);
    canvas.addEventListener('wheel',wheel,true);canvas.addEventListener('blur',canvasBlur);canvas.addEventListener('contextmenu',contextMenu,true);
    return {action,clearPending,clickAt,active:pending.active,validate:pending.validate,dispose(){disposed=true;pending.dispose();down=null;canvas.removeEventListener("pointerdown", pointerDown, true); canvas.removeEventListener("pointerup", pointerUp); canvas.removeEventListener("pointercancel", pointerCancel); canvas.removeEventListener("keydown", selectionKey, true);window.removeEventListener('keydown',intentKey,true);window.removeEventListener('pointerdown',outsideDown,true);window.removeEventListener('blur',windowBlur);canvas.removeEventListener('wheel',wheel,true);canvas.removeEventListener('blur',canvasBlur);canvas.removeEventListener('contextmenu',contextMenu,true);}};
}
/** Legacy cleanup adapter; all selection behavior is owned by the same input instance. */
export function bindCadViewportSelectionInput(options:SelectionInputOptions){const input=createCadViewportSelectionInput(options);return ()=>input.dispose();}
