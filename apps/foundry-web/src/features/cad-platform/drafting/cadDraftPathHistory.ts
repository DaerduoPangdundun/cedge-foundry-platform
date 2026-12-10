import type {CadSketchPoint} from '../modeling/cadSketchGeometry';
const copy=(path:readonly CadSketchPoint[])=>path.map(p=>[...p] as CadSketchPoint);
/** Bounded preview history. Never stores native documents or calculated regions. */
export class CadDraftPathHistory {
 private frames:CadSketchPoint[][]=[[]];
 private cursor=0;
 get canUndo(){return this.cursor>0;}
 get canRedo(){return this.cursor+1<this.frames.length;}
 reset(){this.frames=[[]];this.cursor=0;}
 push(path:readonly CadSketchPoint[]){
  const current=this.frames[this.cursor]!;
  if(current.length===path.length&&current.every((p,i)=>p[0]===path[i]![0]&&p[1]===path[i]![1]))return;
  this.frames=this.frames.slice(0,this.cursor+1);this.frames.push(copy(path));if(this.frames.length>64)this.frames.shift();this.cursor=this.frames.length-1;
 }
 undo(){return this.canUndo?copy(this.frames[--this.cursor]!):undefined;}
 redo(){return this.canRedo?copy(this.frames[++this.cursor]!):undefined;}
}
