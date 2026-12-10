import "../../../styles/vendor/blueprint-deferred-forms.scss";
import {forwardRef,type ButtonHTMLAttributes,type ComponentProps,type InputHTMLAttributes,type SelectHTMLAttributes,type TextareaHTMLAttributes} from 'react';
import {Button,Checkbox,HTMLSelect,InputGroup,Radio,TextArea} from '@blueprintjs/core';

/** Preserve workflow event signatures while using the native platform controls. */
export const CadButton=forwardRef<HTMLButtonElement,ButtonHTMLAttributes<HTMLButtonElement>>(function CadButton({children,...props},ref){
  // Blueprint's polymorphic event type is wider; this wrapper always renders its button element.
  return <Button {...props as ComponentProps<typeof Button>} ref={ref}>{children}</Button>;
});
export const CadInput=forwardRef<HTMLInputElement,InputHTMLAttributes<HTMLInputElement>>(function CadInput({type='text',size,value,defaultValue,...props},ref){
  if(type==='checkbox')return <Checkbox {...props} tagName="span" inputRef={ref} value={value} defaultValue={defaultValue}/>;
  if(type==='radio')return <Radio {...props} tagName="span" inputRef={ref} value={value} defaultValue={defaultValue}/>;
  return <InputGroup {...props} type={type} inputRef={ref} value={value===undefined?undefined:String(value)} defaultValue={defaultValue===undefined?undefined:String(defaultValue)}/>;
});
export const CadSelect=forwardRef<HTMLSelectElement,Omit<SelectHTMLAttributes<HTMLSelectElement>,'multiple'|'value'> & {value?:string|number}>(function CadSelect({children,...props},ref){
  return <HTMLSelect {...props} ref={ref}>{children}</HTMLSelect>;
});
export const CadTextArea=forwardRef<HTMLTextAreaElement,TextareaHTMLAttributes<HTMLTextAreaElement>>(function CadTextArea(props,ref){
  return <TextArea {...props} inputRef={ref}/>;
});
