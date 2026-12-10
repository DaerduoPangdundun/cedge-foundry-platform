import {InputGroup} from '@blueprintjs/core';
import type {CSSProperties, KeyboardEvent, MutableRefObject, Ref} from 'react';

type Props = {
  inputRef: Ref<HTMLInputElement>;
  composingInput: MutableRefObject<HTMLInputElement|null>;
  value: string;
  label: string;
  commandName?: string;
  placeholder: string;
  disabled: boolean;
  readOnly: boolean;
  style?: CSSProperties;
  onChange(value: string): void;
  onKeyDown(event: KeyboardEvent<HTMLInputElement>): void;
};

export function CadDrawingCommandInput({inputRef,composingInput,value,label,commandName,placeholder,disabled,readOnly,style,onChange,onKeyDown}: Props) {
  const entry = <InputGroup className="cad-draft-coordinate" inputRef={inputRef} small value={value}
    aria-label={label} placeholder={placeholder} disabled={disabled} readOnly={readOnly} style={style}
    autoComplete="off" spellCheck={false}
    onChange={event=>onChange(event.currentTarget.value)}
    onCompositionStart={event=>{composingInput.current=event.currentTarget;}}
    onCompositionEnd={()=>{composingInput.current=null;}}
    onBlur={()=>{composingInput.current=null;}}
    onKeyDown={event=>{
      if (composingInput.current === event.currentTarget || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
      if (event.key === 'Enter' || event.key === 'Escape') {
        onKeyDown(event);
        event.stopPropagation();
      }
    }}/>;
  return commandName ? <div className="cad-draft-command-entry">
    <span className="cad-draft-command-name" aria-hidden="true">{commandName}</span>{entry}
  </div> : entry;
}
