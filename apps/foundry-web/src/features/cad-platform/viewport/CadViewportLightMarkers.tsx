import {Button} from '@blueprintjs/core';
import {useEffect, useMemo, useRef, useState, type PointerEvent} from 'react';
import * as THREE from 'three';
import {cadLightingLimits, type CadLightVector, type CadSceneLight} from '../lighting/cadSceneLighting';
import type {CadViewportProjectionFrame} from './cadViewportContracts';

export type CadViewportLightSelection = Readonly<{
  activeId: string;
  canMove: boolean;
  onSelect: (id: string) => void;
  onMove: (id: string, position: CadLightVector) => void;
}>;

type Drag = {
  id: string;
  pointer: number;
  x: number; y: number;
  clip: THREE.Vector3;
  inverse: THREE.Matrix4;
  width: number; height: number;
  position?: CadLightVector;
  commit: CadViewportLightSelection['onMove'];
};

export function CadViewportLightMarkers({frame, lights, interaction, zh}: {
  frame: CadViewportProjectionFrame; lights: readonly CadSceneLight[]; interaction: CadViewportLightSelection; zh: boolean;
}) {
  const matrix = useMemo(() => new THREE.Matrix4().fromArray([...frame.matrix]), [frame]);
  const drag = useRef<Drag>();
  const [draft, setDraft] = useState<{id: string; position: CadLightVector}>();
  useEffect(() => {
    if (drag.current && !lights.some(light => light.id === drag.current?.id)) {
      drag.current = undefined;
      setDraft(undefined);
    }
  }, [lights]);

  function begin(event: PointerEvent<HTMLButtonElement>, id: string, clip: THREE.Vector3) {
    if (event.button !== 0) return;
    event.stopPropagation();
    if (!interaction.canMove || drag.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {id,pointer:event.pointerId,x:event.clientX,y:event.clientY,clip,inverse:matrix.clone().invert(),
      width:frame.width,height:frame.height,commit:interaction.onMove};
  }
  function move(event: PointerEvent<HTMLButtonElement>) {
    const active = drag.current;
    if (!active || active.pointer !== event.pointerId) return;
    const dx = event.clientX - active.x, dy = event.clientY - active.y;
    if (!active.position && Math.hypot(dx, dy) < 3) return;
    const point = new THREE.Vector3(active.clip.x + 2 * dx / active.width,active.clip.y - 2 * dy / active.height,active.clip.z).applyMatrix4(active.inverse);
    const coords = point.toArray();
    if (!coords.every(value => Number.isFinite(value) && Math.abs(value) <= cadLightingLimits.position[1])) return;
    active.position = coords;
    setDraft({id:active.id,position:coords});
  }
  function finish(event: PointerEvent<HTMLButtonElement>, commit: boolean) {
    const active = drag.current;
    if (!active || active.pointer !== event.pointerId) return;
    drag.current = undefined;
    setDraft(undefined);
    if (commit && active.position && interaction.canMove) active.commit(active.id,active.position);
  }

  return <div className="cad-viewport-light-markers">
    {lights.map(light => {
      const position = draft?.id === light.id ? draft.position : light.position;
      const screen = new THREE.Vector4(...position,1).applyMatrix4(matrix);
      if (screen.w <= 0) return null;
      const clip = new THREE.Vector3(screen.x/screen.w,screen.y/screen.w,screen.z/screen.w);
      if (Math.abs(clip.x)>1 || Math.abs(clip.y)>1 || Math.abs(clip.z)>1) return null;
      return <Button key={light.id} className="cad-viewport-light-marker" small minimal icon="lightbulb" active={interaction.activeId===light.id}
        data-light-enabled={light.enabled} data-light-kind={light.kind}
        style={{left:(clip.x+1)*frame.width/2,top:(1-clip.y)*frame.height/2}}
        title={light.name} aria-label={zh ? `选择灯光 ${light.name}` : `Select light ${light.name}`}
        onClick={event=>{event.stopPropagation();interaction.onSelect(light.id);}}
        onPointerDown={event=>begin(event,light.id,clip)} onPointerMove={move} onPointerUp={event=>finish(event,true)}
        onPointerCancel={event=>finish(event,false)} onLostPointerCapture={event=>finish(event,false)}/>;
    })}
  </div>;
}
