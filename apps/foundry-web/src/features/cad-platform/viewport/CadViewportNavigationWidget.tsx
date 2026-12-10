import {useCallback,type MutableRefObject} from 'react';
import {CadViewCube,type CadViewCubeProps} from './CadViewCube';
import type {CadViewportControls} from './useCadViewportControls';
import type {CadViewportCopy} from '../i18n/cadViewportCopy';
import type {CadViewportGizmoDrag} from './cadViewportGizmoDrag';
import {cadRunViewportAction} from './cadRunViewportAction';

export function CadViewportNavigationWidget({controls,copy,source,disabled,onCamera,cameraLabel,onView}: {
  controls:CadViewportControls;
  copy:CadViewportCopy;
  source:MutableRefObject<CadViewportGizmoDrag|null>;
  disabled?:boolean;
  onCamera?:()=>void;
  cameraLabel?:string;
  onView?:CadViewCubeProps['onView'];
}) {
  const drag=useCallback<CadViewportGizmoDrag>((down,move,mode)=>source.current?.(down,move,mode)??false,[source]);
  return <CadViewCube view={controls.view} activeView={controls.activeView??null} disabled={disabled}
    cameraDirection={controls.cameraDirection} cameraOrientation={controls.cameraOrientation}
    onView={onView??controls.changeView}
    labels={{top:copy.top,front:copy.front,right:copy.right,back:copy.back,left:copy.left,bottom:copy.bottom,home:copy.iso}}
    navigation={{
      drag,labels:{orbit:copy.orbit,zoom:copy.zoomIn,pan:copy.pan,projection:copy.projection,camera:cameraLabel},
      orthographic:controls.projection==='orthographic',panning:controls.tool==='pan',
      zoom:()=>controls.send('zoom-in'),pan:()=>controls.setTool(controls.tool==='pan'?'select':'pan'),
      toggleProjection:controls.toggleProjection,previewCamera:onCamera,
      run:(button,action)=>{cadRunViewportAction(controls,button,action);},
    }}/>;
}
