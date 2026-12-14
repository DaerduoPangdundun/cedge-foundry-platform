import {Button} from "@blueprintjs/core";
import {useLayoutEffect,useRef} from "react";
import {colors} from "./RoutePlot";
import type {Connection,Terminal} from "./terminalPlan";

type Props={links:Connection[];phases:Terminal["phase"][];index:number;select:(i:number)=>void;zh:boolean};
export function LinkNavigator({links,phases,index,select,zh}:Props){
 const active=useRef<HTMLButtonElement>(null);
 useLayoutEffect(()=>{active.current?.scrollIntoView?.({block:"nearest",inline:"nearest"})},[index]);
 return <div className="ed-links">
  <div className="ed-columns" aria-hidden="true">
   <span>{zh?"相":"Ph."}</span><span>{zh?"起点":"From"}</span><span/><span>{zh?"终点":"To"}</span>
  </div>
  <div className="ed-rows" aria-label={zh?"连接清单":"Connection list"} role="group">
   {links.map(({from,to},i)=>{
    const phase=phases[i];
    const label=from+" → "+to;
    return <Button key={from} minimal fill alignText="left" active={index===i} aria-pressed={index===i}
     title={label} aria-label={label} ref={index===i?active:undefined} onClick={()=>select(i)}>
     <strong style={{backgroundColor:colors[phase]}}>{phase}</strong>
     <span>{from}</span><span aria-hidden="true">→</span><span>{to}</span>
    </Button>;
   })}
  </div>
 </div>;
}
