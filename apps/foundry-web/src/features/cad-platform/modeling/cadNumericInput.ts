import {cadNumericExpression} from './cadNumericExpression';
import type {CadNumericDimension} from './cadNumericExpression';
export type {CadNumericDimension} from './cadNumericExpression';
import {cadParseLengthMetres} from './cadLengthInput';

export type CadNumericValue={kind:'empty'}|{kind:'incomplete'}|{kind:'invalid'}|{kind:'valid';value:number};
const UNSIGNED='(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?';
const NUMBER=`[+-]?${UNSIGNED}`;
const BARE=new RegExp(`^${NUMBER}$`,'u');
const PARTIAL_NUMBER='(?:\\.|(?:\\d+(?:\\.\\d*)?|\\.\\d+)[eE][+-]?)';
const PARTIAL_BARE=new RegExp(`^[+-]?${PARTIAL_NUMBER}$`,'u');
const ANGLE=new RegExp(`^(${NUMBER})\\s*(deg|°|rad)?$`,'u');
const PARTIAL_ANGLE=new RegExp(`^${NUMBER}\\s*(?:d|de|r|ra)$`,'u');
const PARTIAL_LENGTH=new RegExp(`^[+-]?\\s*(?:${UNSIGNED}\\s*(?:mm|cm|m)\\s+)*(?:${PARTIAL_NUMBER}|${UNSIGNED}\\s*[mc]?)$`,'u');

/** Parse the entire modal input. Incomplete input never yields a prefix value. */
export function cadParseNumericValue(text:string,dimension:CadNumericDimension,allowSignedScale=false):CadNumericValue{
 const input=text.trim();if(!input)return {kind:'empty'};
 if(input.startsWith('=')){const result=cadNumericExpression(input,dimension);return result.kind==='valid'&&dimension==='scale'&&!allowSignedScale&&result.value<=0?{kind:'invalid'}:result;}
 if(dimension==='length'){
  const value=cadParseLengthMetres(input,Infinity);
  if(value!==null)return {kind:'valid',value};
 }else if(dimension==='angle'){
  const match=ANGLE.exec(input);
  if(match){
   const raw=Number(match[1]),value=match[2]==='rad'?raw/Math.PI*180:raw;
   return Number.isFinite(raw)&&Number.isFinite(value)?{kind:'valid',value}:{kind:'invalid'};
  }
 }else if(dimension==='scale'&&BARE.test(input)){
  const value=Number(input);return Number.isFinite(value)&&(value>0||allowSignedScale)?{kind:'valid',value}:{kind:'invalid'};
 }
 // A syntactically complete overflowing number is invalid, even before a unit is finished.
 if([...input.matchAll(new RegExp(UNSIGNED,'gu'))].some(match=>!Number.isFinite(Number(match[0]))))return {kind:'invalid'};
 if(input==='+'||input==='-'||PARTIAL_BARE.test(input))return {kind:'incomplete'};
 if(dimension==='length'&&PARTIAL_LENGTH.test(input))return {kind:'incomplete'};
 if(dimension==='angle'&&PARTIAL_ANGLE.test(input))return {kind:'incomplete'};
 return {kind:'invalid'};
}

