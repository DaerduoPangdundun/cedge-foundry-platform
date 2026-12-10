/** The legacy229 fallback covers IME confirmation events whose composing flag is absent. */
export function cadDraftComposing(event:{isComposing?:boolean;keyCode?:number},active=false){
 return active||event.isComposing===true||event.keyCode===229;
}
