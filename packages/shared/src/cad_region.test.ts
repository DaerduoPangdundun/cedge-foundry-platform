import {expect,it} from 'vitest';
import {cadValidateRegionGeometry,cadRegionAnalyze,cadRegionPointState,cadRegionIntersectsBox,cadRegionIntersectsSegment,cadRegionWorldPoint,cadRegionLocalPoint,cadRegionTopology,cadRegionFullCircleWorldSupport} from './cad_region.js';
import type {CadRegionLoop} from './cad_region_types.js';

const box=(id:string,x:number,y:number,w:number,h:number):CadRegionLoop=>({id,points:[[x,y],[x+w,y],[x+w,y+h],[x,y+h]],bulges:[0,0,0,0]});
const circle=(id:string,x:number,y:number,r:number):CadRegionLoop=>({id,points:[[x+r,y],[x-r,y]],bulges:[1,1]});
const shape=(loops:readonly CadRegionLoop[],hatchStyle:0|1|2=0,frame?:unknown)=>cadValidateRegionGeometry({loops,hatchStyle,...(frame?{frame}:{})});

it('normalizes detached deeply immutable region loops and identity frame',()=>{
 const raw=box('outer',0,0,4,3),region=cadValidateRegionGeometry({loops:[raw]});
 expect(region.hatchStyle).toBe(0);expect(region.frame).toEqual({origin:[0,0],anchor:[0,0],xAxis:[1,0],yAxis:[0,1]});
 expect(region.loops[0]).toEqual(raw);expect(region.loops[0]).not.toBe(raw);expect(region.loops[0]!.points).not.toBe(raw.points);
 expect(Object.isFrozen(region)).toBe(true);expect(Object.isFrozen(region.loops[0]!.points[0])).toBe(true);
 expect(cadValidateRegionGeometry({...region})).toMatchObject(region);expect(cadValidateRegionGeometry({...region}).loops).toBe(region.loops);
 expect(cadRegionAnalyze(region)).toBe(cadRegionAnalyze(cadValidateRegionGeometry({...region})));
});

it.each([{hatchStyle:3},{hatchStyle:null},{frame:{origin:null}},{frame:{xAxis:[1,0]}},{frame:{xAxis:[1,0],yAxis:[2,0]}},{frame:{xAxis:[Infinity,0],yAxis:[0,1]}},{loops:[]},{loops:[box('x',0,0,1,1),box('x',2,0,1,1)]},{loops:[{id:'x',points:[[0,0],[1,0]],bulges:[0]}]}])('rejects malformed region fields %j',change=>{
 expect(()=>cadValidateRegionGeometry({loops:[box('outer',0,0,1,1)],...change})).toThrow();
});

it('applies every hatch style to a complete nesting forest without deleting inactive loops',()=>{
 const loops=[box('outer',0,0,10,10),box('hole',1,1,8,8),box('island',2,2,6,6),box('inner-hole',3,3,4,4),box('other',20,0,2,2)];
 const expected=[60,40,104];
 for(const hatchStyle of [0,1,2] as const){
  const region=shape(loops,hatchStyle),report=cadRegionAnalyze(region);
  expect(region.loops).toHaveLength(5);expect(report.filledArea).toBe(expected[hatchStyle]);
  expect(report.activeLoopIds).toHaveLength(hatchStyle===0?5:hatchStyle===1?3:2);
  expect(cadRegionPointState(region,[.5,.5])).toBe('inside');
  expect(cadRegionPointState(region,[1.5,1.5])).toBe(hatchStyle===2?'inside':'outside');
  expect(cadRegionPointState(region,[2.5,2.5])).toBe(hatchStyle===1?'outside':'inside');
  expect(cadRegionPointState(region,[3.5,3.5])).toBe(hatchStyle===2?'inside':'outside');
 }
});

it('cancels shared active edge fragments in filled perimeter and filled point domain',()=>{
 const region=shape([box('left',0,0,2,2),box('right',2,0,2,2)]),report=cadRegionAnalyze(region);
 expect(report.filledArea).toBe(8);expect(report.allLoopLength.value).toBe(16);expect(report.filledBoundaryLength.value).toBe(12);
 expect(cadRegionPointState(region,[2,1])).toBe('inside');expect(cadRegionPointState(region,[2,0])).toBe('boundary');
 const notch=shape([box('outer',0,0,4,4),box('hole',0,1,2,2)]);
 expect(cadRegionAnalyze(notch).filledArea).toBe(12);expect(cadRegionAnalyze(notch).filledBoundaryLength.value).toBe(20);
 expect(cadRegionPointState(notch,[0,2])).toBe('outside');expect(cadRegionPointState(notch,[2,2])).toBe('boundary');
});

