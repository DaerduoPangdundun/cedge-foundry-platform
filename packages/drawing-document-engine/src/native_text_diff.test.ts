import assert from "node:assert/strict";
import test from "node:test";
import {compareDrawingDocumentNativeText as compare} from "./native_text_diff.js";
const frame={coordinateSystem:"page-points-y-up",pageNumber:1,width:500,height:500,rotation:0,cropBox:[0,0,500,500]};
function record(id:string,text:string,ordinal:number,x=10,y=20){return{id,kind:"text",ordinal,text,bounds:[x,y,x+10,y+5],layer:"",nativeSequence:ordinal,clipLevel:0,contextIds:[],quantityEligible:false,font:"Fixture",fontSize:10,flags:0,color:0,origin:[x,y],direction:[1,0],writingMode:0,blockNumber:0,lineNumber:0,spanNumber:ordinal,partNumber:0};}
function input(primary:unknown[],secondary:unknown[]){return{primary:{sourceSha256:"a".repeat(64),indexManifestSha256:"b".repeat(64),parserProfile:"fixture",frame,records:primary},secondary:{sourceSha256:"c".repeat(64),indexManifestSha256:"d".repeat(64),parserProfile:"fixture",frame,records:secondary},matrix:[1,0,0,1,0,0],positionTolerancePagePoints:1};}
test("NFKC and whitespace are normalized, while case and numeric changes stay unmatched",()=>{
 const result=compare(input([record("p0","Ａ  B",0),record("p1","100",1),record("p2","Case",2)],
   [record("s0","A B",0),record("s1","200",1),record("s2","case",2)]));
 assert.equal(result.differences.find(row=>row.normalizedText==="A B")?.classification,"same_text_same_position");
 assert.equal(result.differences.filter(row=>row.classification.startsWith("unmatched")).length,4);
 assert.equal(result.documentComplete,false);assert.equal(result.quantityEligible,false);
});
test("unique same text is compared after the explicit secondary-to-primary transform",()=>{
 const value=input([record("p","same",0,10,30)],[record("s","same",0,10,20)]);
 assert.equal(compare(value).differences[0]?.classification,"same_text_moved");value.matrix=[1,0,0,1,0,10];
 assert.equal(compare(value).differences[0]?.centerDistancePagePoints,0);assert.equal(compare(value).differences[0]?.classification,"same_text_same_position");
});
test("duplicate labels retain every reference and never get arbitrarily paired",()=>{
 const p=[record("p1","A",1),record("p0","A",0)],s=[record("s","A",0)];
 const result=compare(input(p,s));assert.equal(result.differences[0]?.classification,"ambiguous");
 assert.deepEqual(result.differences[0]?.primary.map(row=>row.id),["p0","p1"]);
 assert.deepEqual(compare(input([...p].reverse(),s)),result);
});
test("empty fragments are counted explicitly and caller records remain unchanged",()=>{
 const value=input([record("p"," \n ",0)],[]),before=JSON.stringify(value),result=compare(value);
 assert.equal(result.ignoredEmpty.primary,1);assert.equal(result.differences.length,0);assert.equal(JSON.stringify(value),before);
});
test("rejects bad records, duplicate identities, singular matrices and capacity overflow",()=>{
 const duplicate=record("p","A",0);assert.throws(()=>compare(input([duplicate,duplicate],[])),/Duplicate/u);
 assert.throws(()=>compare(input([{kind:"text"}],[])));
 const singular=input([],[]);singular.matrix=[0,0,0,0,0,0];assert.throws(()=>compare(singular));
 assert.throws(()=>compare(input(Array.from({length:513},(_,i)=>record(String(i),"A",i)),[])));
 assert.throws(()=>compare(input(Array.from({length:5},(_,i)=>record(String(i),"A".repeat(16384),i)),[])),/budget/u);
});
