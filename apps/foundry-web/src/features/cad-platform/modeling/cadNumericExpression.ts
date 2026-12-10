import {cadParseLengthMetres} from './cadLengthInput';
export type CadNumericDimension='length'|'angle'|'scale';

type Unit='scalar'|'length'|'angle';
type Value={value:number;unit:Unit};
export type CadNumericExpressionResult={kind:'valid';value:number}|{kind:'incomplete'|'invalid'};
const units:Record<string,{unit:Unit;factor:number}>={m:{unit:'length',factor:1},cm:{unit:'length',factor:.01},mm:{unit:'length',factor:.001},deg:{unit:'angle',factor:1},'°':{unit:'angle',factor:1},rad:{unit:'angle',factor:180/Math.PI}};
class SyntaxIssue extends Error{constructor(readonly kind:'invalid'|'incomplete'){super(kind);}}
/** Bounded arithmetic grammar, never executable code. Unit-bearing addition
 * requires matching dimensions; only an entirely bare expression uses defaults. */
export function cadNumericExpression(text:string,dimension:CadNumericDimension):CadNumericExpressionResult{
 if(text.length>256||!text.trimStart().startsWith('='))return {kind:'invalid'};
 const source=text.trim().slice(1);let at=0,tokens=0,depth=0,explicitUnits=false;
 function fail(kind:'invalid'|'incomplete'='invalid'):never{throw new SyntaxIssue(kind);}
 const space=()=>{while(/\s/u.test(source[at]??'')&&at<source.length)at++;};
 const tick=()=>{if(++tokens>128)fail();};
 const finite=(value:number,unit:Unit):Value=>{if(!Number.isFinite(value))fail();return {value,unit};};
 function suffix(value:Value):Value{
  space();const name=/^[a-zA-Z°]+/u.exec(source.slice(at))?.[0];if(!name)return value;
  at+=name.length;tick();const unit=Object.hasOwn(units,name)?units[name]:undefined;
  if(!unit){if(at===source.length&&Object.keys(units).some(key=>key.startsWith(name)))fail('incomplete');fail();}
  if(value.unit!=='scalar')fail();explicitUnits=true;return finite(value.value*unit.factor,unit.unit);
 }
 function literal():Value{
  space();const match=/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/u.exec(source.slice(at));
  if(!match){if(at===source.length||/^\.$/u.test(source.slice(at)))fail('incomplete');fail();}
  at+=match[0].length;tick();
  if(/^[eE][+-]?$/u.test(source.slice(at)))fail('incomplete');
  return suffix(finite(Number(match[0]),'scalar'));
 }
 function primary():Value{
  space();if(at===source.length)fail('incomplete');
  if(source[at]==='('){at++;tick();if(++depth>16)fail();const result=add();space();if(at===source.length)fail('incomplete');if(source[at++]!==')')fail();depth--;tick();return suffix(result);}
  let value=literal();
  // Preserve metric shorthand as one atom, so -1m 3mm means -(1m+3mm).
  while(value.unit!=='scalar'&&/^\s+\d/u.test(source.slice(at))){const next=literal();if(next.unit!==value.unit)fail();value=finite(value.value+next.value,value.unit);}
  return value;
 }
 function unary():Value{
  space();if(source[at]==='+'||source[at]==='-'){const sign=source[at++]==='-'?-1:1;tick();if(++depth>16)fail();const value=unary();depth--;return finite(sign*value.value,value.unit);}return primary();
 }
 function multiply():Value{
  let left=unary();space();while(source[at]==='*'||source[at]==='/'){
   const operation=source[at++];tick();const right=unary();
   if(operation==='*'){if(left.unit!=='scalar'&&right.unit!=='scalar')fail();left=finite(left.value*right.value,left.unit==='scalar'?right.unit:left.unit);}
   else{if(right.value===0||right.unit!=='scalar'&&right.unit!==left.unit)fail();left=finite(left.value/right.value,right.unit==='scalar'?left.unit:'scalar');}
   space();
  }return left;
 }
 function add():Value{
  let left=multiply();space();while(source[at]==='+'||source[at]==='-'){
   const operation=source[at++];tick();const right=multiply();if(left.unit!==right.unit)fail();left=finite(left.value+(operation==='+'?right.value:-right.value),left.unit);space();
  }return left;
 }
 try{
  const result=add();space();if(at!==source.length)fail();
  const expected=dimension==='scale'?'scalar':dimension;
  if(result.unit!==expected&&!(result.unit==='scalar'&&!explicitUnits))fail();
  return {kind:'valid',value:Object.is(result.value,-0)?0:result.value};
 }catch(error){return {kind:error instanceof SyntaxIssue?error.kind:'invalid'};}
}

export function cadNumericExpressionLength(text:string,maxAbsMetres=100000):number|null{
 if(!text.trimStart().startsWith('='))return cadParseLengthMetres(text,maxAbsMetres);
 if(Number.isNaN(maxAbsMetres)||maxAbsMetres<0)return null;
 const result=cadNumericExpression(text,'length');return result.kind==='valid'&&Math.abs(result.value)<=maxAbsMetres?result.value:null;
}
