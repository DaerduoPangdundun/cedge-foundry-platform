export {cadParseNumericValue as cadDraftParseModalValue} from '../modeling/cadNumericInput';
export type {CadNumericDimension as CadDraftModalDimension, CadNumericValue as CadDraftModalValue} from '../modeling/cadNumericInput';

const UNSIGNED='(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?';
const NUMBER=`[+-]?${UNSIGNED}`;
const BARE=new RegExp(`^${NUMBER}$`,'u');
/** Keep printable input verbatim so an invalid suffix cannot silently disappear. */
export function cadDraftEditModalText(text:string,key:string):string|null{
 if(key==='Backspace'||key==='Delete')return text.slice(0,-1);
 if([...key].length!==1||/\p{Cc}/u.test(key))return null;
 if(key==='=')return text.startsWith('=')?text:`=${text}`;
 if(key==='-'&&!/[eE]$/u.test(text)){
  if(!text)return '-';
  if(BARE.test(text))return text[0]==='-'?text.slice(1):`-${text[0]==='+'?text.slice(1):text}`;
 }
 return text+key;
}
