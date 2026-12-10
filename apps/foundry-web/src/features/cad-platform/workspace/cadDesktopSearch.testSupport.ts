import {act} from 'react';
import {expect,vi} from 'vitest';

/** Commands publish after the search overlay exits and releases its focus lease. */
export async function waitForCadDesktopSearchCommand(target:Element,key:string){
 if(key!=='Enter'||!target.matches('input[role="combobox"]'))return;
 const selectedId=target.getAttribute('aria-activedescendant');
 const selected=selectedId?document.getElementById(selectedId):null;
 if(!selected||selected.getAttribute('aria-disabled')==='true')return;
 await vi.waitFor(async()=>{
  await act(async()=>{await new Promise<void>(resolve=>setTimeout(resolve,0));});
  expect(document.querySelector('.cad-blender-search')).toBeNull();
 },{timeout:5000});
 await act(async()=>{await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));});
}
