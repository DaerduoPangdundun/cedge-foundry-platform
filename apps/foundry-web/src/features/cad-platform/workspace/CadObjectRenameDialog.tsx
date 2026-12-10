import {Button, Dialog, DialogBody, DialogFooter, InputGroup} from '@blueprintjs/core';
import {useLayoutEffect, useRef, useState} from 'react';
import type {CadRenameSession} from './cadRenameSession';
import type {CadViewportFocusLease} from '../viewport/useCadViewportFocusTarget';
import {cadScheduleViewportFocusReturn} from '../viewport/cadScheduleViewportFocusReturn';

/** One mounted dialog owns one edit session; late callbacks cannot close a replacement. */
export function CadObjectRenameDialog({session, disabled, copy, onClose, focusLease}: {
  session: CadRenameSession; disabled: boolean;
  copy: {rename: string; name: string; cancel: string; confirm: string};
  onClose: (session: CadRenameSession) => void;
  focusLease?: CadViewportFocusLease | null;
}) {
  const [text, setText] = useState(session.initialText);
  const settled = useRef(false);
  const finishing = useRef(false);
  const mounted = useRef(false), input = useRef<HTMLInputElement>(null);
  useLayoutEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  function close() {
    if (!mounted.current || settled.current) return;
    settled.current = true;
    session.release?.();
    const cancelReturn=cadScheduleViewportFocusReturn(focusLease,input.current?.closest<HTMLElement>('.bp6-overlay'));
    try {onClose(session);} catch(cause) {cancelReturn();throw cause;}
  }
  function finish() {
    if (settled.current || finishing.current || disabled) return;
    if (!session.isCurrent()) {close(); return;}
    if (!text.trim()) {close(); return;}
    finishing.current = true;
    try {if (session.commit(text)) close();}
    finally {finishing.current = false;}
  }
  return <Dialog shouldReturnFocusOnClose={false} isOpen={session.isCurrent()} onClose={close} title={copy.rename} className="cad-native-dialog">
    <DialogBody><InputGroup inputRef={input} autoFocus aria-label={copy.name} value={text} disabled={disabled}
      onChange={event => {if (!settled.current && !disabled && session.isCurrent()) setText(event.currentTarget.value);}}
      onKeyDown={event => {
        if (event.key === 'Enter') {event.preventDefault(); event.stopPropagation(); finish();}
        else if (event.key === 'Escape') {event.preventDefault(); event.stopPropagation(); close();}
      }}/></DialogBody>
    <DialogFooter actions={<><Button text={copy.cancel} onClick={close}/>
      <Button intent="primary" text={copy.confirm} disabled={disabled || !text.trim()} onClick={finish}/></>}/>
  </Dialog>;
}