it('handles shared circular fragments and tangent circular domains analytically',()=>{
 const disk=shape([circle('outer',0,0,2),circle('hole',1,0,1)]);
 expect(cadRegionAnalyze(disk).filledArea).toBeCloseTo(3*Math.PI,12);
 expect(cadRegionPointState(disk,[-1,0])).toBe('inside');expect(cadRegionPointState(disk,[1,0])).toBe('outside');
 expect(cadRegionPointState(disk,[2,0])).toBe('boundary');
 const upper:CadRegionLoop={id:'upper',points:[[1,0],[-1,0]],bulges:[1,0]},lower:CadRegionLoop={id:'lower',points:[[-1,0],[1,0]],bulges:[1,0]};
 const combined=shape([upper,lower]),report=cadRegionAnalyze(combined);
 expect(report.filledArea).toBeCloseTo(Math.PI,12);expect(report.filledBoundaryLength.value).toBeCloseTo(2*Math.PI,12);
 expect(cadRegionPointState(combined,[0,0])).toBe('inside');
});

it('keeps local contact topology through affine unit conversion, shear and reflection',()=>{
 const original=shape([box('a',0,0,2,2),box('b',2,0,2,2)]),topology=cadRegionTopology(original.loops);
 const moved=shape(original.loops,0,{origin:[2,0],anchor:[10,20],xAxis:[-.0508,0],yAxis:[.0254,.0762]});
 expect(cadRegionTopology(moved.loops)).toBe(topology);
 const report=cadRegionAnalyze(moved);expect(report.filledArea).toBeCloseTo(8*.0508*.0762,15);
 const point=cadRegionWorldPoint(moved.frame,[2,1]);expect(cadRegionPointState(moved,point)).toBe('inside');
 const local=cadRegionLocalPoint(moved.frame,point);expect(local[0]).toBeCloseTo(2);expect(local[1]).toBeCloseTo(1);
});

it('computes world area after exact local-area and affine-determinant cancellation',()=>{
 for(const magnitude of [1e-200,1e200]){
  const region=shape([box('outer',0,0,magnitude,magnitude)],0,{xAxis:[1/magnitude,0],yAxis:[0,1/magnitude]});
  const report=cadRegionAnalyze(region);
  expect(report.topology.contours[0]!.area).toBeNull();expect(report.filledArea).toBeCloseTo(1,12);
  expect(report.filledBoundaryLength.value).toBeCloseTo(4,12);
 }
});

it('retains finite curved regions when local areas and circle centres exceed binary64 range',()=>{
 for(const magnitude of [1e-200,1e200]){
  const region=shape([circle('outer',0,0,magnitude)],0,{xAxis:[1/magnitude,0],yAxis:[0,1/magnitude]});
  const report=cadRegionAnalyze(region);
  expect(report.topology.contours[0]!.area).toBeNull();expect(report.filledArea).toBeCloseTo(Math.PI,11);
  expect(report.filledBoundaryLength.value).toBeCloseTo(2*Math.PI,11);
 }
 const source=box('huge',0,0,1e200,1e200),region=shape([{...source,bulges:[1e-250,0,0,0]}],0,{xAxis:[1e-200,0],yAxis:[0,1e-200]});
 const report=cadRegionAnalyze(region);
 expect(report.filledArea).toBeCloseTo(1,12);expect(report.filledBoundaryLength.value).toBeCloseTo(4,12);
 expect(cadRegionPointState(region,[.5,.5])).toBe('inside');
});

