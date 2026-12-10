import {Classes,Icon,type ButtonProps,type PopoverProps} from '@blueprintjs/core';
import {useCallback,useLayoutEffect,useRef} from 'react';

type TargetProps=Parameters<NonNullable<PopoverProps['renderTarget']>>[0];
/** Blueprint merges the same Popper/target refs into a new callback on each
 * render. Forward DOM lifetime changes through one stable callback so a target
 * rerender does not detach/reattach it and update Popper's Manager recursively.
 * Button's useInteractiveAttributes also recreates a merged DOM ref. Use a
 * native button with Blueprint classes and icons for this specific target;
 * forwarding through Blueprint Button would reintroduce that ref churn.
 * This component must remain inside the same Popover/Manager lifetime. */
type MenuButtonProps=Pick<ButtonProps,'minimal'|'small'|'text'|'title'|'aria-label'|'aria-haspopup'|'className'|'icon'|'rightIcon'|'disabled'>;
export function CadStablePopoverButton({targetProps,buttonProps}:{targetProps:TargetProps;buttonProps:MenuButtonProps}){
 const {ref:incoming,isOpen:_,...attributes}=targetProps;
 const current=useRef(incoming);
 useLayoutEffect(()=>{current.current=incoming;},[incoming]);
 const stableRef=useCallback((node:HTMLButtonElement|null)=>{
  const target=current.current;
  if(typeof target==='function')target(node);
  else if(target)(target as {current:HTMLButtonElement|null}).current=node;
 },[]);
 const className=[Classes.BUTTON,buttonProps.minimal&&Classes.MINIMAL,buttonProps.small&&Classes.SMALL,buttonProps.disabled&&Classes.DISABLED,buttonProps.className,attributes.className].filter(Boolean).join(' ');
 return <button type="button" {...attributes} disabled={buttonProps.disabled} title={buttonProps.title} aria-label={buttonProps['aria-label']} aria-haspopup={attributes['aria-haspopup']??buttonProps['aria-haspopup']} className={className} ref={stableRef} onKeyDown={event=>{
  // Popover already activates the target on Enter/Space. Suppress the native
  // button's subsequent click so one key cannot immediately toggle it shut.
  if(event.key==='Enter'||event.key===' ')event.preventDefault();
  attributes.onKeyDown?.(event);
 }}>
  {buttonProps.icon&&<Icon icon={buttonProps.icon}/>}{buttonProps.text!==undefined&&buttonProps.text!==null&&buttonProps.text!==false&&<span className={Classes.BUTTON_TEXT}>{buttonProps.text}</span>}{buttonProps.rightIcon&&<Icon icon={buttonProps.rightIcon}/>}
 </button>;
}
