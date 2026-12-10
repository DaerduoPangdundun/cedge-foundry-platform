const UNSIGNED_NUMBER='(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?';
const BARE_NUMBER=new RegExp(`^[+-]?${UNSIGNED_NUMBER}$`,'u');
const UNIT_TERM=new RegExp(`(${UNSIGNED_NUMBER})\\s*(mm|cm|m)`,'uy');
const METRES={mm:.001,cm:.01,m:1} as const;

/** Explicit metric length subset; no expressions, unit inference or evaluation.
 * Bare numbers mean metres. Unit-bearing terms may be separated by whitespace,
 * e.g. -1m 3mm means -(1m + 3mm). Each term must carry its own lowercase unit.
 * The trusted limit defaults to coordinate bounds. Relative-coordinate callers
 * can use Infinity, then validate the resulting world coordinate separately. */
export function cadParseLengthMetres(text:string,maxAbsMetres=100000):number|null{
 if(typeof text!=='string'||typeof maxAbsMetres!=='number'||Number.isNaN(maxAbsMetres)||maxAbsMetres<0)return null;
 const input=text.trim();if(!input)return null;
 if(BARE_NUMBER.test(input)){
  const value=Number(input);return Number.isFinite(value)&&Math.abs(value)<=maxAbsMetres?(Object.is(value,-0)?0:value):null;
 }
 const sign=input[0]==='-'?-1:1,body=(input[0]==='-'||input[0]==='+'?input.slice(1):input).trimStart();
 let offset=0,total=0;
 while(offset<body.length){
  UNIT_TERM.lastIndex=offset;const match=UNIT_TERM.exec(body);if(!match)return null;
  const amount=Number(match[1]);if(!Number.isFinite(amount))return null;
  total+=amount*METRES[match[2] as keyof typeof METRES];if(!Number.isFinite(total)||total>maxAbsMetres)return null;
  offset=UNIT_TERM.lastIndex;
  if(offset<body.length&&!/\s/u.test(body[offset]!))return null;
  while(offset<body.length&&/\s/u.test(body[offset]!))offset++;
 }
 if(!offset)return null;return total===0?0:sign*total;
}
