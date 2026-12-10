/** Read native MTEXT formatting as display text. Raw source strings remain in
 * the sealed CAD result; unknown/invalid formatting keeps the whole raw value. */
export function cadMtextDisplayText(raw:string):string{
 if(!/\\[fFACHQTWpcLlOoKkP~]|\\U\+[\da-f]{4}/iu.test(raw))return raw;
 let output='',depth=0;
 for(let i=0;i<raw.length;i++){
  const char=raw[i]!;
  if(char==='{'){depth++;continue;}
  if(char==='}'){if(!depth)return raw;depth--;continue;}
  if(char!=='\\'){output+=char;continue;}
  const code=raw[++i];if(code===undefined)return raw;
  if(code==='\\'||code==='{'||code==='}'){output+=code;continue;}
  if(code==='P'){output+='\n';continue;}
  if(code==='~'){output+=' ';continue;}
  if('LlOoKk'.includes(code))continue;
  if(code==='U'&&/^\+[\da-f]{4}/iu.test(raw.slice(i+1))){output+=String.fromCharCode(Number.parseInt(raw.slice(i+2,i+6),16));i+=5;continue;}
  if('fFACHQTWpc'.includes(code)){
   const end=raw.indexOf(';',i+1);if(end<0)return raw;
   const command=raw.slice(i+1,end);if(/[\\{}\r\n]/u.test(command))return raw;
   i=end;continue;
  }
  // Fractions, fields and unfamiliar controls need their own source treatment.
  return raw;
 }
 return depth?raw:output;
}
