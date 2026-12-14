import {Button,ButtonGroup} from "@blueprintjs/core";
import {type ReactNode,useState} from "react";

type Props={
 zh:boolean; title:string; list:ReactNode; properties:ReactNode; drawings?:ReactNode;
 tools:ReactNode; children:ReactNode; footer:ReactNode; locked?:boolean;
};

// Keep the 3D scene mounted while the user inspects a different property page.
export function StudyLayout({zh,title,list,properties,drawings,tools,children,footer,locked}:Props){
 const [tab,show]=useState(0);
 const labels=zh?["连接","属性","图纸"]:["Links","Properties","Drawings"];
 const panels=[list,properties,...(drawings?[drawings]:[])];
 const selected=panels[tab]?tab:0;
 return <div className="ed-work ed-study" ref={node=>{if(node)node.inert=!!locked}}>
  <aside className="ed-manager">
   <ButtonGroup className="ed-tabs" variant="minimal" fill aria-label={zh?"查看面板":"Study panel"}>
    {panels.map((_,i)=><Button key={i} minimal active={selected===i} aria-pressed={selected===i}
     onClick={()=>show(i)} text={labels[i]}/>)}
   </ButtonGroup>
   {panels.map((content,i)=><div key={i} className="ed-pane" hidden={i!==selected}>{content}</div>)}
  </aside>
  <section className="ed-viewport">
   <div className="ed-view-tools"><strong title={title}>{title}</strong><div className="ed-actions">{tools}</div></div>
   {children}
  </section>
  <div className="ed-review">{footer}</div>
 </div>;
}
