"use client";

import { useActionState, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import AvatarEditor from "@/components/ui/avatar-editor";
import DialogHead, { closeOnBackdrop } from "@/components/ui/dialog-head";
import Toast from "@/components/ui/toast";
import { maxDisplayNameLength } from "@/lib/account-profile";
import { submitKeepingValues } from "@/lib/submit-keeping-values";
import { updateAccountProfile } from "../actions";

export type InfoRow = { label: string; value: string };
type Values = { name: string | null; phone: string | null };

/**
 * "Thông tin cá nhân" card (account page on computers, account/info on phones). "Chỉnh sửa" opens the
 * name and phone in a dialog saved by updateAccountProfile. The other rows (email, store, role, join
 * date) cannot be changed here.
 */
export default function ProfileInfoCard({ title = "Thông tin cá nhân", name, phone, rows, loadError, avatar }: Values & {
  title?: string;
  /** Rows after name and phone. */
  rows: InfoRow[];
  loadError: boolean;
  /** The account's own picture, changed here (uploaded avatar, else Google/Facebook picture). */
  avatar: { url: string | null; initial: string; hasUploaded: boolean };
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(0);

  function show() {
    setOpen(true);
    requestAnimationFrame(() => dialog.current?.showModal());
  }
  const close = () => dialog.current?.close();

  return (
    <section className="ui-card" aria-labelledby="account-info-title">
      <header className="ui-card-head">
        <h2 id="account-info-title">{title}</h2>
        {!loadError && <button type="button" className="ui-btn ui-btn-sm" onClick={show}>Chỉnh sửa</button>}
      </header>
      {loadError && <p className="ui-alert ui-alert-danger" role="alert">Chưa tải được họ tên và số điện thoại. Hãy tải lại trang.</p>}
      <dl className="ac-info">
        <div><dt>Ảnh đại diện</dt><dd><AvatarEditor className="ui-avatar ac-avatar" initial={avatar.initial} url={avatar.url} hasUploaded={avatar.hasUploaded} inline /></dd></div>
        {!loadError && <div><dt>Họ và tên</dt><dd>{name || "Chưa cập nhật"}</dd></div>}
        {!loadError && <div><dt>Số điện thoại</dt><dd>{phone || "Chưa cập nhật"}</dd></div>}
        {rows.map((row) => <div key={row.label}><dt>{row.label}</dt><dd>{row.value}</dd></div>)}
      </dl>
      {open && createPortal(
        <dialog ref={dialog} className="ui-dialog" aria-labelledby={titleId} onClose={() => setOpen(false)} onMouseDown={closeOnBackdrop}>
          <DialogHead id={titleId} title="Sửa thông tin cá nhân" onClose={close} />
          <ProfileForm name={name} phone={phone} onCancel={close} onSaved={() => { close(); setSaved((value) => value + 1); }} />
        </dialog>, document.body)}
      {saved > 0 && <Toast key={saved} message="Đã lưu thông tin." />}
    </section>
  );
}

function ProfileForm({ name, phone, onCancel, onSaved }: Values & { onCancel: () => void; onSaved: () => void }) {
  const [state, action, pending] = useActionState(updateAccountProfile, {});
  const done = useRef(onSaved);
  useEffect(() => { done.current = onSaved; });
  useEffect(() => { if (state.savedAt) done.current(); }, [state.savedAt]);
  return (
    <form onSubmit={submitKeepingValues(action)}>
      <div className="ui-dialog-body ac-dialog">
        {state.error && <p className="ui-alert ui-alert-danger" role="alert">{state.error}</p>}
        <label className="ui-field">Họ và tên<input className="ui-input" name="display_name" defaultValue={name ?? ""} required maxLength={maxDisplayNameLength} autoComplete="name" autoFocus /></label>
        <label className="ui-field">Số điện thoại<input className="ui-input" name="phone" type="tel" defaultValue={phone ?? ""} maxLength={30} autoComplete="tel" placeholder="Ví dụ 090 123 4567" /></label>
      </div>
      <div className="ui-dialog-actions">
        <button type="button" className="ui-btn" disabled={pending} onClick={onCancel}>Hủy</button>
        <button type="submit" className="ui-btn ui-btn-primary" disabled={pending} aria-busy={pending}>{pending ? "Đang lưu…" : "Lưu thay đổi"}</button>
      </div>
    </form>
  );
}
