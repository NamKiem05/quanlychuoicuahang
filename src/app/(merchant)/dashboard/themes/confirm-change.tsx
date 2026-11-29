'use client';
import {useRef} from 'react';
import {useFormStatus} from 'react-dom';

export function ConfirmThemeChange({operation,label,description,disabled=false,primary=false}:{operation:string;label:string;description:string;disabled?:boolean;primary?:boolean}){
 const dialog=useRef<HTMLDialogElement>(null);
 const submitter=useRef<HTMLButtonElement>(null);
 const {pending}=useFormStatus();
 return <>
  <button type="button" className={primary?'theme-primary':'theme-secondary'} disabled={disabled||pending} data-theme-publish={operation==='publish'||undefined} onClick={event=>{
   if(event.currentTarget.form?.reportValidity())dialog.current?.showModal();
  }}>{pending?'Đang xử lý…':label}</button>
  <input type="hidden" name="confirm" value="yes"/>
  <button hidden disabled ref={submitter} type="submit" name="operation" value={operation} aria-hidden="true" tabIndex={-1}/>
  <dialog ref={dialog} aria-label={label} className="version-dialog">
   <h3>{label}</h3><p>{description}</p><div className="theme-studio-tools"><button type="button" onClick={()=>dialog.current?.close()}>Hủy</button>
   <button className="theme-primary" type="button" onClick={()=>{dialog.current?.close();const button=submitter.current;if(button){button.disabled=false;try{button.form?.requestSubmit(button);}finally{button.disabled=true;}}}}>Xác nhận</button></div>
  </dialog>
 </>;
}
