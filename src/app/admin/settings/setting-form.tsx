"use client";

import { startTransition, useActionState, useId, useRef, type FormEvent, type ReactNode } from "react";
import { ResultToast } from "@/components/ui/toast";

type Result = { error?: string; success?: string } | null;
type Confirm = { when: (form: FormData) => boolean; title: string; body: string; label: string };

/**
 * One settings form: its fields, the result message and the save button.
 * It is sent from onSubmit, not from the form's action, because React empties a form after its
 * action: a refused save would lose what was typed. After a save that worked the fields are drawn
 * again from the stored values.
 */
export default function SettingForm({ action, submit, pendingLabel = "Đang lưu…", quiet = false, confirm, children }: {
  action: (previous: Result, form: FormData) => Promise<Result>;
  submit: string; pendingLabel?: string;
  /** A second action on the page (send a test, run a check): not the blue button. */
  quiet?: boolean;
  /** Asks first when what is being saved needs it. */
  confirm?: Confirm; children?: ReactNode;
}) {
  const [state, send, pending] = useActionState(async (previous: { result: Result; saved: number }, form: FormData) => {
    const result = await action(previous.result, form);
    return { result, saved: previous.saved + (result?.success ? 1 : 0) };
  }, { result: null, saved: 0 });
  const dialog = useRef<HTMLDialogElement>(null);
  const waiting = useRef<FormData | null>(null);
  const id = useId();
  const save = (form: FormData) => startTransition(() => send(form));

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    if (confirm?.when(form)) {
      waiting.current = form;
      dialog.current?.showModal();
    } else save(form);
  }

  return <>
    <form className="ps-form" onSubmit={onSubmit}>
      {children && <div className="ps-form-body" key={state.saved}>{children}</div>}
      <div><button type="submit" className={`ui-btn${quiet ? "" : " ui-btn-primary"}`} disabled={pending} aria-busy={pending}>{pending ? pendingLabel : submit}</button></div>
    </form>
    <ResultToast result={state.result} message={state.result?.error ?? state.result?.success} error={!!state.result?.error} />
    {confirm && <dialog ref={dialog} className="ui-dialog is-confirm" role="alertdialog" aria-labelledby={`${id}-title`} aria-describedby={`${id}-body`}
      onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
      <div className="ui-dialog-body"><h2 id={`${id}-title`}>{confirm.title}</h2><p id={`${id}-body`}>{confirm.body}</p></div>
      <div className="ui-dialog-actions">
        <button type="button" className="ui-btn" autoFocus onClick={() => dialog.current?.close()}>Quay lại</button>
        <button type="button" className="ui-btn ui-btn-danger" onClick={() => { dialog.current?.close(); if (waiting.current) save(waiting.current); }}>{confirm.label}</button>
      </div>
    </dialog>}
  </>;
}