it('distinguishes fill domains, holes, enclosing boxes and thin crossings in selection queries',()=>{
 const ring=shape([box('outer',0,0,10,10),box('hole',2,2,6,6)]);
 expect(cadRegionIntersectsBox(ring,[3,3],[4,4])).toBe(false);
 expect(cadRegionIntersectsBox(ring,[-1,-1],[11,11])).toBe(true);
 expect(cadRegionIntersectsBox(ring,[-1,4],[11,4.01])).toBe(true);
 expect(cadRegionIntersectsBox(ring,[11,11],[12,12])).toBe(false);
 expect(cadRegionIntersectsSegment(ring,[3,3],[7,7])).toBe(false);
 expect(cadRegionIntersectsSegment(ring,[-1,5],[11,5])).toBe(true);
 const multi=shape([box('a',0,0,.1,.1),box('b',100,100,1,1)]);
 expect(cadRegionIntersectsBox(multi,[-1,-1],[1,1])).toBe(true);
});

it('reports ellipse integration exhaustion as unavailable while retaining verified area',()=>{
 const ellipse=shape([circle('outer',0,0,1)],0,{xAxis:[2,0],yAxis:[1,1]});
 const limited=cadRegionAnalyze(ellipse,{maximumLengthEvaluations:0});
 expect(limited.filledArea).toBeCloseTo(2*Math.PI,12);expect(limited.filledBoundaryLength.value).toBeNull();
 expect(limited.filledBoundaryLength.reason).toBe('integration_budget');
 const measured=cadRegionAnalyze(ellipse);expect(measured.filledBoundaryLength.value).toBeGreaterThan(6);expect(measured.filledBoundaryLength.errorEstimate).toBeGreaterThanOrEqual(0);
});

it('identifies exact world ellipses across circle direction, affine gauge and half-turn frames',()=>{
 const loop=circle('outer',0,0,1),region=shape([loop],0,{anchor:[3,4],xAxis:[2,1],yAxis:[1,3]});
 const support=cadRegionFullCircleWorldSupport(region.frame,region.loops[0]!);
 expect(support).not.toBeNull();
 expect(cadRegionFullCircleWorldSupport({...region.frame,xAxis:[-2,-1],yAxis:[-1,-3]},region.loops[0]!)).toBe(support);
 expect(cadRegionFullCircleWorldSupport(region.frame,{...loop,bulges:[-1,-1]})).toBe(support);
 expect(cadRegionFullCircleWorldSupport({...region.frame,xAxis:[4,2],yAxis:[2,6]},circle('smaller',0,0,.5))).toBe(support);
 expect(cadRegionFullCircleWorldSupport(region.frame,{...loop,bulges:[1,0]})).toBeNull();
 expect(cadRegionFullCircleWorldSupport({...region.frame,anchor:[4,4]},loop)).not.toBe(support);
});

it('retains raw segmented boundary indices while cancelling differently segmented shared edges',()=>{
 const left:CadRegionLoop={id:'left',points:[[0,0],[2,0],[2,1],[2,2],[0,2]],bulges:[0,0,0,0,0]};
 const right:CadRegionLoop={id:'right',points:[[2,0],[4,0],[4,2],[2,2],[2,1.5],[2,.5]],bulges:[0,0,0,0,0,0]};
 const region=shape([left,right]),analysis=cadRegionAnalyze(region);
 expect(region.loops[0]!.points).toHaveLength(5);
 expect(region.loops[1]!.points).toHaveLength(6);
 expect(analysis.filledArea).toBe(8);
 expect(analysis.filledBoundaryLength.value).toBe(12);
 expect(cadRegionPointState(region,[2,1])).toBe('inside');
 expect(cadRegionIntersectsBox(region,[1.9,.9],[2.1,1.1])).toBe(true);
});

it('recomputes local certificates after an edit and rejects crossings, duplicates and exhausted work',()=>{
 const original=shape([box('outer',0,0,2,2)]),before=cadRegionAnalyze(original);
 const edited=shape([box('outer',0,0,3,2)]);
 expect(cadRegionAnalyze(edited).filledArea).toBe(6);
 expect(cadRegionAnalyze(original)).toBe(before);
 expect(()=>cadRegionTopology([box('outer',0,0,2,2)],{maximumWork:1})).toThrow('work budget');
 expect(()=>cadRegionAnalyze(shape([box('a',0,0,2,2),box('b',0,0,2,2)]))).toThrow();
 const crossing:CadRegionLoop={id:'crossing',points:[[0,0],[3,2],[0,2],[3,0]],bulges:[0,0,0,0]};
 expect(()=>cadRegionAnalyze(shape([crossing]))).toThrow();
});
