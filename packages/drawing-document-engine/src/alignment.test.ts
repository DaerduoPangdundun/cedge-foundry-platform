import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import {solveDrawingDocumentPointAlignment as solve} from "./alignment.js";

const frame = {width:2500,height:1800};
const request = () => ({primaryFrame:{...frame},secondaryFrame:{...frame},
  pairs:[{primary:[460,120],secondary:[10,20]},{primary:[460,320],secondary:[110,20]},
    {primary:[260,120],secondary:[10,120]}],maxCheckResidualPagePoints:1});
const apply = (m:number[],p:number[]) => [m[0]!*p[0]!+m[2]!*p[1]!+m[4]!,m[1]!*p[0]!+m[3]!*p[1]!+m[5]!];

test("fits secondary to primary rotation, uniform scale and translation; preserves input", () => {
  const input=request(),before=JSON.stringify(input),result=solve(input);
  assert.deepEqual(result.matrix,[0,2,-2,0,500,100]);assert.equal(result.scale,2);assert.equal(result.rotationDegrees,90);
  for(const pair of input.pairs)assert.deepEqual(apply(result.matrix,pair.secondary),pair.primary);
  assert.equal(result.check.residualPagePoints,0);assert.equal(result.check.withinTolerance,true);
  assert.equal(result.requiresHumanReview,true);assert.equal(result.quantityEligible,false);assert.equal(JSON.stringify(input),before);
});

test("third pair is held out: a failed check cannot change the fitted matrix", () => {
  const input=request(),first=solve(input);input.pairs[2]!.primary=[262,120];
  const failed=solve(input);assert.deepEqual(failed.matrix,first.matrix);assert.equal(failed.check.residualPagePoints,2);
  assert.equal(failed.check.withinTolerance,false);assert.deepEqual(failed.check.predictedPrimary,[260,120]);
  input.maxCheckResidualPagePoints=2;assert.equal(solve(input).check.withinTolerance,true);
});

test("actual Civil1601 saved control points produce a held-out 0.12 page-point residual", () => {
  const result=solve({primaryFrame:{width:2383.919922,height:1683.839966},secondaryFrame:{width:2383.919922,height:1683.719971},
    pairs:[{primary:[85.2,1650.72],secondary:[85.2,1641.24]},
      {primary:[2000.16,122.4],secondary:[2000.16,112.92]},
      {primary:[866.4,689.28],secondary:[866.52,679.8]}],maxCheckResidualPagePoints:0.2});
  assert(Math.abs(result.matrix[5]-9.48)<1e-10);assert(Math.abs(result.check.residualPagePoints-.12)<1e-10);
  assert.equal(result.check.withinTolerance,true);
});

test("rejects missing, extra, nonfinite, sparse, out-of-frame and nonnumeric input", () => {
  for(const mutate of [
    (r:any)=>delete r.primaryFrame,(r:any)=>r.extra=true,(r:any)=>r.primaryFrame.extra=true,
    (r:any)=>r.pairs.pop(),(r:any)=>delete r.pairs[1],(r:any)=>r.pairs[0].secondary=[10,Infinity],
    (r:any)=>r.pairs[0].primary=[-1,10],(r:any)=>r.pairs[2].primary=[3000,10],
    (r:any)=>r.pairs[0].secondary=["10",20],(r:any)=>r.pairs[0].primary.length=3,
    (r:any)=>r.maxCheckResidualPagePoints=-1,(r:any)=>r.maxCheckResidualPagePoints=101,
    (r:any)=>r.secondaryFrame.width=0,(r:any)=>r.secondaryFrame.height=NaN,
  ]){const input=request();mutate(input);assert.throws(()=>solve(input),/Invalid drawing alignment/u);}
});

test("rejects coincident fit/check points and unsupported scale budgets", () => {
  for(const mutate of [
    (r:any)=>r.pairs[1].secondary=[10.5,20],(r:any)=>r.pairs[1].primary=[460.5,120],
    (r:any)=>r.pairs[2].primary=[460,120],(r:any)=>r.pairs[2].secondary=[10,20],
    (r:any)=>{r.pairs[0]={primary:[0,0],secondary:[0,0]};r.pairs[1]={primary:[2000,0],secondary:[1,0]};},
  ]){const input=request();mutate(input);assert.throws(()=>solve(input),/Invalid drawing alignment/u);}
});

test("reflection and shear are exposed by a genuinely held-out check", () => {
  const input={primaryFrame:frame,secondaryFrame:frame,pairs:[
    {secondary:[10,10],primary:[100,100]},{secondary:[110,10],primary:[200,100]},
    {secondary:[10,110],primary:[100,0]}],maxCheckResidualPagePoints:1};
  assert.equal(solve(input).check.withinTolerance,false);
  input.pairs[2]!.primary=[150,200];assert.equal(solve(input).check.withinTolerance,false);
});

test("compiled function serializes into a fresh browser-like VM without module helpers", () => {
  const context=vm.createContext({input:JSON.parse(JSON.stringify(request()))});
  const output=vm.runInContext("("+solve.toString()+")(input)",context,{timeout:1000});
  assert.deepEqual(JSON.parse(JSON.stringify(output)),solve(request()));
});
