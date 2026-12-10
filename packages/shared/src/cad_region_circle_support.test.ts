import {expect,it} from 'vitest';
import {cadRegionCircleWorldSupport,cadRegionFullCircleWorldSupport} from './cad_region.js';

const frame={origin:[0,0] as const,anchor:[5,7] as const,xAxis:[2,1] as const,yAxis:[1,3] as const};
it('identifies full affine ellipses after exact half-turn and gauge changes',()=>{
  const key=cadRegionCircleWorldSupport(frame,[0,0],2);
  expect(cadRegionCircleWorldSupport({...frame,xAxis:[-2,-1],yAxis:[-1,-3]},[0,0],2)).toBe(key);
  expect(cadRegionCircleWorldSupport({...frame,xAxis:[1,3],yAxis:[-2,-1]},[0,0],2)).toBe(key);
  expect(cadRegionCircleWorldSupport({...frame,origin:[20,30]},[20,30],2)).toBe(key);
});
it('canonicalizes reflected and radius-scaled parameterizations',()=>{
  const key=cadRegionCircleWorldSupport(frame,[0,0],2);
  expect(cadRegionCircleWorldSupport({...frame,xAxis:[-2,-1]},[0,0],2)).toBe(key);
  expect(cadRegionCircleWorldSupport({...frame,xAxis:[4,2],yAxis:[2,6]},[0,0],1)).toBe(key);
});
it('matches the existing exact two-semicircle region conic key',()=>{
  const loop={id:'circle',points:[[5,3],[1,3]] as const,bulges:[1,1] as const};
  expect(cadRegionCircleWorldSupport(frame,[3,3],2)).toBe(cadRegionFullCircleWorldSupport(frame,loop));
});
it('distinguishes nearby distinct centers and radii without tolerance',()=>{
  const key=cadRegionCircleWorldSupport(frame,[0,0],2);
  expect(cadRegionCircleWorldSupport({...frame,anchor:[5+Number.EPSILON*4,7]},[0,0],2)).not.toBe(key);
  expect(cadRegionCircleWorldSupport(frame,[0,0],2+Number.EPSILON*2)).not.toBe(key);
});
it('retains subnormal and extreme exact conics without floating determinant products',()=>{
  const tiny={...frame,xAxis:[1e-300,0] as const,yAxis:[0,1e-300] as const};
  expect(cadRegionCircleWorldSupport(tiny,[0,0],1e300)).toBe(cadRegionCircleWorldSupport({...tiny,xAxis:[-1e-300,0],yAxis:[0,-1e-300]},[0,0],1e300));
});
it('rejects singular and nonfinite support inputs',()=>{
  expect(()=>cadRegionCircleWorldSupport({...frame,yAxis:[4,2]},[0,0],2)).toThrow();
  expect(()=>cadRegionCircleWorldSupport(frame,[0,0],0)).toThrow();
  expect(()=>cadRegionCircleWorldSupport(frame,[Infinity,0],2)).toThrow();
});
