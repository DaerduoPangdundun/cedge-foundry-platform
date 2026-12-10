import {Button} from '@blueprintjs/core';
import {useLayoutEffect,useRef,type KeyboardEvent} from 'react';
import './CadOverlapChooser.css';

type Option={id:string;label:string;detail?:string};
type Props={options:readonly Option[];active:number;anchor:readonly [number,number];viewport:{width:number;height:number};
  label:string;onPreview:(index:number)=>void;onPick:(index:number)=>void;onClose:()=>void};

export function CadOverlapChooser({options,active,anchor,viewport,label,onPreview,onPick,onClose}:Props){
  const buttons=useRef<HTMLDivElement>(null);
  const focus=(index:number)=>buttons.current?.querySelectorAll<HTMLButtonElement>('button')[index]?.focus({preventScroll:true});
  useLayoutEffect(()=>{focus(0);},[]);
  function key(event:KeyboardEvent){
    event.stopPropagation();
    if(event.key==='Escape'){event.preventDefault();onClose();return;}
    const index=event.key==='ArrowDown'?(active+1)%options.length:event.key==='ArrowUp'?(active+options.length-1)%options.length:
      event.key==='Home'?0:event.key==='End'?options.length-1:undefined;
    if(index===undefined)return;
    event.preventDefault();focus(index);
    buttons.current?.querySelectorAll('button')[index]?.scrollIntoView?.({block:'nearest'});
  }
  const width=Math.min(262,Math.max(120,viewport.width-16));
  const height=Math.min(236,Math.max(80,viewport.height-16),44+36*options.length);
  const left=Math.max(8,Math.min(anchor[0]+13,viewport.width-width-8));
  const top=Math.max(8,Math.min(anchor[1]+13,viewport.height-height-8));
  return <div role="dialog" aria-label={label} className="cad-overlap-chooser" style={{width,maxHeight:height,left,top}} onKeyDown={key}>
    <div className="cad-overlap-chooser__title">{label}</div>
    <div className="cad-overlap-chooser__options" ref={buttons}>
      {options.map((option,index)=><Button key={option.id} small minimal alignText="left" active={active===index}
        className="cad-overlap-chooser__option" onMouseEnter={()=>onPreview(index)} onFocus={()=>onPreview(index)} onClick={()=>onPick(index)}>
        <span className="cad-overlap-chooser__row">
          <span title={option.label}>{option.label}</span>{option.detail&&<small title={option.detail}>{option.detail}</small>}
        </span>
      </Button>)}
    </div>
  </div>;
}
